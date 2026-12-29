import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { encryptJson, hashPassword, randomToken, verifyPassword } from '../src/crypto.js';
import {
  handleGoogleOAuthCallback,
  handleGoogleProperties,
  handleGoogleSearchAnalytics,
  handleGoogleSelectProperty,
  handleGoogleSitemaps,
} from '../src/google.js';
import { handleAnalyzeSitemap, handleGetLatestSitemap, analyzeSitemapXml, parseRobotsTxtSitemaps } from '../src/sitemap.js';
import { handleIndexCheck, handleIndexHistory, urlMatchesGscProperty } from '../src/index-checker.js';
import { safeExternalFetch, validateProjectFetchUrl } from '../src/safe-fetch.js';
import { handleLogin, handleChangePassword } from '../src/auth.js';
import { handleCreateProject, handleDeleteProject } from '../src/projects.js';
import { GSC_INSPECT_DAILY_SOFT_CAP } from '../src/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function createMemoryKV() {
  const store = new Map();
  return {
    async get(key, type) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && entry.expiresAt <= Date.now()) {
        store.delete(key);
        return null;
      }
      if (type === 'json') return JSON.parse(entry.value);
      return entry.value;
    },
    async put(key, value, opts) {
      const expiresAt = opts?.expirationTtl ? Date.now() + opts.expirationTtl * 1000 : null;
      store.set(key, { value: String(value), expiresAt });
    },
    async delete(key) {
      store.delete(key);
    },
    _has(key) {
      return store.has(key);
    },
  };
}

function makeEnv(overrides = {}) {
  return {
    MEMET_SEO_KV: createMemoryKV(),
    APP_ENV: 'production',
    API_VERSION: '1.0.0',
    ADMIN_USERNAME: 'awik',
    ALLOWED_ORIGINS: 'https://seo.memet.web.id',
    GOOGLE_REDIRECT_URI: 'https://seo.memet.web.id/api/v1/google/oauth/callback',
    GOOGLE_CLIENT_ID: 'client-id-test',
    GOOGLE_CLIENT_SECRET: 'client-secret-test',
    TOKEN_ENCRYPTION_KEY: randomToken(32),
    ...overrides,
  };
}

function makeReq(pathStr, { method = 'GET', body, cookie, csrf, origin = 'https://seo.memet.web.id' } = {}) {
  const headers = { Origin: origin };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  if (csrf) headers['X-CSRF-Token'] = csrf;
  return new Request(`https://seo.memet.web.id${pathStr}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function seedOwnerAndLogin(env, password = 'StrongOwnerPassword!2026') {
  const now = new Date().toISOString();
  await env.MEMET_SEO_KV.put('user:awik', JSON.stringify({
    id: 'usr_awik',
    username: 'awik',
    role: 'owner',
    password: await hashPassword(password),
    tokenVersion: 1,
    activeProjectId: null,
    createdAt: now,
    updatedAt: now,
  }));
  const loginRes = await handleLogin(makeReq('/api/v1/auth/login', { method: 'POST', body: { username: 'awik', password } }), env);
  const cookie = (loginRes.headers.get('Set-Cookie') || '').split(';')[0];
  const csrf = (await loginRes.json()).csrfToken;
  return { cookie, csrf, password };
}

test('Google OAuth select-property enforces /sites ownership and preserves refreshToken on reauth', async () => {
  const env = makeEnv();
  const { cookie, csrf } = await seedOwnerAndLogin(env);

  // Seed initial encrypted GSC token with valid refreshToken
  const enc = await encryptJson({
    accessToken: 'old-access',
    refreshToken: 'original-refresh-token',
    expiresAt: Date.now() + 3600_000,
    scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    connectedAt: '2026-12-01T00:00:00.000Z',
    selectedProperty: 'sc-domain:memet.web.id',
  }, env.TOKEN_ENCRYPTION_KEY);
  await env.MEMET_SEO_KV.put('gsc_tokens:usr_awik', JSON.stringify(enc));

  // Simulate reauthorization OAuth callback where Google omits refresh_token
  const stateVal = 'test-oauth-state-123456';
  const { sha256Hex } = await import('../src/crypto.js');
  await env.MEMET_SEO_KV.put(`oauth_state:${await sha256Hex(stateVal)}`, JSON.stringify({ userId: 'usr_awik', createdAt: new Date().toISOString() }));

  const mockReauthFetch = async (url) => {
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'new-access', expires_in: 3600 }), { status: 200 });
    }
    if (String(url).includes('/webmasters/v3/sites')) {
      return new Response(JSON.stringify({
        siteEntry: [{ siteUrl: 'sc-domain:memet.web.id', permissionLevel: 'siteOwner' }],
      }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };

  const cbRes = await handleGoogleOAuthCallback(
    makeReq(`/api/v1/google/oauth/callback?code=abc&state=${stateVal}`, { cookie }),
    env,
    mockReauthFetch,
  );
  assert.equal(cbRes.status, 302);
  assert.equal(cbRes.headers.get('Location'), 'https://seo.memet.web.id/app/settings?gsc=connected');

  // Verify refreshToken preserved
  const { decryptJson } = await import('../src/crypto.js');
  const savedEnc = await env.MEMET_SEO_KV.get('gsc_tokens:usr_awik', 'json');
  const saved = await decryptJson(savedEnc, env.TOKEN_ENCRYPTION_KEY);
  assert.equal(saved.accessToken, 'new-access');
  assert.equal(saved.refreshToken, 'original-refresh-token');

  // Create project
  const prjRes = await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie, csrf, body: { name: 'Memet Digital', domain: 'memet.web.id' },
  }), env);
  const projectId = (await prjRes.json()).project.id;

  // Reject unauthorized property not in /sites
  const badProp = await handleGoogleSelectProperty(makeReq('/api/v1/google/select-property', {
    method: 'POST', cookie, csrf, body: { siteUrl: 'sc-domain:victim.example.com', projectId },
  }), env, mockReauthFetch);
  assert.equal(badProp.status, 403);
  assert.equal((await badProp.json()).error.code, 'PROPERTY_NOT_AUTHORIZED');

  // Accept authorized property
  const okProp = await handleGoogleSelectProperty(makeReq('/api/v1/google/select-property', {
    method: 'POST', cookie, csrf, body: { siteUrl: 'sc-domain:memet.web.id', projectId },
  }), env, mockReauthFetch);
  assert.equal(okProp.status, 200);

  // Properties list caching check
  const p1 = await (await handleGoogleProperties(makeReq('/api/v1/google/properties', { cookie }), env, mockReauthFetch)).json();
  assert.equal(p1.cached, true);
  assert.equal(p1.properties[0].siteUrl, 'sc-domain:memet.web.id');
});

test('GSC Search Analytics isolates property per project and caches responses', async () => {
  const env = makeEnv();
  const { cookie, csrf } = await seedOwnerAndLogin(env);

  const enc = await encryptJson({
    accessToken: 'tok-live',
    refreshToken: 'ref-live',
    expiresAt: Date.now() + 3600_000,
    scope: 'https://www.googleapis.com/auth/webmasters.readonly',
  }, env.TOKEN_ENCRYPTION_KEY);
  await env.MEMET_SEO_KV.put('gsc_tokens:usr_awik', JSON.stringify(enc));

  const pA = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie, csrf, body: { name: 'Site A', domain: 'site-a.example.com' },
  }), env)).json()).project;
  const pB = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie, csrf, body: { name: 'Site B', domain: 'site-b.example.com' },
  }), env)).json()).project;

  // Bind GSC property ONLY to project A
  const mockSitesAndQuery = (() => {
    let queryCalls = 0;
    return {
      getCalls: () => queryCalls,
      fetch: async (url) => {
        if (String(url).includes('/sites/sc-domain%3Asite-a.example.com/searchAnalytics/query')) {
          queryCalls++;
          return new Response(JSON.stringify({ rows: [{ keys: ['seo'], clicks: 10, impressions: 100, ctr: 0.1, position: 8.2 }] }), { status: 200 });
        }
        if (String(url).includes('/sites/sc-domain%3Asite-a.example.com/sitemaps')) {
          return new Response(JSON.stringify({ sitemap: [{ path: 'https://site-a.example.com/sitemap.xml' }] }), { status: 200 });
        }
        if (String(url).endsWith('/webmasters/v3/sites')) {
          return new Response(JSON.stringify({ siteEntry: [{ siteUrl: 'sc-domain:site-a.example.com', permissionLevel: 'siteOwner' }] }), { status: 200 });
        }
        return new Response('unexpected', { status: 500 });
      },
    };
  })();

  await handleGoogleSelectProperty(makeReq('/api/v1/google/select-property', {
    method: 'POST', cookie, csrf, body: { siteUrl: 'sc-domain:site-a.example.com', projectId: pA.id },
  }), env, mockSitesAndQuery.fetch);

  // Project B has NO bound property -> must return PROPERTY_NOT_SELECTED (never leak project A's property!)
  const resB = await (await handleGoogleSearchAnalytics(
    makeReq(`/api/v1/google/search-analytics?projectId=${pB.id}&startDate=2026-12-01&endDate=2026-12-28`, { cookie }),
    env,
    mockSitesAndQuery.fetch,
  )).json();
  assert.equal(resB.status, 'PROPERTY_NOT_SELECTED');
  assert.deepEqual(resB.rows, []);

  // Project A call #1 -> live fetch, call #2 -> served from KV cache
  const a1 = await (await handleGoogleSearchAnalytics(
    makeReq(`/api/v1/google/search-analytics?projectId=${pA.id}&startDate=2026-12-01&endDate=2026-12-28&type=image`, { cookie }),
    env,
    mockSitesAndQuery.fetch,
  )).json();
  const a2 = await (await handleGoogleSearchAnalytics(
    makeReq(`/api/v1/google/search-analytics?projectId=${pA.id}&startDate=2026-12-01&endDate=2026-12-28&type=image`, { cookie }),
    env,
    mockSitesAndQuery.fetch,
  )).json();
  assert.equal(a1.cached, false);
  assert.equal(a2.cached, true);
  assert.equal(mockSitesAndQuery.getCalls(), 1);

  const smA = await (await handleGoogleSitemaps(makeReq(`/api/v1/google/sitemaps?projectId=${pA.id}`, { cookie }), env, mockSitesAndQuery.fetch)).json();
  assert.equal(smA.sitemaps.length, 1);
  const smB = await (await handleGoogleSitemaps(makeReq(`/api/v1/google/sitemaps?projectId=${pB.id}`, { cookie }), env, mockSitesAndQuery.fetch)).json();
  assert.equal(smB.status, 'PROPERTY_NOT_SELECTED');
});

test('URL Inspection enforces property boundary, batch cap, 24h cache, quota, and no fake status when unconfigured', async () => {
  // Unconfigured check -> returns 503 (never fabricates indexing status)
  const unconfEnv = makeEnv({ GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', TOKEN_ENCRYPTION_KEY: '' });
  const unconfAuth = await seedOwnerAndLogin(unconfEnv);
  const unconfPrj = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie: unconfAuth.cookie, csrf: unconfAuth.csrf, body: { name: 'Unconf', domain: 'memet.web.id' },
  }), unconfEnv)).json()).project;
  const unconfCheck = await handleIndexCheck(makeReq(`/api/v1/projects/${unconfPrj.id}/index-check`, {
    method: 'POST', cookie: unconfAuth.cookie, csrf: unconfAuth.csrf, body: { url: 'https://memet.web.id/' },
  }), unconfEnv, unconfPrj.id);
  assert.equal(unconfCheck.status, 503);

  // Connected flow
  const env = makeEnv();
  const { cookie, csrf } = await seedOwnerAndLogin(env);
  const enc = await encryptJson({
    accessToken: 'tok-live',
    refreshToken: 'ref-live',
    expiresAt: Date.now() + 3600_000,
    scope: 'https://www.googleapis.com/auth/webmasters.readonly',
  }, env.TOKEN_ENCRYPTION_KEY);
  await env.MEMET_SEO_KV.put('gsc_tokens:usr_awik', JSON.stringify(enc));

  const project = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie, csrf, body: { name: 'Memet', domain: 'memet.web.id' },
  }), env)).json()).project;

  // Bind property directly via ownership check
  await handleGoogleSelectProperty(makeReq('/api/v1/google/select-property', {
    method: 'POST', cookie, csrf, body: { siteUrl: 'sc-domain:memet.web.id', projectId: project.id },
  }), env, async () => new Response(JSON.stringify({ siteEntry: [{ siteUrl: 'sc-domain:memet.web.id', permissionLevel: 'siteOwner' }] }), { status: 200 }));

  // Property helper checks
  assert.equal(urlMatchesGscProperty('https://seo.memet.web.id/', 'sc-domain:memet.web.id').ok, true);
  assert.equal(urlMatchesGscProperty('https://evil.example.com/', 'sc-domain:memet.web.id').ok, false);

  // Reject batch > 10
  const tooMany = Array.from({ length: 11 }, (_, i) => `https://memet.web.id/p-${i}`);
  const batchRes = await handleIndexCheck(makeReq(`/api/v1/projects/${project.id}/index-check`, {
    method: 'POST', cookie, csrf, body: { urls: tooMany },
  }), env, project.id);
  assert.equal(batchRes.status, 400);
  assert.equal((await batchRes.json()).error.code, 'BATCH_TOO_LARGE');

  // Reject out-of-property URL
  const outRes = await handleIndexCheck(makeReq(`/api/v1/projects/${project.id}/index-check`, {
    method: 'POST', cookie, csrf, body: { url: 'https://other-domain.com/' },
  }), env, project.id);
  assert.equal(outRes.status, 400);
  assert.equal((await outRes.json()).error.code, 'URL_OUT_OF_PROPERTY');

  // Valid inspect + 24h KV cache check
  let inspectCalls = 0;
  const mockInspectFetch = async (url) => {
    assert.equal(String(url), 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect');
    inspectCalls++;
    return new Response(JSON.stringify({
      inspectionResult: {
        inspectionResultLink: 'https://search.google.com/search-console/inspect?id=1',
        indexStatusResult: {
          verdict: 'PASS',
          coverageState: 'Submitted and indexed',
          robotsTxtState: 'ALLOWED',
          indexingState: 'INDEXING_ALLOWED',
          pageFetchState: 'SUCCESSFUL',
          lastCrawlTime: '2026-12-29T10:00:00Z',
          googleCanonical: 'https://memet.web.id/',
          userCanonical: 'https://memet.web.id/',
          crawledAs: 'MOBILE',
        },
      },
    }), { status: 200 });
  };

  const r1 = await (await handleIndexCheck(makeReq(`/api/v1/projects/${project.id}/index-check`, {
    method: 'POST', cookie, csrf, body: { urls: ['https://memet.web.id/'] },
  }), env, project.id, mockInspectFetch)).json();
  assert.equal(r1.apiCallsMade, 1);
  assert.equal(r1.results[0].verdict, 'PASS');
  assert.equal(r1.results[0].coverageState, 'Submitted and indexed');
  assert.equal(r1.results[0].cached, false);

  const r2 = await (await handleIndexCheck(makeReq(`/api/v1/projects/${project.id}/index-check`, {
    method: 'POST', cookie, csrf, body: { urls: ['https://memet.web.id/'] },
  }), env, project.id, mockInspectFetch)).json();
  assert.equal(r2.apiCallsMade, 0);
  assert.equal(r2.results[0].cached, true);
  assert.equal(inspectCalls, 1);

  // History check
  const hist = await (await handleIndexHistory(makeReq(`/api/v1/projects/${project.id}/index-history`, { cookie }), env, project.id)).json();
  assert.equal(hist.history.length, 1);
  assert.equal(hist.quota.used, 1);

  // Quota exceeded check
  const day = new Date().toISOString().slice(0, 10);
  await env.MEMET_SEO_KV.put(`quota:gsc_inspect:${project.id}:${day}`, String(GSC_INSPECT_DAILY_SOFT_CAP));
  const qRes = await handleIndexCheck(makeReq(`/api/v1/projects/${project.id}/index-check`, {
    method: 'POST', cookie, csrf, body: { urls: ['https://memet.web.id/artikel'], forceRefresh: true },
  }), env, project.id, mockInspectFetch);
  assert.equal(qRes.status, 429);
  assert.equal((await qRes.json()).error.code, 'QUOTA_EXCEEDED');

  // Deleting project cleans up inspection history
  await handleDeleteProject(makeReq(`/api/v1/projects/${project.id}`, { method: 'DELETE', cookie, csrf }), env, project.id);
  assert.equal(env.MEMET_SEO_KV._has(`inspect_history:${project.id}`), false);
});

test('Sitemap parser, analyzer, cache, and robots.txt discovery work accurately', async () => {
  const robots = 'User-agent: *\nAllow: /\nSitemap: https://memet.web.id/sitemap_index.xml # main\n';
  assert.deepEqual(parseRobotsTxtSitemaps(robots), ['https://memet.web.id/sitemap_index.xml']);

  const badXml = analyzeSitemapXml('<html>not xml</html>', 'https://memet.web.id/bad.xml');
  assert.equal(badXml.validXml, false);

  const indexXml = `<?xml version="1.0" encoding="UTF-8"?>
    <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <sitemap><loc>https://memet.web.id/sitemap-pages.xml</loc><lastmod>2026-12-20</lastmod></sitemap>
    </sitemapindex>`;
  const pagesXml = `<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
      <url><loc>https://memet.web.id/</loc><lastmod>2026-12-29</lastmod><image:image><image:loc>https://memet.web.id/img/a.webp</image:loc></image:image></url>
      <url><loc>https://memet.web.id/</loc><lastmod>not-a-date</lastmod></url>
      <url><loc>https://memet.web.id/artikel</loc></url>
    </urlset>`;

  const env = makeEnv();
  const { cookie, csrf } = await seedOwnerAndLogin(env);
  const project = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie, csrf, body: { name: 'Memet', domain: 'memet.web.id' },
  }), env)).json()).project;

  let fetchCalls = 0;
  const mockFetch = async (url) => {
    fetchCalls++;
    if (String(url) === 'https://memet.web.id/robots.txt') return new Response(robots, { status: 200, headers: { 'Content-Type': 'text/plain' } });
    if (String(url) === 'https://memet.web.id/sitemap_index.xml') return new Response(indexXml, { status: 200, headers: { 'Content-Type': 'application/xml' } });
    if (String(url) === 'https://memet.web.id/sitemap-pages.xml') return new Response(pagesXml, { status: 200, headers: { 'Content-Type': 'application/xml' } });
    return new Response('404', { status: 404 });
  };

  const s1 = await (await handleAnalyzeSitemap(makeReq(`/api/v1/projects/${project.id}/sitemap/analyze`, {
    method: 'POST', cookie, csrf, body: {},
  }), env, project.id, mockFetch)).json();
  assert.equal(s1.cached, false);
  assert.equal(s1.report.totals.urlCount, 3);
  assert.equal(s1.report.totals.uniqueUrlCount, 2);
  assert.equal(s1.report.totals.duplicateCount, 1);
  assert.equal(s1.report.totals.lastmodPresent, 2);
  assert.equal(s1.report.totals.lastmodMissing, 1);
  assert.equal(s1.report.totals.lastmodInvalid, 1);
  assert.equal(s1.report.totals.imageLocTotal, 1);

  // Second call returns cached result without refetching
  const s2 = await (await handleAnalyzeSitemap(makeReq(`/api/v1/projects/${project.id}/sitemap/analyze`, {
    method: 'POST', cookie, csrf, body: {},
  }), env, project.id, mockFetch)).json();
  assert.equal(s2.cached, true);
  assert.equal(fetchCalls, 3);

  const latest = await (await handleGetLatestSitemap(makeReq(`/api/v1/projects/${project.id}/sitemap/latest`, { cookie }), env, project.id)).json();
  assert.equal(latest.report.totals.urlCount, 3);
});

test('SSRF protection blocks internal hosts, external domains, bad redirects, redirect loops, and oversized XML', async () => {
  const blockedUrls = [
    'http://127.0.0.1/sitemap.xml',
    'https://169.254.169.254/latest/meta-data/',
    'https://localhost/sitemap.xml',
    'https://evil.example.com/sitemap.xml',
    'https://user:pass@memet.web.id/sitemap.xml',
    'https://memet.web.id:8443/sitemap.xml',
    'http://memet.web.id/sitemap.xml',
  ];
  for (const u of blockedUrls) {
    const chk = validateProjectFetchUrl(u, 'memet.web.id');
    assert.equal(chk.ok, false, `Expected SSRF block for ${u}`);
  }

  // Redirect to external host blocked
  const extRedirect = await safeExternalFetch('https://memet.web.id/sitemap.xml', 'memet.web.id', {
    fetchImpl: async () => new Response('', { status: 302, headers: { Location: 'https://evil.example.com/steal.xml' } }),
  });
  assert.equal(extRedirect.ok, false);
  assert.equal(extRedirect.code, 'REDIRECT_BLOCKED');

  // Redirect loop blocked
  const loopRedirect = await safeExternalFetch('https://memet.web.id/a.xml', 'memet.web.id', {
    maxRedirects: 2,
    fetchImpl: async () => new Response('', { status: 302, headers: { Location: 'https://memet.web.id/b.xml' } }),
  });
  assert.equal(loopRedirect.ok, false);
  assert.equal(loopRedirect.code, 'REDIRECT_LIMIT');

  // Oversized payload blocked
  const bigRes = await safeExternalFetch('https://memet.web.id/big.xml', 'memet.web.id', {
    maxBytes: 128,
    fetchImpl: async () => new Response('x'.repeat(256), { status: 200 }),
  });
  assert.equal(bigRes.ok, false);
  assert.equal(bigRes.code, 'PAYLOAD_TOO_LARGE');
});

test('password policy enforces 12 chars minimum, stale session cleanup runs, and hash-password CLI handles piped stdin', async () => {
  const env = makeEnv();
  const { cookie, csrf, password } = await seedOwnerAndLogin(env);

  // Inject a stale dead session pointer
  await env.MEMET_SEO_KV.put('user_sessions:usr_awik', JSON.stringify(['dead_pointer_hash_123']));
  await handleLogin(makeReq('/api/v1/auth/login', { method: 'POST', body: { username: 'awik', password } }), env);
  const ptrs = await env.MEMET_SEO_KV.get('user_sessions:usr_awik', 'json');
  assert.equal(ptrs.includes('dead_pointer_hash_123'), false);

  // Reject 10-char password (must be >= 12)
  const weak = await handleChangePassword(makeReq('/api/v1/auth/change-password', {
    method: 'POST', cookie, csrf, body: { currentPassword: password, newPassword: 'Short12345' },
  }), env);
  assert.equal(weak.status, 400);
  assert.equal((await weak.json()).error.code, 'WEAK_PASSWORD');

  // hash-password CLI via piped stdin (Windows PowerShell compatible)
  const cliPath = path.join(__dirname, '..', 'scripts', 'hash-password.mjs');
  const shortRun = spawnSync(process.execPath, [cliPath], {
    input: 'tooShort!\n',
    encoding: 'utf8',
    env: { ...process.env, MEMET_SEO_JSON_ONLY: '1' },
  });
  assert.notEqual(shortRun.status, 0);

  const validPw = 'PowerShellSafe!2026_Pass';
  const okRun = spawnSync(process.execPath, [cliPath], {
    input: `${validPw}\n`,
    encoding: 'utf8',
    env: { ...process.env, MEMET_SEO_JSON_ONLY: '1' },
  });
  assert.equal(okRun.status, 0, okRun.stderr);
  const parsedHash = JSON.parse(okRun.stdout.trim());
  assert.equal(parsedHash.algorithm, 'PBKDF2-SHA256');
  assert.equal(parsedHash.iterations, 100_000);
  assert.equal(await verifyPassword(validPw, parsedHash), true);
  assert.equal(await verifyPassword('WrongPassword!2026', parsedHash), false);
});

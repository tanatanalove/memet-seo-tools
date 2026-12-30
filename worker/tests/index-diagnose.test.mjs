import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword } from '../src/crypto.js';
import { handleLogin } from '../src/auth.js';
import { handleCreateProject } from '../src/projects.js';
import { analyzeLiveHtmlForIndexing, classifyIndexIssue, handleIndexDiagnose } from '../src/index-checker.js';

function createMemoryKV() {
  const store = new Map();
  return {
    async get(k, type) {
      const e = store.get(k);
      if (!e) return null;
      return type === 'json' ? JSON.parse(e.value) : e.value;
    },
    async put(k, v) { store.set(k, { value: String(v) }); },
    async delete(k) { store.delete(k); },
  };
}

function makeEnv() {
  return {
    MEMET_SEO_KV: createMemoryKV(),
    APP_ENV: 'production',
    ADMIN_USERNAME: 'awik',
    ALLOWED_ORIGINS: 'https://seo.memet.web.id',
  };
}

function makeReq(pathStr, { method = 'GET', body, cookie, csrf } = {}) {
  const headers = { Origin: 'https://seo.memet.web.id' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  if (csrf) headers['X-CSRF-Token'] = csrf;
  return new Request(`https://seo.memet.web.id${pathStr}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

test('Phase 6: Index Failure Forensic Classifier, Live HTML Auditor, and handleIndexDiagnose endpoint', async () => {
  const c1 = classifyIndexIssue({ verdict: 'NEUTRAL', coverageState: 'Crawled - currently not indexed' }, 'https://memet.web.id/artikel/1');
  assert.equal(c1.category, 'QUALITY_OR_THIN');
  assert.equal(c1.sendToAutopilot, true);

  const c2 = classifyIndexIssue({ verdict: 'FAIL', coverageState: 'Blocked by robots.txt', robotsTxtState: 'DISALLOWED' }, 'https://memet.web.id/x');
  assert.equal(c2.category, 'BLOCKED_ROBOTS');

  const c3 = classifyIndexIssue({ verdict: 'NEUTRAL', coverageState: 'Discovered - currently not indexed' }, 'https://memet.web.id/baru');
  assert.equal(c3.category, 'NOT_CRAWLED');

  const c4 = classifyIndexIssue({
    verdict: 'NEUTRAL',
    coverageState: 'Duplicate without user-selected canonical',
    googleCanonical: 'https://memet.web.id/',
    userCanonical: 'https://memet.web.id/alt',
  }, 'https://memet.web.id/alt');
  assert.equal(c4.category, 'CANONICAL_CONFLICT');

  const html = '<html><head><title>Pendek</title><meta name="robots" content="noindex,follow"></head><body><h1>Satu</h1><p>Isi tipis sekali.</p><img src="/a.jpg"></body></html>';
  const audit = analyzeLiveHtmlForIndexing(html, 'https://memet.web.id/tes', { xRobotsTag: 'noindex' });
  assert.ok(audit.findings.some((f) => /X-Robots-Tag/i.test(f)));
  assert.ok(audit.findings.some((f) => /meta name="robots"/i.test(f)));
  assert.ok(audit.findings.some((f) => /canonical/i.test(f)));
  assert.ok(audit.findings.some((f) => /Konten tipis/i.test(f)));
  assert.equal(audit.missingAlt, 1);

  const env = makeEnv();
  const now = new Date().toISOString();
  await env.MEMET_SEO_KV.put('user:awik', JSON.stringify({
    id: 'usr_awik', username: 'awik', role: 'owner', password: await hashPassword('StrongOwnerPassword!2026'), tokenVersion: 1, createdAt: now, updatedAt: now,
  }));
  const loginRes = await handleLogin(makeReq('/api/v1/auth/login', { method: 'POST', body: { username: 'awik', password: 'StrongOwnerPassword!2026' } }), env);
  const cookie = (loginRes.headers.get('Set-Cookie') || '').split(';')[0];
  const csrf = (await loginRes.json()).csrfToken;
  const prj = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie, csrf, body: { name: 'Memet Digital', domain: 'memet.web.id' },
  }), env)).json()).project;

  const res = await handleIndexDiagnose(
    makeReq(`/api/v1/projects/${prj.id}/index-diagnose`, {
      method: 'POST',
      cookie,
      csrf,
      body: {
        url: 'https://memet.web.id/artikel/tipis',
        inspection: { verdict: 'NEUTRAL', coverageState: 'Crawled - currently not indexed' },
      },
    }),
    env,
    prj.id,
    async () => new Response(html, { status: 200, headers: { 'Content-Type': 'text/html', 'X-Robots-Tag': 'noindex' } }),
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.diagnosis.category, 'QUALITY_OR_THIN');
  assert.equal(data.diagnosis.liveAudit.httpStatus, 200);
  assert.ok(data.diagnosis.recommendedFixes.length >= 4);
});

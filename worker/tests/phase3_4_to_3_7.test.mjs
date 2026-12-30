import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptJson, hashPassword, randomToken } from '../src/crypto.js';
import { handleLogin } from '../src/auth.js';
import { handleCreateProject } from '../src/projects.js';
import { auditHtmlImages, handleImageAudit, handleImageOverview } from '../src/image-intel.js';
import {
  classifySearchIntent,
  clusterKeywords,
  handleKeywordCluster,
  handleKeywordGscMining,
  handleKeywordResearch,
  handleKeywordStatus,
} from '../src/keywords.js';
import { computeTrafficInsights, handleTrafficIntelligence } from '../src/traffic.js';
import {
  buildContentBrief,
  evaluateArticleQuality,
  handleArticleBrief,
  handleArticleGenerate,
  handleDeleteArticleDraft,
  handleListArticles,
  handleSaveArticleDraft,
} from '../src/articles.js';
import { KEYWORD_DAILY_BUDGET_CAP } from '../src/config.js';

function createMemoryKV() {
  const store = new Map();
  return {
    async get(k, type) {
      const e = store.get(k);
      if (!e) return null;
      if (e.expiresAt && e.expiresAt <= Date.now()) { store.delete(k); return null; }
      return type === 'json' ? JSON.parse(e.value) : e.value;
    },
    async put(k, v, o) {
      store.set(k, { value: String(v), expiresAt: o?.expirationTtl ? Date.now() + o.expirationTtl * 1000 : null });
    },
    async delete(k) { store.delete(k); },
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

async function seedAndLogin(env, username = 'awik', password = 'StrongOwnerPassword!2026') {
  const now = new Date().toISOString();
  await env.MEMET_SEO_KV.put(`user:${username}`, JSON.stringify({
    id: `usr_${username}`,
    username,
    role: username === 'awik' ? 'owner' : 'member',
    password: await hashPassword(password),
    tokenVersion: 1,
    activeProjectId: null,
    createdAt: now,
    updatedAt: now,
  }));
  const res = await handleLogin(makeReq('/api/v1/auth/login', { method: 'POST', body: { username, password } }), env);
  const cookie = (res.headers.get('Set-Cookie') || '').split(';')[0];
  const csrf = (await res.json()).csrfToken;
  return { cookie, csrf };
}

test('Phase 3.4: HTML image audit detects issues accurately and overview never fabricates indexed image counts', async () => {
  const html = `
    <html><body>
      <img src="/hero.webp" alt="Memet Digital Hero" width="1200" height="630">
      <img src="/banner.jpg">
      <img src="/icon.png" alt="" width="32" height="32">
    </body></html>`;
  const audited = auditHtmlImages(html, 'https://memet.web.id/');
  assert.equal(audited.totalImages, 3);
  assert.equal(audited.missingAlt, 1);
  assert.equal(audited.emptyAlt, 1);
  assert.equal(audited.missingDimensions, 1);
  assert.equal(audited.nonModernFormat, 2);
  assert.equal(audited.missingLazyLoading, 2);

  const env = makeEnv();
  const { cookie, csrf } = await seedAndLogin(env);
  const project = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie, csrf, body: { name: 'Memet', domain: 'memet.web.id' },
  }), env)).json()).project;

  const ov = await (await handleImageOverview(makeReq(`/api/v1/projects/${project.id}/images/overview`, { cookie }), env, project.id)).json();
  assert.equal(ov.gscImageSearch.dataStatus, 'NOT_CONNECTED');
  assert.deepEqual(ov.gscImageSearch.rows, []);
  assert.match(ov.limitationNotice, /tidak menyediakan API resmi/i);

  // SSRF block on external pageUrl
  const ssrf = await handleImageAudit(makeReq(`/api/v1/projects/${project.id}/images/audit`, {
    method: 'POST', cookie, csrf, body: { pageUrl: 'https://evil.example.com/' },
  }), env, project.id);
  assert.equal(ssrf.status, 400);

  // Valid mocked audit + HEAD status checks
  const mockFetch = async (url, opts) => {
    if (opts?.method === 'HEAD') {
      return new Response('', { status: 200, headers: { 'Content-Type': 'image/webp', 'Content-Length': '24500' } });
    }
    return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } });
  };
  const auditRes = await (await handleImageAudit(makeReq(`/api/v1/projects/${project.id}/images/audit`, {
    method: 'POST', cookie, csrf, body: { pageUrl: 'https://memet.web.id/', checkSitemapSamples: true },
  }), env, project.id, mockFetch)).json();
  assert.equal(auditRes.report.onPage.totalImages, 3);
  assert.equal(auditRes.report.statusChecks.length, 3);
  assert.equal(auditRes.report.statusChecks[0].status, 200);
});

test('Phase 3.5: Keyword Research returns PROVIDER_NOT_CONFIGURED honestly, caches DataForSEO responses, enforces budget cap, and clusters deterministically', async () => {
  assert.equal(classifySearchIntent('jasa pembuatan website profesional'), 'commercial');
  assert.equal(classifySearchIntent('cara memilih jasa website'), 'informational');
  assert.equal(classifySearchIntent('jasa website lombok'), 'local');
  assert.equal(classifySearchIntent('pesan website sekolah'), 'transactional');

  const clusters = clusterKeywords(['jasa pembuatan website', 'biaya pembuatan website', 'aplikasi kasir android']);
  assert.ok(clusters.length >= 2);

  // Unconfigured provider returns honest PROVIDER_NOT_CONFIGURED
  const envUnconf = makeEnv();
  const authU = await seedAndLogin(envUnconf);
  const pU = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie: authU.cookie, csrf: authU.csrf, body: { name: 'Site U', domain: 'memet.web.id' },
  }), envUnconf)).json()).project;

  const st = await (await handleKeywordStatus(makeReq(`/api/v1/projects/${pU.id}/keywords/status`, { cookie: authU.cookie }), envUnconf, pU.id)).json();
  assert.equal(st.providerStatus, 'PROVIDER_NOT_CONFIGURED');

  const unconfRes = await (await handleKeywordResearch(makeReq(`/api/v1/projects/${pU.id}/keywords/research`, {
    method: 'POST', cookie: authU.cookie, csrf: authU.csrf, body: { seedKeyword: 'jasa website' },
  }), envUnconf, pU.id)).json();
  assert.equal(unconfRes.status, 'PROVIDER_NOT_CONFIGURED');
  assert.deepEqual(unconfRes.items, []);

  // Offline deterministic clustering works without paid provider
  const clRes = await (await handleKeywordCluster(makeReq(`/api/v1/projects/${pU.id}/keywords/cluster`, {
    method: 'POST', cookie: authU.cookie, csrf: authU.csrf, body: { keywords: ['jasa website', 'harga jasa website', 'seo teknikal'] },
  }), envUnconf, pU.id)).json();
  assert.equal(clRes.totalKeywords, 3);
  assert.ok(clRes.clusters.length >= 2);

  // Configured DataForSEO mock + 7-day KV cache + budget cap
  const envDfs = makeEnv({ DATAFORSEO_LOGIN: 'test-login', DATAFORSEO_PASSWORD: 'test-password' });
  const authD = await seedAndLogin(envDfs);
  const pD = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie: authD.cookie, csrf: authD.csrf, body: { name: 'Site D', domain: 'memet.web.id' },
  }), envDfs)).json()).project;

  let dfsCalls = 0;
  const mockDfs = async () => {
    dfsCalls++;
    return new Response(JSON.stringify({
      tasks: [{
        result: [{
          items: [
            { keyword: 'jasa pembuatan website', keyword_info: { search_volume: 1900, cpc: 0.45, competition: 0.6 }, keyword_properties: { keyword_difficulty: 38 }, search_intent_info: { main_intent: 'commercial' } },
            { keyword: 'biaya bikin website perusahaan', keyword_info: { search_volume: 720, cpc: 0.3, competition: 0.4 }, keyword_properties: { keyword_difficulty: 22 } },
          ],
        }],
      }],
    }), { status: 200 });
  };

  const r1 = await (await handleKeywordResearch(makeReq(`/api/v1/projects/${pD.id}/keywords/research`, {
    method: 'POST', cookie: authD.cookie, csrf: authD.csrf, body: { seedKeyword: 'jasa website' },
  }), envDfs, pD.id, mockDfs)).json();
  assert.equal(r1.status, 'LIVE');
  assert.equal(r1.cached, false);
  assert.equal(r1.items.length, 2);
  assert.equal(r1.items[0].searchVolume, 1900);

  const r2 = await (await handleKeywordResearch(makeReq(`/api/v1/projects/${pD.id}/keywords/research`, {
    method: 'POST', cookie: authD.cookie, csrf: authD.csrf, body: { seedKeyword: 'jasa website' },
  }), envDfs, pD.id, mockDfs)).json();
  assert.equal(r2.cached, true);
  assert.equal(dfsCalls, 1);

  // Daily budget cap
  const day = new Date().toISOString().slice(0, 10);
  await envDfs.MEMET_SEO_KV.put(`quota:kw_daily:usr_awik:${day}`, String(KEYWORD_DAILY_BUDGET_CAP));
  const capped = await handleKeywordResearch(makeReq(`/api/v1/projects/${pD.id}/keywords/research`, {
    method: 'POST', cookie: authD.cookie, csrf: authD.csrf, body: { seedKeyword: 'seed baru berbeda' },
  }), envDfs, pD.id, mockDfs);
  assert.equal(capped.status, 429);
  assert.equal((await capped.json()).error.code, 'BUDGET_CAP_EXCEEDED');

  // GSC Query Mining
  const encKey = randomToken(32);
  const envGsc = makeEnv({ GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csec', TOKEN_ENCRYPTION_KEY: encKey });
  const authG = await seedAndLogin(envGsc);
  const pG = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie: authG.cookie, csrf: authG.csrf, body: { name: 'Site G', domain: 'memet.web.id' },
  }), envGsc)).json()).project;
  await envGsc.MEMET_SEO_KV.put(`project:${pG.id}`, JSON.stringify({ ...pG, gscProperty: 'sc-domain:memet.web.id', googleConnected: true }));
  await envGsc.MEMET_SEO_KV.put('gsc_tokens:usr_awik', JSON.stringify(await encryptJson({ accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 3600_000 }, encKey)));
  const mine = await (await handleKeywordGscMining(
    makeReq(`/api/v1/projects/${pG.id}/keywords/gsc-mining`, { cookie: authG.cookie }),
    envGsc,
    pG.id,
    async () => new Response(JSON.stringify({ rows: [{ keys: ['jasa website lombok profesional'], clicks: 5, impressions: 120, ctr: 0.04, position: 7.4 }] }), { status: 200 }),
  )).json();
  assert.equal(mine.dataStatus, 'LIVE');
  assert.equal(mine.items[0].isLongTail, true);
  assert.equal(mine.items[0].intent, 'local');
});

test('Phase 3.6: Organic Traffic Intelligence computes 28d deltas, striking distance, CTR opportunities, and caches cleanly', async () => {
  const insights = computeTrafficInsights({
    currentQueryRows: [
      { keys: ['jasa website'], clicks: 2, impressions: 200, ctr: 0.01, position: 6.2 },
      { keys: ['optimasi seo teknis'], clicks: 2, impressions: 80, ctr: 0.025, position: 12.5 },
    ],
    prevQueryRows: [{ keys: ['jasa website'], clicks: 3, impressions: 150, ctr: 0.02, position: 8.0 }],
    currentPageRows: [{ keys: ['https://memet.web.id/'], clicks: 4, impressions: 200, ctr: 0.02, position: 6.2 }],
    prevPageRows: [{ keys: ['https://memet.web.id/'], clicks: 10, impressions: 250, ctr: 0.04, position: 5.0 }],
    trendRows: [{ keys: ['2026-12-27'], clicks: 6, impressions: 280, ctr: 0.0214, position: 8.0 }],
  });
  assert.equal(insights.currentSummary.clicks, 6);
  assert.equal(insights.delta.clicks, 3);
  assert.equal(insights.strikingDistance.length, 2);
  assert.equal(insights.ctrOpportunities.length, 1);
  assert.equal(insights.pageMovements[0].clicksDelta, -6);

  // Unconfigured GSC -> honest NOT_CONNECTED
  const envU = makeEnv();
  const aU = await seedAndLogin(envU);
  const pU = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie: aU.cookie, csrf: aU.csrf, body: { name: 'Site T', domain: 'memet.web.id' },
  }), envU)).json()).project;
  const resU = await (await handleTrafficIntelligence(makeReq(`/api/v1/projects/${pU.id}/traffic/intelligence`, { cookie: aU.cookie }), envU, pU.id)).json();
  assert.equal(resU.dataStatus, 'NOT_CONNECTED');
  assert.equal(resU.insights, null);

  // Connected GSC + cache check
  const encKey = randomToken(32);
  const env = makeEnv({ GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csec', TOKEN_ENCRYPTION_KEY: encKey });
  const auth = await seedAndLogin(env);
  const p = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie: auth.cookie, csrf: auth.csrf, body: { name: 'Site T2', domain: 'memet.web.id' },
  }), env)).json()).project;
  await env.MEMET_SEO_KV.put(`project:${p.id}`, JSON.stringify({ ...p, gscProperty: 'sc-domain:memet.web.id', googleConnected: true }));
  await env.MEMET_SEO_KV.put('gsc_tokens:usr_awik', JSON.stringify(await encryptJson({ accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 3600_000 }, encKey)));

  let calls = 0;
  const mockGsc = async () => {
    calls++;
    return new Response(JSON.stringify({ rows: [{ keys: ['2026-12-27'], clicks: 5, impressions: 100, ctr: 0.05, position: 7.0 }] }), { status: 200 });
  };
  const r1 = await (await handleTrafficIntelligence(makeReq(`/api/v1/projects/${p.id}/traffic/intelligence`, { cookie: auth.cookie }), env, p.id, mockGsc)).json();
  assert.equal(r1.dataStatus, 'LIVE');
  assert.equal(r1.cached, false);
  const r2 = await (await handleTrafficIntelligence(makeReq(`/api/v1/projects/${p.id}/traffic/intelligence`, { cookie: auth.cookie }), env, p.id, mockGsc)).json();
  assert.equal(r2.cached, true);
  assert.equal(calls, 5);
});

test('Phase 3.7: Article brief, quality checks, LLM_NOT_CONFIGURED honesty, mocked Gemini generation, draft CRUD, and ownership isolation', async () => {
  const brief = buildContentBrief('rekomendasi jasa website', 'memet.web.id', null);
  assert.equal(brief.intent, 'commercial');
  assert.equal(brief.reviewPolicy, 'HUMAN_REVIEW_REQUIRED');
  assert.ok(brief.outline.length >= 5);

  const qStuffed = evaluateArticleQuality({
    title: 'Jasa website jasa website jasa website',
    metaDescription: 'pendek',
    content: 'jasa website '.repeat(50),
    keyword: 'jasa website',
  });
  assert.equal(qStuffed.checks.find((c) => c.id === 'no_stuffing').pass, false);
  assert.equal(qStuffed.humanReviewRequired, true);

  // Unconfigured LLM -> 503 LLM_NOT_CONFIGURED
  const envNoLlm = makeEnv();
  const authA = await seedAndLogin(envNoLlm, 'awik');
  const authB = await seedAndLogin(envNoLlm, 'editor');
  const project = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie: authA.cookie, csrf: authA.csrf, body: { name: 'Memet', domain: 'memet.web.id' },
  }), envNoLlm)).json()).project;

  const briefRes = await (await handleArticleBrief(makeReq(`/api/v1/projects/${project.id}/articles/brief`, {
    method: 'POST', cookie: authA.cookie, csrf: authA.csrf, body: { keyword: 'jasa website' },
  }), envNoLlm, project.id)).json();
  assert.equal(briefRes.brief.keyword, 'jasa website');

  const noLlm = await handleArticleGenerate(makeReq(`/api/v1/projects/${project.id}/articles/generate`, {
    method: 'POST', cookie: authA.cookie, csrf: authA.csrf, body: { keyword: 'jasa website' },
  }), envNoLlm, project.id);
  assert.equal(noLlm.status, 503);
  assert.equal((await noLlm.json()).error.code, 'LLM_NOT_CONFIGURED');

  // Save draft -> list -> isolation check for user B -> delete
  const saved = await (await handleSaveArticleDraft(makeReq(`/api/v1/projects/${project.id}/articles`, {
    method: 'POST',
    cookie: authA.cookie,
    csrf: authA.csrf,
    body: {
      keyword: 'jasa website',
      title: 'Cara Memilih Jasa Pembuatan Website Profesional Terbaik',
      metaDescription: 'Panduan lengkap dan objektif untuk memilih jasa pembuatan website profesional bagi bisnis Anda dengan checklist evaluasi yang jelas dan terukur.',
      slug: 'cara-memilih-jasa-website',
      content: '# Cara Memilih Jasa Website\n\n## Kriteria\nTinjau portofolio.\n\n## Checklist\nLihat [layanan kami](https://memet.web.id/).',
    },
  }), envNoLlm, project.id)).json();
  assert.equal(saved.draft.status, 'DRAFT_NEEDS_HUMAN_REVIEW');

  const listA = await (await handleListArticles(makeReq(`/api/v1/projects/${project.id}/articles`, { cookie: authA.cookie }), envNoLlm, project.id)).json();
  assert.equal(listA.drafts.length, 1);

  const listB = await handleListArticles(makeReq(`/api/v1/projects/${project.id}/articles`, { cookie: authB.cookie }), envNoLlm, project.id);
  assert.equal(listB.status, 404);

  const delA = await handleDeleteArticleDraft(makeReq(`/api/v1/projects/${project.id}/articles/${saved.draft.id}`, {
    method: 'DELETE', cookie: authA.cookie, csrf: authA.csrf,
  }), envNoLlm, project.id, saved.draft.id);
  assert.equal(delA.status, 200);

  // Mocked Gemini generation
  const envGem = makeEnv({ GEMINI_API_KEY: 'fake-key-for-unit-test-only' });
  const authG = await seedAndLogin(envGem, 'awik');
  const pG = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie: authG.cookie, csrf: authG.csrf, body: { name: 'Gem', domain: 'memet.web.id' },
  }), envGem)).json()).project;
  const genRes = await (await handleArticleGenerate(
    makeReq(`/api/v1/projects/${pG.id}/articles/generate`, {
      method: 'POST', cookie: authG.cookie, csrf: authG.csrf, body: { keyword: 'audit seo teknis' },
    }),
    envGem,
    pG.id,
    async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: '# Audit SEO Teknis\n\n## Mengapa Penting\nMembantu crawler memahami struktur situs.\n\n## Checklist\nPeriksa sitemap dan robots.txt.' }] } }],
    }), { status: 200 }),
  )).json();
  assert.equal(genRes.provider, 'gemini');
  assert.equal(genRes.status, 'DRAFT_NEEDS_HUMAN_REVIEW');
  assert.equal(genRes.quality.humanReviewRequired, true);
});

test('Phase 4.3: Dashboard Overview syncs live cached sitemap, URL inspection, and GSC traffic metrics honestly', async () => {
  const { handleDashboardOverview } = await import('../src/dashboard.js');
  const env = makeEnv({ GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csec', TOKEN_ENCRYPTION_KEY: randomToken(32) });
  const { cookie, csrf } = await seedAndLogin(env, 'awik');
  const p = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie, csrf, body: { name: 'Memet Digital', domain: 'memet.web.id' },
  }), env)).json()).project;
  await env.MEMET_SEO_KV.put(`project:${p.id}`, JSON.stringify({ ...p, gscProperty: 'sc-domain:memet.web.id', googleConnected: true }));
  await env.MEMET_SEO_KV.put('gsc_tokens:usr_awik', JSON.stringify({ placeholder: true }));
  await env.MEMET_SEO_KV.put(`sitemap_latest:${p.id}`, JSON.stringify({ totals: { urlCount: 63, filesAnalyzed: 2 } }));
  await env.MEMET_SEO_KV.put(`inspect_history:${p.id}`, JSON.stringify([
    { url: 'https://memet.web.id/', verdict: 'PASS' },
    { url: 'https://memet.web.id/old', verdict: 'NEUTRAL' },
  ]));
  await env.MEMET_SEO_KV.put(`cache:traffic:${p.id}`, JSON.stringify({
    property: 'sc-domain:memet.web.id',
    period: { current: { startDate: '2026-12-01', endDate: '2026-12-28' } },
    insights: {
      currentSummary: { clicks: 4, impressions: 110, ctr: 0.03636, position: 5.2 },
      strikingDistance: [{ query: 'jasa website' }],
      ctrOpportunities: [],
    },
  }));

  const ov = await (await handleDashboardOverview(makeReq('/api/v1/dashboard/overview', { cookie }), env)).json();
  assert.equal(ov.gscStatus, 'CONNECTED');
  assert.equal(ov.metrics.totalWebsites.value, 1);
  assert.equal(ov.metrics.totalUrlsDiscovered.value, 63);
  assert.equal(ov.metrics.totalUrlsDiscovered.source, 'LIVE');
  assert.equal(ov.metrics.indexedUrls.value, 1);
  assert.equal(ov.metrics.notIndexedUrls.value, 1);
  assert.equal(ov.metrics.organicClicks.value, 4);
  assert.equal(ov.metrics.organicImpressions.value, 110);
  assert.equal(ov.metrics.averageCtr.value, '3.64%');
  assert.equal(ov.metrics.averagePosition.value, '5.2');
  assert.equal(ov.metrics.keywordOpportunities.value, 1);
});

test('Phase 4.4: OpenAI-compatible CET AI gateway handles gpu_online=false honestly and generates drafts when online', async () => {
  const envCet = makeEnv({
    OPENAI_API_KEY: 'sk-test-unit-only',
    OPENAI_BASE_URL: 'https://ai.falahw.my.id/v1',
    OPENAI_MODEL: 'colab-dolphin-3-8b',
  });
  const { cookie, csrf } = await seedAndLogin(envCet, 'awik');
  const p = (await (await handleCreateProject(makeReq('/api/v1/projects', {
    method: 'POST', cookie, csrf, body: { name: 'Memet Digital', domain: 'memet.web.id' },
  }), envCet)).json()).project;

  // Offline Colab GPU returns 503 LLM_WORKER_OFFLINE
  const offRes = await handleArticleGenerate(
    makeReq(`/api/v1/projects/${p.id}/articles/generate`, {
      method: 'POST', cookie, csrf, body: { keyword: 'jasa website profesional' },
    }),
    envCet,
    p.id,
    async (url) => {
      assert.equal(String(url), 'https://ai.falahw.my.id/health');
      return new Response(JSON.stringify({ ok: true, gpu_online: false }), { status: 200 });
    },
  );
  assert.equal(offRes.status, 503);
  assert.equal((await offRes.json()).error.code, 'LLM_WORKER_OFFLINE');

  // Online Colab GPU returns generated draft with provider=cet-ai
  const onRes = await (await handleArticleGenerate(
    makeReq(`/api/v1/projects/${p.id}/articles/generate`, {
      method: 'POST', cookie, csrf, body: { keyword: 'jasa website profesional' },
    }),
    envCet,
    p.id,
    async (url) => {
      if (String(url) === 'https://ai.falahw.my.id/health') {
        return new Response(JSON.stringify({ ok: true, gpu_online: true }), { status: 200 });
      }
      assert.equal(String(url), 'https://ai.falahw.my.id/v1/chat/completions');
      return new Response(JSON.stringify({
        choices: [{ message: { content: '# Panduan Jasa Website Profesional\n\n## Kriteria\nCek portofolio.\n\n## Kesimpulan\nPilih sesuai kebutuhan.' } }],
      }), { status: 200 });
    },
  )).json();
  assert.equal(onRes.ok, true);
  assert.equal(onRes.provider, 'cet-ai');
  assert.equal(onRes.model, 'colab-dolphin-3-8b');
  assert.equal(onRes.status, 'DRAFT_NEEDS_HUMAN_REVIEW');
});

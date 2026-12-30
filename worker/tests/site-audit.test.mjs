import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword } from '../src/crypto.js';
import { handleLogin } from '../src/auth.js';
import { handleCreateProject } from '../src/projects.js';
import { handleSiteAuditGet, handleSiteAuditScan, scoreDiscoveredUrl } from '../src/site-audit.js';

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

test('Phase 7: Full-site auto-discovery merges sitemap, articles API, demos API, GSC history, and scores SEO accurately', async () => {
  const perfect = scoreDiscoveredUrl({
    url: 'https://memet.web.id/artikel/1/test',
    type: 'article',
    title: 'Cara Memilih Jasa Website Profesional untuk Bisnis',
    summary: 'Panduan lengkap memilih jasa pembuatan website profesional di Indonesia dengan rincian biaya, portofolio, domain, dan keamanan.',
    coverUrl: 'https://memet.web.id/img/1.jpg',
    coverAlt: 'Ilustrasi pemilik bisnis meninjau rancangan website modern',
    gscVerdict: 'PASS',
  });
  assert.equal(perfect.seoScore, 100);
  assert.equal(perfect.issues.length, 0);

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

  await env.MEMET_SEO_KV.put(`inspect_history:${prj.id}`, JSON.stringify([
    { url: 'https://memet.web.id/', verdict: 'PASS', coverageState: 'Dikirim dan diindeks', lastCrawlTime: now },
  ]));

  const mockFetch = async (url) => {
    const s = String(url);
    if (s.includes('/sitemap.xml')) {
      return new Response('<urlset><url><loc>https://memet.web.id/</loc></url><url><loc>https://memet.web.id/jasa-website-sekolah</loc></url></urlset>', { status: 200 });
    }
    if (s.includes('/api/public/articles')) {
      return new Response(JSON.stringify({
        ok: true,
        articles: [{
          id: '101',
          url: 'https://memet.web.id/artikel/101/panduan-seo',
          title: 'Panduan SEO Lengkap untuk Pemilik Website Bisnis',
          category: 'Tips Website',
          summary: 'Pelajari langkah praktis optimasi SEO agar halaman cepat ditemukan di Google Search Indonesia secara alami dan aman.',
          coverUrl: 'https://memet.web.id/img/101.jpg',
          coverAlt: 'Ilustrasi dashboard SEO modern di layar laptop',
          publishedAt: now,
        }],
      }), { status: 200 });
    }
    if (s.includes('/api/public/demos')) {
      return new Response(JSON.stringify({
        ok: true,
        demos: [{ slug: 'artha-nusantara', title: 'Artha Nusantara Group', category: 'Perusahaan' }],
      }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };

  const scanRes = await handleSiteAuditScan(
    makeReq(`/api/v1/projects/${prj.id}/site-audit/scan`, { method: 'POST', cookie, csrf, body: {} }),
    env,
    prj.id,
    mockFetch,
  );
  assert.equal(scanRes.status, 200);
  const { audit } = await scanRes.json();
  assert.equal(audit.counts.total, 4);
  assert.equal(audit.counts.article, 1);
  assert.equal(audit.counts.service, 1);
  assert.equal(audit.counts.demo, 1);
  assert.equal(audit.counts.indexedPass, 1);

  const getRes = await handleSiteAuditGet(makeReq(`/api/v1/projects/${prj.id}/site-audit`, { cookie }), env, prj.id);
  assert.equal(getRes.status, 200);
  assert.equal((await getRes.json()).audit.counts.total, 4);
});

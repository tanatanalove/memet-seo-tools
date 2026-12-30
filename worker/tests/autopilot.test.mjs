import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword } from '../src/crypto.js';
import { handleLogin } from '../src/auth.js';
import { handleCreateProject } from '../src/projects.js';
import {
  autoFixSeoDraft,
  buildEditorialImagePrompt,
  computeArticleUniqueness,
  diagnoseArticleDefects,
  fitMetaDescription,
  fitTitle,
  handleAutopilotDiscover,
  handleAutopilotImageProxy,
  handleAutopilotMergeSection,
  handleAutopilotPollJob,
  handleAutopilotStartExpand,
  handleAutopilotStartImage,
  handleAutopilotStartRepair,
  handleAutopilotStartText,
  mergeSectionIntoArticle,
  optimizeCoverAlt,
  parseStructuredArticle,
  pickNextExpansionSlot,
  repairTextDeterministically,
} from '../src/autopilot.js';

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

function makeEnv(overrides = {}) {
  return {
    MEMET_SEO_KV: createMemoryKV(),
    APP_ENV: 'production',
    ADMIN_USERNAME: 'awik',
    ALLOWED_ORIGINS: 'https://seo.memet.web.id',
    OPENAI_API_KEY: 'sk-test-only',
    OPENAI_BASE_URL: 'https://ai.falahw.my.id/v1',
    OPENAI_MODEL: 'colab-qwen2.5-coder-14b',
    ...overrides,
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

test('Phase 5 Autopilot: title/meta auto-fit, structured parsing, auto-fix SEO score boost, Google Suggest discovery, async jobs, and image proxy SSRF block', async () => {
  const t = fitTitle('Cara memilih jasa pembuatan website profesional terbaik untuk bisnis modern dan perusahaan di seluruh Indonesia', 'jasa website');
  assert.ok(t.length >= 45 && t.length <= 65, `Title len=${t.length}`);

  const m = fitMetaDescription('pendek sekali', 'jasa website');
  assert.ok(m.length >= 120 && m.length <= 160, `Meta len=${m.length}`);

  const parsed = parseStructuredArticle(`
===TITLE===
Panduan Memilih Jasa Website Profesional untuk Bisnis
===SLUG===
panduan-jasa-website-profesional
===META===
Pelajari panduan praktis memilih jasa website profesional untuk bisnis Anda: kriteria portofolio, transparansi biaya, SEO teknis, dan checklist lengkap.
===COVER_ALT===
Diskusi tim web design profesional di kantor modern
===IMAGE_PROMPT===
Indonesian web design studio meeting room laptop
===CONTENT===
# Panduan Memilih Jasa Website Profesional

## Kriteria Utama
Evaluasi portofolio dan kecepatan mobile.

## Kesimpulan
Gunakan checklist sebelum tanda tangan.
  `, 'jasa website');
  assert.equal(parsed.slug, 'panduan-jasa-website-profesional');

  const fixed = autoFixSeoDraft({
    keyword: 'jasa website sekolah',
    title: 'Web Sekolah',
    metaDescription: 'Info web sekolah.',
    slug: 'Web Sekolah!',
    content: 'Isi artikel singkat tanpa heading atau link.',
    coverAlt: '',
  }, 'memet.web.id');
  assert.ok(fixed.title.length >= 45 && fixed.title.length <= 65);
  assert.ok(fixed.metaDescription.length >= 120 && fixed.metaDescription.length <= 160);
  assert.match(fixed.content, /jasa-website-sekolah/);
  assert.equal(fixed.quality.h1Count, 1);
  assert.ok(fixed.quality.h2Count >= 2);
  assert.ok(fixed.quality.linkCount >= 1);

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

  // Discover via mocked Google Suggest ID
  const disc = await (await handleAutopilotDiscover(
    makeReq(`/api/v1/projects/${prj.id}/autopilot/discover`, { method: 'POST', cookie, csrf, body: { seed: 'jasa website' } }),
    env,
    prj.id,
    async () => new Response(JSON.stringify(['jasa website', ['biaya jasa pembuatan website perusahaan', 'jasa website sekolah ppdb']]), { status: 200 }),
  )).json();
  assert.equal(disc.keywords.length, 2);
  assert.ok(disc.recommended.opportunityScore >= 70);

  // Async start text + image + poll
  const tStart = await (await handleAutopilotStartText(
    makeReq(`/api/v1/projects/${prj.id}/autopilot/start-text`, { method: 'POST', cookie, csrf, body: { keyword: 'jasa website sekolah ppdb', textModel: 'colab-qwen2.5-coder-14b' } }),
    env,
    prj.id,
    async () => new Response(JSON.stringify({ ok: true, job_id: 'job_txt_1', stage: 'Queued' }), { status: 200 }),
  )).json();
  assert.equal(tStart.jobId, 'job_txt_1');

  const iStart = await (await handleAutopilotStartImage(
    makeReq(`/api/v1/projects/${prj.id}/autopilot/start-image`, { method: 'POST', cookie, csrf, body: { imagePrompt: 'Modern school office', keyword: 'jasa website sekolah', imageModel: 'colab-flux-sdxl' } }),
    env,
    prj.id,
    async () => new Response(JSON.stringify({ ok: true, job_id: 'job_img_1', stage: 'Queued' }), { status: 200 }),
  )).json();
  assert.equal(iStart.jobId, 'job_img_1');

  const iPoll = await (await handleAutopilotPollJob(
    makeReq(`/api/v1/projects/${prj.id}/autopilot/poll/job_img_1?kind=image`, { cookie }),
    env,
    prj.id,
    'job_img_1',
    async () => new Response(JSON.stringify({ status: 'completed', progress: 100, result_url: '/api/media/abc123.jpg' }), { status: 200 }),
  )).json();
  assert.match(iPoll.imageProxyUrl, /image-proxy\?path=%2Fapi%2Fmedia%2Fabc123\.jpg/);

  // Image prompt builder must NOT duplicate style suffix when called twice
  const p1 = buildEditorialImagePrompt('Indonesian developer at desk with laptop and whiteboard', 'jasa website');
  const p2 = buildEditorialImagePrompt(p1, 'jasa website');
  assert.equal((p2.match(/16:9 widescreen modern editorial photography/gi) || []).length, 1);

  // Phase 5.1 — Self-repair defect detector & deterministic sanitizer (AI slop + absurd prices)
  const badDraft = 'Di era digital saat ini, biaya pembuatan website perusahaan adalah Rp 200.000.000 - Rp 1.000.000.000 tanpa kecuali';
  const diag = diagnoseArticleDefects(
    { keyword: 'biaya jasa pembuatan website perusahaan', title: 'Biaya Web', metaDescription: 'Info.', content: badDraft },
    'memet.web.id',
  );
  assert.equal(diag.needsAiRepair, true);
  assert.ok(diag.defects.some((d) => d.id === 'word_count'));
  assert.ok(diag.defects.some((d) => d.id === 'ai_slop'));
  assert.ok(diag.defects.some((d) => d.id === 'absurd_price'));

  const det = repairTextDeterministically(badDraft, 'biaya jasa pembuatan website perusahaan', 'memet.web.id');
  assert.doesNotMatch(det.content, /Di era digital/i);
  assert.doesNotMatch(det.content, /200\.000\.000/);
  assert.match(det.content, /Rp 750\.000/);

  const repairRes = await (await handleAutopilotStartRepair(
    makeReq(`/api/v1/projects/${prj.id}/autopilot/repair-text`, {
      method: 'POST',
      cookie,
      csrf,
      body: { keyword: 'biaya jasa pembuatan website perusahaan', title: 'Biaya Web', metaDescription: 'Info.', content: badDraft },
    }),
    env,
    prj.id,
    async () => new Response(JSON.stringify({ ok: true, job_id: 'job_rep_1' }), { status: 200 }),
  )).json();
  assert.equal(repairRes.ok, true);
  assert.equal(repairRes.jobId, 'job_rep_1');
  assert.ok(repairRes.issuesTargeted.length >= 3);

  // Phase 5.2 — Multi-pass section expansion, merge, image alt optimizer, uniqueness check
  const nextSlot = pickNextExpansionSlot('# Judul\n\n## Pendahuluan\nIsi singkat.', 'biaya jasa pembuatan website perusahaan', []);
  assert.equal(nextSlot.id, 'pricing_reality');
  const merged = mergeSectionIntoArticle(
    '# Judul\n\nIsi awal.\n\n> **Butuh bantuan implementasi?** [Link](https://memet.web.id/)',
    '# Estimasi Biaya Realistis\nRincian biaya Rp 750.000 - Rp 5.000.000.',
    'Estimasi Biaya Realistis',
  );
  assert.match(merged, /## Estimasi Biaya Realistis/);
  assert.ok(merged.indexOf('## Estimasi Biaya Realistis') < merged.indexOf('Butuh bantuan implementasi'));

  assert.ok(optimizeCoverAlt('gambar 1', 'Biaya Website Perusahaan', 'biaya website').split(/\s+/).length >= 5);
  const uniq = computeArticleUniqueness('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi', [{ id: 'd1', title: 'Old', content: 'satu dua tiga empat lima enam tujuh delapan sembilan sepuluh sebelas dua belas' }]);
  assert.equal(uniq.uniquenessPct, 100);

  const expStart = await (await handleAutopilotStartExpand(
    makeReq(`/api/v1/projects/${prj.id}/autopilot/expand-section`, {
      method: 'POST', cookie, csrf, body: { keyword: 'biaya jasa pembuatan website perusahaan', title: 'Biaya Web', content: '# Judul\n\nIsi singkat.' },
    }),
    env,
    prj.id,
    async () => new Response(JSON.stringify({ ok: true, job_id: 'job_exp_1' }), { status: 200 }),
  )).json();
  assert.equal(expStart.jobId, 'job_exp_1');
  assert.equal(expStart.slotId, 'pricing_reality');

  const expPoll = await (await handleAutopilotPollJob(
    makeReq(`/api/v1/projects/${prj.id}/autopilot/poll/job_exp_1?kind=expand`, { cookie }),
    env,
    prj.id,
    'job_exp_1',
    async () => new Response(JSON.stringify({ status: 'completed', progress: 100, reply: '## Estimasi Biaya Realistis\n\nPaket UMKM Rp 250.000.' }), { status: 200 }),
  )).json();
  assert.match(expPoll.sectionMarkdown, /Estimasi Biaya Realistis/);

  const mergeRes = await (await handleAutopilotMergeSection(
    makeReq(`/api/v1/projects/${prj.id}/autopilot/merge-section`, {
      method: 'POST', cookie, csrf, body: {
        keyword: 'biaya jasa pembuatan website perusahaan',
        title: 'Biaya Jasa Pembuatan Website Perusahaan: Panduan Lengkap',
        metaDescription: 'Panduan lengkap estimasi biaya jasa pembuatan website perusahaan di Indonesia mulai dari UMKM hingga company profile modern.',
        slug: 'biaya-jasa-pembuatan-website-perusahaan',
        content: '# Biaya Web\n\nIsi awal.',
        sectionMarkdown: expPoll.sectionMarkdown,
        slotHeading: expStart.slotHeading,
      },
    }),
    env,
    prj.id,
  )).json();
  assert.equal(mergeRes.ok, true);
  assert.ok(mergeRes.afterWords > mergeRes.beforeWords);
  assert.equal(mergeRes.uniqueness.uniquenessPct, 100);

  // Image proxy rejects SSRF path traversal / external URLs
  const badProxy = await handleAutopilotImageProxy(
    makeReq(`/api/v1/projects/${prj.id}/autopilot/image-proxy?path=https://evil.example.com/x.jpg`, { cookie }),
    env,
    prj.id,
  );
  assert.equal(badProxy.status, 400);
});

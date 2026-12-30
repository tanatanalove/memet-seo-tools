import {
  ARTICLE_DAILY_BUDGET_CAP,
  ARTICLE_MAX_DRAFTS_PER_PROJECT,
  ARTICLE_RATE_LIMIT_PER_HOUR,
} from './config.js';
import { randomToken } from './crypto.js';
import { errorResponse, jsonResponse, logEvent, readJsonBody, sanitizeText } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';
import { classifySearchIntent } from './keywords.js';

const PROJECT_KEY = (id) => `project:${id}`;
const SITEMAP_LATEST_KEY = (projectId) => `sitemap_latest:${projectId}`;
const ARTICLES_KEY = (projectId) => `articles:${projectId}`;
const ARTICLE_RL_KEY = (userId) => `ratelimit:article:${userId}`;
const ARTICLE_BUDGET_KEY = (userId, day) => `quota:article_daily:${userId}:${day}`;

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

export function getLlmProviderStatus(env) {
  if (env?.GEMINI_API_KEY) return { configured: true, provider: 'gemini', model: env.GEMINI_MODEL || 'gemini-2.5-flash' };
  if (env?.OPENAI_API_KEY) {
    const baseUrl = String(env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const provider = baseUrl.includes('ai.falahw.my.id') ? 'cet-ai' : 'openai';
    const defaultModel = provider === 'cet-ai' ? 'colab-dolphin-3-8b' : 'gpt-4o-mini';
    return { configured: true, provider, model: env.OPENAI_MODEL || defaultModel, baseUrl };
  }
  return { configured: false, provider: 'none', model: null };
}

function extractInternalLinkSuggestions(sitemapReport, keyword) {
  if (!sitemapReport?.files) return [];
  const tokens = String(keyword || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const candidates = [];
  for (const f of sitemapReport.files) {
    if (f.type !== 'urlset') continue;
    for (const s of f.duplicateSamples || []) candidates.push(s);
    for (const img of f.images?.samples || []) void img;
  }

  // Note: sitemap report stores totals + duplicateSamples + optional topUrls if present
  const pool = new Set(candidates);
  if (Array.isArray(sitemapReport.urlSamples)) {
    for (const u of sitemapReport.urlSamples) pool.add(u);
  }
  const scored = [...pool].map((url) => {
    const low = url.toLowerCase();
    const score = tokens.reduce((acc, t) => acc + (low.includes(t) ? 1 : 0), 0);
    return { url, relevanceScore: score, anchorSuggestion: keyword };
  });
  return scored.sort((a, b) => b.relevanceScore - a.relevanceScore).slice(0, 8);
}

export function buildContentBrief(keyword, domain, sitemapReport = null) {
  const kw = sanitizeText(keyword, 100);
  const intent = classifySearchIntent(kw);
  const year = new Date().getUTCFullYear();

  const angleMap = {
    commercial: `Panduan perbandingan objektif, kriteria pemilihan, dan transparansi biaya untuk "${kw}".`,
    transactional: `Langkah praktis dan checklist sebelum mengambil keputusan terkait "${kw}".`,
    local: `Panduan lokal relevan dengan konteks layanan, proses kerja, dan FAQ sekitar "${kw}".`,
    navigational: `Panduan penggunaan dan akses cepat fitur terkait "${kw}".`,
    informational: `Panduan komprehensif, berbasis praktik terbaik, mudah dipahami untuk "${kw}".`,
  };

  return {
    keyword: kw,
    intent,
    intentSource: 'HEURISTIC_CLASSIFIER',
    serpResearchStatus: 'PROVIDER_NOT_CONFIGURED',
    recommendedAngle: angleMap[intent] || angleMap.informational,
    seoMetadata: {
      titleTemplate: `${kw.charAt(0).toUpperCase() + kw.slice(1)} — Panduan Lengkap ${year}`,
      metaDescriptionTemplate: `Pelajari panduan praktis mengenai ${kw}: definisi, kriteria penting, kesalahan umum, dan checklist implementasi untuk hasil yang terukur.`,
      suggestedSlug: kw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72),
    },
    outline: [
      { level: 'H1', heading: `Panduan Lengkap: ${kw}` },
      { level: 'H2', heading: `Apa Itu ${kw} dan Mengapa Penting?` },
      { level: 'H2', heading: 'Kriteria Utama & Poin Evaluasi' },
      { level: 'H3', heading: 'Checklist Kebutuhan Sebelum Memulai' },
      { level: 'H2', heading: 'Kesalahan Umum yang Perlu Dihindari' },
      { level: 'H2', heading: 'Pertanyaan yang Sering Diajukan (FAQ)' },
      { level: 'H2', heading: 'Kesimpulan & Langkah Selanjutnya' },
    ],
    internalLinkSuggestions: extractInternalLinkSuggestions(sitemapReport, kw),
    internalLinkNote: sitemapReport
      ? `Domain referensi: ${domain}. Tinjau kesesuaian konteks sebelum menautkan.`
      : `Jalankan Sitemap Analyzer pada ${domain} terlebih dahulu untuk saran tautan internal dari URL nyata.`,
    reviewPolicy: 'HUMAN_REVIEW_REQUIRED',
  };
}

/**
 * Deterministic editorial & SEO quality checks (never auto-publishes).
 */
export function evaluateArticleQuality({ title = '', metaDescription = '', content = '', keyword = '' }) {
  const cleanContent = String(content || '').trim();
  const words = cleanContent ? cleanContent.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const kw = String(keyword || '').trim().toLowerCase();

  let keywordOccurrences = 0;
  if (kw && cleanContent) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = cleanContent.toLowerCase().match(new RegExp(escaped, 'g'));
    keywordOccurrences = matches ? matches.length : 0;
  }
  const kwWords = kw ? kw.split(/\s+/).length : 1;
  const keywordDensityPct = wordCount > 0 ? Number((((keywordOccurrences * kwWords) / wordCount) * 100).toFixed(2)) : 0;

  const h1Count = (cleanContent.match(/^#\s+/gm) || []).length + (cleanContent.match(/<h1\b/gi) || []).length;
  const h2Count = (cleanContent.match(/^##\s+/gm) || []).length + (cleanContent.match(/<h2\b/gi) || []).length;
  const linkCount = (cleanContent.match(/\[[^\]]+\]\([^)]+\)/g) || []).length + (cleanContent.match(/<a\s+[^>]*href=/gi) || []).length;

  const checks = [
    { id: 'title_len', label: 'Panjang SEO Title (45–65 karakter)', pass: title.length >= 45 && title.length <= 65, value: `${title.length} karakter` },
    { id: 'meta_len', label: 'Panjang Meta Description (120–160 karakter)', pass: metaDescription.length >= 120 && metaDescription.length <= 160, value: `${metaDescription.length} karakter` },
    { id: 'word_count', label: 'Kedalaman Artikel (>= 600 kata)', pass: wordCount >= 600, value: `${wordCount} kata` },
    { id: 'h1_single', label: 'Heading H1 Tunggal / Terstruktur', pass: h1Count <= 1, value: `${h1Count} H1` },
    { id: 'h2_structure', label: 'Subheading H2 (>= 2)', pass: h2Count >= 2, value: `${h2Count} H2` },
    { id: 'no_stuffing', label: 'Bebas Keyword Stuffing (<= 3%)', pass: keywordDensityPct <= 3, value: `${keywordDensityPct}%` },
    { id: 'internal_links', label: 'Tautan Internal / Referensi (>= 1)', pass: linkCount >= 1, value: `${linkCount} tautan` },
  ];

  const passedCount = checks.filter((c) => c.pass).length;
  return {
    wordCount,
    keywordOccurrences,
    keywordDensityPct,
    h1Count,
    h2Count,
    linkCount,
    passedCount,
    totalChecks: checks.length,
    score: Math.round((passedCount / checks.length) * 100),
    checks,
    humanReviewRequired: true,
  };
}

async function getDailyBudget(env, userId) {
  const day = utcDay();
  const used = Number(await env.MEMET_SEO_KV.get(ARTICLE_BUDGET_KEY(userId, day))) || 0;
  return { day, used, cap: ARTICLE_DAILY_BUDGET_CAP, remaining: Math.max(0, ARTICLE_DAILY_BUDGET_CAP - used) };
}

async function callConfiguredLlm(env, prompt, fetchImpl = fetch) {
  const status = getLlmProviderStatus(env);
  if (!status.configured) return { ok: false, code: 'LLM_NOT_CONFIGURED' };

  if (status.provider === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(status.model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
    const resp = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.5, maxOutputTokens: 2048 },
      }),
    });
    if (!resp.ok) return { ok: false, code: 'LLM_API_ERROR', status: resp.status };
    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    if (!text) return { ok: false, code: 'LLM_EMPTY_RESPONSE' };
    return { ok: true, provider: 'gemini', model: status.model, text };
  }

  // OpenAI-compatible provider (supports custom OPENAI_BASE_URL such as CET AI Unified Hub)
  const baseUrl = status.baseUrl || 'https://api.openai.com/v1';

  // Preflight GPU status check for CET AI Colab worker
  if (status.provider === 'cet-ai') {
    try {
      const origin = new URL(baseUrl).origin;
      const healthResp = await fetchImpl(`${origin}/health`);
      if (healthResp.ok) {
        const healthJson = await healthResp.json();
        if (healthJson && healthJson.gpu_online === false) {
          return {
            ok: false,
            code: 'LLM_WORKER_OFFLINE',
            message: 'Worker GPU Colab di ai.falahw.my.id sedang offline (gpu_online: false). Nyalakan Cell 16 di Google Colab lalu coba lagi.',
          };
        }
      }
    } catch {
      // Proceed to chat/completions if health probe itself is unavailable
    }
  }

  const resp = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: status.model,
      messages: [
        { role: 'system', content: 'Anda adalah editor SEO berbahasa Indonesia. Tulis artikel original, informatif, terstruktur dalam Markdown (H1, H2, H3), tanpa keyword stuffing, tanpa klaim jaminan ranking #1 Google.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.5,
      max_tokens: 2800,
    }),
  });
  if (!resp.ok) return { ok: false, code: 'LLM_API_ERROR', status: resp.status };
  const data = await resp.json();
  const text = data?.choices?.[0]?.message?.content || '';
  if (!text) return { ok: false, code: 'LLM_EMPTY_RESPONSE' };
  return { ok: true, provider: status.provider, model: status.model, text };
}

export async function handleArticleStatus(request, env, projectId) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const [drafts, budget] = await Promise.all([
    env.MEMET_SEO_KV.get(ARTICLES_KEY(project.id), 'json'),
    getDailyBudget(env, auth.user.id),
  ]);
  const llm = getLlmProviderStatus(env);

  return jsonResponse({
    ok: true,
    projectId: project.id,
    llm,
    draftCount: Array.isArray(drafts) ? drafts.length : 0,
    maxDrafts: ARTICLE_MAX_DRAFTS_PER_PROJECT,
    dailyBudget: budget,
    humanReviewPolicy: 'Seluruh draft wajib ditinjau editor manusia sebelum dipublikasikan.',
  });
}

export async function handleListArticles(request, env, projectId) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const drafts = (await env.MEMET_SEO_KV.get(ARTICLES_KEY(project.id), 'json')) || [];
  return jsonResponse({ ok: true, projectId: project.id, drafts });
}

export async function handleArticleBrief(request, env, projectId) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const keyword = sanitizeText(body.data.keyword, 100);
  if (keyword.length < 2) {
    return errorResponse('INVALID_INPUT', 'Target keyword minimal 2 karakter.', 400);
  }

  const sitemapReport = await env.MEMET_SEO_KV.get(SITEMAP_LATEST_KEY(project.id), 'json');
  const brief = buildContentBrief(keyword, project.domain, sitemapReport);
  return jsonResponse({ ok: true, projectId: project.id, brief });
}

export async function handleArticleGenerate(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const llmStatus = getLlmProviderStatus(env);
  if (!llmStatus.configured) {
    return errorResponse(
      'LLM_NOT_CONFIGURED',
      'API key LLM backend (GEMINI_API_KEY atau OPENAI_API_KEY) belum dikonfigurasi pada Worker memet-seo-api. Gunakan Content Brief & Editor Draft manual sampai provider diaktifkan.',
      503,
    );
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const keyword = sanitizeText(body.data.keyword, 100);
  if (keyword.length < 2) return errorResponse('INVALID_INPUT', 'Target keyword minimal 2 karakter.', 400);

  const rlKey = ARTICLE_RL_KEY(auth.user.id);
  const rlCount = Number(await env.MEMET_SEO_KV.get(rlKey)) || 0;
  if (rlCount >= ARTICLE_RATE_LIMIT_PER_HOUR) {
    return errorResponse('RATE_LIMITED', `Batas pembuatan artikel tercapai (${ARTICLE_RATE_LIMIT_PER_HOUR}/jam).`, 429, {}, { 'Retry-After': '3600' });
  }
  const budget = await getDailyBudget(env, auth.user.id);
  if (budget.used >= ARTICLE_DAILY_BUDGET_CAP) {
    return errorResponse('BUDGET_CAP_EXCEEDED', `Batas harian LLM (${ARTICLE_DAILY_BUDGET_CAP}/hari) tercapai.`, 429);
  }

  const brief = buildContentBrief(keyword, project.domain, await env.MEMET_SEO_KV.get(SITEMAP_LATEST_KEY(project.id), 'json'));
  const outlineText = brief.outline.map((o) => `${o.level}: ${o.heading}`).join('\n');
  const prompt = [
    `Tulis artikel SEO original berbahasa Indonesia untuk domain ${project.domain}.`,
    `Target keyword: "${keyword}" (intent: ${brief.intent}).`,
    `Ikuti struktur outline Markdown berikut:\n${outlineText}`,
    'Fokus pada manfaat pembaca, kejelasan fakta, heading semantik, dan bebas keyword stuffing.',
    'Jangan mengklaim jaminan ranking #1 Google.',
  ].join('\n\n');

  const llmRes = await callConfiguredLlm(env, prompt, fetchImpl);
  if (!llmRes.ok) {
    if (llmRes.code === 'LLM_WORKER_OFFLINE') {
      return errorResponse('LLM_WORKER_OFFLINE', llmRes.message, 503);
    }
    return errorResponse('LLM_API_ERROR', 'Gagal menghasilkan draft artikel dari provider LLM.', 502);
  }

  // Only charge rate-limit / daily budget when generation actually succeeds
  await env.MEMET_SEO_KV.put(rlKey, String(rlCount + 1), { expirationTtl: 3600 });
  await env.MEMET_SEO_KV.put(ARTICLE_BUDGET_KEY(auth.user.id, budget.day), String(budget.used + 1), { expirationTtl: 60 * 60 * 48 });

  const quality = evaluateArticleQuality({
    title: brief.seoMetadata.titleTemplate,
    metaDescription: brief.seoMetadata.metaDescriptionTemplate,
    content: llmRes.text,
    keyword,
  });

  logEvent('articles.generated', { userId: auth.user.id, projectId: project.id, provider: llmRes.provider });
  return jsonResponse({
    ok: true,
    provider: llmRes.provider,
    model: llmRes.model,
    status: 'DRAFT_NEEDS_HUMAN_REVIEW',
    title: brief.seoMetadata.titleTemplate,
    metaDescription: brief.seoMetadata.metaDescriptionTemplate,
    slug: brief.seoMetadata.suggestedSlug,
    keyword,
    intent: brief.intent,
    content: llmRes.text,
    quality,
  });
}

export async function handleSaveArticleDraft(request, env, projectId) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const body = await readJsonBody(request, 65_536);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const keyword = sanitizeText(body.data.keyword, 100);
  const title = sanitizeText(body.data.title, 120);
  const metaDescription = sanitizeText(body.data.metaDescription, 220);
  const content = typeof body.data.content === 'string' ? body.data.content.slice(0, 50_000) : '';
  const slug = sanitizeText(body.data.slug || keyword.toLowerCase().replace(/[^a-z0-9]+/g, '-'), 90);

  if (keyword.length < 2 || title.length < 5) {
    return errorResponse('INVALID_INPUT', 'Keyword dan judul artikel wajib diisi.', 400);
  }

  const drafts = (await env.MEMET_SEO_KV.get(ARTICLES_KEY(project.id), 'json')) || [];
  const draftId = body.data.id ? String(body.data.id) : `art_${randomToken(8)}`;
  const quality = evaluateArticleQuality({ title, metaDescription, content, keyword });
  const now = new Date().toISOString();

  const existingIdx = drafts.findIndex((d) => d.id === draftId);
  if (existingIdx === -1 && drafts.length >= ARTICLE_MAX_DRAFTS_PER_PROJECT) {
    return errorResponse('LIMIT_REACHED', `Maksimum ${ARTICLE_MAX_DRAFTS_PER_PROJECT} draft per proyek.`, 400);
  }

  const nextStatus = quality.score >= 100 ? 'AUTO_SEO_READY' : 'DRAFT_NEEDS_HUMAN_REVIEW';
  const draft = {
    id: draftId,
    projectId: project.id,
    ownerId: auth.user.id,
    keyword,
    intent: classifySearchIntent(keyword),
    title,
    metaDescription,
    slug,
    content,
    status: nextStatus,
    quality,
    createdAt: existingIdx >= 0 ? drafts[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) drafts[existingIdx] = draft;
  else drafts.unshift(draft);

  await env.MEMET_SEO_KV.put(ARTICLES_KEY(project.id), JSON.stringify(drafts));
  await appendActivity(
    env,
    auth.user.id,
    'articles.draft_saved',
    nextStatus === 'AUTO_SEO_READY'
      ? `Menyimpan artikel SEO 100/100 "${title}" (AUTO_SEO_READY).`
      : `Menyimpan draft artikel "${title}" (${quality.score}/100).`,
    'articles',
  );
  return jsonResponse({ ok: true, draft }, existingIdx >= 0 ? 200 : 201);
}

export async function handleDeleteArticleDraft(request, env, projectId, draftId) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const drafts = (await env.MEMET_SEO_KV.get(ARTICLES_KEY(project.id), 'json')) || [];
  const next = drafts.filter((d) => d.id !== draftId);
  if (next.length === drafts.length) {
    return errorResponse('NOT_FOUND', 'Draft artikel tidak ditemukan.', 404);
  }
  await env.MEMET_SEO_KV.put(ARTICLES_KEY(project.id), JSON.stringify(next));
  return jsonResponse({ ok: true, deletedId: draftId });
}

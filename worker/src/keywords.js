import {
  GSC_API_BASE,
  GSC_CACHE_TTL_ANALYTICS,
  KEYWORD_CACHE_TTL,
  KEYWORD_DAILY_BUDGET_CAP,
  KEYWORD_MAX_CLUSTER_INPUT,
  KEYWORD_RATE_LIMIT_PER_HOUR,
} from './config.js';
import { sha256Hex } from './crypto.js';
import { errorResponse, jsonResponse, logEvent, readJsonBody, sanitizeText } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';
import { getValidGscSession } from './google.js';
import { fetchDataForSeoKeywordSuggestions, isDataForSeoConfigured } from './providers/keywords.js';

const PROJECT_KEY = (id) => `project:${id}`;
const KW_RL_KEY = (userId) => `ratelimit:kw:${userId}`;
const KW_BUDGET_KEY = (userId, day) => `quota:kw_daily:${userId}:${day}`;

const STOPWORDS = new Set([
  'dan', 'yang', 'di', 'ke', 'dari', 'untuk', 'dengan', 'adalah', 'ini', 'itu', 'pada', 'atau', 'juga', 'bisa', 'anda', 'kita', 'lebih', 'agar',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'how', 'what', 'best', 'top',
]);

/**
 * Deterministic heuristic search intent classifier (ID + EN).
 */
export function classifySearchIntent(keyword) {
  const kw = String(keyword || '').toLowerCase();
  if (/\b(beli|pesan|order|daftar|booking|download|unduh|sewa|buy|hire|signup)\b/.test(kw)) {
    return 'transactional';
  }
  if (/\b(jakarta|bandung|surabaya|bali|lombok|mataram|yogyakarta|medan|terdekat|near me|kota)\b/.test(kw)) {
    return 'local';
  }
  if (/\b(login|masuk|dashboard|official|resmi)\b/.test(kw)) {
    return 'navigational';
  }
  if (/^(cara|apa|mengapa|kenapa|panduan|tutorial|tips|pengertian|contoh|how|what|why|guide)\b/.test(kw)) {
    return 'informational';
  }
  if (/\b(jasa|harga|biaya|paket|review|terbaik|perbandingan|vs|rekomendasi|agency|vendor|price|cost|service|best)\b/.test(kw)) {
    return 'commercial';
  }
  return 'informational';
}

function tokenizeTopic(keyword) {
  return String(keyword || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

/**
 * Deterministic semantic keyword clustering by dominant shared topic tokens.
 */
export function clusterKeywords(items) {
  const normalized = [];
  const tokenFreq = new Map();

  for (const item of items) {
    const kw = typeof item === 'string' ? item.trim() : String(item.keyword || '').trim();
    if (!kw) continue;
    const obj = typeof item === 'string'
      ? { keyword: kw, searchVolume: null, cpc: null, keywordDifficulty: null, source: 'USER_INPUT' }
      : item;
    const tokens = [...new Set(tokenizeTopic(kw))];
    for (const t of tokens) tokenFreq.set(t, (tokenFreq.get(t) || 0) + 1);
    normalized.push({ obj, kw, tokens });
  }

  const clusters = new Map();

  for (const { obj, kw, tokens } of normalized) {
    // Group by the highest-frequency shared topic token in the batch (preferring meaningful nouns like "website")
    let sharedToken = null;
    let bestFreq = 1;
    for (const t of tokens) {
      const f = tokenFreq.get(t) || 0;
      if (f > bestFreq || (f === bestFreq && sharedToken && t.length > sharedToken.length)) {
        bestFreq = f;
        sharedToken = t;
      }
    }
    const topicKey = sharedToken || tokens.slice(0, 2).join(' ') || kw.toLowerCase();
    const label = sharedToken || tokens.slice(0, 2).join(' ') || kw;

    if (!clusters.has(topicKey)) {
      clusters.set(topicKey, {
        clusterId: topicKey.replace(/\s+/g, '-'),
        label,
        intent: obj.intent || obj.providerIntent || classifySearchIntent(kw),
        keywords: [],
        totalVolume: 0,
        hasVolumeData: false,
      });
    }
    const bucket = clusters.get(topicKey);
    const intent = obj.intent || obj.providerIntent || classifySearchIntent(kw);
    bucket.keywords.push({ ...obj, intent, wordCount: kw.split(/\s+/).length });
    if (typeof obj.searchVolume === 'number') {
      bucket.totalVolume += obj.searchVolume;
      bucket.hasVolumeData = true;
    }
  }

  return [...clusters.values()]
    .map((c) => ({
      ...c,
      count: c.keywords.length,
      totalVolume: c.hasVolumeData ? c.totalVolume : null,
      primaryKeyword: c.keywords[0]?.keyword || c.label,
    }))
    .sort((a, b) => b.count - a.count);
}

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

async function getDailyBudget(env, userId) {
  const day = utcDay();
  const used = Number(await env.MEMET_SEO_KV.get(KW_BUDGET_KEY(userId, day))) || 0;
  return { day, used, cap: KEYWORD_DAILY_BUDGET_CAP, remaining: Math.max(0, KEYWORD_DAILY_BUDGET_CAP - used) };
}

export async function handleKeywordStatus(request, env, projectId) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const [gsc, budget] = await Promise.all([
    getValidGscSession(env, auth.user.id),
    getDailyBudget(env, auth.user.id),
  ]);

  return jsonResponse({
    ok: true,
    projectId: project.id,
    dataForSeoConfigured: isDataForSeoConfigured(env),
    providerStatus: isDataForSeoConfigured(env) ? 'CONFIGURED' : 'PROVIDER_NOT_CONFIGURED',
    gscMiningReady: gsc.ok && Boolean(project.gscProperty),
    gscStatus: !gsc.ok ? gsc.status : project.gscProperty ? 'CONNECTED' : 'PROPERTY_NOT_SELECTED',
    dailyBudget: budget,
    note: 'Volume, CPC, dan Keyword Difficulty hanya ditampilkan dari provider resmi (DataForSEO). Tanpa provider, seluruh metrik pasar bernilai null.',
  });
}

export async function handleKeywordResearch(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const seedKeyword = sanitizeText(body.data.seedKeyword, 100);
  if (seedKeyword.length < 2) {
    return errorResponse('INVALID_INPUT', 'Seed keyword minimal 2 karakter.', 400);
  }
  const locationCode = Number(body.data.locationCode) || 2360;
  const languageCode = /^[a-z]{2}$/i.test(body.data.languageCode || '') ? String(body.data.languageCode).toLowerCase() : 'id';

  if (!isDataForSeoConfigured(env)) {
    return jsonResponse({
      ok: true,
      projectId: project.id,
      seedKeyword,
      provider: 'none',
      status: 'PROVIDER_NOT_CONFIGURED',
      items: [],
      clusters: [],
      message: 'Provider keyword eksternal (DataForSEO) belum dikonfigurasi. Tambahkan secret DATAFORSEO_LOGIN dan DATAFORSEO_PASSWORD di Worker untuk volume, CPC, dan KD nyata.',
    });
  }

  // Check 7-day KV cache first (saves API cost!)
  const cacheHash = (await sha256Hex(`${seedKeyword.toLowerCase()}|${locationCode}|${languageCode}`)).slice(0, 20);
  const cacheKey = `cache:kw:dataforseo:${locationCode}:${languageCode}:${cacheHash}`;
  const cached = await env.MEMET_SEO_KV.get(cacheKey, 'json');
  if (cached) {
    return jsonResponse({ ...cached, cached: true, projectId: project.id });
  }

  // Rate limit + daily cost guard
  const rlKey = KW_RL_KEY(auth.user.id);
  const rlCount = Number(await env.MEMET_SEO_KV.get(rlKey)) || 0;
  if (rlCount >= KEYWORD_RATE_LIMIT_PER_HOUR) {
    return errorResponse('RATE_LIMITED', `Batas riset keyword tercapai (${KEYWORD_RATE_LIMIT_PER_HOUR}/jam).`, 429, {}, { 'Retry-After': '3600' });
  }
  const budget = await getDailyBudget(env, auth.user.id);
  if (budget.used >= KEYWORD_DAILY_BUDGET_CAP) {
    return errorResponse('BUDGET_CAP_EXCEEDED', `Batas harian API keyword (${KEYWORD_DAILY_BUDGET_CAP}/hari) tercapai untuk mengontrol biaya.`, 429);
  }

  await env.MEMET_SEO_KV.put(rlKey, String(rlCount + 1), { expirationTtl: 3600 });
  await env.MEMET_SEO_KV.put(KW_BUDGET_KEY(auth.user.id, budget.day), String(budget.used + 1), { expirationTtl: 60 * 60 * 48 });

  const providerRes = await fetchDataForSeoKeywordSuggestions(
    env,
    { seedKeyword, locationCode, languageCode, limit: 30 },
    fetchImpl,
  );
  if (!providerRes.ok) {
    return errorResponse('PROVIDER_API_ERROR', 'Gagal mengambil data keyword dari DataForSEO.', 502);
  }

  const enriched = providerRes.items.map((item) => ({
    ...item,
    intent: item.providerIntent || classifySearchIntent(item.keyword),
    isLongTail: item.keyword.trim().split(/\s+/).length >= 3,
  }));
  const clusters = clusterKeywords(enriched);

  const payload = {
    ok: true,
    projectId: project.id,
    seedKeyword,
    provider: 'dataforseo',
    status: 'LIVE',
    items: enriched,
    longTailCount: enriched.filter((i) => i.isLongTail).length,
    clusters,
    fetchedAt: new Date().toISOString(),
  };

  await env.MEMET_SEO_KV.put(cacheKey, JSON.stringify(payload), { expirationTtl: KEYWORD_CACHE_TTL });
  await appendActivity(env, auth.user.id, 'keywords.researched', `Riset keyword "${seedKeyword}" via DataForSEO (${enriched.length} hasil).`, 'keywords');
  logEvent('keywords.researched', { userId: auth.user.id, projectId: project.id, count: enriched.length });

  return jsonResponse({ ...payload, cached: false });
}

export async function handleKeywordGscMining(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const gsc = await getValidGscSession(env, auth.user.id, fetchImpl);
  if (!gsc.ok) {
    return jsonResponse({ ok: true, status: gsc.status, dataStatus: 'NOT_CONNECTED', items: [], clusters: [] });
  }
  if (!project.gscProperty) {
    return jsonResponse({ ok: true, status: 'PROPERTY_NOT_SELECTED', dataStatus: 'NOT_CONNECTED', items: [], clusters: [] });
  }

  const endDate = new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10);
  const startDate = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
  const queryPayload = { startDate, endDate, dimensions: ['query'], type: 'web', rowLimit: 100 };
  const qHash = (await sha256Hex(`${project.gscProperty}|kwmine|${JSON.stringify(queryPayload)}`)).slice(0, 20);
  const cacheKey = `cache:gsc:${auth.user.id}:${project.id}:${qHash}`;

  const cached = await env.MEMET_SEO_KV.get(cacheKey, 'json');
  if (cached) return jsonResponse({ ...cached, cached: true });

  const endpoint = `${GSC_API_BASE}/sites/${encodeURIComponent(project.gscProperty)}/searchAnalytics/query`;
  const resp = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${gsc.tokens.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(queryPayload),
  });
  if (!resp.ok) {
    return errorResponse('GSC_API_ERROR', 'Gagal membaca query dari Google Search Console.', 502);
  }

  const data = await resp.json();
  const items = (data.rows || []).map((r) => {
    const keyword = r.keys?.[0] || '';
    return {
      keyword,
      clicks: r.clicks ?? 0,
      impressions: r.impressions ?? 0,
      ctr: r.ctr ?? 0,
      position: r.position ?? null,
      intent: classifySearchIntent(keyword),
      isLongTail: keyword.trim().split(/\s+/).length >= 3,
      searchVolume: null,
      cpc: null,
      keywordDifficulty: null,
      source: 'GSC_LIVE',
    };
  });

  const payload = {
    ok: true,
    status: 'CONNECTED',
    dataStatus: 'LIVE',
    projectId: project.id,
    property: project.gscProperty,
    startDate,
    endDate,
    items,
    longTailCount: items.filter((i) => i.isLongTail).length,
    clusters: clusterKeywords(items),
    fetchedAt: new Date().toISOString(),
  };

  await env.MEMET_SEO_KV.put(cacheKey, JSON.stringify(payload), { expirationTtl: GSC_CACHE_TTL_ANALYTICS });
  return jsonResponse({ ...payload, cached: false });
}

export async function handleKeywordCluster(request, env, projectId) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const rawList = Array.isArray(body.data.keywords) ? body.data.keywords : [];
  const clean = [...new Set(rawList.map((k) => sanitizeText(k, 100)).filter((k) => k.length >= 2))];
  if (clean.length === 0) {
    return errorResponse('INVALID_INPUT', 'Masukkan minimal 1 keyword untuk dikelompokkan.', 400);
  }
  if (clean.length > KEYWORD_MAX_CLUSTER_INPUT) {
    return errorResponse('BATCH_TOO_LARGE', `Maksimum ${KEYWORD_MAX_CLUSTER_INPUT} keyword per clustering.`, 400);
  }

  return jsonResponse({
    ok: true,
    projectId: project.id,
    source: 'DETERMINISTIC_USER_INPUT',
    totalKeywords: clean.length,
    clusters: clusterKeywords(clean),
    note: 'Pengelompokan berbasis kemiripan topik & heuristik intent. Volume/CPC bernilai null karena bukan dari provider berbayar.',
  });
}

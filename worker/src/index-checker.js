import {
  GSC_INSPECT_API_BASE,
  GSC_INSPECT_API_DAILY_LIMIT,
  GSC_INSPECT_CACHE_TTL,
  GSC_INSPECT_DAILY_SOFT_CAP,
  GSC_INSPECT_HISTORY_MAX,
  GSC_INSPECT_MAX_BATCH,
} from './config.js';
import { sha256Hex } from './crypto.js';
import { errorResponse, jsonResponse, logEvent, readJsonBody } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';
import { getValidGscSession } from './google.js';

const PROJECT_KEY = (id) => `project:${id}`;
const INSPECT_CACHE_KEY = (projectId, urlHash) => `cache:inspect:${projectId}:${urlHash}`;
const INSPECT_QUOTA_KEY = (projectId, day) => `quota:gsc_inspect:${projectId}:${day}`;
const INSPECT_HISTORY_KEY = (projectId) => `inspect_history:${projectId}`;

function utcDayString() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Verify target URL belongs to the selected GSC property (sc-domain: or URL-prefix).
 */
export function urlMatchesGscProperty(targetUrl, siteUrl) {
  let parsed;
  try {
    parsed = new URL(String(targetUrl));
  } catch {
    return { ok: false, message: 'Format URL tidak valid.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, message: 'Protokol URL harus http atau https.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, message: 'URL tidak boleh memuat kredensial.' };
  }

  const prop = String(siteUrl || '').trim();
  if (prop.startsWith('sc-domain:')) {
    const baseDomain = prop.slice('sc-domain:'.length).toLowerCase().replace(/\.$/, '');
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (host === baseDomain || host.endsWith(`.${baseDomain}`)) {
      return { ok: true, normalizedUrl: parsed.toString() };
    }
    return { ok: false, message: `URL ${host} berada di luar property domain ${prop}.` };
  }

  let propUrl;
  try {
    propUrl = new URL(prop);
  } catch {
    return { ok: false, message: 'Format property Google Search Console tidak valid.' };
  }
  if (parsed.origin === propUrl.origin && parsed.pathname.startsWith(propUrl.pathname)) {
    return { ok: true, normalizedUrl: parsed.toString() };
  }
  return { ok: false, message: `URL tidak sesuai dengan prefix property ${prop}.` };
}

function mapInspectionResult(inspectionUrl, apiJson) {
  const res = apiJson?.inspectionResult || {};
  const idx = res.indexStatusResult || {};
  const mob = res.mobileUsabilityResult || {};
  const rich = res.richResultsResult || {};

  return {
    url: inspectionUrl,
    verdict: idx.verdict || 'VERDICT_UNSPECIFIED',
    coverageState: idx.coverageState || null,
    robotsTxtState: idx.robotsTxtState || null,
    indexingState: idx.indexingState || null,
    pageFetchState: idx.pageFetchState || null,
    lastCrawlTime: idx.lastCrawlTime || null,
    googleCanonical: idx.googleCanonical || null,
    userCanonical: idx.userCanonical || null,
    crawledAs: idx.crawledAs || null,
    referringUrls: Array.isArray(idx.referringUrls) ? idx.referringUrls.slice(0, 5) : [],
    mobileUsabilityVerdict: mob.verdict || null,
    richResultsVerdict: rich.verdict || null,
    inspectionResultLink: res.inspectionResultLink || null,
    checkedAt: new Date().toISOString(),
    dataSource: 'GOOGLE_URL_INSPECTION_API',
  };
}

async function getQuotaInfo(env, projectId) {
  const day = utcDayString();
  const used = Number(await env.MEMET_SEO_KV.get(INSPECT_QUOTA_KEY(projectId, day))) || 0;
  return {
    day,
    used,
    softCap: GSC_INSPECT_DAILY_SOFT_CAP,
    googleDailyLimit: GSC_INSPECT_API_DAILY_LIMIT,
    remaining: Math.max(0, GSC_INSPECT_DAILY_SOFT_CAP - used),
  };
}

export async function handleIndexHistory(request, env, projectId) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const [history, quota, gsc] = await Promise.all([
    env.MEMET_SEO_KV.get(INSPECT_HISTORY_KEY(project.id), 'json'),
    getQuotaInfo(env, project.id),
    getValidGscSession(env, auth.user.id),
  ]);

  const ready = gsc.ok && Boolean(project.gscProperty);
  return jsonResponse({
    ok: true,
    projectId: project.id,
    gscProperty: project.gscProperty || null,
    gscStatus: !gsc.ok ? gsc.status : project.gscProperty ? 'CONNECTED' : 'PROPERTY_NOT_SELECTED',
    ready,
    quota,
    history: Array.isArray(history) ? history : [],
    readOnlyNote: 'Mode read-only: tidak pernah mengirim permintaan Request Indexing otomatis.',
  });
}

export async function handleIndexCheck(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const gsc = await getValidGscSession(env, auth.user.id, fetchImpl);
  if (!gsc.ok) {
    return errorResponse(
      gsc.status,
      gsc.status === 'OAUTH_NOT_CONFIGURED'
        ? 'Google OAuth belum dikonfigurasi pada backend. Status indexing tidak dapat diambil tanpa koneksi resmi Google.'
        : 'Akun Google Search Console belum terhubung. Hubungkan di menu Settings terlebih dahulu.',
      gsc.status === 'OAUTH_NOT_CONFIGURED' ? 503 : 409,
    );
  }
  if (!project.gscProperty) {
    return errorResponse(
      'PROPERTY_NOT_SELECTED',
      'Proyek ini belum terhubung ke property Google Search Console. Pilih property di menu Settings.',
      409,
    );
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const forceRefresh = Boolean(body.data.forceRefresh);
  let rawUrls = [];
  if (Array.isArray(body.data.urls)) rawUrls = body.data.urls;
  else if (typeof body.data.url === 'string') rawUrls = [body.data.url];

  const uniqueUrls = [...new Set(rawUrls.map((u) => String(u || '').trim()).filter(Boolean))];
  if (uniqueUrls.length === 0) {
    return errorResponse('INVALID_INPUT', 'Masukkan minimal 1 URL untuk diperiksa.', 400);
  }
  if (uniqueUrls.length > GSC_INSPECT_MAX_BATCH) {
    return errorResponse(
      'BATCH_TOO_LARGE',
      `Maksimum ${GSC_INSPECT_MAX_BATCH} URL per pemeriksaan batch.`,
      400,
    );
  }

  // Validate every URL belongs to this project's GSC property
  const normalizedUrls = [];
  for (const u of uniqueUrls) {
    const check = urlMatchesGscProperty(u, project.gscProperty);
    if (!check.ok) {
      return errorResponse('URL_OUT_OF_PROPERTY', check.message, 400, { invalidUrl: u });
    }
    normalizedUrls.push(check.normalizedUrl);
  }

  let quota = await getQuotaInfo(env, project.id);
  const results = [];
  const errors = [];
  let apiCallsMade = 0;

  for (const targetUrl of normalizedUrls) {
    const urlHash = (await sha256Hex(targetUrl)).slice(0, 20);
    const cacheKey = INSPECT_CACHE_KEY(project.id, urlHash);

    if (!forceRefresh) {
      const cached = await env.MEMET_SEO_KV.get(cacheKey, 'json');
      if (cached) {
        results.push({ ...cached, cached: true });
        continue;
      }
    }

    if (quota.used + apiCallsMade >= GSC_INSPECT_DAILY_SOFT_CAP) {
      return errorResponse(
        'QUOTA_EXCEEDED',
        `Batas kuota harian proyek tercapai (${GSC_INSPECT_DAILY_SOFT_CAP}/${GSC_INSPECT_API_DAILY_LIMIT}). Coba lagi besok.`,
        429,
        { quota, resultsSoFar: results },
      );
    }

    const endpoint = `${GSC_INSPECT_API_BASE}/urlInspection/index:inspect`;
    const resp = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${gsc.tokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inspectionUrl: targetUrl,
        siteUrl: project.gscProperty,
        languageCode: 'id-ID',
      }),
    });

    apiCallsMade++;
    if (!resp.ok) {
      errors.push({
        url: targetUrl,
        status: resp.status,
        message: resp.status === 429
          ? 'Kuota Google URL Inspection API tercapai.'
          : 'Gagal membaca hasil URL Inspection dari Google.',
      });
      continue;
    }

    const data = await resp.json();
    const mapped = mapInspectionResult(targetUrl, data);
    await env.MEMET_SEO_KV.put(cacheKey, JSON.stringify(mapped), { expirationTtl: GSC_INSPECT_CACHE_TTL });
    results.push({ ...mapped, cached: false });
  }

  if (apiCallsMade > 0) {
    const nextUsed = quota.used + apiCallsMade;
    await env.MEMET_SEO_KV.put(INSPECT_QUOTA_KEY(project.id, quota.day), String(nextUsed), {
      expirationTtl: 60 * 60 * 48,
    });
    quota = { ...quota, used: nextUsed, remaining: Math.max(0, GSC_INSPECT_DAILY_SOFT_CAP - nextUsed) };
  }

  // Update rolling history (deduplicate by URL, keep newest first, cap at 100)
  if (results.length > 0) {
    const existingHistory = (await env.MEMET_SEO_KV.get(INSPECT_HISTORY_KEY(project.id), 'json')) || [];
    const checkedUrls = new Set(results.map((r) => r.url));
    const merged = [
      ...results.map(({ cached: _c, ...rest }) => rest),
      ...existingHistory.filter((item) => !checkedUrls.has(item.url)),
    ].slice(0, GSC_INSPECT_HISTORY_MAX);
    await env.MEMET_SEO_KV.put(INSPECT_HISTORY_KEY(project.id), JSON.stringify(merged));

    await appendActivity(
      env,
      auth.user.id,
      'index.checked',
      `Memeriksa ${results.length} URL pada ${project.domain} (${apiCallsMade} call API, ${results.length - apiCallsMade} cache).`,
      'gsc_inspect',
    );
    logEvent('index.checked', {
      userId: auth.user.id,
      projectId: project.id,
      count: results.length,
      apiCalls: apiCallsMade,
    });
  }

  return jsonResponse({
    ok: true,
    projectId: project.id,
    gscProperty: project.gscProperty,
    apiCallsMade,
    quota,
    results,
    errors,
  });
}

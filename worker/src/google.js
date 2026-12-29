import {
  GOOGLE_AUTH_ENDPOINT,
  GOOGLE_TOKEN_ENDPOINT,
  GSC_API_BASE,
  GSC_CACHE_TTL_ANALYTICS,
  GSC_CACHE_TTL_META,
  GSC_RATE_LIMIT_ANALYTICS_PER_MIN,
  GSC_RATE_LIMIT_META_PER_MIN,
  GSC_SCOPES,
  OAUTH_STATE_TTL_SECONDS,
} from './config.js';
import {
  decryptJson,
  encryptJson,
  isValidEncryptionKey,
  randomToken,
  sha256Hex,
} from './crypto.js';
import { errorResponse, getAllowedOrigins, jsonResponse, logEvent, readJsonBody } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';

const GSC_TOKENS_KEY = (userId) => `gsc_tokens:${userId}`;
const OAUTH_STATE_KEY = (stateHash) => `oauth_state:${stateHash}`;
const PROJECT_KEY = (id) => `project:${id}`;
const GSC_SITES_CACHE_KEY = (userId) => `cache:gsc_meta:${userId}:sites`;
const GSC_SITEMAPS_CACHE_KEY = (userId, projectId, siteUrlHash) => `cache:gsc_meta:${userId}:${projectId || 'global'}:sitemaps:${siteUrlHash}`;
const GSC_ANALYTICS_CACHE_KEY = (userId, projectId, hash) => `cache:gsc:${userId}:${projectId || 'global'}:${hash}`;
const GSC_RL_KEY = (userId, bucket) => `ratelimit:gsc:${bucket}:${userId}`;

const ALLOWED_ANALYTICS_TYPES = new Set(['web', 'image']);
const ALLOWED_DIMENSIONS = new Set(['query', 'page', 'date', 'device', 'country']);

function getAppOrigin(env) {
  const allowed = getAllowedOrigins(env);
  return allowed[0] || 'https://seo.memet.web.id';
}

export function getGoogleConfigStatus(env) {
  const missing = [];
  if (!env?.GOOGLE_CLIENT_ID) missing.push('GOOGLE_CLIENT_ID');
  if (!env?.GOOGLE_CLIENT_SECRET) missing.push('GOOGLE_CLIENT_SECRET');
  if (!isValidEncryptionKey(env?.TOKEN_ENCRYPTION_KEY)) missing.push('TOKEN_ENCRYPTION_KEY (32-byte base64url)');
  const redirectUri = env?.GOOGLE_REDIRECT_URI || `${getAppOrigin(env)}/api/v1/google/oauth/callback`;
  return {
    configured: missing.length === 0,
    missing,
    redirectUri,
    scopes: GSC_SCOPES,
    mode: 'read_only',
  };
}

function getSetupInstructions(redirectUri) {
  return [
    'Buat atau pilih proyek di Google Cloud Console.',
    'Aktifkan Google Search Console API.',
    `Buat OAuth 2.0 Client ID (Web application) dengan Authorized Redirect URI: ${redirectUri}`,
    `Tambahkan scope read-only: ${GSC_SCOPES[0]}`,
    'Set secret pada Worker memet-seo-api via Wrangler CLI: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, dan TOKEN_ENCRYPTION_KEY (random 32-byte base64url).',
    'Jangan pernah menyimpan Client Secret atau token Google di frontend atau Git repository.',
  ];
}

async function checkGscRateLimit(env, userId, bucket, maxPerMin) {
  const key = GSC_RL_KEY(userId, bucket);
  const current = Number(await env.MEMET_SEO_KV.get(key)) || 0;
  if (current >= maxPerMin) {
    return { allowed: false, current, limit: maxPerMin };
  }
  await env.MEMET_SEO_KV.put(key, String(current + 1), { expirationTtl: 60 });
  return { allowed: true, current: current + 1, limit: maxPerMin };
}

export async function getDecryptedTokens(env, userId) {
  const cfg = getGoogleConfigStatus(env);
  if (!cfg.configured) return null;
  const enc = await env.MEMET_SEO_KV.get(GSC_TOKENS_KEY(userId), 'json');
  if (!enc) return null;
  return decryptJson(enc, env.TOKEN_ENCRYPTION_KEY);
}

async function saveEncryptedTokens(env, userId, tokenObj) {
  const enc = await encryptJson(tokenObj, env.TOKEN_ENCRYPTION_KEY);
  await env.MEMET_SEO_KV.put(GSC_TOKENS_KEY(userId), JSON.stringify(enc));
}

export async function refreshAccessTokenIfNeeded(env, userId, tokens, fetchImpl = fetch) {
  if (!tokens) return null;
  const expiresAt = Number(tokens.expiresAt || 0);
  if (tokens.accessToken && expiresAt > Date.now() + 60_000) {
    return tokens;
  }
  if (!tokens.refreshToken) return null;

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: tokens.refreshToken,
    grant_type: 'refresh_token',
  });

  const resp = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  if (!resp.ok) {
    logEvent('gsc.token_refresh_failed', { userId, status: resp.status });
    return null;
  }

  const data = await resp.json();
  const next = {
    ...tokens,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || tokens.refreshToken,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
    scope: data.scope || tokens.scope,
    refreshedAt: new Date().toISOString(),
  };
  await saveEncryptedTokens(env, userId, next);
  return next;
}

export async function getValidGscSession(env, userId, fetchImpl = fetch) {
  const cfg = getGoogleConfigStatus(env);
  if (!cfg.configured) return { ok: false, status: 'OAUTH_NOT_CONFIGURED', cfg };
  let rawTokens;
  try {
    rawTokens = await getDecryptedTokens(env, userId);
  } catch {
    return { ok: false, status: 'TOKEN_DECRYPT_ERROR', cfg };
  }
  const tokens = await refreshAccessTokenIfNeeded(env, userId, rawTokens, fetchImpl);
  if (!tokens?.accessToken) return { ok: false, status: 'NOT_CONNECTED', cfg };
  return { ok: true, status: 'CONNECTED', tokens, cfg };
}

async function fetchAuthorizedProperties(env, userId, accessToken, { bypassCache = false, fetchImpl = fetch } = {}) {
  const cacheKey = GSC_SITES_CACHE_KEY(userId);
  if (!bypassCache) {
    const cached = await env.MEMET_SEO_KV.get(cacheKey, 'json');
    if (cached && Array.isArray(cached.properties)) {
      return { ok: true, properties: cached.properties, cached: true };
    }
  }

  const resp = await fetchImpl(`${GSC_API_BASE}/sites`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) {
    return { ok: false, status: resp.status };
  }

  const data = await resp.json();
  const properties = (data.siteEntry || []).map((entry) => ({
    siteUrl: entry.siteUrl,
    permissionLevel: entry.permissionLevel,
  }));

  await env.MEMET_SEO_KV.put(
    cacheKey,
    JSON.stringify({ properties, fetchedAt: new Date().toISOString() }),
    { expirationTtl: GSC_CACHE_TTL_META },
  );
  return { ok: true, properties, cached: false };
}

async function resolveProjectProperty(env, userId, projectId, tokens) {
  if (!projectId) {
    return { ok: true, property: tokens.selectedProperty || null, project: null };
  }
  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== userId) {
    return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Proyek tidak ditemukan.' };
  }
  if (!project.gscProperty) {
    return { ok: true, property: null, project };
  }
  return { ok: true, property: project.gscProperty, project };
}

export async function handleGoogleStatus(request, env) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const cfg = getGoogleConfigStatus(env);
  if (!cfg.configured) {
    return jsonResponse({
      ok: true,
      configured: false,
      connected: false,
      status: 'OAUTH_NOT_CONFIGURED',
      mode: 'read_only',
      scopes: cfg.scopes,
      redirectUri: cfg.redirectUri,
      missingSecrets: cfg.missing,
      selectedProperty: null,
      setupInstructions: getSetupInstructions(cfg.redirectUri),
    });
  }

  let tokens = null;
  try {
    tokens = await getDecryptedTokens(env, auth.user.id);
  } catch {
    return jsonResponse({
      ok: true,
      configured: true,
      connected: false,
      status: 'TOKEN_DECRYPT_ERROR',
      mode: 'read_only',
      scopes: cfg.scopes,
      redirectUri: cfg.redirectUri,
      selectedProperty: null,
    });
  }

  return jsonResponse({
    ok: true,
    configured: true,
    connected: Boolean(tokens?.refreshToken || tokens?.accessToken),
    status: tokens?.refreshToken || tokens?.accessToken ? 'CONNECTED' : 'NOT_CONNECTED',
    mode: 'read_only',
    scopes: cfg.scopes,
    redirectUri: cfg.redirectUri,
    connectedAt: tokens?.connectedAt || null,
    selectedProperty: tokens?.selectedProperty || null,
    hasRefreshToken: Boolean(tokens?.refreshToken),
  });
}

export async function handleGoogleOAuthStart(request, env) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const cfg = getGoogleConfigStatus(env);
  if (!cfg.configured) {
    return errorResponse(
      'OAUTH_NOT_CONFIGURED',
      'Google OAuth belum dikonfigurasi pada backend. Tambahkan secret GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, dan TOKEN_ENCRYPTION_KEY terlebih dahulu.',
      503,
      { missingSecrets: cfg.missing, setupInstructions: getSetupInstructions(cfg.redirectUri) },
    );
  }

  const state = randomToken(32);
  const stateHash = await sha256Hex(state);
  await env.MEMET_SEO_KV.put(
    OAUTH_STATE_KEY(stateHash),
    JSON.stringify({ userId: auth.user.id, createdAt: new Date().toISOString() }),
    { expirationTtl: OAUTH_STATE_TTL_SECONDS },
  );

  const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
  authUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', cfg.redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', GSC_SCOPES.join(' '));
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('include_granted_scopes', 'false');
  authUrl.searchParams.set('state', state);

  return jsonResponse({ ok: true, authUrl: authUrl.toString(), mode: 'read_only' });
}

export async function handleGoogleOAuthCallback(request, env, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const cfg = getGoogleConfigStatus(env);
  if (!cfg.configured) {
    return errorResponse('OAUTH_NOT_CONFIGURED', 'Google OAuth belum dikonfigurasi.', 503);
  }

  const appOrigin = getAppOrigin(env);
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthErr = url.searchParams.get('error');

  if (oauthErr) {
    return Response.redirect(`${appOrigin}/app/settings?gsc=denied`, 302);
  }
  if (!code || !state) {
    return errorResponse('INVALID_CALLBACK', 'Parameter OAuth tidak lengkap.', 400);
  }

  const stateHash = await sha256Hex(state);
  const savedState = await env.MEMET_SEO_KV.get(OAUTH_STATE_KEY(stateHash), 'json');
  await env.MEMET_SEO_KV.delete(OAUTH_STATE_KEY(stateHash));

  if (!savedState || savedState.userId !== auth.user.id) {
    return errorResponse('INVALID_STATE', 'State OAuth tidak valid atau sudah kedaluwarsa.', 403);
  }

  const params = new URLSearchParams({
    code,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: cfg.redirectUri,
    grant_type: 'authorization_code',
  });

  const resp = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  if (!resp.ok) {
    logEvent('gsc.oauth_exchange_failed', { userId: auth.user.id, status: resp.status });
    return Response.redirect(`${appOrigin}/app/settings?gsc=error`, 302);
  }

  const data = await resp.json();
  // Preserve previously stored refreshToken if Google omits it on reauthorization
  let existingTokens = null;
  try {
    existingTokens = await getDecryptedTokens(env, auth.user.id);
  } catch {
    existingTokens = null;
  }

  await saveEncryptedTokens(env, auth.user.id, {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || existingTokens?.refreshToken || null,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
    scope: data.scope || GSC_SCOPES[0],
    connectedAt: existingTokens?.connectedAt || new Date().toISOString(),
    reauthorizedAt: new Date().toISOString(),
    selectedProperty: existingTokens?.selectedProperty || null,
  });

  // Invalidate cached /sites list after reauthorization
  await env.MEMET_SEO_KV.delete(GSC_SITES_CACHE_KEY(auth.user.id));
  await appendActivity(env, auth.user.id, 'gsc.connected', 'Akun Google Search Console (read-only) berhasil terhubung.', 'gsc');
  logEvent('gsc.connected', { userId: auth.user.id });
  return Response.redirect(`${appOrigin}/app/settings?gsc=connected`, 302);
}

export async function handleGoogleProperties(request, env, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const gsc = await getValidGscSession(env, auth.user.id, fetchImpl);
  if (!gsc.ok) {
    return jsonResponse({
      ok: true,
      configured: gsc.cfg.configured,
      connected: false,
      status: gsc.status,
      properties: [],
      message: gsc.status === 'OAUTH_NOT_CONFIGURED'
        ? 'Google OAuth belum dikonfigurasi pada backend. Tidak ada property palsu yang ditampilkan.'
        : 'Akun Google Search Console belum dihubungkan atau sesi token telah dicabut.',
    });
  }

  const rl = await checkGscRateLimit(env, auth.user.id, 'meta', GSC_RATE_LIMIT_META_PER_MIN);
  if (!rl.allowed) {
    return errorResponse('RATE_LIMITED', 'Terlalu banyak permintaan daftar property GSC. Coba lagi dalam 1 menit.', 429, {}, { 'Retry-After': '60' });
  }

  const url = new URL(request.url);
  const bypassCache = url.searchParams.get('refresh') === '1';
  const result = await fetchAuthorizedProperties(env, auth.user.id, gsc.tokens.accessToken, { bypassCache, fetchImpl });
  if (!result.ok) {
    return errorResponse('GSC_API_ERROR', 'Gagal membaca daftar property dari Google Search Console.', 502);
  }

  return jsonResponse({
    ok: true,
    configured: true,
    connected: true,
    status: 'CONNECTED',
    properties: result.properties,
    cached: result.cached,
    selectedProperty: gsc.tokens.selectedProperty || null,
  });
}

export async function handleGoogleSelectProperty(request, env, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const gsc = await getValidGscSession(env, auth.user.id, fetchImpl);
  if (!gsc.ok) {
    return errorResponse(
      gsc.status,
      gsc.status === 'OAUTH_NOT_CONFIGURED' ? 'Google OAuth belum dikonfigurasi.' : 'Hubungkan Google Search Console terlebih dahulu.',
      gsc.status === 'OAUTH_NOT_CONFIGURED' ? 503 : 409,
    );
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const siteUrl = String(body.data.siteUrl || '').trim();
  const projectId = body.data.projectId ? String(body.data.projectId).trim() : null;
  if (!siteUrl) return errorResponse('INVALID_PROPERTY', 'siteUrl wajib diisi.', 400);

  // If binding to a project, verify project ownership FIRST
  let targetProject = null;
  if (projectId) {
    targetProject = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
    if (!targetProject || targetProject.ownerId !== auth.user.id) {
      return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
    }
  }

  // SECURITY: Verify siteUrl actually exists in the user's authorized GSC /sites response
  const sitesResult = await fetchAuthorizedProperties(env, auth.user.id, gsc.tokens.accessToken, { bypassCache: false, fetchImpl });
  if (!sitesResult.ok) {
    return errorResponse('GSC_API_ERROR', 'Gagal memverifikasi kepemilikan property ke Google Search Console.', 502);
  }
  const authorized = sitesResult.properties.find((p) => p.siteUrl === siteUrl);
  if (!authorized) {
    logEvent('gsc.property_unauthorized', { userId: auth.user.id, projectId: projectId || null });
    return errorResponse(
      'PROPERTY_NOT_AUTHORIZED',
      'Property tersebut tidak ditemukan pada daftar Google Search Console akun Anda.',
      403,
    );
  }

  await saveEncryptedTokens(env, auth.user.id, { ...gsc.tokens, selectedProperty: siteUrl });

  if (targetProject) {
    await env.MEMET_SEO_KV.put(
      PROJECT_KEY(targetProject.id),
      JSON.stringify({
        ...targetProject,
        gscProperty: siteUrl,
        gscPermissionLevel: authorized.permissionLevel || null,
        googleConnected: true,
        dataStatus: 'CONNECTED',
        updatedAt: new Date().toISOString(),
      }),
    );
  }

  await appendActivity(
    env,
    auth.user.id,
    'gsc.property_selected',
    `Property GSC terverifikasi dipilih: ${siteUrl}${targetProject ? ` (proyek: ${targetProject.name})` : ''}.`,
    'gsc',
  );
  return jsonResponse({
    ok: true,
    selectedProperty: siteUrl,
    permissionLevel: authorized.permissionLevel || null,
    projectId: targetProject?.id || null,
  });
}

export async function handleGoogleDisconnect(request, env) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  await Promise.all([
    env.MEMET_SEO_KV.delete(GSC_TOKENS_KEY(auth.user.id)),
    env.MEMET_SEO_KV.delete(GSC_SITES_CACHE_KEY(auth.user.id)),
  ]);
  await appendActivity(env, auth.user.id, 'gsc.disconnected', 'Koneksi Google Search Console diputus dan token terenkripsi dihapus.', 'gsc');
  return jsonResponse({ ok: true, connected: false });
}

// Read-only Search Analytics endpoint with per-project isolation, caching, and rate limit
export async function handleGoogleSearchAnalytics(request, env, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const gsc = await getValidGscSession(env, auth.user.id, fetchImpl);
  if (!gsc.ok) {
    return jsonResponse({ ok: true, status: gsc.status, dataStatus: 'NOT_CONNECTED', rows: [] });
  }

  const url = new URL(request.url);
  const projectId = url.searchParams.get('projectId') || null;
  const resolved = await resolveProjectProperty(env, auth.user.id, projectId, gsc.tokens);
  if (!resolved.ok) return errorResponse(resolved.code, resolved.message, resolved.status);
  if (!resolved.property) {
    return jsonResponse({ ok: true, status: 'PROPERTY_NOT_SELECTED', dataStatus: 'NOT_CONNECTED', rows: [], projectId });
  }

  const startDate = url.searchParams.get('startDate');
  const endDate = url.searchParams.get('endDate');
  if (!startDate || !endDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return errorResponse('INVALID_DATE_RANGE', 'Parameter startDate dan endDate (YYYY-MM-DD) wajib diisi.', 400);
  }

  const typeParam = (url.searchParams.get('type') || 'web').toLowerCase();
  const dimensionParam = (url.searchParams.get('dimension') || 'query').toLowerCase();
  const rowLimit = Math.min(Math.max(Number(url.searchParams.get('rowLimit')) || 25, 1), 100);
  const bypassCache = url.searchParams.get('refresh') === '1';

  if (!ALLOWED_ANALYTICS_TYPES.has(typeParam)) {
    return errorResponse('INVALID_TYPE', 'Parameter type harus "web" atau "image".', 400);
  }
  if (!ALLOWED_DIMENSIONS.has(dimensionParam)) {
    return errorResponse('INVALID_DIMENSION', 'Parameter dimension tidak valid.', 400);
  }

  const queryPayload = { startDate, endDate, dimensions: [dimensionParam], type: typeParam, rowLimit };
  const queryHash = (await sha256Hex(`${resolved.property}|${JSON.stringify(queryPayload)}`)).slice(0, 20);
  const cacheKey = GSC_ANALYTICS_CACHE_KEY(auth.user.id, projectId, queryHash);

  if (!bypassCache) {
    const cached = await env.MEMET_SEO_KV.get(cacheKey, 'json');
    if (cached) {
      return jsonResponse({ ...cached, cached: true });
    }
  }

  const rl = await checkGscRateLimit(env, auth.user.id, 'analytics', GSC_RATE_LIMIT_ANALYTICS_PER_MIN);
  if (!rl.allowed) {
    return errorResponse('RATE_LIMITED', 'Terlalu banyak permintaan Search Analytics. Coba lagi dalam 1 menit.', 429, {}, { 'Retry-After': '60' });
  }

  const endpoint = `${GSC_API_BASE}/sites/${encodeURIComponent(resolved.property)}/searchAnalytics/query`;
  const resp = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gsc.tokens.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(queryPayload),
  });
  if (!resp.ok) {
    return errorResponse('GSC_API_ERROR', 'Gagal mengambil Search Analytics dari Google Search Console.', 502);
  }
  const data = await resp.json();
  const payload = {
    ok: true,
    status: 'CONNECTED',
    dataStatus: 'LIVE',
    projectId,
    property: resolved.property,
    type: typeParam,
    dimension: dimensionParam,
    startDate,
    endDate,
    rows: data.rows || [],
    fetchedAt: new Date().toISOString(),
  };

  await env.MEMET_SEO_KV.put(cacheKey, JSON.stringify(payload), { expirationTtl: GSC_CACHE_TTL_ANALYTICS });
  return jsonResponse({ ...payload, cached: false });
}

// Read-only Sitemaps endpoint with per-project isolation, caching, and rate limit
export async function handleGoogleSitemaps(request, env, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const gsc = await getValidGscSession(env, auth.user.id, fetchImpl);
  if (!gsc.ok) {
    return jsonResponse({ ok: true, status: gsc.status, dataStatus: 'NOT_CONNECTED', sitemaps: [] });
  }

  const url = new URL(request.url);
  const projectId = url.searchParams.get('projectId') || null;
  const resolved = await resolveProjectProperty(env, auth.user.id, projectId, gsc.tokens);
  if (!resolved.ok) return errorResponse(resolved.code, resolved.message, resolved.status);
  if (!resolved.property) {
    return jsonResponse({ ok: true, status: 'PROPERTY_NOT_SELECTED', dataStatus: 'NOT_CONNECTED', sitemaps: [], projectId });
  }

  const siteHash = (await sha256Hex(resolved.property)).slice(0, 16);
  const cacheKey = GSC_SITEMAPS_CACHE_KEY(auth.user.id, projectId, siteHash);
  const bypassCache = url.searchParams.get('refresh') === '1';

  if (!bypassCache) {
    const cached = await env.MEMET_SEO_KV.get(cacheKey, 'json');
    if (cached) {
      return jsonResponse({ ...cached, cached: true });
    }
  }

  const rl = await checkGscRateLimit(env, auth.user.id, 'meta', GSC_RATE_LIMIT_META_PER_MIN);
  if (!rl.allowed) {
    return errorResponse('RATE_LIMITED', 'Terlalu banyak permintaan daftar sitemap GSC. Coba lagi dalam 1 menit.', 429, {}, { 'Retry-After': '60' });
  }

  const endpoint = `${GSC_API_BASE}/sites/${encodeURIComponent(resolved.property)}/sitemaps`;
  const resp = await fetchImpl(endpoint, {
    headers: { Authorization: `Bearer ${gsc.tokens.accessToken}` },
  });
  if (!resp.ok) {
    return errorResponse('GSC_API_ERROR', 'Gagal mengambil daftar sitemap dari Google Search Console.', 502);
  }
  const data = await resp.json();
  const payload = {
    ok: true,
    status: 'CONNECTED',
    dataStatus: 'LIVE',
    projectId,
    property: resolved.property,
    sitemaps: data.sitemap || [],
    fetchedAt: new Date().toISOString(),
  };

  await env.MEMET_SEO_KV.put(cacheKey, JSON.stringify(payload), { expirationTtl: GSC_CACHE_TTL_META });
  return jsonResponse({ ...payload, cached: false });
}

import {
  GOOGLE_AUTH_ENDPOINT,
  GOOGLE_TOKEN_ENDPOINT,
  GSC_API_BASE,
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
import { errorResponse, jsonResponse, logEvent, readJsonBody } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';

const GSC_TOKENS_KEY = (userId) => `gsc_tokens:${userId}`;
const OAUTH_STATE_KEY = (stateHash) => `oauth_state:${stateHash}`;
const PROJECT_KEY = (id) => `project:${id}`;

export function getGoogleConfigStatus(env) {
  const missing = [];
  if (!env?.GOOGLE_CLIENT_ID) missing.push('GOOGLE_CLIENT_ID');
  if (!env?.GOOGLE_CLIENT_SECRET) missing.push('GOOGLE_CLIENT_SECRET');
  if (!isValidEncryptionKey(env?.TOKEN_ENCRYPTION_KEY)) missing.push('TOKEN_ENCRYPTION_KEY (32-byte base64url)');
  const redirectUri = env?.GOOGLE_REDIRECT_URI || 'https://seo.memet.web.id/api/v1/google/oauth/callback';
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

async function getDecryptedTokens(env, userId) {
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

async function refreshAccessTokenIfNeeded(env, userId, tokens) {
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

  const resp = await fetch(GOOGLE_TOKEN_ENDPOINT, {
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
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
    scope: data.scope || tokens.scope,
    refreshedAt: new Date().toISOString(),
  };
  await saveEncryptedTokens(env, userId, next);
  return next;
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

export async function handleGoogleOAuthCallback(request, env) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const cfg = getGoogleConfigStatus(env);
  if (!cfg.configured) {
    return errorResponse('OAUTH_NOT_CONFIGURED', 'Google OAuth belum dikonfigurasi.', 503);
  }

  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthErr = url.searchParams.get('error');

  if (oauthErr) {
    return Response.redirect('https://seo.memet.web.id/app/settings?gsc=denied', 302);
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

  const resp = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  if (!resp.ok) {
    logEvent('gsc.oauth_exchange_failed', { userId: auth.user.id, status: resp.status });
    return Response.redirect('https://seo.memet.web.id/app/settings?gsc=error', 302);
  }

  const data = await resp.json();
  await saveEncryptedTokens(env, auth.user.id, {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
    scope: data.scope || GSC_SCOPES[0],
    connectedAt: new Date().toISOString(),
    selectedProperty: null,
  });

  await appendActivity(env, auth.user.id, 'gsc.connected', 'Akun Google Search Console (read-only) berhasil terhubung.', 'gsc');
  logEvent('gsc.connected', { userId: auth.user.id });
  return Response.redirect('https://seo.memet.web.id/app/settings?gsc=connected', 302);
}

export async function handleGoogleProperties(request, env) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const cfg = getGoogleConfigStatus(env);
  if (!cfg.configured) {
    return jsonResponse({
      ok: true,
      configured: false,
      connected: false,
      status: 'OAUTH_NOT_CONFIGURED',
      properties: [],
      message: 'Google OAuth belum dikonfigurasi pada backend. Tidak ada property palsu yang ditampilkan.',
    });
  }

  const rawTokens = await getDecryptedTokens(env, auth.user.id);
  const tokens = await refreshAccessTokenIfNeeded(env, auth.user.id, rawTokens);
  if (!tokens?.accessToken) {
    return jsonResponse({
      ok: true,
      configured: true,
      connected: false,
      status: 'NOT_CONNECTED',
      properties: [],
      message: 'Akun Google Search Console belum dihubungkan atau sesi token telah dicabut.',
    });
  }

  const resp = await fetch(`${GSC_API_BASE}/sites`, {
    headers: { Authorization: `Bearer ${tokens.accessToken}` },
  });
  if (!resp.ok) {
    return errorResponse('GSC_API_ERROR', 'Gagal membaca daftar property dari Google Search Console.', 502);
  }

  const data = await resp.json();
  const properties = (data.siteEntry || []).map((entry) => ({
    siteUrl: entry.siteUrl,
    permissionLevel: entry.permissionLevel,
  }));

  return jsonResponse({
    ok: true,
    configured: true,
    connected: true,
    status: 'CONNECTED',
    properties,
    selectedProperty: tokens.selectedProperty || null,
  });
}

export async function handleGoogleSelectProperty(request, env) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const cfg = getGoogleConfigStatus(env);
  if (!cfg.configured) {
    return errorResponse('OAUTH_NOT_CONFIGURED', 'Google OAuth belum dikonfigurasi.', 503);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const siteUrl = String(body.data.siteUrl || '').trim();
  const projectId = body.data.projectId ? String(body.data.projectId).trim() : null;
  if (!siteUrl) return errorResponse('INVALID_PROPERTY', 'siteUrl wajib diisi.', 400);

  const tokens = await getDecryptedTokens(env, auth.user.id);
  if (!tokens) return errorResponse('NOT_CONNECTED', 'Hubungkan Google Search Console terlebih dahulu.', 409);

  await saveEncryptedTokens(env, auth.user.id, { ...tokens, selectedProperty: siteUrl });

  if (projectId) {
    const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
    if (project && project.ownerId === auth.user.id) {
      await env.MEMET_SEO_KV.put(
        PROJECT_KEY(projectId),
        JSON.stringify({ ...project, gscProperty: siteUrl, googleConnected: true, dataStatus: 'CONNECTED', updatedAt: new Date().toISOString() }),
      );
    }
  }

  await appendActivity(env, auth.user.id, 'gsc.property_selected', `Memilih property GSC ${siteUrl}.`, 'gsc');
  return jsonResponse({ ok: true, selectedProperty: siteUrl });
}

export async function handleGoogleDisconnect(request, env) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  await env.MEMET_SEO_KV.delete(GSC_TOKENS_KEY(auth.user.id));
  await appendActivity(env, auth.user.id, 'gsc.disconnected', 'Koneksi Google Search Console diputus dan token terenkripsi dihapus.', 'gsc');
  return jsonResponse({ ok: true, connected: false });
}

// Read-only Search Analytics helper (ready once OAuth tokens exist)
export async function handleGoogleSearchAnalytics(request, env) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const cfg = getGoogleConfigStatus(env);
  if (!cfg.configured) {
    return jsonResponse({ ok: true, status: 'OAUTH_NOT_CONFIGURED', dataStatus: 'NOT_CONNECTED', rows: [] });
  }
  const tokens = await refreshAccessTokenIfNeeded(env, auth.user.id, await getDecryptedTokens(env, auth.user.id));
  if (!tokens?.accessToken || !tokens.selectedProperty) {
    return jsonResponse({ ok: true, status: 'NOT_CONNECTED', dataStatus: 'NOT_CONNECTED', rows: [] });
  }

  const url = new URL(request.url);
  const startDate = url.searchParams.get('startDate');
  const endDate = url.searchParams.get('endDate');
  if (!startDate || !endDate) {
    return errorResponse('INVALID_DATE_RANGE', 'Parameter startDate dan endDate (YYYY-MM-DD) wajib diisi.', 400);
  }

  const endpoint = `${GSC_API_BASE}/sites/${encodeURIComponent(tokens.selectedProperty)}/searchAnalytics/query`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokens.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ startDate, endDate, dimensions: ['query'], rowLimit: 25 }),
  });
  if (!resp.ok) {
    return errorResponse('GSC_API_ERROR', 'Gagal mengambil Search Analytics dari Google Search Console.', 502);
  }
  const data = await resp.json();
  return jsonResponse({ ok: true, status: 'CONNECTED', dataStatus: 'LIVE', property: tokens.selectedProperty, rows: data.rows || [] });
}

// Read-only Sitemaps helper
export async function handleGoogleSitemaps(request, env) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const cfg = getGoogleConfigStatus(env);
  if (!cfg.configured) {
    return jsonResponse({ ok: true, status: 'OAUTH_NOT_CONFIGURED', dataStatus: 'NOT_CONNECTED', sitemaps: [] });
  }
  const tokens = await refreshAccessTokenIfNeeded(env, auth.user.id, await getDecryptedTokens(env, auth.user.id));
  if (!tokens?.accessToken || !tokens.selectedProperty) {
    return jsonResponse({ ok: true, status: 'NOT_CONNECTED', dataStatus: 'NOT_CONNECTED', sitemaps: [] });
  }

  const endpoint = `${GSC_API_BASE}/sites/${encodeURIComponent(tokens.selectedProperty)}/sitemaps`;
  const resp = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${tokens.accessToken}` },
  });
  if (!resp.ok) {
    return errorResponse('GSC_API_ERROR', 'Gagal mengambil daftar sitemap dari Google Search Console.', 502);
  }
  const data = await resp.json();
  return jsonResponse({ ok: true, status: 'CONNECTED', dataStatus: 'LIVE', property: tokens.selectedProperty, sitemaps: data.sitemap || [] });
}

import { SECURITY_HEADERS, SESSION_COOKIE_NAME, SESSION_TTL_SECONDS } from './config.js';
import { sha256Hex } from './crypto.js';

export function getAllowedOrigins(env) {
  const raw = env?.ALLOWED_ORIGINS || 'https://seo.memet.web.id';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isOriginAllowed(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return true; // Same-origin navigations or non-browser CLI calls without Origin header
  const allowed = getAllowedOrigins(env);
  if (allowed.includes(origin)) return true;
  // Allow localhost strictly when APP_ENV is local/dev
  if (env?.APP_ENV !== 'production') {
    try {
      const u = new URL(origin);
      if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

export function errorResponse(code, message, status = 400, extra = {}, extraHeaders = {}) {
  return jsonResponse({ ok: false, error: { code, message, ...extra } }, status, extraHeaders);
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function isLocalHttpRequest(request) {
  try {
    const url = new URL(request.url);
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

export function buildSessionCookie(token, request, maxAge = SESSION_TTL_SECONDS) {
  const secure = isLocalHttpRequest(request) ? '' : '; Secure';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function buildClearSessionCookie(request) {
  const secure = isLocalHttpRequest(request) ? '' : '; Secure';
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export async function readJsonBody(request, maxBytes = 16_384) {
  const ct = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    return { ok: false, status: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type harus application/json.' };
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    return { ok: false, status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Ukuran payload melebihi batas.' };
  }
  if (!text.trim()) {
    return { ok: false, status: 400, code: 'EMPTY_BODY', message: 'Body JSON tidak boleh kosong.' };
  }
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, status: 400, code: 'INVALID_JSON', message: 'Body harus berupa objek JSON.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, status: 400, code: 'INVALID_JSON', message: 'Format JSON tidak valid.' };
  }
}

export async function getClientIpHash(request) {
  const raw = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'unknown';
  const digest = await sha256Hex(`ip:${raw}`);
  return digest.slice(0, 16);
}

export function logEvent(event, meta = {}) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), event, ...meta }));
}

export function sanitizeText(value, maxLen = 120) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

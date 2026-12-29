import {
  LOGIN_MAX_FAILS_PER_IP,
  LOGIN_MAX_FAILS_PER_USER_IP,
  LOGIN_RATE_LIMIT_WINDOW_SECONDS,
  MAX_ACTIVITY_ENTRIES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
} from './config.js';
import {
  hashPassword,
  randomToken,
  sha256Hex,
  timingSafeEqualString,
  verifyPassword,
} from './crypto.js';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  errorResponse,
  getClientIpHash,
  isOriginAllowed,
  jsonResponse,
  logEvent,
  parseCookies,
  readJsonBody,
} from './http.js';

const USER_KEY = (username) => `user:${username.toLowerCase()}`;
const SESSION_KEY = (tokenHash) => `session:${tokenHash}`;
const USER_SESSIONS_KEY = (userId) => `user_sessions:${userId}`;
const RL_USER_IP_KEY = (ipHash, username) => `ratelimit:login:u:${ipHash}:${username}`;
const RL_IP_KEY = (ipHash) => `ratelimit:login:ip:${ipHash}`;
const ACTIVITY_KEY = (userId) => `activity:${userId}`;

// Dummy hash used purely to equalize timing when a username does not exist
let cachedDummyHash = null;
async function getDummyHash() {
  if (!cachedDummyHash) {
    cachedDummyHash = await hashPassword('__timing_equalizer_dummy_never_matches__');
  }
  return cachedDummyHash;
}

export function getAdminUsername(env) {
  return String(env?.ADMIN_USERNAME || 'awik').trim().toLowerCase();
}

export async function isAuthBootstrapped(env) {
  const adminUser = getAdminUsername(env);
  const existing = await env.MEMET_SEO_KV.get(USER_KEY(adminUser), 'json');
  if (existing) return true;
  return Boolean(env?.ADMIN_BOOTSTRAP_HASH || env?.ADMIN_BOOTSTRAP_PASSWORD);
}

export async function appendActivity(env, userId, action, detail, source = 'system') {
  const key = ACTIVITY_KEY(userId);
  const list = (await env.MEMET_SEO_KV.get(key, 'json')) || [];
  list.unshift({
    id: randomToken(6),
    ts: new Date().toISOString(),
    action,
    detail,
    source,
  });
  await env.MEMET_SEO_KV.put(key, JSON.stringify(list.slice(0, MAX_ACTIVITY_ENTRIES)));
}

export async function getActivity(env, userId) {
  return (await env.MEMET_SEO_KV.get(ACTIVITY_KEY(userId), 'json')) || [];
}

async function getRateLimitCount(env, key) {
  const raw = await env.MEMET_SEO_KV.get(key);
  return raw ? Number(raw) || 0 : 0;
}

async function incrementRateLimit(env, key) {
  const current = await getRateLimitCount(env, key);
  const next = current + 1;
  await env.MEMET_SEO_KV.put(key, String(next), { expirationTtl: LOGIN_RATE_LIMIT_WINDOW_SECONDS });
  return next;
}

async function clearRateLimit(env, key) {
  await env.MEMET_SEO_KV.delete(key);
}

async function createSession(env, user, request) {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const csrfToken = randomToken(24);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;
  const uaHash = (await sha256Hex(request.headers.get('User-Agent') || '')).slice(0, 16);

  const session = {
    userId: user.id,
    username: user.username,
    role: user.role,
    tokenVersion: user.tokenVersion,
    csrfToken,
    uaHash,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(expiresAt).toISOString(),
  };

  await env.MEMET_SEO_KV.put(SESSION_KEY(tokenHash), JSON.stringify(session), {
    expirationTtl: SESSION_TTL_SECONDS,
  });

  const idxKey = USER_SESSIONS_KEY(user.id);
  const rawIdx = (await env.MEMET_SEO_KV.get(idxKey, 'json')) || [];
  // Prune stale/deleted session pointers before appending
  const aliveChecks = await Promise.all(
    rawIdx.slice(-25).map(async (h) => ((await env.MEMET_SEO_KV.get(SESSION_KEY(h))) ? h : null)),
  );
  const idx = aliveChecks.filter(Boolean);
  idx.push(tokenHash);
  // Retain at most 20 recent active session pointers
  await env.MEMET_SEO_KV.put(idxKey, JSON.stringify(idx.slice(-20)), {
    expirationTtl: SESSION_TTL_SECONDS,
  });

  return { token, tokenHash, session };
}

export async function revokeAllUserSessions(env, userId) {
  const idxKey = USER_SESSIONS_KEY(userId);
  const idx = (await env.MEMET_SEO_KV.get(idxKey, 'json')) || [];
  await Promise.all(idx.map((h) => env.MEMET_SEO_KV.delete(SESSION_KEY(h))));
  await env.MEMET_SEO_KV.delete(idxKey);
}

export async function authenticateRequest(request, env, options = { requireCsrf: false }) {
  if (options.requireCsrf && !isOriginAllowed(request, env)) {
    return { ok: false, response: errorResponse('ORIGIN_DENIED', 'Origin request tidak diizinkan.', 403) };
  }

  const cookies = parseCookies(request.headers.get('Cookie') || '');
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token || token.length < 20) {
    return { ok: false, response: errorResponse('UNAUTHORIZED', 'Sesi tidak ditemukan. Silakan login kembali.', 401) };
  }

  const tokenHash = await sha256Hex(token);
  const session = await env.MEMET_SEO_KV.get(SESSION_KEY(tokenHash), 'json');
  if (!session) {
    return { ok: false, response: errorResponse('UNAUTHORIZED', 'Sesi tidak valid atau sudah berakhir.', 401) };
  }

  if (Date.parse(session.expiresAt) <= Date.now()) {
    await env.MEMET_SEO_KV.delete(SESSION_KEY(tokenHash));
    return { ok: false, response: errorResponse('SESSION_EXPIRED', 'Sesi telah kedaluwarsa.', 401) };
  }

  const user = await env.MEMET_SEO_KV.get(USER_KEY(session.username), 'json');
  if (!user || user.id !== session.userId || user.tokenVersion !== session.tokenVersion) {
    await env.MEMET_SEO_KV.delete(SESSION_KEY(tokenHash));
    return { ok: false, response: errorResponse('SESSION_REVOKED', 'Sesi tidak lagi berlaku. Silakan login ulang.', 401) };
  }

  if (options.requireCsrf) {
    const providedCsrf = request.headers.get('X-CSRF-Token') || '';
    if (!providedCsrf || !timingSafeEqualString(providedCsrf, session.csrfToken)) {
      return { ok: false, response: errorResponse('CSRF_INVALID', 'Token CSRF tidak valid atau hilang.', 403) };
    }
  }

  return { ok: true, session, user, tokenHash };
}

async function tryBootstrapAdmin(env, username, password) {
  const adminUser = getAdminUsername(env);
  if (username !== adminUser) return null;

  const hasHash = Boolean(env?.ADMIN_BOOTSTRAP_HASH);
  const hasPlainSecret = Boolean(env?.ADMIN_BOOTSTRAP_PASSWORD);
  if (!hasHash && !hasPlainSecret) {
    return { notBootstrapped: true };
  }

  let verified = false;
  let storedPassword = null;

  if (hasHash) {
    try {
      const parsed = typeof env.ADMIN_BOOTSTRAP_HASH === 'string'
        ? JSON.parse(env.ADMIN_BOOTSTRAP_HASH)
        : env.ADMIN_BOOTSTRAP_HASH;
      verified = await verifyPassword(password, parsed);
      if (verified) storedPassword = parsed;
    } catch {
      return { invalidBootstrapConfig: true };
    }
  } else if (hasPlainSecret) {
    verified = timingSafeEqualString(password, String(env.ADMIN_BOOTSTRAP_PASSWORD));
    if (verified) {
      storedPassword = await hashPassword(password);
    }
  }

  if (!verified || !storedPassword) return { verified: false, checked: true };

  const now = new Date().toISOString();
  const user = {
    id: `usr_${adminUser}`,
    username: adminUser,
    role: 'owner',
    password: storedPassword,
    tokenVersion: 1,
    activeProjectId: null,
    createdAt: now,
    updatedAt: now,
    bootstrappedFromSecret: true,
  };

  await env.MEMET_SEO_KV.put(USER_KEY(adminUser), JSON.stringify(user));
  await appendActivity(env, user.id, 'auth.bootstrap', 'Akun owner berhasil diinisialisasi dari secret Worker.', 'auth');
  logEvent('auth.bootstrap', { username: adminUser });
  return user;
}

export async function handleLogin(request, env) {
  if (!isOriginAllowed(request, env)) {
    return errorResponse('ORIGIN_DENIED', 'Origin request tidak diizinkan.', 403);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const username = String(body.data.username || '').trim().toLowerCase();
  const password = typeof body.data.password === 'string' ? body.data.password : '';
  if (!username || !password || username.length > 64 || password.length > PASSWORD_MAX_LENGTH) {
    return errorResponse('INVALID_INPUT', 'Username dan password wajib diisi dengan benar.', 400);
  }

  const ipHash = await getClientIpHash(request);
  const rlUserKey = RL_USER_IP_KEY(ipHash, username);
  const rlIpKey = RL_IP_KEY(ipHash);

  const [failsUserIp, failsIp] = await Promise.all([
    getRateLimitCount(env, rlUserKey),
    getRateLimitCount(env, rlIpKey),
  ]);

  if (failsUserIp >= LOGIN_MAX_FAILS_PER_USER_IP || failsIp >= LOGIN_MAX_FAILS_PER_IP) {
    logEvent('auth.rate_limited', { ipHash, username });
    return errorResponse(
      'RATE_LIMITED',
      'Terlalu banyak percobaan login gagal. Coba kembali dalam 15 menit.',
      429,
      {},
      { 'Retry-After': String(LOGIN_RATE_LIMIT_WINDOW_SECONDS) },
    );
  }

  let user = await env.MEMET_SEO_KV.get(USER_KEY(username), 'json');
  let valid = false;

  if (!user) {
    const boot = await tryBootstrapAdmin(env, username, password);
    if (boot?.notBootstrapped) {
      return errorResponse(
        'AUTH_NOT_BOOTSTRAPPED',
        'Akun admin belum diinisialisasi. Pemilik sistem perlu mengatur secret ADMIN_BOOTSTRAP_PASSWORD atau ADMIN_BOOTSTRAP_HASH pada Worker memet-seo-api.',
        503,
      );
    }
    if (boot?.invalidBootstrapConfig) {
      return errorResponse(
        'BOOTSTRAP_CONFIG_ERROR',
        'Format secret ADMIN_BOOTSTRAP_HASH tidak valid.',
        500,
      );
    }
    if (boot && boot.id) {
      user = boot;
      valid = true;
    } else if (boot?.checked) {
      // Avoid double PBKDF2 hashing when bootstrap already executed verifyPassword
      valid = false;
    } else {
      // Constant-work verification against dummy hash to reduce enumeration timing leaks
      await verifyPassword(password, await getDummyHash());
      valid = false;
    }
  } else {
    valid = await verifyPassword(password, user.password);
  }

  if (!valid || !user) {
    await Promise.all([incrementRateLimit(env, rlUserKey), incrementRateLimit(env, rlIpKey)]);
    logEvent('auth.login_failed', { ipHash, username });
    return errorResponse('INVALID_CREDENTIALS', 'Username atau password salah.', 401);
  }

  await clearRateLimit(env, rlUserKey);
  const { token, session } = await createSession(env, user, request);
  await appendActivity(env, user.id, 'auth.login', 'Login berhasil ke workspace MEMET SEO TOOLS.', 'auth');
  logEvent('auth.login_success', { ipHash, userId: user.id });

  return jsonResponse(
    {
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        activeProjectId: user.activeProjectId || null,
        updatedAt: user.updatedAt,
      },
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
    },
    200,
    { 'Set-Cookie': buildSessionCookie(token, request) },
  );
}

export async function handleLogout(request, env) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  await env.MEMET_SEO_KV.delete(SESSION_KEY(auth.tokenHash));
  const idxKey = USER_SESSIONS_KEY(auth.user.id);
  const idx = (await env.MEMET_SEO_KV.get(idxKey, 'json')) || [];
  await env.MEMET_SEO_KV.put(
    idxKey,
    JSON.stringify(idx.filter((h) => h !== auth.tokenHash)),
    { expirationTtl: SESSION_TTL_SECONDS },
  );
  await appendActivity(env, auth.user.id, 'auth.logout', 'Pengguna keluar dari sesi workspace.', 'auth');
  logEvent('auth.logout', { userId: auth.user.id });

  return jsonResponse(
    { ok: true, message: 'Berhasil keluar dari sesi.' },
    200,
    { 'Set-Cookie': buildClearSessionCookie(request) },
  );
}

export async function handleMe(request, env) {
  const auth = await authenticateRequest(request, env, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  return jsonResponse({
    ok: true,
    user: {
      id: auth.user.id,
      username: auth.user.username,
      role: auth.user.role,
      activeProjectId: auth.user.activeProjectId || null,
      createdAt: auth.user.createdAt,
      updatedAt: auth.user.updatedAt,
    },
    csrfToken: auth.session.csrfToken,
    expiresAt: auth.session.expiresAt,
  });
}

export async function handleChangePassword(request, env) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const currentPassword = typeof body.data.currentPassword === 'string' ? body.data.currentPassword : '';
  const newPassword = typeof body.data.newPassword === 'string' ? body.data.newPassword : '';

  if (!currentPassword || !newPassword) {
    return errorResponse('INVALID_INPUT', 'Password saat ini dan password baru wajib diisi.', 400);
  }
  if (newPassword.length < PASSWORD_MIN_LENGTH || newPassword.length > PASSWORD_MAX_LENGTH) {
    return errorResponse(
      'WEAK_PASSWORD',
      `Password baru harus minimal ${PASSWORD_MIN_LENGTH} karakter (maks ${PASSWORD_MAX_LENGTH}).`,
      400,
    );
  }
  if (currentPassword === newPassword) {
    return errorResponse('SAME_PASSWORD', 'Password baru harus berbeda dari password saat ini.', 400);
  }

  const currentValid = await verifyPassword(currentPassword, auth.user.password);
  if (!currentValid) {
    logEvent('auth.password_change_failed', { userId: auth.user.id });
    return errorResponse('INVALID_CREDENTIALS', 'Password saat ini tidak sesuai.', 401);
  }

  const updatedUser = {
    ...auth.user,
    password: await hashPassword(newPassword),
    tokenVersion: (auth.user.tokenVersion || 1) + 1,
    updatedAt: new Date().toISOString(),
  };

  await env.MEMET_SEO_KV.put(USER_KEY(updatedUser.username), JSON.stringify(updatedUser));
  await revokeAllUserSessions(env, updatedUser.id);
  await appendActivity(env, updatedUser.id, 'auth.password_changed', 'Password diperbarui dan seluruh sesi lama dicabut.', 'auth');
  logEvent('auth.password_changed', { userId: updatedUser.id });

  return jsonResponse(
    {
      ok: true,
      message: 'Password berhasil diubah. Seluruh sesi telah diakhiri, silakan login ulang dengan password baru.',
      sessionsInvalidated: true,
    },
    200,
    { 'Set-Cookie': buildClearSessionCookie(request) },
  );
}

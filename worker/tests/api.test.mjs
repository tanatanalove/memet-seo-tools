import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { encryptJson, decryptJson, hashPassword, randomToken } from '../src/crypto.js';

function createMemoryKV() {
  const store = new Map();
  return {
    async get(key, type) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && entry.expiresAt <= Date.now()) {
        store.delete(key);
        return null;
      }
      if (type === 'json') return JSON.parse(entry.value);
      return entry.value;
    },
    async put(key, value, opts) {
      const expiresAt = opts?.expirationTtl ? Date.now() + opts.expirationTtl * 1000 : null;
      store.set(key, { value: String(value), expiresAt });
    },
    async delete(key) {
      store.delete(key);
    },
    _dump() {
      return Object.fromEntries([...store.entries()].map(([k, v]) => [k, v.value]));
    },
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

function req(path, { method = 'GET', body, cookie, csrf, origin = 'https://seo.memet.web.id', headers = {} } = {}) {
  const h = { Origin: origin, ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h.Cookie = cookie;
  if (csrf) h['X-CSRF-Token'] = csrf;
  return new Request(`https://seo.memet.web.id${path}`, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function extractCookiePair(res) {
  const sc = res.headers.get('Set-Cookie') || '';
  return sc.split(';')[0];
}

test('health endpoint reports unbootstrapped and unconfigured Google OAuth cleanly', async () => {
  const env = makeEnv();
  const res = await worker.fetch(req('/api/v1/health'), env);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.service, 'memet-seo-api');
  assert.equal(data.authBootstrapped, false);
  assert.equal(data.googleOAuthConfigured, false);
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
});

test('login fails with 503 when admin bootstrap secret is not set', async () => {
  const env = makeEnv();
  const res = await worker.fetch(req('/api/v1/auth/login', {
    method: 'POST',
    body: { username: 'awik', password: 'SomeStrongPassword123!' },
  }), env);
  assert.equal(res.status, 503);
  const data = await res.json();
  assert.equal(data.error.code, 'AUTH_NOT_BOOTSTRAPPED');
});

test('all protected endpoints reject unauthenticated access with 401', async () => {
  const env = makeEnv();
  const protectedEndpoints = [
    ['GET', '/api/v1/auth/me'],
    ['POST', '/api/v1/auth/logout'],
    ['POST', '/api/v1/auth/change-password'],
    ['GET', '/api/v1/dashboard/overview'],
    ['GET', '/api/v1/projects'],
    ['POST', '/api/v1/projects'],
    ['GET', '/api/v1/projects/prj_abcdef123'],
    ['DELETE', '/api/v1/projects/prj_abcdef123'],
    ['GET', '/api/v1/google/status'],
    ['GET', '/api/v1/google/properties'],
    ['GET', '/api/v1/google/search-analytics?startDate=2026-12-01&endDate=2026-12-28'],
    ['GET', '/api/v1/google/sitemaps'],
  ];
  for (const [method, path] of protectedEndpoints) {
    const res = await worker.fetch(req(path, { method, body: method === 'POST' ? {} : undefined }), env);
    assert.equal(res.status, 401, `Expected 401 for ${method} ${path}, got ${res.status}`);
  }
});

test('bootstrap login hashes password in KV, sets HttpOnly Secure SameSite cookie, and supports CSRF-guarded CRUD', async () => {
  const secretPw = 'TestOwnerPass!2026_Secure';
  const env = makeEnv({ ADMIN_BOOTSTRAP_PASSWORD: secretPw });

  // Wrong password first
  const badRes = await worker.fetch(req('/api/v1/auth/login', {
    method: 'POST',
    body: { username: 'awik', password: 'WrongPassword123' },
  }), env);
  assert.equal(badRes.status, 401);

  // Disallowed origin rejected
  const corsRes = await worker.fetch(req('/api/v1/auth/login', {
    method: 'POST',
    origin: 'https://evil.example.com',
    body: { username: 'awik', password: secretPw },
  }), env);
  assert.equal(corsRes.status, 403);

  // Valid bootstrap login
  const loginRes = await worker.fetch(req('/api/v1/auth/login', {
    method: 'POST',
    body: { username: 'awik', password: secretPw },
  }), env);
  assert.equal(loginRes.status, 200);
  const setCookie = loginRes.headers.get('Set-Cookie') || '';
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /Secure/i);
  assert.match(setCookie, /SameSite=Lax/i);
  const cookie = extractCookiePair(loginRes);
  const loginData = await loginRes.json();
  assert.equal(loginData.user.username, 'awik');
  assert.ok(loginData.csrfToken);

  // Ensure plaintext password is NEVER stored in KV
  const dumpStr = JSON.stringify(env.MEMET_SEO_KV._dump());
  assert.equal(dumpStr.includes(secretPw), false, 'Plaintext password leaked into KV!');
  assert.match(dumpStr, /PBKDF2-SHA256/);

  // Session check
  const meRes = await worker.fetch(req('/api/v1/auth/me', { cookie }), env);
  assert.equal(meRes.status, 200);
  const meData = await meRes.json();
  assert.equal(meData.user.username, 'awik');

  // CSRF check: missing token rejected
  const noCsrf = await worker.fetch(req('/api/v1/projects', {
    method: 'POST',
    cookie,
    body: { name: 'Memet Digital', domain: 'memet.web.id' },
  }), env);
  assert.equal(noCsrf.status, 403);
  assert.equal((await noCsrf.json()).error.code, 'CSRF_INVALID');

  // Domain validation: reject localhost and IP
  for (const invalidDomain of ['localhost', '127.0.0.1', 'http://192.168.1.1', 'not-a-domain']) {
    const inv = await worker.fetch(req('/api/v1/projects', {
      method: 'POST',
      cookie,
      csrf: loginData.csrfToken,
      body: { name: 'Invalid Site', domain: invalidDomain },
    }), env);
    assert.equal(inv.status, 400, `Expected 400 for domain ${invalidDomain}`);
  }

  // Create valid project
  const createRes = await worker.fetch(req('/api/v1/projects', {
    method: 'POST',
    cookie,
    csrf: loginData.csrfToken,
    body: { name: 'Memet Digital', domain: 'https://MEMET.WEB.ID/path' },
  }), env);
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.project.domain, 'memet.web.id');
  assert.equal(created.project.crawlingEnabled, false);
  assert.equal(created.project.dataStatus, 'NOT_CONNECTED');

  // Duplicate rejected
  const dupRes = await worker.fetch(req('/api/v1/projects', {
    method: 'POST',
    cookie,
    csrf: loginData.csrfToken,
    body: { name: 'Duplicate', domain: 'memet.web.id' },
  }), env);
  assert.equal(dupRes.status, 409);

  // Dashboard overview reflects real project count and NOT_CONNECTED GSC metrics (no fabricated numbers)
  const ovRes = await worker.fetch(req('/api/v1/dashboard/overview', { cookie }), env);
  assert.equal(ovRes.status, 200);
  const ov = await ovRes.json();
  assert.equal(ov.metrics.totalWebsites.value, 1);
  assert.equal(ov.metrics.totalWebsites.source, 'LIVE');
  assert.equal(ov.metrics.organicClicks.value, null);
  assert.equal(ov.metrics.organicClicks.source, 'NOT_CONNECTED');
  assert.equal(ov.gscStatus, 'OAUTH_NOT_CONFIGURED');

  // Google status & properties return clean unconfigured state (zero fake properties)
  const gs = await (await worker.fetch(req('/api/v1/google/status', { cookie }), env)).json();
  assert.equal(gs.configured, false);
  assert.equal(gs.connected, false);
  assert.equal(gs.mode, 'read_only');
  const gp = await (await worker.fetch(req('/api/v1/google/properties', { cookie }), env)).json();
  assert.deepEqual(gp.properties, []);

  // Delete project
  const delRes = await worker.fetch(req(`/api/v1/projects/${created.project.id}`, {
    method: 'DELETE',
    cookie,
    csrf: loginData.csrfToken,
  }), env);
  assert.equal(delRes.status, 200);

  // Logout invalidates session
  const logoutRes = await worker.fetch(req('/api/v1/auth/logout', {
    method: 'POST',
    cookie,
    csrf: loginData.csrfToken,
  }), env);
  assert.equal(logoutRes.status, 200);
  const afterLogout = await worker.fetch(req('/api/v1/auth/me', { cookie }), env);
  assert.equal(afterLogout.status, 401);
});

test('project isolation prevents user B from reading or deleting user A project', async () => {
  const env = makeEnv();
  const pwHashA = await hashPassword('PasswordA!2026');
  const pwHashB = await hashPassword('PasswordB!2026');
  const now = new Date().toISOString();
  await env.MEMET_SEO_KV.put('user:awik', JSON.stringify({ id: 'usr_awik', username: 'awik', role: 'owner', password: pwHashA, tokenVersion: 1, createdAt: now, updatedAt: now }));
  await env.MEMET_SEO_KV.put('user:editor', JSON.stringify({ id: 'usr_editor', username: 'editor', role: 'member', password: pwHashB, tokenVersion: 1, createdAt: now, updatedAt: now }));

  const loginA = await worker.fetch(req('/api/v1/auth/login', { method: 'POST', body: { username: 'awik', password: 'PasswordA!2026' } }), env);
  const cookieA = extractCookiePair(loginA);
  const csrfA = (await loginA.json()).csrfToken;

  const loginB = await worker.fetch(req('/api/v1/auth/login', { method: 'POST', body: { username: 'editor', password: 'PasswordB!2026' } }), env);
  const cookieB = extractCookiePair(loginB);
  const csrfB = (await loginB.json()).csrfToken;

  const createA = await worker.fetch(req('/api/v1/projects', {
    method: 'POST',
    cookie: cookieA,
    csrf: csrfA,
    body: { name: 'Private A', domain: 'private-a.example.com' },
  }), env);
  const projectId = (await createA.json()).project.id;

  const listB = await (await worker.fetch(req('/api/v1/projects', { cookie: cookieB }), env)).json();
  assert.equal(listB.total, 0);

  const getB = await worker.fetch(req(`/api/v1/projects/${projectId}`, { cookie: cookieB }), env);
  assert.equal(getB.status, 404);

  const delB = await worker.fetch(req(`/api/v1/projects/${projectId}`, { method: 'DELETE', cookie: cookieB, csrf: csrfB }), env);
  assert.equal(delB.status, 404);
});

test('password change invalidates all active sessions and prevents old password reuse', async () => {
  const oldPw = 'InitialPass!2026';
  const newPw = 'UpdatedPass!2027_X';
  const env = makeEnv({ ADMIN_BOOTSTRAP_HASH: JSON.stringify(await hashPassword(oldPw)) });

  const s1 = await worker.fetch(req('/api/v1/auth/login', { method: 'POST', body: { username: 'awik', password: oldPw } }), env);
  const c1 = extractCookiePair(s1);
  const csrf1 = (await s1.json()).csrfToken;

  const s2 = await worker.fetch(req('/api/v1/auth/login', { method: 'POST', body: { username: 'awik', password: oldPw } }), env);
  const c2 = extractCookiePair(s2);

  // Change password via session 1
  const chRes = await worker.fetch(req('/api/v1/auth/change-password', {
    method: 'POST',
    cookie: c1,
    csrf: csrf1,
    body: { currentPassword: oldPw, newPassword: newPw },
  }), env);
  assert.equal(chRes.status, 200);

  // Both session 1 and session 2 must now be invalidated
  assert.equal((await worker.fetch(req('/api/v1/auth/me', { cookie: c1 }), env)).status, 401);
  assert.equal((await worker.fetch(req('/api/v1/auth/me', { cookie: c2 }), env)).status, 401);

  // Old password rejected, new password accepted
  assert.equal((await worker.fetch(req('/api/v1/auth/login', { method: 'POST', body: { username: 'awik', password: oldPw } }), env)).status, 401);
  assert.equal((await worker.fetch(req('/api/v1/auth/login', { method: 'POST', body: { username: 'awik', password: newPw } }), env)).status, 200);
});

test('login rate limiting returns 429 after 5 failed attempts', async () => {
  const env = makeEnv({ ADMIN_BOOTSTRAP_PASSWORD: 'CorrectPassword!2026' });
  const ip = '203.0.113.42';
  for (let i = 0; i < 5; i++) {
    const r = await worker.fetch(req('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': ip },
      body: { username: 'awik', password: `wrong-${i}` },
    }), env);
    assert.equal(r.status, 401);
  }
  const blocked = await worker.fetch(req('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': ip },
    body: { username: 'awik', password: 'CorrectPassword!2026' },
  }), env);
  assert.equal(blocked.status, 429);
  assert.ok(blocked.headers.get('Retry-After'));
});

test('AES-256-GCM encryption roundtrip protects Google OAuth tokens', async () => {
  const key = randomToken(32);
  const original = { accessToken: 'ya29.sample', refreshToken: '1//sample-refresh', scope: 'webmasters.readonly' };
  const enc = await encryptJson(original, key);
  assert.equal(JSON.stringify(enc).includes('ya29.sample'), false);
  const dec = await decryptJson(enc, key);
  assert.deepEqual(dec, original);
});

import { MAX_PROJECTS_PER_USER } from './config.js';
import { randomToken } from './crypto.js';
import { errorResponse, jsonResponse, logEvent, readJsonBody, sanitizeText } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';

const PROJECT_KEY = (id) => `project:${id}`;
const USER_PROJECTS_KEY = (userId) => `user_projects:${userId}`;
const USER_KEY = (username) => `user:${username.toLowerCase()}`;

export function normalizeAndValidateDomain(rawInput) {
  if (typeof rawInput !== 'string') return { ok: false, message: 'Domain wajib berupa teks.' };
  let value = rawInput.trim().toLowerCase();
  if (!value) return { ok: false, message: 'Domain utama wajib diisi.' };

  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`;
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, message: 'Format domain atau URL tidak valid.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, message: 'Domain tidak boleh memuat kredensial.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, message: 'Protokol URL harus http atau https.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, message: 'Gunakan domain publik yang valid (bukan localhost/internal).' };
  }
  // Reject IPv4 and IPv6 literals
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    return { ok: false, message: 'Alamat IP tidak diizinkan. Masukkan nama domain.' };
  }
  // Strict FQDN validation
  const fqdnRegex = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
  if (!fqdnRegex.test(host)) {
    return { ok: false, message: 'Nama domain tidak valid (contoh: memet.web.id).' };
  }

  return { ok: true, domain: host, url: `https://${host}` };
}

export async function listUserProjects(env, userId) {
  const ids = (await env.MEMET_SEO_KV.get(USER_PROJECTS_KEY(userId), 'json')) || [];
  const items = await Promise.all(ids.map((id) => env.MEMET_SEO_KV.get(PROJECT_KEY(id), 'json')));
  return items
    .filter((p) => p && p.ownerId === userId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function handleListProjects(request, env) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const projects = await listUserProjects(env, auth.user.id);
  return jsonResponse({
    ok: true,
    projects,
    activeProjectId: auth.user.activeProjectId || (projects[0]?.id ?? null),
    total: projects.length,
  });
}

export async function handleCreateProject(request, env) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const name = sanitizeText(body.data.name, 80);
  if (name.length < 2) {
    return errorResponse('INVALID_NAME', 'Nama proyek minimal 2 karakter (maks 80).', 400);
  }

  const domainCheck = normalizeAndValidateDomain(body.data.domain);
  if (!domainCheck.ok) {
    return errorResponse('INVALID_DOMAIN', domainCheck.message, 400);
  }

  const existing = await listUserProjects(env, auth.user.id);
  if (existing.length >= MAX_PROJECTS_PER_USER) {
    return errorResponse('LIMIT_REACHED', `Maksimal ${MAX_PROJECTS_PER_USER} proyek per akun.`, 400);
  }
  if (existing.some((p) => p.domain === domainCheck.domain)) {
    return errorResponse('DUPLICATE_DOMAIN', `Domain ${domainCheck.domain} sudah terdaftar di akun Anda.`, 409);
  }

  const now = new Date().toISOString();
  const project = {
    id: `prj_${randomToken(9)}`,
    ownerId: auth.user.id,
    name,
    domain: domainCheck.domain,
    url: domainCheck.url,
    verificationStatus: 'PENDING_VERIFICATION',
    googleConnected: false,
    gscProperty: null,
    crawlingEnabled: false,
    dataStatus: 'NOT_CONNECTED',
    createdAt: now,
    updatedAt: now,
  };

  await env.MEMET_SEO_KV.put(PROJECT_KEY(project.id), JSON.stringify(project));
  const ids = existing.map((p) => p.id);
  ids.unshift(project.id);
  await env.MEMET_SEO_KV.put(USER_PROJECTS_KEY(auth.user.id), JSON.stringify(ids));

  if (!auth.user.activeProjectId) {
    const updatedUser = { ...auth.user, activeProjectId: project.id, updatedAt: now };
    await env.MEMET_SEO_KV.put(USER_KEY(auth.user.username), JSON.stringify(updatedUser));
  }

  await appendActivity(env, auth.user.id, 'project.created', `Menambahkan proyek ${project.name} (${project.domain}).`, 'projects');
  logEvent('project.created', { userId: auth.user.id, projectId: project.id, domain: project.domain });

  return jsonResponse({ ok: true, project }, 201);
}

export async function handleGetProject(request, env, projectId) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  return jsonResponse({
    ok: true,
    project,
    performanceSummary: {
      dataStatus: project.gscProperty && project.googleConnected ? 'CONNECTED' : 'NOT_CONNECTED',
      metrics: null,
      note: 'Hubungkan Google Search Console (read-only) untuk menampilkan data performa resmi domain ini.',
    },
  });
}

export async function handleSelectActiveProject(request, env, projectId) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const updatedUser = { ...auth.user, activeProjectId: project.id, updatedAt: new Date().toISOString() };
  await env.MEMET_SEO_KV.put(USER_KEY(auth.user.username), JSON.stringify(updatedUser));
  return jsonResponse({ ok: true, activeProjectId: project.id });
}

export async function handleDeleteProject(request, env, projectId) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  await env.MEMET_SEO_KV.delete(PROJECT_KEY(projectId));
  // Clean up project-scoped cached reports and history
  await Promise.all([
    env.MEMET_SEO_KV.delete(`sitemap_latest:${projectId}`),
    env.MEMET_SEO_KV.delete(`ratelimit:sitemap:${projectId}`),
    env.MEMET_SEO_KV.delete(`inspect_history:${projectId}`),
    env.MEMET_SEO_KV.delete(`image_audit_latest:${projectId}`),
    env.MEMET_SEO_KV.delete(`ratelimit:image_audit:${projectId}`),
    env.MEMET_SEO_KV.delete(`cache:traffic:${projectId}`),
    env.MEMET_SEO_KV.delete(`articles:${projectId}`),
  ]);
  const ids = (await env.MEMET_SEO_KV.get(USER_PROJECTS_KEY(auth.user.id), 'json')) || [];
  const nextIds = ids.filter((id) => id !== projectId);
  await env.MEMET_SEO_KV.put(USER_PROJECTS_KEY(auth.user.id), JSON.stringify(nextIds));

  if (auth.user.activeProjectId === projectId) {
    const updatedUser = {
      ...auth.user,
      activeProjectId: nextIds[0] || null,
      updatedAt: new Date().toISOString(),
    };
    await env.MEMET_SEO_KV.put(USER_KEY(auth.user.username), JSON.stringify(updatedUser));
  }

  await appendActivity(env, auth.user.id, 'project.deleted', `Menghapus proyek ${project.name} (${project.domain}).`, 'projects');
  logEvent('project.deleted', { userId: auth.user.id, projectId });

  return jsonResponse({ ok: true, deletedId: projectId });
}

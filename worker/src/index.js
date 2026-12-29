import { API_VERSION, SERVICE_NAME } from './config.js';
import { errorResponse, jsonResponse, logEvent } from './http.js';
import {
  handleChangePassword,
  handleLogin,
  handleLogout,
  handleMe,
  isAuthBootstrapped,
} from './auth.js';
import {
  handleCreateProject,
  handleDeleteProject,
  handleGetProject,
  handleListProjects,
  handleSelectActiveProject,
} from './projects.js';
import {
  getGoogleConfigStatus,
  handleGoogleDisconnect,
  handleGoogleOAuthCallback,
  handleGoogleOAuthStart,
  handleGoogleProperties,
  handleGoogleSearchAnalytics,
  handleGoogleSelectProperty,
  handleGoogleSitemaps,
  handleGoogleStatus,
} from './google.js';
import { handleDashboardOverview } from './dashboard.js';
import { handleAnalyzeSitemap, handleGetLatestSitemap } from './sitemap.js';
import { handleIndexCheck, handleIndexHistory } from './index-checker.js';

export async function routeRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();

  // Reject OPTIONS preflight cleanly (same-origin architecture; no wildcard CORS)
  if (method === 'OPTIONS') {
    return errorResponse('METHOD_NOT_ALLOWED', 'Preflight lintas-origin tidak diaktifkan.', 405);
  }

  // Health endpoint (non-sensitive liveness only)
  if (method === 'GET' && (path === '/api/v1/health' || path === '/api/health')) {
    const [authBootstrapped, gsc] = await Promise.all([
      isAuthBootstrapped(env),
      Promise.resolve(getGoogleConfigStatus(env)),
    ]);
    return jsonResponse({
      ok: true,
      service: SERVICE_NAME,
      version: env?.API_VERSION || API_VERSION,
      authBootstrapped,
      googleOAuthConfigured: gsc.configured,
      timestamp: new Date().toISOString(),
    });
  }

  // Auth routes
  if (method === 'POST' && path === '/api/v1/auth/login') return handleLogin(request, env);
  if (method === 'POST' && path === '/api/v1/auth/logout') return handleLogout(request, env);
  if (method === 'GET' && path === '/api/v1/auth/me') return handleMe(request, env);
  if (method === 'POST' && path === '/api/v1/auth/change-password') return handleChangePassword(request, env);

  // Dashboard
  if (method === 'GET' && path === '/api/v1/dashboard/overview') return handleDashboardOverview(request, env);

  // Projects CRUD
  if (method === 'GET' && path === '/api/v1/projects') return handleListProjects(request, env);
  if (method === 'POST' && path === '/api/v1/projects') return handleCreateProject(request, env);

  const sitemapAnalyzeMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/sitemap\/analyze$/);
  if (method === 'POST' && sitemapAnalyzeMatch) return handleAnalyzeSitemap(request, env, sitemapAnalyzeMatch[1]);

  const sitemapLatestMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/sitemap\/latest$/);
  if (method === 'GET' && sitemapLatestMatch) return handleGetLatestSitemap(request, env, sitemapLatestMatch[1]);

  const indexCheckMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/index-check$/);
  if (method === 'POST' && indexCheckMatch) return handleIndexCheck(request, env, indexCheckMatch[1]);

  const indexHistoryMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/index-history$/);
  if (method === 'GET' && indexHistoryMatch) return handleIndexHistory(request, env, indexHistoryMatch[1]);

  const selectMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/select$/);
  if (method === 'POST' && selectMatch) return handleSelectActiveProject(request, env, selectMatch[1]);

  const projectMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})$/);
  if (projectMatch) {
    if (method === 'GET') return handleGetProject(request, env, projectMatch[1]);
    if (method === 'DELETE') return handleDeleteProject(request, env, projectMatch[1]);
  }

  // Google Search Console read-only foundation
  if (method === 'GET' && path === '/api/v1/google/status') return handleGoogleStatus(request, env);
  if (method === 'GET' && path === '/api/v1/google/oauth/start') return handleGoogleOAuthStart(request, env);
  if (method === 'GET' && path === '/api/v1/google/oauth/callback') return handleGoogleOAuthCallback(request, env);
  if (method === 'GET' && path === '/api/v1/google/properties') return handleGoogleProperties(request, env);
  if (method === 'POST' && path === '/api/v1/google/select-property') return handleGoogleSelectProperty(request, env);
  if (method === 'POST' && path === '/api/v1/google/disconnect') return handleGoogleDisconnect(request, env);
  if (method === 'GET' && path === '/api/v1/google/search-analytics') return handleGoogleSearchAnalytics(request, env);
  if (method === 'GET' && path === '/api/v1/google/sitemaps') return handleGoogleSitemaps(request, env);

  return errorResponse('NOT_FOUND', 'Endpoint API tidak ditemukan.', 404);
}

export default {
  async fetch(request, env) {
    const start = Date.now();
    const url = new URL(request.url);
    try {
      const response = await routeRequest(request, env);
      logEvent('http.request', {
        method: request.method,
        path: url.pathname,
        status: response.status,
        durationMs: Date.now() - start,
      });
      return response;
    } catch (err) {
      logEvent('http.error', {
        method: request.method,
        path: url.pathname,
        errorName: err?.name || 'Error',
        durationMs: Date.now() - start,
      });
      return errorResponse('INTERNAL_ERROR', 'Terjadi kesalahan internal server.', 500);
    }
  },
};

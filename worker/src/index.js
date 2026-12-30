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
import { handleIndexCheck, handleIndexDiagnose, handleIndexHistory } from './index-checker.js';
import { handleSiteAuditGet, handleSiteAuditScan } from './site-audit.js';
import { handleImageAudit, handleImageOverview } from './image-intel.js';
import { handleKeywordCluster, handleKeywordGscMining, handleKeywordResearch, handleKeywordStatus } from './keywords.js';
import { handleTrafficIntelligence } from './traffic.js';
import {
  handleArticleBrief,
  handleArticleGenerate,
  handleArticleStatus,
  handleDeleteArticleDraft,
  handleListArticles,
  handleSaveArticleDraft,
} from './articles.js';
import {
  handleAutoFixSeo,
  handleAutopilotDiscover,
  handleAutopilotImageProxy,
  handleAutopilotPollJob,
  handleAutopilotMergeSection,
  handleAutopilotStartExpand,
  handleAutopilotStartImage,
  handleAutopilotStartRepair,
  handleAutopilotStartText,
  handleAutopilotStatus,
} from './autopilot.js';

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

  const indexDiagMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/index-diagnose$/);
  if (method === 'POST' && indexDiagMatch) return handleIndexDiagnose(request, env, indexDiagMatch[1]);

  // Phase 7 — Full-Site Auto-Discovery & Comprehensive SEO Audit Hub
  const siteAuditScanMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/site-audit\/scan$/);
  if (method === 'POST' && siteAuditScanMatch) return handleSiteAuditScan(request, env, siteAuditScanMatch[1]);

  const siteAuditGetMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/site-audit$/);
  if (method === 'GET' && siteAuditGetMatch) return handleSiteAuditGet(request, env, siteAuditGetMatch[1]);

  const indexHistoryMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/index-history$/);
  if (method === 'GET' && indexHistoryMatch) return handleIndexHistory(request, env, indexHistoryMatch[1]);

  // Phase 3.4 — Google Image Index Intelligence
  const imgOverviewMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/images\/overview$/);
  if (method === 'GET' && imgOverviewMatch) return handleImageOverview(request, env, imgOverviewMatch[1]);

  const imgAuditMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/images\/audit$/);
  if (method === 'POST' && imgAuditMatch) return handleImageAudit(request, env, imgAuditMatch[1]);

  // Phase 3.5 — Advanced Keyword Research
  const kwStatusMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/keywords\/status$/);
  if (method === 'GET' && kwStatusMatch) return handleKeywordStatus(request, env, kwStatusMatch[1]);

  const kwResearchMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/keywords\/research$/);
  if (method === 'POST' && kwResearchMatch) return handleKeywordResearch(request, env, kwResearchMatch[1]);

  const kwMineMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/keywords\/gsc-mining$/);
  if (method === 'GET' && kwMineMatch) return handleKeywordGscMining(request, env, kwMineMatch[1]);

  const kwClusterMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/keywords\/cluster$/);
  if (method === 'POST' && kwClusterMatch) return handleKeywordCluster(request, env, kwClusterMatch[1]);

  // Phase 3.6 — Organic Traffic Intelligence
  const trafficMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/traffic\/intelligence$/);
  if (method === 'GET' && trafficMatch) return handleTrafficIntelligence(request, env, trafficMatch[1]);

  // Phase 3.7 — SEO Article Generator
  const artStatusMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/articles\/status$/);
  if (method === 'GET' && artStatusMatch) return handleArticleStatus(request, env, artStatusMatch[1]);

  const artBriefMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/articles\/brief$/);
  if (method === 'POST' && artBriefMatch) return handleArticleBrief(request, env, artBriefMatch[1]);

  const artGenMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/articles\/generate$/);
  if (method === 'POST' && artGenMatch) return handleArticleGenerate(request, env, artGenMatch[1]);

  const artItemMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/articles\/([A-Za-z0-9_-]{6,48})$/);
  if (method === 'DELETE' && artItemMatch) return handleDeleteArticleDraft(request, env, artItemMatch[1], artItemMatch[2]);

  const artListMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/articles$/);
  if (artListMatch) {
    if (method === 'GET') return handleListArticles(request, env, artListMatch[1]);
    if (method === 'POST') return handleSaveArticleDraft(request, env, artListMatch[1]);
  }

  // Phase 5 — Autonomous SEO Autopilot (Google Suggest ID + CET AI Qwen 14B + FLUX/Z-Image + Auto-Fix)
  const autoFixMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/articles\/autofix$/);
  if (method === 'POST' && autoFixMatch) return handleAutoFixSeo(request, env, autoFixMatch[1]);

  const apStatusMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/autopilot\/status$/);
  if (method === 'GET' && apStatusMatch) return handleAutopilotStatus(request, env, apStatusMatch[1]);

  const apDiscoverMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/autopilot\/discover$/);
  if (method === 'POST' && apDiscoverMatch) return handleAutopilotDiscover(request, env, apDiscoverMatch[1]);

  const apTextMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/autopilot\/start-text$/);
  if (method === 'POST' && apTextMatch) return handleAutopilotStartText(request, env, apTextMatch[1]);

  const apRepairMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/autopilot\/repair-text$/);
  if (method === 'POST' && apRepairMatch) return handleAutopilotStartRepair(request, env, apRepairMatch[1]);

  const apExpandMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/autopilot\/expand-section$/);
  if (method === 'POST' && apExpandMatch) return handleAutopilotStartExpand(request, env, apExpandMatch[1]);

  const apMergeMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/autopilot\/merge-section$/);
  if (method === 'POST' && apMergeMatch) return handleAutopilotMergeSection(request, env, apMergeMatch[1]);

  const apImgMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/autopilot\/start-image$/);
  if (method === 'POST' && apImgMatch) return handleAutopilotStartImage(request, env, apImgMatch[1]);

  const apPollMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/autopilot\/poll\/([A-Za-z0-9_-]{4,80})$/);
  if (method === 'GET' && apPollMatch) return handleAutopilotPollJob(request, env, apPollMatch[1], apPollMatch[2]);

  const apProxyMatch = path.match(/^\/api\/v1\/projects\/([A-Za-z0-9_-]{6,48})\/autopilot\/image-proxy$/);
  if (method === 'GET' && apProxyMatch) return handleAutopilotImageProxy(request, env, apProxyMatch[1]);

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

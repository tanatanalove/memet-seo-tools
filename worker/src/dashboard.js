import { jsonResponse } from './http.js';
import { authenticateRequest, getActivity } from './auth.js';
import { listUserProjects } from './projects.js';
import { getGoogleConfigStatus } from './google.js';

export async function handleDashboardOverview(request, env) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const [projects, activity] = await Promise.all([
    listUserProjects(env, auth.user.id),
    getActivity(env, auth.user.id),
  ]);

  const gscConfig = getGoogleConfigStatus(env);
  const gscTokensStored = Boolean(await env.MEMET_SEO_KV.get(`gsc_tokens:${auth.user.id}`));
  const activeProject = projects.find((p) => p.id === auth.user.activeProjectId) || projects[0] || null;
  const gscStatus = !gscConfig.configured
    ? 'OAUTH_NOT_CONFIGURED'
    : gscTokensStored
      ? 'CONNECTED'
      : 'NOT_CONNECTED';

  // STRICT HONESTY: Never fabricate live SEO metrics. Only registeredProjects is LIVE from KV.
  return jsonResponse({
    ok: true,
    generatedAt: new Date().toISOString(),
    activeProject,
    gscStatus,
    metrics: {
      totalWebsites: { value: projects.length, source: 'LIVE', label: 'Terdaftar di Workspace' },
      totalUrlsDiscovered: { value: null, source: 'NOT_CONNECTED', label: 'Memerlukan GSC' },
      indexedUrls: { value: null, source: 'NOT_CONNECTED', label: 'Memerlukan GSC' },
      notIndexedUrls: { value: null, source: 'NOT_CONNECTED', label: 'Memerlukan GSC' },
      organicClicks: { value: null, source: 'NOT_CONNECTED', label: 'Memerlukan GSC' },
      organicImpressions: { value: null, source: 'NOT_CONNECTED', label: 'Memerlukan GSC' },
      averageCtr: { value: null, source: 'NOT_CONNECTED', label: 'Memerlukan GSC' },
      averagePosition: { value: null, source: 'NOT_CONNECTED', label: 'Memerlukan GSC' },
      keywordOpportunities: { value: null, source: 'NOT_CONNECTED', label: 'Modul Segera Hadir' },
    },
    recentActivity: activity.slice(0, 12),
    projectsCount: projects.length,
  });
}

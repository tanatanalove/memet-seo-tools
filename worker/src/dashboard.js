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

  // Pull real cached/on-demand data for the active project (NEVER fabricate metrics)
  let sitemapReport = null;
  let inspectHistory = [];
  let trafficCache = null;

  if (activeProject) {
    const [sm, ih, tr] = await Promise.all([
      env.MEMET_SEO_KV.get(`sitemap_latest:${activeProject.id}`, 'json'),
      env.MEMET_SEO_KV.get(`inspect_history:${activeProject.id}`, 'json'),
      env.MEMET_SEO_KV.get(`cache:traffic:${activeProject.id}`, 'json'),
    ]);
    sitemapReport = sm || null;
    inspectHistory = Array.isArray(ih) ? ih : [];
    trafficCache = tr && tr.property === activeProject.gscProperty ? tr : null;
  }

  const inspectedCount = inspectHistory.length;
  const indexedCount = inspectHistory.filter((i) => i.verdict === 'PASS').length;
  const notIndexedCount = inspectHistory.filter((i) => i.verdict && i.verdict !== 'PASS').length;
  const summary = trafficCache?.insights?.currentSummary || null;
  const strikingCount = trafficCache?.insights?.strikingDistance?.length ?? 0;
  const ctrOppCount = trafficCache?.insights?.ctrOpportunities?.length ?? 0;

  return jsonResponse({
    ok: true,
    generatedAt: new Date().toISOString(),
    activeProject,
    gscStatus,
    metrics: {
      totalWebsites: {
        value: projects.length,
        source: 'LIVE',
        label: 'Terdaftar di Workspace',
      },
      totalUrlsDiscovered: sitemapReport
        ? {
            value: sitemapReport.totals?.urlCount ?? 0,
            source: 'LIVE',
            label: `Dari Sitemap Analyzer (${sitemapReport.totals?.filesAnalyzed ?? 0} file)`,
          }
        : {
            value: null,
            source: 'NOT_CONNECTED',
            label: 'Jalankan Sitemap Analyzer',
          },
      indexedUrls: inspectedCount > 0
        ? {
            value: indexedCount,
            source: 'LIVE',
            label: `Dari ${inspectedCount} URL diperiksa (GSC)`,
          }
        : {
            value: null,
            source: 'NOT_CONNECTED',
            label: gscStatus === 'CONNECTED' ? 'Periksa URL di Index Checker' : 'Memerlukan GSC',
          },
      notIndexedUrls: inspectedCount > 0
        ? {
            value: notIndexedCount,
            source: 'LIVE',
            label: `Dari ${inspectedCount} URL diperiksa (GSC)`,
          }
        : {
            value: null,
            source: 'NOT_CONNECTED',
            label: gscStatus === 'CONNECTED' ? 'Periksa URL di Index Checker' : 'Memerlukan GSC',
          },
      organicClicks: summary
        ? {
            value: summary.clicks,
            source: 'LIVE',
            label: `GSC 28 hari (${trafficCache.period?.current?.startDate ?? ''})`,
          }
        : {
            value: null,
            source: 'NOT_CONNECTED',
            label: gscStatus === 'CONNECTED' ? 'Buka Organic Traffic' : 'Memerlukan GSC',
          },
      organicImpressions: summary
        ? {
            value: summary.impressions,
            source: 'LIVE',
            label: `GSC 28 hari (${trafficCache.period?.current?.endDate ?? ''})`,
          }
        : {
            value: null,
            source: 'NOT_CONNECTED',
            label: gscStatus === 'CONNECTED' ? 'Buka Organic Traffic' : 'Memerlukan GSC',
          },
      averageCtr: summary
        ? {
            value: `${(summary.ctr * 100).toFixed(2)}%`,
            source: 'LIVE',
            label: 'GSC 28 hari (read-only)',
          }
        : {
            value: null,
            source: 'NOT_CONNECTED',
            label: gscStatus === 'CONNECTED' ? 'Buka Organic Traffic' : 'Memerlukan GSC',
          },
      averagePosition: summary
        ? {
            value: summary.position !== null ? summary.position.toFixed(1) : '—',
            source: 'LIVE',
            label: 'GSC 28 hari (rata-rata)',
          }
        : {
            value: null,
            source: 'NOT_CONNECTED',
            label: gscStatus === 'CONNECTED' ? 'Buka Organic Traffic' : 'Memerlukan GSC',
          },
      keywordOpportunities: trafficCache
        ? {
            value: strikingCount + ctrOppCount,
            source: 'LIVE',
            label: `${strikingCount} striking distance · ${ctrOppCount} CTR`,
          }
        : {
            value: null,
            source: 'NOT_CONNECTED',
            label: gscStatus === 'CONNECTED' ? 'Buka Organic Traffic' : 'Memerlukan GSC',
          },
    },
    recentActivity: activity.slice(0, 12),
    projectsCount: projects.length,
  });
}

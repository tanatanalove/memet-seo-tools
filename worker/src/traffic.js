import { GSC_API_BASE, TRAFFIC_CACHE_TTL } from './config.js';
import { errorResponse, jsonResponse } from './http.js';
import { authenticateRequest } from './auth.js';
import { getValidGscSession } from './google.js';

const PROJECT_KEY = (id) => `project:${id}`;
const TRAFFIC_CACHE_KEY = (projectId) => `cache:traffic:${projectId}`;

function isoDaysAgo(days) {
  return new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
}

function summarizeRows(rows) {
  let clicks = 0;
  let impressions = 0;
  let weightedPos = 0;
  for (const r of rows || []) {
    const c = Number(r.clicks || 0);
    const imp = Number(r.impressions || 0);
    const pos = Number(r.position || 0);
    clicks += c;
    impressions += imp;
    weightedPos += pos * imp;
  }
  const ctr = impressions > 0 ? clicks / impressions : 0;
  const position = impressions > 0 ? weightedPos / impressions : null;
  return { clicks, impressions, ctr, position };
}

function expectedCtrForPosition(pos) {
  if (pos <= 1.5) return 0.28;
  if (pos <= 3.5) return 0.12;
  if (pos <= 5.5) return 0.06;
  if (pos <= 10.5) return 0.03;
  return 0.01;
}

/**
 * Compute real SEO intelligence from GSC Search Analytics rows.
 */
export function computeTrafficInsights({ currentQueryRows = [], prevQueryRows = [], currentPageRows = [], prevPageRows = [], trendRows = [] }) {
  const currentSummary = summarizeRows(trendRows.length > 0 ? trendRows : currentQueryRows);
  const prevSummary = summarizeRows(prevQueryRows);

  const delta = {
    clicks: currentSummary.clicks - prevSummary.clicks,
    clicksPct: prevSummary.clicks > 0 ? ((currentSummary.clicks - prevSummary.clicks) / prevSummary.clicks) * 100 : null,
    impressions: currentSummary.impressions - prevSummary.impressions,
    impressionsPct: prevSummary.impressions > 0 ? ((currentSummary.impressions - prevSummary.impressions) / prevSummary.impressions) * 100 : null,
    ctrDelta: currentSummary.ctr - prevSummary.ctr,
    positionDelta: currentSummary.position !== null && prevSummary.position !== null
      ? currentSummary.position - prevSummary.position
      : null,
  };

  // Striking distance: position 4.5 - 20.5 with impressions
  const strikingDistance = currentQueryRows
    .filter((r) => typeof r.position === 'number' && r.position >= 4.5 && r.position <= 20.5 && (r.impressions || 0) >= 5)
    .map((r) => ({
      query: r.keys?.[0] || '',
      clicks: r.clicks || 0,
      impressions: r.impressions || 0,
      ctr: r.ctr || 0,
      position: Number(r.position.toFixed(2)),
    }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 20);

  // CTR optimization opportunities: top-10 queries with CTR well below expected bracket
  const ctrOpportunities = currentQueryRows
    .filter((r) => {
      if (typeof r.position !== 'number' || r.position > 10.5 || (r.impressions || 0) < 20) return false;
      const expected = expectedCtrForPosition(r.position);
      return (r.ctr || 0) < expected * 0.65;
    })
    .map((r) => ({
      query: r.keys?.[0] || '',
      clicks: r.clicks || 0,
      impressions: r.impressions || 0,
      ctr: r.ctr || 0,
      expectedCtr: expectedCtrForPosition(r.position),
      position: Number(r.position.toFixed(2)),
    }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 20);

  // Page drops vs previous 28d
  const prevPageMap = new Map(prevPageRows.map((r) => [r.keys?.[0] || '', r]));
  const pageMovements = currentPageRows.map((r) => {
    const page = r.keys?.[0] || '';
    const prev = prevPageMap.get(page);
    return {
      page,
      clicks: r.clicks || 0,
      prevClicks: prev?.clicks || 0,
      clicksDelta: (r.clicks || 0) - (prev?.clicks || 0),
      impressions: r.impressions || 0,
      ctr: r.ctr || 0,
      position: typeof r.position === 'number' ? Number(r.position.toFixed(2)) : null,
    };
  }).sort((a, b) => a.clicksDelta - b.clicksDelta);

  const trends = trendRows
    .map((r) => ({
      date: r.keys?.[0] || '',
      clicks: r.clicks || 0,
      impressions: r.impressions || 0,
      ctr: r.ctr || 0,
      position: typeof r.position === 'number' ? Number(r.position.toFixed(2)) : null,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    currentSummary,
    prevSummary,
    delta,
    strikingDistance,
    ctrOpportunities,
    pageMovements: pageMovements.slice(0, 20),
    trends,
  };
}

async function queryGsc(endpoint, accessToken, body, fetchImpl) {
  const resp = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!resp.ok) return { ok: false, status: resp.status, rows: [] };
  const data = await resp.json();
  return { ok: true, rows: data.rows || [] };
}

export async function handleTrafficIntelligence(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const gsc = await getValidGscSession(env, auth.user.id, fetchImpl);
  if (!gsc.ok) {
    return jsonResponse({
      ok: true,
      projectId: project.id,
      status: gsc.status,
      dataStatus: 'NOT_CONNECTED',
      period: null,
      insights: null,
      message: 'Google Search Console belum terhubung. Tidak ada data trafik simulasi yang ditampilkan.',
    });
  }
  if (!project.gscProperty) {
    return jsonResponse({
      ok: true,
      projectId: project.id,
      status: 'PROPERTY_NOT_SELECTED',
      dataStatus: 'NOT_CONNECTED',
      period: null,
      insights: null,
      message: 'Pilih property Google Search Console untuk proyek ini di menu Settings.',
    });
  }

  const url = new URL(request.url);
  const bypassCache = url.searchParams.get('refresh') === '1';
  const cacheKey = TRAFFIC_CACHE_KEY(project.id);

  if (!bypassCache) {
    const cached = await env.MEMET_SEO_KV.get(cacheKey, 'json');
    if (cached && cached.property === project.gscProperty) {
      return jsonResponse({ ...cached, cached: true });
    }
  }

  // GSC has ~2 day reporting lag
  const currentEnd = isoDaysAgo(2);
  const currentStart = isoDaysAgo(29);
  const prevEnd = isoDaysAgo(30);
  const prevStart = isoDaysAgo(57);

  const endpoint = `${GSC_API_BASE}/sites/${encodeURIComponent(project.gscProperty)}/searchAnalytics/query`;
  const [curQuery, prevQuery, curPage, prevPage, dateTrend] = await Promise.all([
    queryGsc(endpoint, gsc.tokens.accessToken, { startDate: currentStart, endDate: currentEnd, dimensions: ['query'], rowLimit: 100 }, fetchImpl),
    queryGsc(endpoint, gsc.tokens.accessToken, { startDate: prevStart, endDate: prevEnd, dimensions: ['query'], rowLimit: 100 }, fetchImpl),
    queryGsc(endpoint, gsc.tokens.accessToken, { startDate: currentStart, endDate: currentEnd, dimensions: ['page'], rowLimit: 50 }, fetchImpl),
    queryGsc(endpoint, gsc.tokens.accessToken, { startDate: prevStart, endDate: prevEnd, dimensions: ['page'], rowLimit: 50 }, fetchImpl),
    queryGsc(endpoint, gsc.tokens.accessToken, { startDate: currentStart, endDate: currentEnd, dimensions: ['date'], rowLimit: 60 }, fetchImpl),
  ]);

  if (!curQuery.ok || !dateTrend.ok) {
    return errorResponse('GSC_API_ERROR', 'Gagal mengambil data trafik organik dari Google Search Console.', 502);
  }

  const insights = computeTrafficInsights({
    currentQueryRows: curQuery.rows,
    prevQueryRows: prevQuery.rows,
    currentPageRows: curPage.rows,
    prevPageRows: prevPage.rows,
    trendRows: dateTrend.rows,
  });

  const payload = {
    ok: true,
    projectId: project.id,
    property: project.gscProperty,
    status: 'CONNECTED',
    dataStatus: 'LIVE',
    period: {
      current: { startDate: currentStart, endDate: currentEnd },
      previous: { startDate: prevStart, endDate: prevEnd },
    },
    insights,
    fetchedAt: new Date().toISOString(),
  };

  await env.MEMET_SEO_KV.put(cacheKey, JSON.stringify(payload), { expirationTtl: TRAFFIC_CACHE_TTL });
  return jsonResponse({ ...payload, cached: false });
}

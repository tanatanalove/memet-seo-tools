import { errorResponse, jsonResponse, logEvent } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';
import { getValidGscSession } from './google.js';
import { safeExternalFetch } from './safe-fetch.js';

const PROJECT_KEY = (id) => `project:${id}`;
const SITE_AUDIT_KEY = (projectId) => `site_audit_latest:${projectId}`;
const INSPECT_HISTORY_KEY = (projectId) => `inspect_history:${projectId}`;
const GSC_ANALYTICS_CACHE_PREFIX = 'cache:gsc_analytics:';

function extractLocsFromXml(xml = '') {
  const out = [];
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(String(xml || ''))) !== null) {
    const u = m[1].replace(/&amp;/g, '&').trim();
    if (u.startsWith('https://') || u.startsWith('http://')) out.push(u);
  }
  return out;
}

function classifyUrlType(urlStr = '') {
  try {
    const p = new URL(urlStr).pathname.toLowerCase();
    if (p === '/' || p === '') return 'core';
    if (p.startsWith('/artikel/')) return 'article';
    if (p === '/artikel' || p === '/demo' || p.startsWith('/android-showcase') || p === '/privacy' || p === '/terms') return 'core';
    if (p.startsWith('/jasa-')) return 'service';
    if (p.startsWith('/demo/')) return 'demo';
    return 'other';
  } catch {
    return 'other';
  }
}

export function scoreDiscoveredUrl(entry) {
  let score = 0;
  const max = 100;
  const issues = [];

  // HTTPS (15 pts)
  if (String(entry.url || '').startsWith('https://')) score += 15;
  else issues.push({ severity: 'high', text: 'URL belum memakai HTTPS.' });

  // Title length (25 pts — when known from API feed or live check)
  const titleLen = String(entry.title || '').trim().length;
  if (titleLen >= 40 && titleLen <= 70) score += 25;
  else if (titleLen >= 20) {
    score += 18;
    issues.push({ severity: 'medium', text: `Panjang judul kurang ideal (${titleLen} kar; target 45–65).` });
  } else if (titleLen > 0) {
    score += 10;
    issues.push({ severity: 'medium', text: `Judul terlalu pendek (${titleLen} kar).` });
  } else if (entry.type === 'article') {
    issues.push({ severity: 'high', text: 'Judul artikel kosong.' });
  } else {
    // Unknown static title (not fetched individually to stay fast) — give neutral partial score & note
    score += 20;
  }

  // Meta / Summary length (20 pts)
  const metaLen = String(entry.summary || '').trim().length;
  if (metaLen >= 110 && metaLen <= 165) score += 20;
  else if (metaLen >= 60) {
    score += 14;
    issues.push({ severity: 'low', text: `Ringkasan/meta ${metaLen} kar (ideal 120–160).` });
  } else if (metaLen > 0) {
    score += 8;
    issues.push({ severity: 'medium', text: `Meta description terlalu singkat (${metaLen} kar).` });
  } else if (entry.type === 'article') {
    issues.push({ severity: 'high', text: 'Meta description artikel kosong.' });
  } else {
    score += 16;
  }

  // Image alt (15 pts for articles/demos with covers)
  if (entry.coverUrl) {
    const altWords = String(entry.coverAlt || '').trim().split(/\s+/).filter(Boolean).length;
    if (altWords >= 5) score += 15;
    else if (altWords > 0) {
      score += 10;
      issues.push({ severity: 'low', text: `Alt text cover singkat (${altWords} kata).` });
    } else {
      issues.push({ severity: 'medium', text: 'Cover belum memiliki alt text.' });
    }
  } else {
    score += 15;
  }

  // Protect ALREADY-INDEXED pages: NEVER recommend modifying/auto-fixing them even if minor metadata hints exist!
  const gscSeen = (entry.impressions || 0) > 0 || (entry.clicks || 0) > 0;
  const isIndexed = entry.gscVerdict === 'PASS' || gscSeen;
  if (isIndexed) {
    return {
      seoScore: Math.max(90, Math.min(max, Math.round(score + 25))),
      gscSeen,
      isIndexed: true,
      lockedByIndex: true,
      issues: [], // Strictly locked — never fix already-indexed URLs!
    };
  }
  if (entry.gscVerdict === 'NEUTRAL') {
    score += 8;
    issues.push({ severity: 'medium', text: entry.gscCoverage || 'Belum masuk indeks Google.' });
  } else if (entry.gscVerdict === 'FAIL') {
    issues.push({ severity: 'high', text: entry.gscCoverage || 'Gagal diindeks Google.' });
  } else {
    score += 12; // Not inspected yet — neutral
  }

  return { seoScore: Math.min(max, Math.round(score)), gscSeen: false, isIndexed: false, lockedByIndex: false, issues };
}

function buildUrlMap(urls, articlesMap, demosMap, inspectMap, gscPageMap, domain) {
  const result = [];
  for (const rawUrl of urls) {
    const norm = rawUrl.replace(/\/$/, '') === `https://${domain}` ? `https://${domain}/` : rawUrl;
    const type = classifyUrlType(norm);
    const art = articlesMap.get(norm) || articlesMap.get(norm.replace(/\/$/, ''));
    const demo = demosMap.get(norm) || demosMap.get(norm.replace(/\/$/, ''));
    const insp = inspectMap.get(norm) || inspectMap.get(norm.replace(/\/$/, ''));
    const gscPage = gscPageMap.get(norm) || gscPageMap.get(norm.replace(/\/$/, ''));

    const item = {
      url: norm,
      type,
      title: art?.title || demo?.title || demo?.name || null,
      category: art?.category || demo?.category || (type === 'service' ? 'Halaman Jasa' : type === 'core' ? 'Halaman Utama' : type === 'demo' ? 'Website Demo' : 'Lainnya'),
      summary: art?.summary || demo?.description || demo?.summary || null,
      coverUrl: art?.coverUrl || demo?.thumbnail || null,
      coverAlt: art?.coverAlt || null,
      publishedAt: art?.publishedAt || null,
      source: art ? 'PUBLIC_ARTICLES_API' : demo ? 'PUBLIC_DEMOS_API' : 'SITEMAP_XML',
      gscVerdict: insp?.verdict || null,
      gscCoverage: insp?.coverageState || null,
      gscLastCrawl: insp?.lastCrawlTime || null,
      gscInspectionLink: insp?.inspectionResultLink || null,
      clicks: gscPage?.clicks ?? null,
      impressions: gscPage?.impressions ?? null,
      ctr: gscPage?.ctr ?? null,
      position: gscPage?.position ?? null,
    };
    const scored = scoreDiscoveredUrl(item);
    result.push({ ...item, ...scored });
  }
  return result;
}

export async function handleSiteAuditGet(request, env, projectId) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const cached = await env.MEMET_SEO_KV.get(SITE_AUDIT_KEY(project.id), 'json');
  return jsonResponse({ ok: true, projectId: project.id, domain: project.domain, audit: cached || null });
}

export async function handleSiteAuditScan(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const domain = String(project.domain || '').toLowerCase();
  const isMemet = domain === 'memet.web.id' || domain.endsWith('.memet.web.id');
  const urlSet = new Set([`https://${domain}/`]);
  const articlesMap = new Map();
  const demosMap = new Map();
  const sourcesUsed = [];

  // 1. Sitemap discovery (SSRF-safe)
  const smRes = await safeExternalFetch(`https://${domain}/sitemap.xml`, domain, {
    maxBytes: 1_500_000,
    timeoutMs: 8000,
    fetchImpl,
  });
  if (smRes.ok && smRes.text) {
    const locs = extractLocsFromXml(smRes.text);
    for (const l of locs) urlSet.add(l);
    sourcesUsed.push({ id: 'sitemap_xml', label: `sitemap.xml (${locs.length} URL)`, ok: true });
  } else {
    sourcesUsed.push({ id: 'sitemap_xml', label: 'sitemap.xml', ok: false });
  }

  // 2. For memet.web.id: pull live published articles & 45 demos directly from api.memet.web.id (bypasses same-zone Worker quirk!)
  if (isMemet) {
    try {
      const ar = await fetchImpl('https://api.memet.web.id/api/public/articles', { headers: { 'User-Agent': 'MemetSEOTools/1.0' } });
      if (ar.ok) {
        const aj = await ar.json();
        const arts = Array.isArray(aj?.articles) ? aj.articles : [];
        for (const a of arts) {
          if (!a?.url) continue;
          urlSet.add(a.url);
          articlesMap.set(a.url, a);
          articlesMap.set(a.url.replace(/\/$/, ''), a);
        }
        sourcesUsed.push({ id: 'public_articles_api', label: `API Artikel (${arts.length} published)`, ok: true });
      }
    } catch {
      sourcesUsed.push({ id: 'public_articles_api', label: 'API Artikel', ok: false });
    }

    try {
      const dr = await fetchImpl('https://api.memet.web.id/api/public/demos', { headers: { 'User-Agent': 'MemetSEOTools/1.0' } });
      if (dr.ok) {
        const dj = await dr.json();
        const demos = Array.isArray(dj?.demos) ? dj.demos : [];
        for (const d of demos) {
          const dUrl = d?.url || (d?.slug ? `https://${domain}/demo/${d.slug}` : '');
          if (!dUrl) continue;
          urlSet.add(dUrl);
          demosMap.set(dUrl, d);
          demosMap.set(dUrl.replace(/\/$/, ''), d);
        }
        sourcesUsed.push({ id: 'public_demos_api', label: `API Demo (${demos.length} demo)`, ok: true });
      }
    } catch {
      sourcesUsed.push({ id: 'public_demos_api', label: 'API Demo', ok: false });
    }
  } else {
    // Generic domain: also try sitemap-articles.xml if present
    const smaRes = await safeExternalFetch(`https://${domain}/sitemap-articles.xml`, domain, {
      maxBytes: 1_000_000,
      timeoutMs: 6000,
      fetchImpl,
    });
    if (smaRes.ok && smaRes.text) {
      const locs = extractLocsFromXml(smaRes.text);
      for (const l of locs) urlSet.add(l);
      sourcesUsed.push({ id: 'sitemap_articles_xml', label: `sitemap-articles.xml (${locs.length} URL)`, ok: true });
    }
  }

  // 3. Merge real Google URL Inspection history
  const inspectHistory = (await env.MEMET_SEO_KV.get(INSPECT_HISTORY_KEY(project.id), 'json')) || [];
  const inspectMap = new Map();
  for (const h of inspectHistory) {
    if (!h?.url) continue;
    inspectMap.set(h.url, h);
    inspectMap.set(h.url.replace(/\/$/, ''), h);
  }
  sourcesUsed.push({ id: 'gsc_inspect_history', label: `Riwayat Inspeksi Google (${inspectHistory.length} URL)`, ok: true });

  // 4. Merge real Google Search Console live queries & pages if connected
  const gscPageMap = new Map();
  let topQueries = [];
  const gsc = await getValidGscSession(env, auth.user.id, fetchImpl);
  if (gsc.ok && project.gscProperty) {
    const end = new Date();
    const start = new Date(end.getTime() - 28 * 86_400_000);
    const sd = start.toISOString().slice(0, 10);
    const ed = end.toISOString().slice(0, 10);
    const cacheKey = `${GSC_ANALYTICS_CACHE_PREFIX}${project.id}:${sd}:${ed}:pages_queries`;
    let gscData = await env.MEMET_SEO_KV.get(cacheKey, 'json');
    if (!gscData) {
      try {
        const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(project.gscProperty)}/searchAnalytics/query`;
        const [pRes, qRes] = await Promise.all([
          fetchImpl(endpoint, {
            method: 'POST',
            headers: { Authorization: `Bearer ${gsc.tokens.accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ startDate: sd, endDate: ed, dimensions: ['page'], rowLimit: 50 }),
          }),
          fetchImpl(endpoint, {
            method: 'POST',
            headers: { Authorization: `Bearer ${gsc.tokens.accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ startDate: sd, endDate: ed, dimensions: ['query'], rowLimit: 25 }),
          }),
        ]);
        const pJson = pRes.ok ? await pRes.json() : { rows: [] };
        const qJson = qRes.ok ? await qRes.json() : { rows: [] };
        gscData = { pages: pJson.rows || [], queries: qJson.rows || [] };
        await env.MEMET_SEO_KV.put(cacheKey, JSON.stringify(gscData), { expirationTtl: 3600 * 6 });
      } catch {
        gscData = { pages: [], queries: [] };
      }
    }
    for (const r of gscData.pages || []) {
      const url = r.keys?.[0];
      if (!url) continue;
      urlSet.add(url);
      gscPageMap.set(url, { clicks: r.clicks || 0, impressions: r.impressions || 0, ctr: Number(((r.ctr || 0) * 100).toFixed(2)), position: Number((r.position || 0).toFixed(1)) });
      gscPageMap.set(url.replace(/\/$/, ''), gscPageMap.get(url));
    }
    topQueries = (gscData.queries || []).map((q) => ({
      query: q.keys?.[0] || '',
      clicks: q.clicks || 0,
      impressions: q.impressions || 0,
      ctr: Number(((q.ctr || 0) * 100).toFixed(2)),
      position: Number((q.position || 0).toFixed(1)),
    }));
    sourcesUsed.push({ id: 'gsc_analytics', label: `GSC 28h (${topQueries.length} query, ${gscPageMap.size / 2 | 0} hal)`, ok: true });
  }

  const urls = buildUrlMap([...urlSet], articlesMap, demosMap, inspectMap, gscPageMap, domain);
  // Sort: core -> article (newest first) -> service -> demo -> other
  const typeOrder = { core: 0, article: 1, service: 2, demo: 3, other: 4 };
  urls.sort((a, b) => {
    const td = (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9);
    if (td !== 0) return td;
    if (a.type === 'article' && b.type === 'article') return String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));
    return a.url.localeCompare(b.url);
  });

  // Duplicate title detection
  const titleCounts = new Map();
  for (const u of urls) {
    if (!u.title) continue;
    const t = u.title.toLowerCase().trim();
    titleCounts.set(t, (titleCounts.get(t) || 0) + 1);
  }
  for (const u of urls) {
    // Strictly skip duplicate-title warnings on already-indexed locked pages
    if (u.lockedByIndex) continue;
    if (u.title && (titleCounts.get(u.title.toLowerCase().trim()) || 0) > 1) {
      u.issues.push({ severity: 'medium', text: 'Judul duplikat dengan halaman lain.' });
      u.seoScore = Math.max(0, u.seoScore - 10);
    }
  }

  const avgScore = urls.length > 0 ? Math.round(urls.reduce((s, u) => s + u.seoScore, 0) / urls.length) : 0;
  const counts = {
    total: urls.length,
    core: urls.filter((u) => u.type === 'core').length,
    article: urls.filter((u) => u.type === 'article').length,
    service: urls.filter((u) => u.type === 'service').length,
    demo: urls.filter((u) => u.type === 'demo').length,
    indexedPass: urls.filter((u) => u.isIndexed).length,
    indexedVerifiedPass: urls.filter((u) => u.gscVerdict === 'PASS').length,
    indexedByImpressions: urls.filter((u) => u.gscVerdict !== 'PASS' && u.gscSeen).length,
    notIndexed: urls.filter((u) => !u.isIndexed && (u.gscVerdict === 'NEUTRAL' || u.gscVerdict === 'FAIL')).length,
    unchecked: urls.filter((u) => !u.isIndexed && !u.gscVerdict).length,
    withIssues: urls.filter((u) => u.issues.length > 0).length,
    totalIssues: urls.reduce((s, u) => s + u.issues.length, 0),
  };

  const audit = {
    projectId: project.id,
    domain,
    scannedAt: new Date().toISOString(),
    avgSeoScore: avgScore,
    counts,
    sourcesUsed,
    topQueries,
    urls,
  };

  await env.MEMET_SEO_KV.put(SITE_AUDIT_KEY(project.id), JSON.stringify(audit), { expirationTtl: 60 * 60 * 24 });
  await appendActivity(env, auth.user.id, 'site_audit.scanned', `Memindai ${counts.total} URL pada ${domain} (skor rata-rata ${avgScore}/100).`, 'seo_audit');
  logEvent('site_audit.scanned', { userId: auth.user.id, projectId: project.id, totalUrls: counts.total, avgScore });

  return jsonResponse({ ok: true, audit });
}

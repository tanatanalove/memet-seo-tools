import {
  ROBOTS_MAX_BYTES,
  SITEMAP_CACHE_TTL,
  SITEMAP_LATEST_TTL,
  SITEMAP_MAX_BYTES,
  SITEMAP_MAX_CHILDREN,
  SITEMAP_RATE_LIMIT_PER_HOUR,
} from './config.js';
import { errorResponse, jsonResponse, logEvent, readJsonBody } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';
import { safeExternalFetch, validateProjectFetchUrl } from './safe-fetch.js';

const PROJECT_KEY = (id) => `project:${id}`;
const SITEMAP_LATEST_KEY = (projectId) => `sitemap_latest:${projectId}`;
const SITEMAP_RL_KEY = (projectId) => `ratelimit:sitemap:${projectId}`;

function unescapeXml(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

export function parseRobotsTxtSitemaps(robotsText) {
  const found = new Set();
  for (const rawLine of String(robotsText || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    const match = line.match(/^sitemap:\s*(.+)$/i);
    if (match && match[1]) {
      found.add(match[1].trim());
    }
  }
  return [...found];
}

function isValidIsoDate(val) {
  if (!val) return false;
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(val)) return false;
  const ts = Date.parse(val);
  return Number.isFinite(ts);
}

/**
 * Lightweight deterministic XML analyzer for <sitemapindex> and <urlset>.
 */
export function analyzeSitemapXml(xmlText, sourceUrl = '') {
  const text = String(xmlText || '').trim();
  const issues = [];

  if (!text) {
    return {
      sourceUrl,
      validXml: false,
      type: 'unknown',
      issues: ['File sitemap kosong.'],
      childSitemaps: [],
      urlCount: 0,
      uniqueUrlCount: 0,
      duplicateCount: 0,
      duplicateSamples: [],
      lastmod: { present: 0, missing: 0, invalid: 0, oldest: null, newest: null },
      images: { total: 0, unique: 0, duplicateCount: 0, samples: [] },
    };
  }

  // Basic structural validation without heavy DOM dependencies
  const hasSitemapIndex = /<(?:\w+:)?sitemapindex\b/i.test(text);
  const hasSitemapIndexClose = /<\/(?:\w+:)?sitemapindex\s*>/i.test(text);
  const hasUrlSet = /<(?:\w+:)?urlset\b/i.test(text);
  const hasUrlSetClose = /<\/(?:\w+:)?urlset\s*>/i.test(text);

  if (hasSitemapIndex && !hasSitemapIndexClose) {
    issues.push('Tag penutup </sitemapindex> tidak ditemukan (XML tidak lengkap).');
  }
  if (hasUrlSet && !hasUrlSetClose) {
    issues.push('Tag penutup </urlset> tidak ditemukan (XML tidak lengkap).');
  }
  if (!hasSitemapIndex && !hasUrlSet) {
    issues.push('Root element bukan <urlset> maupun <sitemapindex>.');
    return {
      sourceUrl,
      validXml: false,
      type: 'unknown',
      issues,
      childSitemaps: [],
      urlCount: 0,
      uniqueUrlCount: 0,
      duplicateCount: 0,
      duplicateSamples: [],
      lastmod: { present: 0, missing: 0, invalid: 0, oldest: null, newest: null },
      images: { total: 0, unique: 0, duplicateCount: 0, samples: [] },
    };
  }

  const isIndex = hasSitemapIndex;
  const validXml = issues.length === 0;

  if (isIndex) {
    const childSitemaps = [];
    const blockRegex = /<(?:\w+:)?sitemap\b[^>]*>([\s\S]*?)<\/(?:\w+:)?sitemap\s*>/gi;
    let m;
    while ((m = blockRegex.exec(text)) !== null) {
      const locM = m[1].match(/<(?:\w+:)?loc\b[^>]*>([\s\S]*?)<\/(?:\w+:)?loc\s*>/i);
      const lmM = m[1].match(/<(?:\w+:)?lastmod\b[^>]*>([\s\S]*?)<\/(?:\w+:)?lastmod\s*>/i);
      if (locM) {
        childSitemaps.push({
          loc: unescapeXml(locM[1]),
          lastmod: lmM ? unescapeXml(lmM[1]) : null,
        });
      }
    }
    return {
      sourceUrl,
      validXml,
      type: 'sitemapindex',
      issues,
      childSitemaps,
      urlCount: 0,
      uniqueUrlCount: 0,
      duplicateCount: 0,
      duplicateSamples: [],
      lastmod: {
        present: childSitemaps.filter((c) => c.lastmod).length,
        missing: childSitemaps.filter((c) => !c.lastmod).length,
        invalid: childSitemaps.filter((c) => c.lastmod && !isValidIsoDate(c.lastmod)).length,
        oldest: null,
        newest: null,
      },
      images: { total: 0, unique: 0, duplicateCount: 0, samples: [] },
    };
  }

  // Parse <urlset>
  const urlBlockRegex = /<(?:\w+:)?url\b[^>]*>([\s\S]*?)<\/(?:\w+:)?url\s*>/gi;
  const seenUrls = new Set();
  const duplicateSet = new Set();
  const allImages = [];
  const seenImages = new Set();
  let urlCount = 0;
  let lastmodPresent = 0;
  let lastmodMissing = 0;
  let lastmodInvalid = 0;
  let oldestTs = Infinity;
  let newestTs = -Infinity;
  let oldestStr = null;
  let newestStr = null;

  let m;
  while ((m = urlBlockRegex.exec(text)) !== null) {
    const block = m[1];
    const locM = block.match(/<(?:\w+:)?loc\b[^>]*>([\s\S]*?)<\/(?:\w+:)?loc\s*>/i);
    if (!locM) {
      issues.push('Ditemukan blok <url> tanpa elemen <loc>.');
      continue;
    }
    const loc = unescapeXml(locM[1]);
    urlCount++;
    if (seenUrls.has(loc)) {
      duplicateSet.add(loc);
    } else {
      seenUrls.add(loc);
    }

    const lmM = block.match(/<(?:\w+:)?lastmod\b[^>]*>([\s\S]*?)<\/(?:\w+:)?lastmod\s*>/i);
    if (lmM) {
      const lmVal = unescapeXml(lmM[1]);
      lastmodPresent++;
      if (isValidIsoDate(lmVal)) {
        const ts = Date.parse(lmVal);
        if (ts < oldestTs) { oldestTs = ts; oldestStr = lmVal; }
        if (ts > newestTs) { newestTs = ts; newestStr = lmVal; }
      } else {
        lastmodInvalid++;
      }
    } else {
      lastmodMissing++;
    }

    const imgRegex = /<image:loc\b[^>]*>([\s\S]*?)<\/image:loc\s*>/gi;
    let im;
    while ((im = imgRegex.exec(block)) !== null) {
      const imgUrl = unescapeXml(im[1]);
      if (!imgUrl) continue;
      allImages.push(imgUrl);
      seenImages.add(imgUrl);
    }
  }

  return {
    sourceUrl,
    validXml: issues.length === 0,
    type: 'urlset',
    issues: issues.slice(0, 15),
    childSitemaps: [],
    urlCount,
    uniqueUrlCount: seenUrls.size,
    duplicateCount: urlCount - seenUrls.size,
    duplicateSamples: [...duplicateSet].slice(0, 10),
    lastmod: {
      present: lastmodPresent,
      missing: lastmodMissing,
      invalid: lastmodInvalid,
      oldest: oldestStr,
      newest: newestStr,
    },
    images: {
      total: allImages.length,
      unique: seenImages.size,
      duplicateCount: allImages.length - seenImages.size,
      samples: [...seenImages].slice(0, 10),
    },
  };
}

export async function handleAnalyzeSitemap(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  let bodyData = {};
  if ((request.headers.get('Content-Type') || '').toLowerCase().includes('application/json')) {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return errorResponse(parsed.code, parsed.message, parsed.status);
    bodyData = parsed.data;
  }

  const force = Boolean(bodyData.force);
  const manualSitemapUrl = bodyData.sitemapUrl ? String(bodyData.sitemapUrl).trim() : null;

  // Validate manual sitemap URL upfront against SSRF rules
  if (manualSitemapUrl) {
    const check = validateProjectFetchUrl(manualSitemapUrl, project.domain, { allowHttp: false });
    if (!check.ok) return errorResponse(check.code, check.message, 400);
  }

  // Return cached analysis within 6 hours unless user explicitly forces refresh
  if (!force && !manualSitemapUrl) {
    const cached = await env.MEMET_SEO_KV.get(SITEMAP_LATEST_KEY(project.id), 'json');
    if (cached && Date.now() - Date.parse(cached.analyzedAt) < SITEMAP_CACHE_TTL * 1000) {
      return jsonResponse({ ok: true, cached: true, report: cached });
    }
  }

  // Per-project rate limit (10 scans / hour)
  const rlKey = SITEMAP_RL_KEY(project.id);
  const rlCount = Number(await env.MEMET_SEO_KV.get(rlKey)) || 0;
  if (rlCount >= SITEMAP_RATE_LIMIT_PER_HOUR) {
    return errorResponse(
      'RATE_LIMITED',
      `Batas analisis sitemap tercapai (${SITEMAP_RATE_LIMIT_PER_HOUR}/jam per proyek). Coba lagi nanti.`,
      429,
      {},
      { 'Retry-After': '3600' },
    );
  }
  await env.MEMET_SEO_KV.put(rlKey, String(rlCount + 1), { expirationTtl: 3600 });

  // 1. Discover sitemap URLs via robots.txt
  const robotsUrl = `https://${project.domain}/robots.txt`;
  const robotsRes = await safeExternalFetch(robotsUrl, project.domain, {
    maxBytes: ROBOTS_MAX_BYTES,
    accept: 'text/plain,*/*;q=0.1',
    fetchImpl,
  });

  const robotsSitemaps = robotsRes.ok ? parseRobotsTxtSitemaps(robotsRes.text) : [];
  const candidateUrls = [];
  if (manualSitemapUrl) {
    candidateUrls.push(manualSitemapUrl);
  } else if (robotsSitemaps.length > 0) {
    for (const s of robotsSitemaps.slice(0, 3)) candidateUrls.push(s);
  } else {
    candidateUrls.push(`https://${project.domain}/sitemap.xml`);
  }

  // 2. Fetch & analyze root sitemap(s) + up to SITEMAP_MAX_CHILDREN child sitemaps
  const analyzedFiles = [];
  const errors = [];
  let childCountFetched = 0;

  for (const targetUrl of candidateUrls) {
    const fetched = await safeExternalFetch(targetUrl, project.domain, {
      maxBytes: SITEMAP_MAX_BYTES,
      fetchImpl,
    });
    if (!fetched.ok) {
      errors.push({ url: targetUrl, code: fetched.code || `HTTP_${fetched.status}`, message: fetched.message || `HTTP ${fetched.status}` });
      continue;
    }
    const analysis = analyzeSitemapXml(fetched.text, fetched.finalUrl);
    analyzedFiles.push({
      ...analysis,
      httpStatus: fetched.status,
      bytes: fetched.bytes,
      contentType: fetched.contentType,
      redirectCount: fetched.redirectChain.length,
    });

    if (analysis.type === 'sitemapindex' && analysis.childSitemaps.length > 0) {
      for (const child of analysis.childSitemaps) {
        if (childCountFetched >= SITEMAP_MAX_CHILDREN) break;
        childCountFetched++;
        const childFetch = await safeExternalFetch(child.loc, project.domain, {
          maxBytes: SITEMAP_MAX_BYTES,
          fetchImpl,
        });
        if (!childFetch.ok) {
          errors.push({ url: child.loc, code: childFetch.code || `HTTP_${childFetch.status}`, message: childFetch.message || `HTTP ${childFetch.status}` });
          continue;
        }
        const childAnalysis = analyzeSitemapXml(childFetch.text, childFetch.finalUrl);
        analyzedFiles.push({
          ...childAnalysis,
          httpStatus: childFetch.status,
          bytes: childFetch.bytes,
          contentType: childFetch.contentType,
          redirectCount: childFetch.redirectChain.length,
          parentSitemap: fetched.finalUrl,
        });
      }
    }
  }

  const urlsets = analyzedFiles.filter((f) => f.type === 'urlset');
  const totals = {
    filesAnalyzed: analyzedFiles.length,
    validXmlFiles: analyzedFiles.filter((f) => f.validXml).length,
    invalidXmlFiles: analyzedFiles.filter((f) => !f.validXml).length,
    urlCount: urlsets.reduce((acc, f) => acc + f.urlCount, 0),
    uniqueUrlCount: urlsets.reduce((acc, f) => acc + f.uniqueUrlCount, 0),
    duplicateCount: urlsets.reduce((acc, f) => acc + f.duplicateCount, 0),
    lastmodPresent: urlsets.reduce((acc, f) => acc + f.lastmod.present, 0),
    lastmodMissing: urlsets.reduce((acc, f) => acc + f.lastmod.missing, 0),
    lastmodInvalid: urlsets.reduce((acc, f) => acc + f.lastmod.invalid, 0),
    imageLocTotal: urlsets.reduce((acc, f) => acc + f.images.total, 0),
    imageLocUnique: urlsets.reduce((acc, f) => acc + f.images.unique, 0),
    childSitemapsTruncated: analyzedFiles.some((f) => f.type === 'sitemapindex' && f.childSitemaps.length > SITEMAP_MAX_CHILDREN),
  };

  const report = {
    projectId: project.id,
    domain: project.domain,
    analyzedAt: new Date().toISOString(),
    robotsTxt: {
      url: robotsUrl,
      accessible: robotsRes.ok,
      httpStatus: robotsRes.status || null,
      code: robotsRes.ok ? null : robotsRes.code,
      sitemapsDeclared: robotsSitemaps,
    },
    totals,
    files: analyzedFiles,
    errors,
    dataStatus: 'LIVE_ON_DEMAND',
    note: `Batas keamanan: maks ${SITEMAP_MAX_CHILDREN} child sitemap dan 2 MB per file.`,
  };

  await env.MEMET_SEO_KV.put(SITEMAP_LATEST_KEY(project.id), JSON.stringify(report), {
    expirationTtl: SITEMAP_LATEST_TTL,
  });
  await appendActivity(
    env,
    auth.user.id,
    'sitemap.analyzed',
    `Analisis sitemap ${project.domain}: ${totals.urlCount} URL, ${totals.duplicateCount} duplikat, ${totals.imageLocTotal} image:loc.`,
    'sitemap',
  );
  logEvent('sitemap.analyzed', {
    userId: auth.user.id,
    projectId: project.id,
    files: totals.filesAnalyzed,
    urls: totals.urlCount,
  });

  return jsonResponse({ ok: true, cached: false, report });
}

export async function handleGetLatestSitemap(request, env, projectId) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const report = await env.MEMET_SEO_KV.get(SITEMAP_LATEST_KEY(project.id), 'json');
  return jsonResponse({ ok: true, report: report || null });
}

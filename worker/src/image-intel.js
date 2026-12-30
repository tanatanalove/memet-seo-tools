import {
  GSC_API_BASE,
  GSC_CACHE_TTL_ANALYTICS,
  IMAGE_AUDIT_HTML_MAX_BYTES,
  IMAGE_AUDIT_LATEST_TTL,
  IMAGE_AUDIT_MAX_SAMPLE_URLS,
  IMAGE_AUDIT_RATE_LIMIT_PER_HOUR,
} from './config.js';
import { errorResponse, jsonResponse, logEvent, readJsonBody } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';
import { getValidGscSession } from './google.js';
import { safeExternalFetch, validateProjectFetchUrl } from './safe-fetch.js';
import { sha256Hex } from './crypto.js';

const PROJECT_KEY = (id) => `project:${id}`;
const SITEMAP_LATEST_KEY = (projectId) => `sitemap_latest:${projectId}`;
const IMAGE_AUDIT_LATEST_KEY = (projectId) => `image_audit_latest:${projectId}`;
const IMAGE_AUDIT_RL_KEY = (projectId) => `ratelimit:image_audit:${projectId}`;

const MODERN_IMAGE_EXT = /\.(webp|avif|svg)(\?|#|$)/i;

function getAttr(tag, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  if (!m) return null;
  return (m[1] ?? m[2] ?? m[3] ?? '').trim();
}

/**
 * Deterministic HTML <img> audit for accessibility, CLS, and modern format readiness.
 */
export function auditHtmlImages(html, pageUrl) {
  const imgRegex = /<img\b[^>]*>/gi;
  const images = [];
  let m;
  let index = 0;

  while ((m = imgRegex.exec(String(html || ''))) !== null) {
    const tag = m[0];
    const src = getAttr(tag, 'src') || '';
    const alt = getAttr(tag, 'alt');
    const width = getAttr(tag, 'width');
    const height = getAttr(tag, 'height');
    const loading = getAttr(tag, 'loading');
    const issues = [];

    if (!src) issues.push('MISSING_SRC');
    if (alt === null) issues.push('MISSING_ALT');
    else if (alt.length === 0) issues.push('EMPTY_ALT');
    else if (alt.length < 5) issues.push('SHORT_ALT');
    if (!width || !height) issues.push('MISSING_DIMENSIONS');
    if (src && !src.startsWith('data:') && !MODERN_IMAGE_EXT.test(src)) {
      issues.push('NON_MODERN_FORMAT');
    }
    if (index > 0 && loading !== 'lazy') {
      issues.push('MISSING_LAZY_LOADING');
    }

    let resolvedSrc = src;
    try {
      if (src && !src.startsWith('data:')) {
        resolvedSrc = new URL(src, pageUrl).toString();
      }
    } catch {
      resolvedSrc = src;
    }

    images.push({
      index,
      src: resolvedSrc,
      alt: alt ?? null,
      width: width || null,
      height: height || null,
      loading: loading || null,
      issues,
    });
    index++;
  }

  return {
    pageUrl,
    totalImages: images.length,
    missingAlt: images.filter((i) => i.issues.includes('MISSING_ALT')).length,
    emptyAlt: images.filter((i) => i.issues.includes('EMPTY_ALT')).length,
    missingDimensions: images.filter((i) => i.issues.includes('MISSING_DIMENSIONS')).length,
    nonModernFormat: images.filter((i) => i.issues.includes('NON_MODERN_FORMAT')).length,
    missingLazyLoading: images.filter((i) => i.issues.includes('MISSING_LAZY_LOADING')).length,
    samples: images.slice(0, 30),
  };
}

function dateDaysAgo(days) {
  const d = new Date(Date.now() - days * 86400_000);
  return d.toISOString().slice(0, 10);
}

async function fetchGscImageAnalytics(env, userId, project, fetchImpl = fetch) {
  const gsc = await getValidGscSession(env, userId, fetchImpl);
  if (!gsc.ok) {
    return { status: gsc.status, dataStatus: 'NOT_CONNECTED', rows: [], cached: false };
  }
  if (!project.gscProperty) {
    return { status: 'PROPERTY_NOT_SELECTED', dataStatus: 'NOT_CONNECTED', rows: [], cached: false };
  }

  const startDate = dateDaysAgo(30);
  const endDate = dateDaysAgo(2);
  const queryPayload = { startDate, endDate, dimensions: ['page'], type: 'image', rowLimit: 25 };
  const qHash = (await sha256Hex(`${project.gscProperty}|${JSON.stringify(queryPayload)}`)).slice(0, 20);
  const cacheKey = `cache:gsc:${userId}:${project.id}:${qHash}`;

  const cached = await env.MEMET_SEO_KV.get(cacheKey, 'json');
  if (cached) {
    return { status: 'CONNECTED', dataStatus: 'LIVE', startDate, endDate, rows: cached.rows || [], cached: true, fetchedAt: cached.fetchedAt };
  }

  const endpoint = `${GSC_API_BASE}/sites/${encodeURIComponent(project.gscProperty)}/searchAnalytics/query`;
  const resp = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gsc.tokens.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(queryPayload),
  });
  if (!resp.ok) {
    return { status: 'GSC_API_ERROR', dataStatus: 'UNAVAILABLE', rows: [], cached: false };
  }
  const data = await resp.json();
  const payload = {
    rows: data.rows || [],
    fetchedAt: new Date().toISOString(),
  };
  await env.MEMET_SEO_KV.put(cacheKey, JSON.stringify(payload), { expirationTtl: GSC_CACHE_TTL_ANALYTICS });
  return { status: 'CONNECTED', dataStatus: 'LIVE', startDate, endDate, rows: payload.rows, cached: false, fetchedAt: payload.fetchedAt };
}

export async function handleImageOverview(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const [sitemapReport, latestAudit, gscImage] = await Promise.all([
    env.MEMET_SEO_KV.get(SITEMAP_LATEST_KEY(project.id), 'json'),
    env.MEMET_SEO_KV.get(IMAGE_AUDIT_LATEST_KEY(project.id), 'json'),
    fetchGscImageAnalytics(env, auth.user.id, project, fetchImpl),
  ]);

  const sitemapImages = [];
  if (sitemapReport?.files) {
    for (const f of sitemapReport.files) {
      for (const s of f.images?.samples || []) {
        if (!sitemapImages.includes(s)) sitemapImages.push(s);
      }
    }
  }

  return jsonResponse({
    ok: true,
    projectId: project.id,
    domain: project.domain,
    limitationNotice: 'Google tidak menyediakan API resmi status indeks per file gambar. Modul ini hanya melaporkan 3 sinyal nyata: GSC Search Analytics (type=image), inventaris <image:loc> dari sitemap, dan audit HTTP/on-page on-demand.',
    sitemapInventory: {
      available: Boolean(sitemapReport),
      totalImageLoc: sitemapReport?.totals?.imageLocTotal ?? null,
      uniqueImageLoc: sitemapReport?.totals?.imageLocUnique ?? null,
      samples: sitemapImages.slice(0, 20),
      analyzedAt: sitemapReport?.analyzedAt || null,
    },
    gscImageSearch: gscImage,
    latestAudit: latestAudit || null,
  });
}

export async function handleImageAudit(request, env, projectId, fetchImpl = fetch) {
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

  const pageUrl = bodyData.pageUrl ? String(bodyData.pageUrl).trim() : `https://${project.domain}/`;
  const urlCheck = validateProjectFetchUrl(pageUrl, project.domain, { allowHttp: false });
  if (!urlCheck.ok) {
    return errorResponse(urlCheck.code, urlCheck.message, 400);
  }

  const checkSamples = Boolean(bodyData.checkSitemapSamples);

  // Rate limit per project
  const rlKey = IMAGE_AUDIT_RL_KEY(project.id);
  const rlCount = Number(await env.MEMET_SEO_KV.get(rlKey)) || 0;
  if (rlCount >= IMAGE_AUDIT_RATE_LIMIT_PER_HOUR) {
    return errorResponse(
      'RATE_LIMITED',
      `Batas audit gambar tercapai (${IMAGE_AUDIT_RATE_LIMIT_PER_HOUR}/jam per proyek).`,
      429,
      {},
      { 'Retry-After': '3600' },
    );
  }
  await env.MEMET_SEO_KV.put(rlKey, String(rlCount + 1), { expirationTtl: 3600 });

  // 1. On-page HTML image audit (SSRF-safe)
  const pageRes = await safeExternalFetch(urlCheck.url, project.domain, {
    maxBytes: IMAGE_AUDIT_HTML_MAX_BYTES,
    accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
    fetchImpl,
  });

  const onPage = pageRes.ok
    ? { accessible: true, httpStatus: pageRes.status, ...auditHtmlImages(pageRes.text, pageRes.finalUrl) }
    : { accessible: false, httpStatus: pageRes.status || null, code: pageRes.code, message: pageRes.message, pageUrl: urlCheck.url, totalImages: 0, samples: [] };

  // 2. Sample HTTP status checks for same-domain images (from sitemap inventory or on-page imgs)
  const statusChecks = [];
  if (checkSamples) {
    const sitemapReport = await env.MEMET_SEO_KV.get(SITEMAP_LATEST_KEY(project.id), 'json');
    const candidateImgs = [];
    for (const f of sitemapReport?.files || []) {
      for (const s of f.images?.samples || []) candidateImgs.push(s);
    }
    for (const i of onPage.samples || []) {
      if (i.src && !i.src.startsWith('data:')) candidateImgs.push(i.src);
    }
    const uniqueImgs = [...new Set(candidateImgs)].slice(0, IMAGE_AUDIT_MAX_SAMPLE_URLS);

    for (const imgUrl of uniqueImgs) {
      const imgCheck = validateProjectFetchUrl(imgUrl, project.domain, { allowHttp: false });
      if (!imgCheck.ok) {
        statusChecks.push({ url: imgUrl, status: null, ok: false, note: 'EXTERNAL_OR_SKIPPED' });
        continue;
      }
      try {
        const resp = await fetchImpl(imgCheck.url, {
          method: 'HEAD',
          redirect: 'manual',
          headers: { 'User-Agent': 'MemetSEOTools-ImageAudit/1.0 (+https://seo.memet.web.id)' },
        });
        statusChecks.push({
          url: imgCheck.url,
          status: resp.status,
          ok: resp.ok,
          contentType: resp.headers.get('Content-Type') || null,
          contentLength: Number(resp.headers.get('Content-Length') || 0) || null,
        });
      } catch {
        statusChecks.push({ url: imgCheck.url, status: null, ok: false, note: 'FETCH_FAILED' });
      }
    }
  }

  const report = {
    projectId: project.id,
    domain: project.domain,
    auditedAt: new Date().toISOString(),
    onPage,
    statusChecks,
    dataStatus: 'LIVE_ON_DEMAND',
    limitationNotice: 'Audit ini memeriksa metadata HTML & status HTTP aktual. Tidak mengklaim status indeks Google tanpa data resmi Google Search Console (type=image).',
  };

  await env.MEMET_SEO_KV.put(IMAGE_AUDIT_LATEST_KEY(project.id), JSON.stringify(report), {
    expirationTtl: IMAGE_AUDIT_LATEST_TTL,
  });
  await appendActivity(
    env,
    auth.user.id,
    'images.audited',
    `Audit gambar on-page ${onPage.pageUrl}: ${onPage.totalImages} gambar ditemukan.`,
    'images',
  );
  logEvent('images.audited', { userId: auth.user.id, projectId: project.id, images: onPage.totalImages });

  return jsonResponse({ ok: true, report });
}

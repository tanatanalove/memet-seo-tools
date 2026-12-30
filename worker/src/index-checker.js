import {
  GSC_INSPECT_API_BASE,
  GSC_INSPECT_API_DAILY_LIMIT,
  GSC_INSPECT_CACHE_TTL,
  GSC_INSPECT_DAILY_SOFT_CAP,
  GSC_INSPECT_HISTORY_MAX,
  GSC_INSPECT_MAX_BATCH,
} from './config.js';
import { sha256Hex } from './crypto.js';
import { errorResponse, jsonResponse, logEvent, readJsonBody } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';
import { getValidGscSession } from './google.js';
import { safeExternalFetch } from './safe-fetch.js';

const PROJECT_KEY = (id) => `project:${id}`;
const INSPECT_CACHE_KEY = (projectId, urlHash) => `cache:inspect:${projectId}:${urlHash}`;
const INSPECT_QUOTA_KEY = (projectId, day) => `quota:gsc_inspect:${projectId}:${day}`;
const INSPECT_HISTORY_KEY = (projectId) => `inspect_history:${projectId}`;

function utcDayString() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Verify target URL belongs to the selected GSC property (sc-domain: or URL-prefix).
 */
export function urlMatchesGscProperty(targetUrl, siteUrl) {
  let parsed;
  try {
    parsed = new URL(String(targetUrl));
  } catch {
    return { ok: false, message: 'Format URL tidak valid.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, message: 'Protokol URL harus http atau https.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, message: 'URL tidak boleh memuat kredensial.' };
  }

  const prop = String(siteUrl || '').trim();
  if (prop.startsWith('sc-domain:')) {
    const baseDomain = prop.slice('sc-domain:'.length).toLowerCase().replace(/\.$/, '');
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (host === baseDomain || host.endsWith(`.${baseDomain}`)) {
      return { ok: true, normalizedUrl: parsed.toString() };
    }
    return { ok: false, message: `URL ${host} berada di luar property domain ${prop}.` };
  }

  let propUrl;
  try {
    propUrl = new URL(prop);
  } catch {
    return { ok: false, message: 'Format property Google Search Console tidak valid.' };
  }
  if (parsed.origin === propUrl.origin && parsed.pathname.startsWith(propUrl.pathname)) {
    return { ok: true, normalizedUrl: parsed.toString() };
  }
  return { ok: false, message: `URL tidak sesuai dengan prefix property ${prop}.` };
}

function mapInspectionResult(inspectionUrl, apiJson) {
  const res = apiJson?.inspectionResult || {};
  const idx = res.indexStatusResult || {};
  const mob = res.mobileUsabilityResult || {};
  const rich = res.richResultsResult || {};

  return {
    url: inspectionUrl,
    verdict: idx.verdict || 'VERDICT_UNSPECIFIED',
    coverageState: idx.coverageState || null,
    robotsTxtState: idx.robotsTxtState || null,
    indexingState: idx.indexingState || null,
    pageFetchState: idx.pageFetchState || null,
    lastCrawlTime: idx.lastCrawlTime || null,
    googleCanonical: idx.googleCanonical || null,
    userCanonical: idx.userCanonical || null,
    crawledAs: idx.crawledAs || null,
    referringUrls: Array.isArray(idx.referringUrls) ? idx.referringUrls.slice(0, 5) : [],
    mobileUsabilityVerdict: mob.verdict || null,
    richResultsVerdict: rich.verdict || null,
    inspectionResultLink: res.inspectionResultLink || null,
    checkedAt: new Date().toISOString(),
    dataSource: 'GOOGLE_URL_INSPECTION_API',
  };
}

async function getQuotaInfo(env, projectId) {
  const day = utcDayString();
  const used = Number(await env.MEMET_SEO_KV.get(INSPECT_QUOTA_KEY(projectId, day))) || 0;
  return {
    day,
    used,
    softCap: GSC_INSPECT_DAILY_SOFT_CAP,
    googleDailyLimit: GSC_INSPECT_API_DAILY_LIMIT,
    remaining: Math.max(0, GSC_INSPECT_DAILY_SOFT_CAP - used),
  };
}

export async function handleIndexHistory(request, env, projectId) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const [history, quota, gsc] = await Promise.all([
    env.MEMET_SEO_KV.get(INSPECT_HISTORY_KEY(project.id), 'json'),
    getQuotaInfo(env, project.id),
    getValidGscSession(env, auth.user.id),
  ]);

  const ready = gsc.ok && Boolean(project.gscProperty);
  return jsonResponse({
    ok: true,
    projectId: project.id,
    gscProperty: project.gscProperty || null,
    gscStatus: !gsc.ok ? gsc.status : project.gscProperty ? 'CONNECTED' : 'PROPERTY_NOT_SELECTED',
    ready,
    quota,
    history: Array.isArray(history) ? history : [],
    readOnlyNote: 'Mode read-only: tidak pernah mengirim permintaan Request Indexing otomatis.',
  });
}

export async function handleIndexCheck(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const gsc = await getValidGscSession(env, auth.user.id, fetchImpl);
  if (!gsc.ok) {
    return errorResponse(
      gsc.status,
      gsc.status === 'OAUTH_NOT_CONFIGURED'
        ? 'Google OAuth belum dikonfigurasi pada backend. Status indexing tidak dapat diambil tanpa koneksi resmi Google.'
        : 'Akun Google Search Console belum terhubung. Hubungkan di menu Settings terlebih dahulu.',
      gsc.status === 'OAUTH_NOT_CONFIGURED' ? 503 : 409,
    );
  }
  if (!project.gscProperty) {
    return errorResponse(
      'PROPERTY_NOT_SELECTED',
      'Proyek ini belum terhubung ke property Google Search Console. Pilih property di menu Settings.',
      409,
    );
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const forceRefresh = Boolean(body.data.forceRefresh);
  let rawUrls = [];
  if (Array.isArray(body.data.urls)) rawUrls = body.data.urls;
  else if (typeof body.data.url === 'string') rawUrls = [body.data.url];

  const uniqueUrls = [...new Set(rawUrls.map((u) => String(u || '').trim()).filter(Boolean))];
  if (uniqueUrls.length === 0) {
    return errorResponse('INVALID_INPUT', 'Masukkan minimal 1 URL untuk diperiksa.', 400);
  }
  if (uniqueUrls.length > GSC_INSPECT_MAX_BATCH) {
    return errorResponse(
      'BATCH_TOO_LARGE',
      `Maksimum ${GSC_INSPECT_MAX_BATCH} URL per pemeriksaan batch.`,
      400,
    );
  }

  // Validate every URL belongs to this project's GSC property
  const normalizedUrls = [];
  for (const u of uniqueUrls) {
    const check = urlMatchesGscProperty(u, project.gscProperty);
    if (!check.ok) {
      return errorResponse('URL_OUT_OF_PROPERTY', check.message, 400, { invalidUrl: u });
    }
    normalizedUrls.push(check.normalizedUrl);
  }

  let quota = await getQuotaInfo(env, project.id);
  const results = [];
  const errors = [];
  let apiCallsMade = 0;

  for (const targetUrl of normalizedUrls) {
    const urlHash = (await sha256Hex(targetUrl)).slice(0, 20);
    const cacheKey = INSPECT_CACHE_KEY(project.id, urlHash);

    if (!forceRefresh) {
      const cached = await env.MEMET_SEO_KV.get(cacheKey, 'json');
      if (cached) {
        results.push({ ...cached, cached: true });
        continue;
      }
    }

    if (quota.used + apiCallsMade >= GSC_INSPECT_DAILY_SOFT_CAP) {
      return errorResponse(
        'QUOTA_EXCEEDED',
        `Batas kuota harian proyek tercapai (${GSC_INSPECT_DAILY_SOFT_CAP}/${GSC_INSPECT_API_DAILY_LIMIT}). Coba lagi besok.`,
        429,
        { quota, resultsSoFar: results },
      );
    }

    const endpoint = `${GSC_INSPECT_API_BASE}/urlInspection/index:inspect`;
    const resp = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${gsc.tokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inspectionUrl: targetUrl,
        siteUrl: project.gscProperty,
        languageCode: 'id-ID',
      }),
    });

    apiCallsMade++;
    if (!resp.ok) {
      errors.push({
        url: targetUrl,
        status: resp.status,
        message: resp.status === 429
          ? 'Kuota Google URL Inspection API tercapai.'
          : 'Gagal membaca hasil URL Inspection dari Google.',
      });
      continue;
    }

    const data = await resp.json();
    const mapped = mapInspectionResult(targetUrl, data);
    await env.MEMET_SEO_KV.put(cacheKey, JSON.stringify(mapped), { expirationTtl: GSC_INSPECT_CACHE_TTL });
    results.push({ ...mapped, cached: false });
  }

  if (apiCallsMade > 0) {
    const nextUsed = quota.used + apiCallsMade;
    await env.MEMET_SEO_KV.put(INSPECT_QUOTA_KEY(project.id, quota.day), String(nextUsed), {
      expirationTtl: 60 * 60 * 48,
    });
    quota = { ...quota, used: nextUsed, remaining: Math.max(0, GSC_INSPECT_DAILY_SOFT_CAP - nextUsed) };
  }

  // Update rolling history (deduplicate by URL, keep newest first, cap at 100)
  if (results.length > 0) {
    const existingHistory = (await env.MEMET_SEO_KV.get(INSPECT_HISTORY_KEY(project.id), 'json')) || [];
    const checkedUrls = new Set(results.map((r) => r.url));
    const merged = [
      ...results.map(({ cached: _c, ...rest }) => rest),
      ...existingHistory.filter((item) => !checkedUrls.has(item.url)),
    ].slice(0, GSC_INSPECT_HISTORY_MAX);
    await env.MEMET_SEO_KV.put(INSPECT_HISTORY_KEY(project.id), JSON.stringify(merged));

    await appendActivity(
      env,
      auth.user.id,
      'index.checked',
      `Memeriksa ${results.length} URL pada ${project.domain} (${apiCallsMade} call API, ${results.length - apiCallsMade} cache).`,
      'gsc_inspect',
    );
    logEvent('index.checked', {
      userId: auth.user.id,
      projectId: project.id,
      count: results.length,
      apiCalls: apiCallsMade,
    });
  }

  return jsonResponse({
    ok: true,
    projectId: project.id,
    gscProperty: project.gscProperty,
    apiCallsMade,
    quota,
    results,
    errors,
  });
}

/**
 * Forensic Google Index Failure Classifier (Indonesian, actionable, zero fabrication).
 */
export function classifyIndexIssue(inspection = {}, targetUrl = '') {
  const verdict = String(inspection.verdict || '').toUpperCase();
  const cov = String(inspection.coverageState || '').toLowerCase();
  const robots = String(inspection.robotsTxtState || '').toUpperCase();
  const idxState = String(inspection.indexingState || '').toUpperCase();
  const fetchState = String(inspection.pageFetchState || '').toUpperCase();
  const gCanon = String(inspection.googleCanonical || '').trim();
  const uCanon = String(inspection.userCanonical || '').trim();

  if (verdict === 'PASS') {
    return {
      category: 'OK_INDEXED',
      severity: 'ok',
      title: 'Sudah Diindeks Google',
      rootCause: 'Google sudah merayapi dan memasukkan URL ini ke indeks pencarian.',
      fixes: ['Pertahankan kualitas konten, tautan internal, dan kecepatan loading mobile.'],
      sendToAutopilot: false,
    };
  }
  if (robots === 'DISALLOWED' || cov.includes('blocked by robots')) {
    return {
      category: 'BLOCKED_ROBOTS',
      severity: 'high',
      title: 'Diblokir oleh robots.txt',
      rootCause: 'Aturan Disallow pada robots.txt mencegah Googlebot merayapi halaman ini.',
      fixes: [
        'Buka robots.txt dan hapus aturan Disallow yang memblokir path halaman ini.',
        'Pastikan halaman memang ingin tampil di Google Search (jangan buka halaman admin/login).',
      ],
      sendToAutopilot: false,
    };
  }
  if (idxState.includes('BLOCKED_BY_META_TAG') || idxState.includes('BLOCKED_BY_HTTP_HEADER') || cov.includes('noindex')) {
    return {
      category: 'BLOCKED_NOINDEX',
      severity: 'high',
      title: 'Diblokir Tag / Header noindex',
      rootCause: 'Halaman mengirim perintah noindex via <meta name="robots"> atau header HTTP X-Robots-Tag.',
      fixes: [
        'Hapus "noindex" dari <meta name="robots"> atau header HTTP X-Robots-Tag pada halaman publik.',
        'Setelah diperbaiki, biarkan Google merayapi ulang melalui sitemap-articles.xml.',
      ],
      sendToAutopilot: false,
    };
  }
  if (fetchState === 'NOT_FOUND' || cov.includes('404')) {
    return {
      category: 'HTTP_ERROR',
      severity: 'high',
      title: 'Halaman Tidak Ditemukan (404)',
      rootCause: 'Server mengembalikan status 404 atau halaman sudah dihapus/dipindah slug.',
      fixes: [
        'Pastikan URL benar dan halaman tersedia (HTTP 200).',
        'Jika slug lama sudah diganti, pasang redirect 301 ke URL aktif yang paling relevan.',
      ],
      sendToAutopilot: false,
    };
  }
  if (fetchState === 'SERVER_ERROR' || cov.includes('5xx') || cov.includes('server error')) {
    return {
      category: 'HTTP_ERROR',
      severity: 'high',
      title: 'Kesalahan Server (5xx)',
      rootCause: 'Server/Worker gagal merespons dengan normal saat Googlebot datang merayapi.',
      fixes: [
        'Periksa log error Worker/hosting dan pastikan respons halaman selalu HTTP 200 stabil.',
        'Cek batas waktu respons (target TTFB < 500 ms).',
      ],
      sendToAutopilot: false,
    };
  }
  if (cov.includes('soft 404')) {
    return {
      category: 'SOFT_404',
      severity: 'high',
      title: 'Soft 404 (Konten Kosong / Terlalu Tipis)',
      rootCause: 'Halaman mengembalikan HTTP 200 tetapi Google menilai isinya kosong, error, atau terlalu tipis untuk diindeks.',
      fixes: [
        'Perdalam konten menjadi minimal 650+ kata unik dengan struktur H1, H2, dan jawaban nyata.',
        'Kirim ke SEO Autopilot untuk diperdalam otomatis.',
      ],
      sendToAutopilot: true,
    };
  }
  if (cov.includes('redirect') || fetchState === 'REDIRECT_ERROR') {
    return {
      category: 'REDIRECT',
      severity: 'medium',
      title: 'Halaman Redirect',
      rootCause: 'URL ini mengarahkan pengunjung ke URL lain; Google mengindeks URL tujuan akhir, bukan URL perantara.',
      fixes: [
        'Ganti tautan internal dan sitemap agar langsung menunjuk ke URL tujuan akhir (HTTP 200).',
        'Hindari rantai redirect bertingkat (A → B → C).',
      ],
      sendToAutopilot: false,
    };
  }
  if (cov.includes('duplicate') || cov.includes('canonical') || (gCanon && uCanon && gCanon !== uCanon)) {
    return {
      category: 'CANONICAL_CONFLICT',
      severity: 'medium',
      title: 'Duplikat / Konflik Canonical',
      rootCause: `Google memilih URL canonical berbeda (${gCanon || 'tidak diketahui'}) dari URL yang diminta (${targetUrl || uCanon}).`,
      fixes: [
        'Pastikan <link rel="canonical"> menunjuk tegas ke 1 URL versi utama.',
        'Perkuat keunikan judul, meta description, dan paragraf pembuka dibanding halaman serupa.',
      ],
      sendToAutopilot: true,
    };
  }
  if (cov.includes('crawled - currently not indexed') || cov.includes('dirayapi - saat ini tidak diindeks')) {
    return {
      category: 'QUALITY_OR_THIN',
      severity: 'high',
      title: 'Sudah Dirayapi Tapi Belum Diindeks (Kualitas / Tipis)',
      rootCause: 'Googlebot sudah membaca halaman ini, tetapi menilai nilai unik/kedalaman/tautan internalnya belum cukup kuat untuk masuk indeks.',
      fixes: [
        'Perdalam artikel minimal 650–900 kata unik (tambahkan data/tabel/checklist/FAQ).',
        'Tambahkan 2–3 tautan internal dari beranda, /artikel, atau halaman jasa yang sudah terindeks.',
        'Perbaiki SEO Title (45–65 karakter) dan Meta Description (120–160 karakter) agar tidak mirip halaman lain.',
      ],
      sendToAutopilot: true,
    };
  }
  if (
    cov.includes('discovered - currently not indexed') ||
    cov.includes('ditemukan - saat ini tidak diindeks') ||
    cov.includes('unknown to google') ||
    cov.includes('tidak dikenali oleh google')
  ) {
    return {
      category: 'NOT_CRAWLED',
      severity: 'medium',
      title: 'Artikel Baru — Belum Pernah Dirayapi Googlebot',
      rootCause: 'Google belum pernah mengunjungi URL ini (wajar untuk artikel baru < 7 hari). Jika artikel sudah HTTP 200, canonical tepat, dan bebas noindex, masalahnya bukan di isi artikel — melainkan Google belum menjadwalkan crawl.',
      fixes: [
        'Langkah 1 (Tercepat): Klik tombol "Buka di Google Search Console (Minta Pengindeksan)" di bawah, lalu klik "Minta Pengindeksan" 1 kali (Google tidak menyediakan API otomatis untuk blog).',
        'Langkah 2 (Wajib SEO): Tambahkan tautan internal langsung ke artikel ini dari Beranda atau halaman layanan yang sudah terindeks agar Googlebot segera menemukannya.',
        'Langkah 3 (Pantau): Pastikan sitemap-index.xml dan sitemap-articles.xml aktif di Google Search Console, lalu cek ulang 2–7 hari kemudian.',
      ],
      sendToAutopilot: true,
    };
  }

  return {
    category: 'UNKNOWN',
    severity: 'medium',
    title: inspection.coverageState || 'Belum Diindeks (Perlu Pemeriksaan Teknis)',
    rootCause: 'Status belum masuk indeks Google. Periksa hasil audit teknis live di bawah ini untuk menemukan penghambat pastinya.',
    fixes: [
      'Periksa status HTTP, meta robots, canonical, jumlah kata, dan struktur heading pada halaman live.',
      'Pastikan halaman unik, mendalam (>= 650 kata), dan memiliki tautan internal.',
    ],
    sendToAutopilot: true,
  };
}

/**
 * Pure HTML forensic analyzer for live indexing blockers (runs on SSRF-safe fetched HTML).
 */
export function analyzeLiveHtmlForIndexing(html = '', targetUrl = '', headers = {}) {
  const raw = String(html || '');
  const findings = [];
  const fixes = [];

  const xRobots = String(headers.xRobotsTag || '').trim();
  if (/noindex/i.test(xRobots)) {
    findings.push(`Header HTTP X-Robots-Tag mengandung noindex (${xRobots}).`);
    fixes.push('Hapus directive noindex dari header HTTP X-Robots-Tag.');
  }

  const metaRobots = (raw.match(/<meta[^>]+name=["']robots["'][^>]*content=["']([^"']*)["'][^>]*>/i)
    || raw.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']robots["'][^>]*>/i))?.[1] || '';
  if (/noindex/i.test(metaRobots)) {
    findings.push(`Tag <meta name="robots"> memblokir indeks (${metaRobots}).`);
    fixes.push('Ubah <meta name="robots"> menjadi "index, follow" atau hapus directive noindex.');
  }

  const canonical = (raw.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']*)["'][^>]*>/i)
    || raw.match(/<link[^>]+href=["']([^"']*)["'][^>]*rel=["']canonical["'][^>]*>/i))?.[1] || '';
  if (!canonical) {
    findings.push('Tidak ditemukan tag <link rel="canonical">.');
    fixes.push(`Tambahkan <link rel="canonical" href="${targetUrl}">.`);
  } else {
    try {
      const cNorm = new URL(canonical, targetUrl).toString().replace(/\/$/, '');
      const tNorm = new URL(targetUrl).toString().replace(/\/$/, '');
      if (cNorm !== tNorm) {
        findings.push(`Canonical mengarah ke URL lain (${canonical}).`);
        fixes.push('Pastikan canonical sesuai dengan URL utama yang ingin diindeks Google.');
      }
    } catch {
      findings.push(`Format canonical tidak valid (${canonical}).`);
    }
  }

  const title = (raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();
  if (!title) {
    findings.push('Tag <title> kosong atau tidak ada.');
    fixes.push('Tambahkan SEO Title 45–65 karakter yang mengandung kata kunci utama.');
  } else if (title.length < 30 || title.length > 70) {
    findings.push(`Panjang <title> kurang ideal (${title.length} karakter; ideal 45–65).`);
    fixes.push('Sesuaikan SEO Title ke kisaran 45–65 karakter.');
  }

  const metaDesc = (raw.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i)
    || raw.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/i))?.[1] || '';
  if (!metaDesc) {
    findings.push('Meta description kosong atau tidak ada.');
    fixes.push('Tambahkan Meta Description unik 120–160 karakter.');
  } else if (metaDesc.length < 80 || metaDesc.length > 170) {
    findings.push(`Panjang meta description kurang ideal (${metaDesc.length} karakter; ideal 120–160).`);
  }

  const h1Count = (raw.match(/<h1\b[^>]*>/gi) || []).length;
  const h2Count = (raw.match(/<h2\b[^>]*>/gi) || []).length;
  if (h1Count === 0) {
    findings.push('Tidak ada heading <h1> di halaman.');
    fixes.push('Tambahkan tepat 1 heading <h1> berisi topik utama halaman.');
  } else if (h1Count > 1) {
    findings.push(`Terlalu banyak heading <h1> (${h1Count} buah; seharusnya 1).`);
  }
  if (h2Count < 2) {
    findings.push(`Subheading <h2> terlalu sedikit (${h2Count} buah; ideal >= 2).`);
  }

  const bodyText = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const wordCount = bodyText ? bodyText.split(/\s+/).length : 0;
  if (wordCount < 450) {
    findings.push(`Konten tipis terdeteksi (${wordCount} kata; target SEO >= 650 kata).`);
    fixes.push('Perdalam isi artikel di SEO Autopilot / Meditor agar >= 650 kata unik.');
  }

  const imgs = raw.match(/<img\b[^>]*>/gi) || [];
  let missingAlt = 0;
  for (const img of imgs) {
    const altMatch = img.match(/\balt=["']([^"']*)["']/i);
    if (!altMatch || !altMatch[1].trim()) missingAlt++;
  }
  if (missingAlt > 0) {
    findings.push(`${missingAlt} dari ${imgs.length} gambar tidak memiliki alt text deskriptif.`);
    fixes.push('Isi alt text alami pada seluruh gambar untuk membantu Google Images & konteks halaman.');
  }

  const internalLinks = (raw.match(/<a\b[^>]+href=["'](\/[^"']*|https?:\/\/[^"']*)["']/gi) || []).length;

  return {
    title,
    titleLength: title.length,
    metaDescLength: metaDesc.length,
    metaRobots: metaRobots || null,
    xRobotsTag: xRobots || null,
    canonical: canonical || null,
    h1Count,
    h2Count,
    wordCount,
    totalImages: imgs.length,
    missingAlt,
    internalLinks,
    findings,
    fixes,
  };
}

export async function handleIndexDiagnose(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const rawUrl = String(body.data.url || '').trim();
  const propCheck = project.gscProperty
    ? urlMatchesGscProperty(rawUrl, project.gscProperty)
    : { ok: true, normalizedUrl: rawUrl };
  if (!propCheck.ok) {
    return errorResponse('URL_OUT_OF_PROPERTY', propCheck.message, 400);
  }

  let inspection = body.data.inspection || null;
  if (!inspection) {
    const history = (await env.MEMET_SEO_KV.get(INSPECT_HISTORY_KEY(project.id), 'json')) || [];
    inspection = history.find((h) => h.url === propCheck.normalizedUrl) || {};
  }

  const classification = classifyIndexIssue(inspection, propCheck.normalizedUrl);

  // SSRF-safe live fetch of the exact target URL
  const fetched = await safeExternalFetch(propCheck.normalizedUrl, project.domain, {
    maxBytes: 512_000,
    timeoutMs: 8000,
    accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
    fetchImpl,
  });

  let liveAudit = null;
  let fetchNote = null;
  const isSameZoneSsrPath = /^\/(artikel|demo|sitemap-articles\.xml)(\/|$|\?)/i.test(new URL(propCheck.normalizedUrl).pathname);
  if (fetched.code) {
    fetchNote = `Pemeriksaan HTML live dibatasi/gagal (${fetched.code}: ${fetched.message || 'tidak terjangkau'}).`;
  } else if (fetched.status === 404 && isSameZoneSsrPath && /noindex/i.test(fetched.text || '')) {
    // Cloudflare Worker-to-same-zone-Worker quirk: fetch from memet-seo-api bypasses memet-cloud-api SSR route and hits Pages 404 origin!
    fetchNote = 'Catatan teknis Cloudflare: subrequest internal antar-Worker pada zona yang sama melewati route SSR (memet-cloud-api) sehingga mengembalikan halaman 404 fallback origin — BUKAN berarti artikel benar-benar 404 bagi Googlebot! Verifikasi URL secara publik di tab baru.';
  } else {
    liveAudit = {
      httpStatus: fetched.status,
      finalUrl: fetched.finalUrl,
      redirectCount: fetched.redirectChain?.length || 0,
      ...analyzeLiveHtmlForIndexing(fetched.text || '', propCheck.normalizedUrl, { xRobotsTag: fetched.xRobotsTag }),
    };
    if (fetched.status >= 400) {
      liveAudit.findings.unshift(`Server mengembalikan HTTP ${fetched.status} saat diakses langsung.`);
      liveAudit.fixes.unshift(`Perbaiki routing/halaman agar mengembalikan HTTP 200.`);
    }
    if (liveAudit.redirectCount > 0) {
      liveAudit.findings.push(`URL mengalami ${liveAudit.redirectCount}× redirect menuju ${fetched.finalUrl}.`);
    }
  }

  const allFixes = [...new Set([...(classification.fixes || []), ...(liveAudit?.fixes || [])])];

  return jsonResponse({
    ok: true,
    url: propCheck.normalizedUrl,
    diagnosis: {
      ...classification,
      coverageState: inspection.coverageState || null,
      verdict: inspection.verdict || null,
      robotsTxtState: inspection.robotsTxtState || null,
      googleCanonical: inspection.googleCanonical || null,
      userCanonical: inspection.userCanonical || null,
      lastCrawlTime: inspection.lastCrawlTime || null,
      liveAudit,
      fetchNote,
      recommendedFixes: allFixes,
      inspectionResultLink: inspection.inspectionResultLink || null,
      diagnosedAt: new Date().toISOString(),
    },
  });
}

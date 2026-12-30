import { SITEMAP_MAX_BYTES, SITEMAP_MAX_REDIRECTS, SITEMAP_TIMEOUT_MS } from './config.js';

export function isIpOrInternalHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === 'metadata.google.internal') return true;
  // IPv4 literal
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
  // IPv6 literal or bracketed IP
  if (h.includes(':') || h.startsWith('[') || h.endsWith(']')) return true;
  // Single-label host or numeric-only TLD
  if (!h.includes('.') || /\.\d+$/.test(h)) return true;
  return false;
}

/**
 * Strictly restrict outbound fetches to the project's domain or its subdomains.
 */
export function isAllowedProjectHost(hostname, projectDomain) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  const base = String(projectDomain || '').toLowerCase().replace(/\.$/, '');
  if (!base || isIpOrInternalHost(host) || isIpOrInternalHost(base)) return false;
  return host === base || host.endsWith(`.${base}`);
}

export function validateProjectFetchUrl(rawUrl, projectDomain, { allowHttp = false } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    return { ok: false, code: 'INVALID_URL', message: 'Format URL tidak valid.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'SSRF_BLOCKED', message: 'URL tidak boleh memuat kredensial.' };
  }
  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    return { ok: false, code: 'SSRF_BLOCKED', message: 'Hanya protokol HTTPS yang diizinkan untuk analisis otomatis.' };
  }
  if (parsed.port && parsed.port !== '443' && !(allowHttp && parsed.port === '80')) {
    return { ok: false, code: 'SSRF_BLOCKED', message: 'Port non-standar tidak diizinkan.' };
  }
  if (!isAllowedProjectHost(parsed.hostname, projectDomain)) {
    return {
      ok: false,
      code: 'SSRF_BLOCKED',
      message: `Host "${parsed.hostname}" berada di luar domain proyek "${projectDomain}".`,
    };
  }
  return { ok: true, url: parsed.toString(), parsed };
}

async function readBodyWithLimit(response, maxBytes) {
  if (!response.body) {
    const text = await response.text();
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes > maxBytes) return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
    return { ok: true, text, bytes };
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(merged);
  return { ok: true, text, bytes: total };
}

/**
 * SSRF-safe external fetch with manual redirect re-validation, timeout, and size cap.
 */
export async function safeExternalFetch(
  initialUrl,
  projectDomain,
  {
    maxBytes = SITEMAP_MAX_BYTES,
    timeoutMs = SITEMAP_TIMEOUT_MS,
    maxRedirects = SITEMAP_MAX_REDIRECTS,
    accept = 'application/xml,text/xml,text/plain;q=0.9,*/*;q=0.1',
    fetchImpl = fetch,
  } = {},
) {
  let currentUrl = initialUrl;
  const redirectChain = [];

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = validateProjectFetchUrl(currentUrl, projectDomain, { allowHttp: false });
    if (!check.ok) {
      return {
        ok: false,
        code: hop === 0 ? check.code : 'REDIRECT_BLOCKED',
        message: hop === 0 ? check.message : `Redirect diblokir: ${check.message}`,
        redirectChain,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp;
    try {
      resp = await fetchImpl(check.url, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'MemetSEOTools-Analyzer/1.0 (+https://seo.memet.web.id)',
          Accept: accept,
        },
      });
    } catch (err) {
      clearTimeout(timer);
      const isTimeout = err?.name === 'AbortError';
      return {
        ok: false,
        code: isTimeout ? 'FETCH_TIMEOUT' : 'FETCH_FAILED',
        message: isTimeout ? `Permintaan melewati batas waktu ${timeoutMs}ms.` : 'Gagal menghubungi server target.',
        redirectChain,
      };
    }
    clearTimeout(timer);

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('Location');
      if (!location) {
        return { ok: false, code: 'REDIRECT_INVALID', message: 'Header Location redirect tidak tersedia.', redirectChain };
      }
      if (hop >= maxRedirects) {
        return { ok: false, code: 'REDIRECT_LIMIT', message: `Terlalu banyak redirect (maks ${maxRedirects}).`, redirectChain };
      }
      let nextUrl;
      try {
        nextUrl = new URL(location, check.url).toString();
      } catch {
        return { ok: false, code: 'REDIRECT_INVALID', message: 'URL redirect tidak valid.', redirectChain };
      }
      redirectChain.push({ from: check.url, to: nextUrl, status: resp.status });
      currentUrl = nextUrl;
      continue;
    }

    const declaredLen = Number(resp.headers.get('Content-Length') || 0);
    if (declaredLen > maxBytes) {
      return {
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Ukuran respons (${declaredLen} bytes) melebihi batas ${maxBytes} bytes.`,
        redirectChain,
      };
    }

    const bodyResult = await readBodyWithLimit(resp, maxBytes);
    if (!bodyResult.ok) {
      return {
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Ukuran respons melebihi batas ${maxBytes} bytes.`,
        redirectChain,
      };
    }

    return {
      ok: resp.ok,
      status: resp.status,
      finalUrl: check.url,
      contentType: resp.headers.get('Content-Type') || '',
      xRobotsTag: resp.headers.get('X-Robots-Tag') || null,
      text: bodyResult.text,
      bytes: bodyResult.bytes,
      redirectChain,
    };
  }

  return { ok: false, code: 'REDIRECT_LIMIT', message: 'Batas redirect terlampaui.', redirectChain };
}

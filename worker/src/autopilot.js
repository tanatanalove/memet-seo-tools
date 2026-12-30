import { errorResponse, jsonResponse, logEvent, readJsonBody, sanitizeText } from './http.js';
import { appendActivity, authenticateRequest } from './auth.js';
import { classifySearchIntent } from './keywords.js';
import { evaluateArticleQuality } from './articles.js';

const PROJECT_KEY = (id) => `project:${id}`;
const ARTICLES_KEY = (projectId) => `articles:${projectId}`;

const AUTOPILOT_SEEDS = [
  'jasa pembuatan website',
  'biaya pembuatan website perusahaan',
  'jasa website sekolah ppdb',
  'jasa aplikasi android bisnis',
  'optimasi seo website google',
  'jasa pembuatan toko online umkm',
  'jasa portal berita online',
  'harga domain dan hosting website',
];

const SERVICE_LINK_MAP = [
  { match: /sekolah|ppdb|madrasah|kampus|universitas/i, url: 'https://memet.web.id/jasa-website-sekolah', anchor: 'jasa website sekolah dan PPDB online' },
  { match: /pesantren|pondok|santri|tpq|yayasan/i, url: 'https://memet.web.id/jasa-website-pesantren', anchor: 'jasa website pesantren dan yayasan' },
  { match: /android|apk|play store|aplikasi|kasir|pos/i, url: 'https://memet.web.id/jasa-pembuatan-aplikasi-android', anchor: 'jasa pembuatan aplikasi Android' },
  { match: /desa|kelurahan|pemerintah|kantor desa/i, url: 'https://memet.web.id/jasa-website-desa', anchor: 'jasa website desa digital' },
  { match: /kontraktor|bangunan|arsitek|konstruksi/i, url: 'https://memet.web.id/jasa-website-kontraktor', anchor: 'jasa website kontraktor profesional' },
  { match: /properti|rumah|perumahan|kavling|agen/i, url: 'https://memet.web.id/jasa-website-properti', anchor: 'jasa website properti dan developer' },
  { match: /toko|online|katalog|kuliner|e-commerce|ecommerce/i, url: 'https://memet.web.id/jasa-toko-online', anchor: 'jasa pembuatan toko online UMKM' },
  { match: /umkm|usaha kecil|warung|kedai|lokal/i, url: 'https://memet.web.id/jasa-website-umkm', anchor: 'jasa pembuatan website UMKM' },
  { match: /perusahaan|company|profil|korporat|cv|pt/i, url: 'https://memet.web.id/jasa-website-perusahaan', anchor: 'jasa website perusahaan profesional' },
  { match: /klinik|dokter|rumah sakit|kesehatan|apotek/i, url: 'https://memet.web.id/jasa-website-klinik', anchor: 'jasa website klinik dan kesehatan' },
  { match: /travel|tour|wisata|rental|hotel|homestay/i, url: 'https://memet.web.id/jasa-website-wisata', anchor: 'jasa website wisata dan travel' },
  { match: /lombok|mataram|ntb/i, url: 'https://memet.web.id/jasa-website-lombok', anchor: 'jasa pembuatan website Lombok' },
  { match: /sistem|web app|custom|dashboard|erp|saas|berita|media|portal/i, url: 'https://memet.web.id/jasa-aplikasi-web-custom', anchor: 'jasa aplikasi web custom profesional' },
];

const DEFAULT_LINK = { url: 'https://memet.web.id/', anchor: 'layanan pembuatan website profesional Memet Digital' };

const ALLOWED_TEXT_MODELS = {
  'colab-qwen2.5-coder-14b': { label: 'GPU L4 · Qwen 2.5 14B' },
  'colab-dolphin-3-8b': { label: 'GPU L4 · Dolphin 3.0 8B' },
  'colab-qwen2.5-coder-7b': { label: 'GPU L4 · Qwen 2.5 7B' },
  auto: { label: 'GPU L4 · Auto Router' },
};

const ALLOWED_IMAGE_MODELS = {
  'colab-flux-sdxl': { label: 'GPU L4 · FLUX.2-klein-4B', steps: 4 },
  'colab-z-image-turbo': { label: 'GPU L4 · Z-Image-Turbo 6B', steps: 9 },
};

function cetRoot(env) {
  return String(env?.OPENAI_BASE_URL || 'https://ai.falahw.my.id/v1')
    .replace(/\/v1\/?$/, '')
    .replace(/\/+$/, '');
}

function slugifySeo(text, maxLen = 72) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, maxLen)
    .replace(/^-+|-+$/g, '') || 'artikel-seo';
}

export function fitTitle(rawTitle, keyword) {
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
  let t = sanitizeText(rawTitle || '', 120).replace(/^["'#*\s]+|["'*]+$/g, '');
  if (t.length >= 45 && t.length <= 65) return t;
  if (t.length > 65) {
    const cut = t.slice(0, 62);
    const lastSpace = cut.lastIndexOf(' ');
    const trimmed = (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).replace(/[,:\-–—\s]+$/, '');
    if (trimmed.length >= 45 && trimmed.length <= 65) return trimmed;
    return trimmed.slice(0, 65).trim();
  }
  const base = t || cap(keyword);
  const suffixes = [' — Panduan Lengkap 2026', ' untuk Bisnis', ' & Checklist Praktis', ' di Indonesia'];
  for (const s of suffixes) {
    if ((base + s).length >= 45 && (base + s).length <= 65) return base + s;
  }
  const padded = `${base}: Panduan Lengkap, Biaya & Checklist`;
  return padded.length <= 65 ? padded : padded.slice(0, 65).replace(/\s+\S*$/, '').trim();
}

export function fitMetaDescription(rawMeta, keyword) {
  let m = sanitizeText(rawMeta || '', 260).replace(/[#*`]+/g, '').trim();
  if (m.length >= 120 && m.length <= 160) return m;
  if (m.length > 160) {
    const cut = m.slice(0, 157);
    const lastSpace = cut.lastIndexOf(' ');
    return `${(lastSpace > 115 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\s]+$/, '')}.`;
  }
  const kw = String(keyword || 'topik ini').trim();
  const base = m ? `${m.replace(/\.$/, '')}.` : `Panduan lengkap mengenai ${kw}.`;
  const padded = `${base} Pelajari kriteria penting, estimasi biaya, kesalahan umum, dan checklist praktis sebelum memulai proyek Anda.`;
  if (padded.length <= 160) return padded;
  const cut = padded.slice(0, 157);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 115 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\s]+$/, '')}.`;
}

export function pickContextualServiceLink(keyword, domain) {
  const isMemet = String(domain || '').toLowerCase().includes('memet.web.id');
  if (!isMemet) return { url: `https://${domain}/`, anchor: `layanan resmi ${domain}` };
  for (const entry of SERVICE_LINK_MAP) {
    if (entry.match.test(keyword)) return { url: entry.url, anchor: entry.anchor };
  }
  return DEFAULT_LINK;
}

const AI_SLOP_PATTERNS = [
  { regex: /\b(?:di|dalam)\s+era\s+digital(?:\s+(?:saat ini|yang serba cepat|modern|sekarang))?[,:\s]*/gi, label: 'Klise AI ("Di era digital...")' },
  { regex: /\btak dapat dipungkiri(?:\s+bahwa)?[,:\s]*/gi, label: 'Klise AI ("Tak dapat dipungkiri...")' },
  { regex: /\bdalam artikel ini(?:,)?\s+(?:kita|kami)\s+akan\s+membahas[^.]*\.\s*/gi, label: 'Klise AI ("Dalam artikel ini kita akan membahas...")' },
  { regex: /\bsebagai kesimpulan[,:\s]*/gi, label: 'Klise AI ("Sebagai kesimpulan...")' },
  { regex: /\btidak dapat dipungkiri(?:\s+lagi)?[,:\s]*/gi, label: 'Klise AI ("Tidak dapat dipungkiri...")' },
];

const ABSURD_PRICE_REGEX = /Rp\.?\s*(?:(?:[5-9]\d|\d{3,})\.\d{3}\.\d{3}|(?:[5-9]\d|\d{3,})\s*(?:juta|jt)|\d+(?:[.,]\d+)?\s*(?:miliar|milyar|M\b))/gi;

const EXPANSION_SLOTS = [
  {
    id: 'pricing_reality',
    heading: 'Estimasi Biaya Realistis & Komponen Harga di Indonesia',
    match: /estimasi biaya|rincian biaya|komponen harga|biaya realistis/i,
    onlyForTopic: /biaya|harga|tarif|jasa|website|aplikasi|toko|company profile|sekolah|portal|hosting|seo/i,
    instruction: 'Tulis subbagian biaya realistis di Indonesia dalam bentuk daftar poin atau tabel Markdown rapi (misal: Landing Page / UMKM Rp 250.000 – Rp 1.000.000, Company Profile Bisnis Rp 750.000 – Rp 5.000.000, Portal Berita / Katalog Rp 750.000 – Rp 3.000.000, Cloud Hosting mulai Rp 150.000/tahun, Custom Enterprise menyesuaikan ruang lingkup). Jelaskan singkat faktor pembeda tiap paket tanpa klaim berlebihan.',
  },
  {
    id: 'checklist',
    heading: 'Checklist Persiapan Sebelum Memulai',
    match: /checklist|daftar periksa|persiapan sebelum/i,
    onlyForTopic: null,
    instruction: 'Tulis 6–7 poin checklist persiapan praktis yang benar-benar bisa langsung dikerjakan pembaca sebelum memulai proyek atau mengambil keputusan. Gunakan format `- **Label:** penjelasan singkat konkret.`',
  },
  {
    id: 'common_mistakes',
    heading: 'Kesalahan Umum yang Sering Terjadi & Solusinya',
    match: /kesalahan umum|hindari kesalahan|jebakan umum/i,
    onlyForTopic: null,
    instruction: 'Tulis 4–5 kesalahan nyata di lapangan yang sering dilakukan pemilik bisnis/pembaca beserta solusi praktisnya. Gunakan bahasa lugas praktisi Indonesia, tanpa klise AI.',
  },
  {
    id: 'faq',
    heading: 'Pertanyaan yang Sering Diajukan (FAQ)',
    match: /\bfaq\b|pertanyaan yang sering/i,
    onlyForTopic: null,
    instruction: 'Tulis tepat 4 pertanyaan nyata ala Google People Also Ask dengan format `### Pertanyaan?` diikuti jawaban padat, jujur, dan spesifik 2–3 kalimat per pertanyaan.',
  },
  {
    id: 'implementation_tips',
    heading: 'Langkah Implementasi & Tips Optimasi Jangka Panjang',
    match: /langkah implementasi|tips optimasi|jangka panjang|strategi lanjutan/i,
    onlyForTopic: null,
    instruction: 'Tulis 4–5 langkah implementasi berurutan setelah proyek selesai (evaluasi performa mobile, keamanan, pembaruan konten rutin, dan pengukuran hasil di Search Console/Analytics) agar hasilnya tahan lama.',
  },
];

export function pickNextExpansionSlot(content = '', keyword = '', usedSlots = []) {
  const txt = String(content || '');
  const used = new Set(Array.isArray(usedSlots) ? usedSlots : []);
  for (const slot of EXPANSION_SLOTS) {
    if (used.has(slot.id)) continue;
    if (slot.onlyForTopic && !slot.onlyForTopic.test(keyword)) continue;
    if (slot.match.test(txt)) continue;
    return slot;
  }
  // Fallback if all headings matched loosely: pick any unused slot
  return EXPANSION_SLOTS.find((s) => !used.has(s.id)) || null;
}

export function mergeSectionIntoArticle(content = '', rawSection = '', fallbackHeading = '') {
  let section = String(rawSection || '')
    .replace(/```(?:markdown|md)?/gi, '')
    .replace(/```/g, '')
    .replace(/===\s*[A-Z_]+\s*===/gi, '')
    .trim();
  if (!section) return String(content || '').trim();

  // Downgrade any accidental H1 inside an appended section to H2
  section = section.replace(/^#\s+/gm, '## ');
  // Ensure inline markdown headings break onto their own line
  section = section.replace(/([^\n#])\s+(#{2,3}\s+)/g, '$1\n\n$2');
  // Add heading if AI forgot it
  if (!/^##\s+/m.test(section) && fallbackHeading) {
    section = `## ${fallbackHeading}\n\n${section}`;
  }

  const base = String(content || '').trim();
  // Prefer inserting new SEO sections BEFORE Kesimpulan, else BEFORE closing CTA blockquote, else at end
  const kesimpulanMarker = /\n+##\s*Kesimpulan\b/i;
  if (kesimpulanMarker.test(base)) {
    return base.replace(kesimpulanMarker, (m) => `\n\n${section}${m}`);
  }
  const ctaMarker = /\n+>\s*\*\*Butuh bantuan implementasi\?\*\*/i;
  if (ctaMarker.test(base)) {
    return base.replace(ctaMarker, `\n\n${section}\n\n> **Butuh bantuan implementasi?**`);
  }
  return `${base}\n\n${section}`.trim();
}

export function optimizeCoverAlt(rawAlt = '', title = '', keyword = '') {
  const clean = sanitizeText(rawAlt || '', 160).replace(/["'*`]+/g, '').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const generic = /^(gambar|foto|image|ilustrasi)(\s+\d+)?$/i.test(clean);
  if (!generic && words.length >= 5 && words.length <= 18) return clean;
  const baseTitle = sanitizeText(title || keyword || 'Panduan Website', 90);
  return `Ilustrasi editorial mengenai ${baseTitle.toLowerCase()} di ruang kerja modern`.slice(0, 140);
}

function tokenizeShingles(text = '') {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const set = new Set();
  for (let i = 0; i <= words.length - 3; i++) {
    set.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  }
  return set;
}

export function computeArticleUniqueness(content = '', otherDrafts = [], excludeId = null) {
  const mine = tokenizeShingles(content);
  if (mine.size < 10) return { uniquenessPct: 100, highestOverlapPct: 0, mostSimilarTitle: null };
  let maxOverlap = 0;
  let simTitle = null;
  for (const d of otherDrafts) {
    if (!d || (excludeId && d.id === excludeId)) continue;
    const theirs = tokenizeShingles(d.content || '');
    if (theirs.size < 10) continue;
    let shared = 0;
    for (const s of mine) if (theirs.has(s)) shared++;
    const overlap = Math.round((shared / Math.max(1, mine.size)) * 100);
    if (overlap > maxOverlap) {
      maxOverlap = overlap;
      simTitle = d.title || d.keyword || null;
    }
  }
  return {
    uniquenessPct: Math.max(0, 100 - maxOverlap),
    highestOverlapPct: maxOverlap,
    mostSimilarTitle: maxOverlap >= 20 ? simTitle : null,
  };
}

export function diagnoseArticleDefects({ keyword = '', title = '', metaDescription = '', content = '', coverAlt = '', quality = null }, domain = '') {
  const txt = String(content || '');
  const q = quality || evaluateArticleQuality({ title, metaDescription, content: txt, keyword });
  const defects = [];

  if (q.wordCount < 600) {
    defects.push({ id: 'word_count', severity: 'high', label: `Artikel terlalu pendek (${q.wordCount} kata, target minimal 650 kata — kurang ${Math.max(0, 650 - q.wordCount)} kata).` });
  }
  if (q.keywordDensityPct > 3) {
    defects.push({ id: 'keyword_stuffing', severity: 'high', label: `Kerapatan keyword terlalu tinggi (${q.keywordDensityPct}%, target <= 2.5%).` });
  }
  if (title.length < 45 || title.length > 65) {
    defects.push({ id: 'title_len', severity: 'medium', label: `Panjang SEO Title di luar 45–65 karakter (${title.length} karakter).` });
  }
  if (metaDescription.length < 120 || metaDescription.length > 160) {
    defects.push({ id: 'meta_len', severity: 'medium', label: `Panjang Meta Description di luar 120–160 karakter (${metaDescription.length} karakter).` });
  }
  if (q.h1Count !== 1) {
    defects.push({ id: 'h1_single', severity: 'medium', label: `Jumlah H1 tidak tepat (${q.h1Count} H1, harus 1).` });
  }
  if (q.h2Count < 2) {
    defects.push({ id: 'h2_structure', severity: 'medium', label: `Subheading H2 kurang (${q.h2Count} H2, minimal 2).` });
  }
  if (q.linkCount < 1) {
    defects.push({ id: 'internal_links', severity: 'medium', label: 'Belum ada tautan internal kontekstual.' });
  }
  const altWords = String(coverAlt || '').trim().split(/\s+/).filter(Boolean).length;
  if (coverAlt && altWords < 5) {
    defects.push({ id: 'image_alt', severity: 'low', label: `Alt text gambar terlalu singkat (${altWords} kata).` });
  }

  for (const p of AI_SLOP_PATTERNS) {
    if (p.regex.test(txt)) {
      defects.push({ id: 'ai_slop', severity: 'medium', label: p.label });
    }
    p.regex.lastIndex = 0;
  }

  const isStandardWebTopic = /website|company profile|perusahaan|umkm|sekolah|ppdb|toko online|portal berita|landing page/i.test(`${keyword} ${title} ${domain}`);
  const isEnterpriseExplicit = /enterprise|erp|banking|perbankan|custom app besar/i.test(`${keyword} ${title}`);
  if (isStandardWebTopic && !isEnterpriseExplicit) {
    const absurdMatches = txt.match(ABSURD_PRICE_REGEX);
    if (absurdMatches && absurdMatches.length > 0) {
      defects.push({
        id: 'absurd_price',
        severity: 'high',
        label: `Estimasi harga tidak realistis terdeteksi (${absurdMatches.slice(0, 2).join(', ')}) untuk website standar Indonesia.`,
      });
    }
  }

  const needsAiRepair = defects.some((d) => d.severity === 'high' || d.id === 'ai_slop');
  return { defects, needsAiRepair, quality: q };
}

export function repairTextDeterministically(content = '', keyword = '', domain = '') {
  let out = String(content || '').trim();
  const fixes = [];

  for (const p of AI_SLOP_PATTERNS) {
    const before = out;
    out = out.replace(p.regex, (m, offset) => {
      // If right at start of line, drop it cleanly
      const lineStart = offset === 0 || out[offset - 1] === '\n';
      if (lineStart) return '';
      return '';
    });
    p.regex.lastIndex = 0;
    if (out !== before) fixes.push(`Hapus ${p.label}`);
  }

  // Capitalize sentence starts left lowercase after dropping opener phrase
  out = out.replace(/(^|\n)([a-z])/g, (_, pre, ch) => `${pre}${ch.toUpperCase()}`);

  // Replace absurd hallucinated prices for standard web topics with realistic Indonesian ranges
  const isStandardWebTopic = /website|company profile|perusahaan|umkm|sekolah|ppdb|toko online|portal berita|landing page/i.test(`${keyword} ${domain}`);
  const isEnterpriseExplicit = /enterprise|erp|banking|perbankan/i.test(keyword);
  if (isStandardWebTopic && !isEnterpriseExplicit && ABSURD_PRICE_REGEX.test(out)) {
    ABSURD_PRICE_REGEX.lastIndex = 0;
    out = out.replace(
      /Rp\.?\s*(?:(?:[5-9]\d|\d{3,})\.\d{3}\.\d{3}|(?:[5-9]\d|\d{3,})\s*(?:juta|jt)|\d+(?:[.,]\d+)?\s*(?:miliar|milyar|M\b))(?:\s*[-–—]\s*Rp\.?\s*(?:(?:[5-9]\d|\d{3,})\.\d{3}\.\d{3}|(?:[5-9]\d|\d{3,})\s*(?:juta|jt)|\d+(?:[.,]\d+)?\s*(?:miliar|milyar|M\b)))?/gi,
      'Rp 750.000 – Rp 5.000.000 (skala standar; custom enterprise menyesuaikan kebutuhan)',
    );
    fixes.push('Koreksi estimasi harga tak realistis ke rentang pasar Indonesia');
  }
  ABSURD_PRICE_REGEX.lastIndex = 0;

  // Ensure list items end cleanly with punctuation
  const beforePunct = out;
  out = out.replace(/^(\s*(?:[-*]|\d+\.)\s+.*[^.!?:;,)\]`>])$/gm, '$1.');
  if (out !== beforePunct) fixes.push('Rapikan tanda baca akhir daftar poin');

  // Strip stray standalone dot lines sometimes emitted by 14B models between numbered items
  out = out.replace(/^\s*\.\s*$/gm, '');

  // Ensure inline markdown headings (e.g. "...biayanya. ## Faktor-Faktor") break cleanly onto their own line
  out = out.replace(/([^\n#])\s+(#{1,3}\s+)/g, '$1\n\n$2');

  // Remove accidental double blank lines
  out = out.replace(/\n{3,}/g, '\n\n').trim();
  return { content: out, fixes };
}

export function autoFixSeoDraft({ keyword, title, metaDescription, slug, content, coverAlt }, domain) {
  const cleanKw = sanitizeText(keyword, 100);
  const fixedTitle = fitTitle(title, cleanKw);
  const fixedMeta = fitMetaDescription(metaDescription, cleanKw);
  const fixedSlug = slugifySeo(slug || fixedTitle, 72);
  const detRepair = repairTextDeterministically(String(content || '').trim(), cleanKw, domain);
  let fixedContent = detRepair.content;
  const fixedAlt = optimizeCoverAlt(coverAlt, fixedTitle, cleanKw);

  // Ensure single H1 heading at top
  const h1Matches = fixedContent.match(/^#\s+/gm) || [];
  if (h1Matches.length === 0) {
    fixedContent = `# ${fixedTitle}\n\n${fixedContent}`;
  } else if (h1Matches.length > 1) {
    let seenFirst = false;
    fixedContent = fixedContent.replace(/^#\s+/gm, () => {
      if (!seenFirst) { seenFirst = true; return '# '; }
      return '## ';
    });
  }

  // Ensure at least 2 H2 subheadings exist
  const h2Count = (fixedContent.match(/^##\s+/gm) || []).length;
  if (h2Count < 2) {
    fixedContent += `\n\n## Pertanyaan yang Sering Diajukan (FAQ)\n\nTentukan ruang lingkup, estimasi waktu, dan target pengunjung sejak awal agar hasilnya terukur.\n\n## Kesimpulan & Langkah Selanjutnya\n\nGunakan checklist di atas sebagai panduan praktis sebelum mengambil keputusan.`;
  }

  // Ensure contextual internal link exists
  const hasLink = /\[[^\]]+\]\([^)]+\)|<a\s+[^>]*href=/i.test(fixedContent);
  const targetLink = pickContextualServiceLink(cleanKw, domain);
  if (!hasLink) {
    fixedContent += `\n\n> **Butuh bantuan implementasi?** Pelajari lebih lanjut di [${targetLink.anchor}](${targetLink.url}).`;
  }

  const quality = evaluateArticleQuality({
    title: fixedTitle,
    metaDescription: fixedMeta,
    content: fixedContent,
    keyword: cleanKw,
  });
  const diagnosis = diagnoseArticleDefects(
    { keyword: cleanKw, title: fixedTitle, metaDescription: fixedMeta, content: fixedContent, quality },
    domain,
  );

  return {
    keyword: cleanKw,
    title: fixedTitle,
    metaDescription: fixedMeta,
    slug: fixedSlug,
    content: fixedContent,
    coverAlt: fixedAlt,
    internalLinkAdded: !hasLink ? targetLink : null,
    deterministicFixes: detRepair.fixes,
    defects: diagnosis.defects,
    needsAiRepair: diagnosis.needsAiRepair,
    quality,
  };
}

export function parseStructuredArticle(rawText, fallbackKeyword) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;

  const sectionRegex = /===\s*(TITLE|SLUG|META|CATEGORY|COVER_ALT|COVER_CAPTION|IMAGE_PROMPT|CONTENT)\s*===/gi;
  const matches = [...txt.matchAll(sectionRegex)];
  if (matches.length >= 2) {
    const out = {};
    for (let i = 0; i < matches.length; i++) {
      const key = matches[i][1].toUpperCase();
      const start = matches[i].index + matches[i][0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index : txt.length;
      out[key] = txt.slice(start, end).trim();
    }
    if (out.CONTENT) {
      return {
        title: out.TITLE || fallbackKeyword,
        slug: out.SLUG || '',
        metaDescription: out.META || '',
        category: out.CATEGORY || 'Tips Website',
        coverAlt: out.COVER_ALT || '',
        coverCaption: out.COVER_CAPTION || '',
        imagePrompt: out.IMAGE_PROMPT || '',
        content: out.CONTENT,
      };
    }
  }

  return {
    title: fallbackKeyword,
    slug: '',
    metaDescription: '',
    category: 'Tips Website',
    coverAlt: '',
    coverCaption: '',
    imagePrompt: '',
    content: txt,
  };
}

const EDITORIAL_STYLE_SUFFIX = '16:9 widescreen modern editorial photography, clean natural lighting, Indonesian business office aesthetic, ultra crisp, zero readable text, no letters, no watermark';

export function buildEditorialImagePrompt(rawPrompt, keyword) {
  const base = sanitizeText(rawPrompt || '', 360).replace(/,?\s*16:9 widescreen modern editorial photography.*$/i, '').trim();
  if (base.length >= 30) {
    return `${base.replace(/[.,\s]+$/, '')}, ${EDITORIAL_STYLE_SUFFIX}`.slice(0, 480);
  }
  return `Modern minimalist Indonesian digital workspace showing web design and SEO analytics on a laptop screen, warm natural studio lighting, clean teal and navy color accents, professional editorial photography, subject related to ${sanitizeText(keyword, 80)}, ${EDITORIAL_STYLE_SUFFIX}`.slice(0, 480);
}

/**
 * Autonomous Keyword Discovery using REAL Google Autocomplete (ID) — zero paid API needed!
 */
export async function handleAutopilotDiscover(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  let bodyData = {};
  if ((request.headers.get('Content-Type') || '').toLowerCase().includes('application/json')) {
    const parsed = await readJsonBody(request);
    if (parsed.ok) bodyData = parsed.data;
  }

  const customSeed = sanitizeText(bodyData.seed || '', 80);
  const seeds = customSeed ? [customSeed] : AUTOPILOT_SEEDS.slice(0, 4);

  const drafts = (await env.MEMET_SEO_KV.get(ARTICLES_KEY(project.id), 'json')) || [];
  const usedKeywords = new Set(drafts.map((d) => String(d.keyword || '').toLowerCase().trim()));

  const candidates = new Map();
  let suggestOk = 0;

  for (const seed of seeds) {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&gl=id&hl=id&q=${encodeURIComponent(seed)}`;
    try {
      const resp = await fetchImpl(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 MemetSEOTools/1.0' },
      });
      if (!resp.ok) continue;
      suggestOk++;
      const json = await resp.json();
      const suggestions = Array.isArray(json?.[1]) ? json[1] : [];
      for (const s of suggestions) {
        const kw = String(s || '').trim().toLowerCase();
        if (kw.length < 8 || usedKeywords.has(kw)) continue;
        if (candidates.has(kw)) continue;
        const intent = classifySearchIntent(kw);
        const words = kw.split(/\s+/).length;
        // Honest opportunity score from real observable signals ONLY (never fake volume!)
        let score = 40;
        if (intent === 'commercial') score += 30;
        else if (intent === 'transactional') score += 28;
        else if (intent === 'local') score += 22;
        else score += 12;
        if (words >= 4 && words <= 7) score += 20;
        else if (words >= 3) score += 12;
        if (/\b(biaya|harga|cara memilih|tips|sekolah|ppdb|umkm|perusahaan|android|seo|toko)\b/i.test(kw)) score += 10;

        candidates.set(kw, {
          keyword: kw,
          seed,
          intent,
          wordCount: words,
          isLongTail: words >= 3,
          opportunityScore: Math.min(100, score),
          source: 'GOOGLE_SUGGEST_ID',
          volumeNote: 'Google Suggest nyata (tanpa angka volume palsu)',
        });
      }
    } catch {
      // skip seed on transient error
    }
  }

  const ranked = [...candidates.values()]
    .sort((a, b) => b.opportunityScore - a.opportunityScore || b.wordCount - a.wordCount)
    .slice(0, 12);

  await appendActivity(
    env,
    auth.user.id,
    'autopilot.keywords_discovered',
    `Menemukan ${ranked.length} keyword nyata dari Google Suggest ID (${suggestOk}/${seeds.length} seed).`,
    'autopilot',
  );

  return jsonResponse({
    ok: true,
    projectId: project.id,
    source: 'GOOGLE_AUTOCOMPLETE_ID',
    seedsChecked: seeds,
    keywords: ranked,
    recommended: ranked[0] || null,
    note: 'Diambil langsung dari Google Autocomplete Indonesia (gratis, data pencarian nyata — tidak mengarang volume/CPC).',
  });
}

export async function handleAutopilotStatus(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  if (!env?.OPENAI_API_KEY) {
    return jsonResponse({
      ok: true,
      configured: false,
      gpuOnline: false,
      textModels: ALLOWED_TEXT_MODELS,
      imageModels: ALLOWED_IMAGE_MODELS,
    });
  }

  let gpuOnline = false;
  let gpuInfo = null;
  try {
    const resp = await fetchImpl(`${cetRoot(env)}/health`);
    if (resp.ok) {
      const json = await resp.json();
      gpuOnline = Boolean(json?.gpu_online);
      gpuInfo = json?.gpu_info || null;
    }
  } catch {
    gpuOnline = false;
  }

  return jsonResponse({
    ok: true,
    configured: true,
    gpuOnline,
    gpuInfo: gpuInfo
      ? {
          gpu: gpuInfo.gpu,
          activeModel: gpuInfo.active_model,
          busy: Boolean(gpuInfo.busy),
          vramUsedGb: gpuInfo.vram_used_gb,
          vramTotalGb: gpuInfo.vram_total_gb,
        }
      : null,
    textModels: ALLOWED_TEXT_MODELS,
    imageModels: ALLOWED_IMAGE_MODELS,
    indexingHonestyNote: 'Google Indexing API resmi hanya untuk JobPosting/BroadcastEvent. Artikel blog diindeks alami lewat sitemap-articles.xml, internal link, dan dipantau melalui Google URL Inspection API.',
  });
}

export async function handleAutopilotStartText(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }
  if (!env?.OPENAI_API_KEY) {
    return errorResponse('LLM_NOT_CONFIGURED', 'API key CET AI belum dikonfigurasi pada Worker.', 503);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const keyword = sanitizeText(body.data.keyword, 100);
  if (keyword.length < 3) return errorResponse('INVALID_INPUT', 'Keyword minimal 3 karakter.', 400);

  const textModel = ALLOWED_TEXT_MODELS[body.data.textModel] ? body.data.textModel : 'colab-qwen2.5-coder-14b';
  const serviceLink = pickContextualServiceLink(keyword, project.domain);

  const systemPrompt = [
    'Anda adalah Senior SEO Writer bahasa Indonesia untuk situs bisnis & teknologi.',
    'Tulis artikel original, dalam, praktis, mudah dibaca (MINIMAL 650–850 kata, jangan ringkas!), TANPA kalimat klise seperti "Di era digital saat ini", TANPA keyword stuffing (jaga kerapatan kata kunci utama <= 2%), TANPA klaim jaminan ranking #1 Google.',
    'Jika membahas estimasi biaya website/aplikasi di Indonesia, gunakan angka realistis (UMKM/landing page mulai Rp 250rb–Rp 1jt, company profile bisnis Rp 750rb–Rp 5jt, portal berita/katalog Rp 750rb–Rp 3jt, cloud hosting mulai Rp 150rb/thn, custom enterprise sesuai kebutuhan). JANGAN menulis angka tak masuk akal seperti ratusan juta untuk profil perusahaan standar.',
    'WAJIB gunakan pemisah persis seperti berikut:',
    '===TITLE=== (45-65 karakter, mengandung keyword utama)',
    '===SLUG=== (huruf kecil dipisah tanda hubung)',
    '===META=== (120-158 karakter, persuasif dan jelas)',
    '===COVER_ALT=== (deskripsi alt text gambar 8-14 kata)',
    '===IMAGE_PROMPT=== (deskripsi foto editorial realistis bahasa Inggris tanpa teks/huruf)',
    '===CONTENT=== (artikel Markdown lengkap 650-850 kata dengan 1 heading #, 5 subheading ## termasuk Checklist & FAQ, paragraf pendek, dan kesimpulan utuh)',
  ].join('\n');

  const userPrompt = [
    `Domain target: ${project.domain}`,
    `Target keyword: "${keyword}"`,
    `Intent terdeteksi: ${classifySearchIntent(keyword)}`,
    `Sisipkan tepat 1 tautan internal alami ke: [${serviceLink.anchor}](${serviceLink.url})`,
    'Tulis artikel lengkap sampai bagian Kesimpulan & Langkah Selanjutnya selesai tuntas.',
  ].join('\n');

  const resp = await fetchImpl(`${cetRoot(env)}/api/chat/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: userPrompt,
      mode: 'chat',
      model: textModel,
      system_prompt: systemPrompt,
      history: [],
    }),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.ok || !data?.job_id) {
    return errorResponse('CET_JOB_ERROR', data?.detail || data?.error || `Gagal kirim job teks ke GPU L4 (HTTP ${resp.status}).`, 502);
  }

  return jsonResponse({
    ok: true,
    jobId: data.job_id,
    model: textModel,
    modelLabel: ALLOWED_TEXT_MODELS[textModel].label,
    keyword,
    stage: data.stage || 'Mengantre di GPU Colab L4...',
  });
}

export async function handleAutopilotStartRepair(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }
  if (!env?.OPENAI_API_KEY) {
    return errorResponse('LLM_NOT_CONFIGURED', 'API key CET AI belum dikonfigurasi pada Worker.', 503);
  }

  const body = await readJsonBody(request, 65_536);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const keyword = sanitizeText(body.data.keyword || '', 100);
  const content = String(body.data.content || '').trim();
  const title = sanitizeText(body.data.title || keyword, 120);
  const metaDescription = sanitizeText(body.data.metaDescription || '', 260);
  const coverAlt = sanitizeText(body.data.coverAlt || '', 160);
  const textModel = ALLOWED_TEXT_MODELS[body.data.textModel] ? body.data.textModel : 'colab-qwen2.5-coder-14b';
  if (keyword.length < 2 || content.length < 20) {
    return errorResponse('INVALID_INPUT', 'Keyword dan draft artikel wajib ada untuk perbaikan otomatis.', 400);
  }

  const diagnosis = diagnoseArticleDefects({ keyword, title, metaDescription, content }, project.domain);
  const issueLines = diagnosis.defects.length > 0
    ? diagnosis.defects.map((d, i) => `${i + 1}. ${d.label}`).join('\n')
    : '1. Tingkatkan kedalaman, kejelasan contoh nyata, dan keterbacaan agar layak terbit (700-850 kata).';
  const serviceLink = pickContextualServiceLink(keyword, project.domain);

  const systemPrompt = [
    'Anda adalah Pemimpin Redaksi & Editor SEO Senior Indonesia.',
    'Tugas Anda: PERBAIKI TOTAL draft artikel yang belum kompeten di bawah ini sampai memenuhi standar terbit kelas tinggi.',
    'ATURAN WAJIB:',
    '1. Tulis 680–850 kata yang benar-benar substantif, praktis, dan konkret (tulis minimal 6 bagian `##`, masing-masing 100–140 kata — BUKAN ringkasan pendek!).',
    '2. Jaga kerapatan keyword utama secara alami <= 2.2% (gunakan variasi kata/sinonim agar bebas keyword stuffing).',
    '3. DILARANG memakai klise AI ("Di era digital", "Tak dapat dipungkiri", "Dalam artikel ini kita akan membahas", "Sebagai kesimpulan").',
    '4. Jika membahas biaya website di Indonesia, wajib realistis (UMKM/landing page Rp 250rb–Rp 1jt, company profile standar Rp 750rb–Rp 5jt, portal berita Rp 750rb–Rp 3jt, cloud hosting mulai Rp 150rb/thn).',
    '5. Wajib memiliki: 1 heading `#`, minimal 5 subheading `##` (termasuk Rincian/Kriteria, Checklist Praktis, FAQ 3 pertanyaan, dan Kesimpulan), serta tanda baca rapi.',
    '6. Wajib sisipkan tepat 1 tautan internal alami sesuai konteks.',
    'WAJIB gunakan pemisah persis:',
    '===TITLE=== (45-65 karakter)',
    '===SLUG=== (huruf kecil dipisah tanda hubung)',
    '===META=== (120-158 karakter)',
    '===COVER_ALT=== (deskripsi alt text gambar 8-14 kata)',
    '===IMAGE_PROMPT=== (deskripsi foto editorial realistis bahasa Inggris tanpa teks/huruf)',
    '===CONTENT=== (artikel Markdown lengkap hasil perbaikan 680-850 kata)',
  ].join('\n');

  const userPrompt = [
    `Domain: ${project.domain}`,
    `Keyword utama: "${keyword}"`,
    `Tautan internal wajib: [${serviceLink.anchor}](${serviceLink.url})`,
    `DAFTAR KESALAHAN YANG WAJIB DIPERBAIKI:\n${issueLines}`,
    `Judul sebelumnya: ${title}`,
    `Meta sebelumnya: ${metaDescription}`,
    `Alt gambar sebelumnya: ${coverAlt}`,
    `DRAFT LAMA (PERBAIKI & KEMBANGKAN MENJADI 680-850 KATA):\n${content.slice(0, 6000)}`,
  ].join('\n\n');

  const resp = await fetchImpl(`${cetRoot(env)}/api/chat/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: userPrompt,
      mode: 'chat',
      model: textModel,
      system_prompt: systemPrompt,
      history: [],
    }),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.ok || !data?.job_id) {
    return errorResponse('CET_JOB_ERROR', data?.detail || data?.error || `Gagal kirim job perbaikan ke GPU L4 (HTTP ${resp.status}).`, 502);
  }

  return jsonResponse({
    ok: true,
    jobId: data.job_id,
    model: textModel,
    issuesTargeted: diagnosis.defects.map((d) => d.label),
    stage: 'Menjalankan perbaikan kualitas otomatis di GPU L4...',
  });
}

export async function handleAutopilotStartExpand(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }
  if (!env?.OPENAI_API_KEY) {
    return errorResponse('LLM_NOT_CONFIGURED', 'API key CET AI belum dikonfigurasi pada Worker.', 503);
  }

  const body = await readJsonBody(request, 65_536);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const keyword = sanitizeText(body.data.keyword || '', 100);
  const title = sanitizeText(body.data.title || keyword, 120);
  const content = String(body.data.content || '').trim();
  const usedSlots = Array.isArray(body.data.usedSlots) ? body.data.usedSlots : [];
  const textModel = ALLOWED_TEXT_MODELS[body.data.textModel] ? body.data.textModel : 'colab-qwen2.5-coder-14b';

  if (keyword.length < 2) return errorResponse('INVALID_INPUT', 'Keyword wajib diisi.', 400);

  const slot = (body.data.slotId && EXPANSION_SLOTS.find((s) => s.id === body.data.slotId)) || pickNextExpansionSlot(content, keyword, usedSlots);
  if (!slot) {
    return jsonResponse({ ok: true, done: true, message: 'Semua bagian SEO bernilai tinggi sudah tersedia.' });
  }

  const existingHeadings = [...content.matchAll(/^#{1,3}\s+(.+)$/gm)].map((m) => m[1].trim()).slice(0, 12);

  const systemPrompt = [
    'Anda adalah Penulis SEO Senior Indonesia. Tulis HANYA 1 bagian tambahan artikel yang diminta — BUKAN seluruh artikel, TANPA heading `# H1`, TANPA kata pengantar, TANPA penutup basa-basi.',
    'Target panjang: 200–260 kata yang padat, praktis, unik, dan mudah dipahami pembaca Indonesia.',
    'DILARANG memakai klise AI ("Di era digital", "Tak dapat dipungkiri", "Sebagai kesimpulan").',
    'Jaga pengulangan kata kunci utama tetap alami (maksimal 1 kali dalam bagian ini, selebihnya pakai sinonim).',
    `Wajib mulai tepat dengan: ## ${slot.heading}`,
  ].join('\n');

  const userPrompt = [
    `Judul artikel induk: "${title}"`,
    `Topik/keyword: "${keyword}"`,
    `Subjudul yang SUDAH ADA (DILARANG mengulang isi yang sama): ${existingHeadings.join(' | ') || '(belum ada)'}`,
    `TUGAS ANDA: ${slot.instruction}`,
    `Langsung tulis mulai dari "## ${slot.heading}" (200–260 kata, padat & konkret).`,
  ].join('\n\n');

  const resp = await fetchImpl(`${cetRoot(env)}/api/chat/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: userPrompt,
      mode: 'chat',
      model: textModel,
      max_tokens: 1200,
      system_prompt: systemPrompt,
      history: [],
    }),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.ok || !data?.job_id) {
    return errorResponse('CET_JOB_ERROR', data?.detail || data?.error || `Gagal kirim job ekspansi bagian ke GPU L4 (HTTP ${resp.status}).`, 502);
  }

  return jsonResponse({
    ok: true,
    done: false,
    jobId: data.job_id,
    slotId: slot.id,
    slotHeading: slot.heading,
    model: textModel,
    stage: `Menulis bagian "${slot.heading}" di GPU L4...`,
  });
}

export async function handleAutopilotMergeSection(request, env, projectId) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const body = await readJsonBody(request, 65_536);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const beforeQuality = evaluateArticleQuality({
    title: body.data.title || '',
    metaDescription: body.data.metaDescription || '',
    content: body.data.content || '',
    keyword: body.data.keyword || '',
  });
  const merged = mergeSectionIntoArticle(body.data.content || '', body.data.sectionMarkdown || '', body.data.slotHeading || '');
  const fixed = autoFixSeoDraft({ ...body.data, content: merged }, project.domain);
  const existingDrafts = (await env.MEMET_SEO_KV.get(ARTICLES_KEY(project.id), 'json')) || [];
  const uniqueness = computeArticleUniqueness(fixed.content, existingDrafts, body.data.excludeDraftId || null);

  return jsonResponse({
    ok: true,
    beforeWords: beforeQuality.wordCount,
    afterWords: fixed.quality.wordCount,
    addedWords: Math.max(0, fixed.quality.wordCount - beforeQuality.wordCount),
    uniqueness,
    fixed,
  });
}

export async function handleAutopilotStartImage(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }
  if (!env?.OPENAI_API_KEY) {
    return errorResponse('LLM_NOT_CONFIGURED', 'API key CET AI belum dikonfigurasi pada Worker.', 503);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const imageModel = ALLOWED_IMAGE_MODELS[body.data.imageModel] ? body.data.imageModel : 'colab-flux-sdxl';
  const prompt = buildEditorialImagePrompt(body.data.imagePrompt, body.data.keyword || body.data.title || 'seo article');
  const spec = ALLOWED_IMAGE_MODELS[imageModel];

  const seedBuf = new Uint32Array(1);
  crypto.getRandomValues(seedBuf);
  const seed = 100000 + (seedBuf[0] % 899999999);

  const resp = await fetchImpl(`${cetRoot(env)}/api/chat/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: prompt,
      prompt,
      mode: 'image',
      model: imageModel,
      width: 1024,
      height: 576,
      steps: spec.steps,
      seed,
      enhance_prompt: false,
    }),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.ok || !data?.job_id) {
    return errorResponse('CET_JOB_ERROR', data?.detail || data?.error || `Gagal kirim job gambar ke GPU L4 (HTTP ${resp.status}).`, 502);
  }

  return jsonResponse({
    ok: true,
    jobId: data.job_id,
    model: imageModel,
    modelLabel: spec.label,
    usedPrompt: prompt,
    stage: data.stage || `Merender gambar di ${spec.label}...`,
  });
}

export async function handleAutopilotPollJob(request, env, projectId, jobId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }
  if (!env?.OPENAI_API_KEY) {
    return errorResponse('LLM_NOT_CONFIGURED', 'API key CET AI belum dikonfigurasi.', 503);
  }

  const url = new URL(request.url);
  const kind = url.searchParams.get('kind') || 'text';
  const keyword = sanitizeText(url.searchParams.get('keyword') || '', 100);

  const resp = await fetchImpl(`${cetRoot(env)}/api/jobs/status/${encodeURIComponent(jobId)}`, {
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data) {
    return errorResponse('CET_POLL_ERROR', `Gagal cek status job GPU (HTTP ${resp.status}).`, 502);
  }

  if (data.status !== 'completed') {
    return jsonResponse({
      ok: true,
      status: data.status || 'running',
      progress: Number(data.progress) || 20,
      stage: data.stage || 'Memproses di GPU Colab L4...',
      error: data.error || null,
    });
  }

  if (kind === 'image') {
    const rawResultUrl = String(data.result_url || '');
    // Return safe same-origin proxy path so browser never sees API key
    let proxyPath = '';
    if (rawResultUrl) {
      const parsed = rawResultUrl.startsWith('/') ? rawResultUrl : new URL(rawResultUrl).pathname;
      proxyPath = `/api/v1/projects/${encodeURIComponent(project.id)}/autopilot/image-proxy?path=${encodeURIComponent(parsed)}`;
    }
    return jsonResponse({
      ok: true,
      status: 'completed',
      progress: 100,
      stage: 'Gambar editorial selesai!',
      imageProxyUrl: proxyPath,
      rawPath: rawResultUrl,
    });
  }

  if (kind === 'expand') {
    const sectionMarkdown = String(data.reply || '').trim();
    if (!sectionMarkdown) return errorResponse('EMPTY_AI_REPLY', 'Bagian tambahan kosong dari GPU L4.', 502);
    return jsonResponse({
      ok: true,
      status: 'completed',
      progress: 100,
      stage: 'Bagian SEO tambahan selesai ditulis!',
      sectionMarkdown,
    });
  }

  const parsed = parseStructuredArticle(data.reply || '', keyword || 'Panduan SEO');
  if (!parsed) {
    return errorResponse('EMPTY_AI_REPLY', 'GPU selesai namun respons teks kosong.', 502);
  }
  const fixed = autoFixSeoDraft(
    {
      keyword: keyword || parsed.title,
      title: parsed.title,
      metaDescription: parsed.metaDescription,
      slug: parsed.slug,
      content: parsed.content,
      coverAlt: parsed.coverAlt,
    },
    project.domain,
  );
  const existingDrafts = (await env.MEMET_SEO_KV.get(ARTICLES_KEY(project.id), 'json')) || [];
  const uniqueness = computeArticleUniqueness(fixed.content, existingDrafts, null);

  return jsonResponse({
    ok: true,
    status: 'completed',
    progress: 100,
    stage: 'Artikel SEO selesai & auto-perbaikan diterapkan!',
    article: {
      ...fixed,
      uniqueness,
      coverCaption: sanitizeText(parsed.coverCaption || fixed.title, 200),
      imagePrompt: buildEditorialImagePrompt(parsed.imagePrompt, keyword || fixed.title),
    },
  });
}

export async function handleAutopilotImageProxy(request, env, projectId, fetchImpl = fetch) {
  const auth = await authenticateRequest(request, env);
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const url = new URL(request.url);
  const rawPath = String(url.searchParams.get('path') || '').trim();
  // Strict allowlist against SSRF: ONLY CET AI /api/media/ paths
  if (!rawPath.startsWith('/api/media/') || rawPath.includes('..') || rawPath.includes('://')) {
    return errorResponse('INVALID_IMAGE_PATH', 'Path media tidak diizinkan.', 400);
  }

  const imgRes = await fetchImpl(`${cetRoot(env)}${rawPath}`, {
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
  });
  if (!imgRes.ok) {
    return errorResponse('IMAGE_FETCH_FAILED', `Gagal memuat gambar dari CET AI (HTTP ${imgRes.status}).`, 502);
  }

  return new Response(imgRes.body, {
    status: 200,
    headers: {
      'Content-Type': imgRes.headers.get('Content-Type') || 'image/jpeg',
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function handleAutoFixSeo(request, env, projectId) {
  const auth = await authenticateRequest(request, env, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const project = await env.MEMET_SEO_KV.get(PROJECT_KEY(projectId), 'json');
  if (!project || project.ownerId !== auth.user.id) {
    return errorResponse('NOT_FOUND', 'Proyek tidak ditemukan.', 404);
  }

  const body = await readJsonBody(request, 65_536);
  if (!body.ok) return errorResponse(body.code, body.message, body.status);

  const before = evaluateArticleQuality({
    title: body.data.title || '',
    metaDescription: body.data.metaDescription || '',
    content: body.data.content || '',
    keyword: body.data.keyword || '',
  });
  const fixed = autoFixSeoDraft(body.data, project.domain);
  const existingDrafts = (await env.MEMET_SEO_KV.get(ARTICLES_KEY(project.id), 'json')) || [];
  const uniqueness = computeArticleUniqueness(fixed.content, existingDrafts, body.data.excludeDraftId || null);
  logEvent('articles.autofixed', { userId: auth.user.id, projectId: project.id, before: before.score, after: fixed.quality.score });

  return jsonResponse({ ok: true, beforeScore: before.score, fixed: { ...fixed, uniqueness } });
}

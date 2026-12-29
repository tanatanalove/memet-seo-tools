export type ToolStatus = 'In Development' | 'Coming Soon' | 'Planned';

export interface SeoToolItem {
  id: string;
  name: string;
  category: 'Indexing' | 'Keywords' | 'Content' | 'Technical' | 'Growth';
  icon: string;
  status: ToolStatus;
  shortDesc: string;
  highlights: string[];
  dataSourceNote: string;
}

export const SEO_TOOLS: SeoToolItem[] = [
  {
    id: 'google-index-checker',
    name: 'Google Index Checker',
    category: 'Indexing',
    icon: 'search-check',
    status: 'In Development',
    shortDesc: 'Pantau status indeks halaman, alasan belum terindeks, canonical, dan perubahan cakupan URL dari satu dashboard.',
    highlights: ['Deteksi halaman Indexed vs Not Indexed', 'Audit canonical & status HTTP', 'Prioritas URL untuk evaluasi'],
    dataSourceNote: 'Membutuhkan integrasi Google Search Console resmi untuk data indeks aktual.',
  },
  {
    id: 'google-image-index-checker',
    name: 'Google Image Index Checker',
    category: 'Indexing',
    icon: 'image',
    status: 'Coming Soon',
    shortDesc: 'Periksa kesiapan sitemap gambar, atribut alt text, resolusi, dan status keterbacaan visual oleh Google Images.',
    highlights: ['Validasi <image:loc> pada sitemap', 'Cek alt text & ukuran file', 'Deteksi URL gambar error'],
    dataSourceNote: 'Data impresi & klik Google Images memerlukan otorisasi Search Console.',
  },
  {
    id: 'advanced-keyword-research',
    name: 'Advanced Keyword Research',
    category: 'Keywords',
    icon: 'sparkles',
    status: 'In Development',
    shortDesc: 'Eksplorasi seed keyword, variasi long-tail, pertanyaan pembaca, search intent, dan estimasi tingkat persaingan.',
    highlights: ['Filter search intent otomatis', 'Variasi long-tail & pertanyaan', 'Pemetaan peluang topik lokal & nasional'],
    dataSourceNote: 'Angka volume/CPC akan ditarik dari penyedia data keyword resmi atau API terotorisasi.',
  },
  {
    id: 'keyword-clustering',
    name: 'Keyword Clustering',
    category: 'Keywords',
    icon: 'layers',
    status: 'Coming Soon',
    shortDesc: 'Kelompokkan ratusan keyword ke dalam cluster topik semantik agar terhindar dari kanibalisasi halaman.',
    highlights: ['Pengelompokan berbasis topik & intent', 'Pemetaan 1 cluster = 1 halaman target', 'Struktur silo konten rapi'],
    dataSourceNote: 'Tersedia dalam fase integrasi riset keyword.',
  },
  {
    id: 'seo-article-generator',
    name: 'SEO Article Generator',
    category: 'Content',
    icon: 'file-text',
    status: 'In Development',
    shortDesc: 'Susun outline dan draf artikel original, mendalam, dan bermanfaat dengan struktur heading serta checklist editorial.',
    highlights: ['Berbasis search intent nyata', 'Bebas keyword stuffing', 'Checklist kualitas sebelum terbit'],
    dataSourceNote: 'Setiap artikel tetap memerlukan tinjauan editor manusia sebelum publikasi.',
  },
  {
    id: 'organic-traffic-intelligence',
    name: 'Organic Traffic Intelligence',
    category: 'Growth',
    icon: 'trending-up',
    status: 'In Development',
    shortDesc: 'Gabungkan sinyal Google Search Console dan analitik perilaku untuk menemukan peluang pertumbuhan trafik organik.',
    highlights: ['Halaman dengan impresi naik', 'Peluang optimasi CTR', 'Perbandingan periode fleksibel'],
    dataSourceNote: 'Terhubung aman ke GA4 & Search Console milik pengguna (read-only).',
  },
  {
    id: 'website-seo-audit',
    name: 'Website SEO Audit',
    category: 'Technical',
    icon: 'shield-check',
    status: 'In Development',
    shortDesc: 'Pemindaian menyeluruh title, meta description, heading hierarchy, canonical, Open Graph, dan struktur schema.',
    highlights: ['Skor kesehatan on-page transparan', 'Daftar prioritas perbaikan cepat', 'Ekspor ringkasan audit'],
    dataSourceNote: 'Berbasis pemindaian HTML publik & aturan SEO teknis terukur.',
  },
  {
    id: 'technical-seo-analyzer',
    name: 'Technical SEO Analyzer',
    category: 'Technical',
    icon: 'cpu',
    status: 'Coming Soon',
    shortDesc: 'Evaluasi Core Web Vitals, robots.txt, header keamanan, redirect chain, dan kesiapan mobile-first.',
    highlights: ['Audit LCP, INP & CLS', 'Cek redirect loop / 404', 'Validasi struktur HTTPS & header'],
    dataSourceNote: 'Menggunakan sinyal lab & data lapangan jika tersedia.',
  },
  {
    id: 'serp-analyzer',
    name: 'SERP Analyzer',
    category: 'Keywords',
    icon: 'globe',
    status: 'Coming Soon',
    shortDesc: 'Bandingkan format konten, panjang pembahasan, struktur heading, dan fitur SERP dari halaman yang muncul di Google.',
    highlights: ['Deteksi format konten dominan', 'Identifikasi celah informasi', 'Ringkasan struktur kompetitor'],
    dataSourceNote: 'Memerlukan sumber data SERP terotorisasi.',
  },
  {
    id: 'backlink-intelligence',
    name: 'Backlink Intelligence',
    category: 'Growth',
    icon: 'link-2',
    status: 'Planned',
    shortDesc: 'Pantau profil referring domain, kualitas anchor text, dan tautan rusak secara berkala.',
    highlights: ['Klasifikasi anchor text', 'Deteksi tautan menuju 404', 'Fokus tautan natural & relevan'],
    dataSourceNote: 'Direncanakan bersama mitra indeks backlink pihak ketiga.',
  },
  {
    id: 'keyword-rank-tracker',
    name: 'Keyword Rank Tracker',
    category: 'Growth',
    icon: 'bar-chart',
    status: 'Coming Soon',
    shortDesc: 'Lacak perubahan posisi rata-rata keyword bisnis dan artikel per perangkat dan wilayah dari waktu ke waktu.',
    highlights: ['Histori posisi per halaman', 'Segmentasi brand vs non-brand', 'Tanpa klaim jaminan posisi #1'],
    dataSourceNote: 'Terintegrasi dengan rata-rata posisi Search Console & data pelacakan terjadwal.',
  },
  {
    id: 'seo-content-planner',
    name: 'SEO Content Planner',
    category: 'Content',
    icon: 'calendar',
    status: 'Planned',
    shortDesc: 'Rencanakan kalender editorial bulanan berbasis cluster topik, prioritas bisnis, dan jadwal pembaruan konten.',
    highlights: ['Pipeline ide → brief → review', 'Pengingat refresh artikel lama', 'Kolaborasi tim agensi'],
    dataSourceNote: 'Berjalan di workspace tim multi-proyek.',
  },
  {
    id: 'sitemap-analyzer',
    name: 'Sitemap Analyzer',
    category: 'Technical',
    icon: 'git-branch',
    status: 'In Development',
    shortDesc: 'Validasi sitemap XML, sitemap index, image sitemap, duplikasi URL, dan konsistensi status HTTP.',
    highlights: ['Deteksi URL 301/404 di sitemap', 'Validasi <lastmod> & duplikasi', 'Cek tautan sitemap di robots.txt'],
    dataSourceNote: 'Menganalisis file sitemap publik secara langsung.',
  },
  {
    id: 'internal-link-analyzer',
    name: 'Internal Link Analyzer',
    category: 'Technical',
    icon: 'network',
    status: 'Coming Soon',
    shortDesc: 'Temukan halaman yatim (orphan pages), distribusi anchor text internal, dan rekomendasi penghubung topik.',
    highlights: ['Deteksi orphan page', 'Peta klaster tautan kontekstual', 'Prioritas aliran otoritas internal'],
    dataSourceNote: 'Berdasarkan crawl struktur tautan domain pengguna.',
  },
  {
    id: 'competitor-seo-research',
    name: 'Competitor SEO Research',
    category: 'Growth',
    icon: 'target',
    status: 'Planned',
    shortDesc: 'Bandingkan arsitektur konten, topik yang belum digarap, dan struktur halaman layanan dibanding kompetitor.',
    highlights: ['Analisis content gap', 'Perbandingan struktur silo', 'Peluang keyword komersial baru'],
    dataSourceNote: 'Menggunakan data publik & sumber SEO terotorisasi.',
  },
];

export interface KeywordRow {
  keyword: string;
  cluster: string;
  intent: 'Commercial' | 'Informational' | 'Transactional' | 'Local';
  volume: string;
  kd: number;
  cpc: string;
  opportunity: string;
}

export const DEMO_KEYWORDS: Record<string, KeywordRow[]> = {
  'jasa website': [
    { keyword: 'jasa pembuatan website profesional', cluster: 'Core Service', intent: 'Commercial', volume: '1.900', kd: 42, cpc: 'Rp 8.400', opportunity: 'Halaman Layanan Utama' },
    { keyword: 'cara memilih jasa pembuatan website', cluster: 'Buyer Guide', intent: 'Informational', volume: '480', kd: 21, cpc: 'Rp 3.200', opportunity: 'Artikel Edukasi + CTA' },
    { keyword: 'biaya pembuatan website perusahaan', cluster: 'Pricing', intent: 'Commercial', volume: '880', kd: 28, cpc: 'Rp 6.100', opportunity: 'Artikel Transparansi Harga' },
    { keyword: 'jasa website sekolah dan ppdb online', cluster: 'Education', intent: 'Transactional', volume: '720', kd: 24, cpc: 'Rp 5.500', opportunity: 'Landing Page Vertikal' },
    { keyword: 'jasa pembuatan website lombok', cluster: 'Regional', intent: 'Local', volume: '210', kd: 16, cpc: 'Rp 4.300', opportunity: 'Halaman Regional' },
    { keyword: 'checklist kontrak pembuatan website', cluster: 'Buyer Guide', intent: 'Informational', volume: '170', kd: 14, cpc: 'Rp 2.100', opportunity: 'Lead Magnet / Artikel' },
  ],
  'aplikasi android': [
    { keyword: 'jasa pembuatan aplikasi android bisnis', cluster: 'Core Service', intent: 'Commercial', volume: '1.300', kd: 39, cpc: 'Rp 9.200', opportunity: 'Halaman Layanan' },
    { keyword: 'biaya bikin aplikasi android umkm', cluster: 'Pricing', intent: 'Commercial', volume: '590', kd: 23, cpc: 'Rp 5.800', opportunity: 'Artikel Estimasi Biaya' },
    { keyword: 'contoh aplikasi kasir pos android', cluster: 'Showcase', intent: 'Informational', volume: '1.100', kd: 26, cpc: 'Rp 4.000', opportunity: 'Halaman Demo Interaktif' },
    { keyword: 'panduan rilis aplikasi google play store', cluster: 'Guide', intent: 'Informational', volume: '880', kd: 29, cpc: 'Rp 3.100', opportunity: 'Artikel Tutorial Lengkap' },
  ],
};

export const CONTENT_ENGINE_STEPS = [
  { step: '01', title: 'Masukkan Target Keyword', desc: 'Tentukan topik utama dan konteks audiens website Anda.' },
  { step: '02', title: 'Analisis Search Intent', desc: 'Pahami apakah pencari butuh panduan, perbandingan, atau solusi langsung.' },
  { step: '03', title: 'Peta Kebutuhan Pembaca', desc: 'Kumpulkan pertanyaan nyata dan subtopik penting agar konten komprehensif.' },
  { step: '04', title: 'Susun Outline Terstruktur', desc: 'Rancang alur H1–H3, tabel ringkas, dan checklist yang mudah dipindai.' },
  { step: '05', title: 'Buat Artikel Original', desc: 'Tulis pembahasan orisinal yang akurat tanpa spam atau keyword stuffing.' },
  { step: '06', title: 'Optimasi On-Page & Link', desc: 'Rapikan title, meta description, heading, dan tautan internal relevan.' },
  { step: '07', title: 'Evaluasi Sebelum Publikasi', desc: 'Tinjau akurasi fakta, keterbacaan, dan kualitas editorial oleh tim Anda.' },
];

export const PRICING_TIERS = [
  {
    name: 'Free',
    tagline: 'Eksplorasi awal & uji coba konsep platform.',
    badge: 'Akses Awal',
    features: ['1 website terdaftar', 'Ringkasan audit on-page dasar', 'Preview struktur sitemap', 'Limit riset keyword dasar'],
    cta: 'Daftar Waitlist',
    highlight: false,
  },
  {
    name: 'Starter',
    tagline: 'Untuk blogger, UMKM & pemilik website mandiri.',
    badge: 'Segera Hadir',
    features: ['Hingga 3 website', 'Google Index & Image Checker', 'Riset & clustering keyword', 'Rekomendasi optimasi konten'],
    cta: 'Daftar Waitlist',
    highlight: false,
  },
  {
    name: 'Professional',
    tagline: 'Untuk SEO specialist & tim growth aktif.',
    badge: 'Paling Diminati',
    features: ['Hingga 15 website', 'AI SEO Content Engine lengkap', 'Organic Traffic & CTR Intelligence', 'Rank tracking & audit teknikal'],
    cta: 'Daftar Waitlist',
    highlight: true,
  },
  {
    name: 'Agency',
    tagline: 'Untuk agensi digital & multi-klien skala besar.',
    badge: 'Enterprise',
    features: ['Banyak workspace klien', 'Competitor & internal link map', 'Laporan siap presentasi klien', 'Akses kolaborasi tim'],
    cta: 'Diskusi Kebutuhan',
    highlight: false,
  },
];

export const FAQ_ITEMS = [
  {
    q: 'Apa itu MEMET SEO TOOLS?',
    a: 'MEMET SEO TOOLS adalah platform SEO Intelligence terpadu yang dirancang oleh Memet Digital untuk menyatukan riset keyword, pemantauan indeks Google, audit SEO teknikal, perencanaan konten, dan analisis pertumbuhan organik dalam satu ruang kerja profesional.',
  },
  {
    q: 'Apakah harus menghubungkan Google Search Console?',
    a: 'Untuk membaca data klik, impresi, CTR, posisi rata-rata, dan status pengindeksan URL resmi dari Google, Anda perlu menghubungkan properti Google Search Console secara read-only. Fitur seperti audit on-page dan validasi sitemap tetap dapat dijalankan dari URL publik.',
  },
  {
    q: 'Apakah data keyword yang ditampilkan saat ini akurat?',
    a: 'Seluruh angka keyword, grafik trafik, dan status indeks pada halaman landing ini diberi label DEMO/Ilustratif untuk memperlihatkan antarmuka platform. Saat modul riset dirilis penuh, data akan bersumber dari integrasi API resmi dan ditandai jelas asal datanya.',
  },
  {
    q: 'Apakah bisa digunakan untuk banyak website?',
    a: 'Ya. Arsitektur workspace MEMET SEO TOOLS dirancang mendukung multi-website sehingga pemilik portofolio situs, tim pemasaran, maupun agensi dapat memantau beberapa domain tanpa mencampur data antar proyek.',
  },
  {
    q: 'Apakah platform menjamin peringkat pertama di Google?',
    a: 'Tidak. Tidak ada tools atau agensi yang dapat menjamin peringkat pertama Google karena algoritma pencarian terus berubah dan dipengaruhi kualitas konten, otoritas domain, pengalaman pengguna, serta persaingan. Platform ini membantu Anda mengambil keputusan berbasis data yang terukur.',
  },
  {
    q: 'Apakah ada AI SEO Article Generator?',
    a: 'Ya, modul SEO Article Generator sedang dikembangkan dengan pendekatan kualitas-pertama: dimulai dari analisis search intent, outline terstruktur, dan checklist editorial — bukan produksi massal artikel tipis atau keyword stuffing.',
  },
];

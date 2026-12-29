import React from 'react';
import { Icon } from './Icons';

interface ModuleMeta {
  title: string;
  icon: string;
  status: 'IN DEVELOPMENT' | 'COMING SOON' | 'PLANNED';
  badgeType: 'src-demo' | 'src-off';
  description: string;
  requirement: string;
  plannedFeatures: string[];
}

export const MODULE_META: Record<string, ModuleMeta> = {
  'index-checker': {
    title: 'Google Index Checker',
    icon: 'search-check',
    status: 'IN DEVELOPMENT',
    badgeType: 'src-demo',
    description: 'Pemeriksaan status indeks URL, canonical, status HTTP, dan perubahan cakupan pengindeksan dari Google Search Console.',
    requirement: 'Membutuhkan koneksi Google Search Console read-only untuk data URL aktual. Tidak ada permintaan indexing otomatis pada mode read-only.',
    plannedFeatures: ['Ringkasan Indexed vs Not Indexed', 'Filter alasan pengecualian URL', 'Validasi status HTTP & canonical'],
  },
  'image-index': {
    title: 'Image Index Intelligence',
    icon: 'image',
    status: 'COMING SOON',
    badgeType: 'src-off',
    description: 'Pemantauan kesiapan image sitemap, atribut alt text, serta data klik/impresi Google Images.',
    requirement: 'Membutuhkan otorisasi Search Console serta izin pemeriksaan sitemap publik oleh pemilik domain.',
    plannedFeatures: ['Validasi <image:loc> sitemap', 'Audit alt text & dimensi', 'Monitoring impresi Google Images'],
  },
  'keyword-research': {
    title: 'Keyword Research',
    icon: 'sparkles',
    status: 'IN DEVELOPMENT',
    badgeType: 'src-demo',
    description: 'Riset seed keyword, variasi long-tail, pertanyaan pembaca, search intent, dan pemetaan peluang topik.',
    requirement: 'Belum terhubung ke penyedia data volume/CPC resmi. Data demo hanya tersedia pada halaman landing publik.',
    plannedFeatures: ['Eksplorasi long-tail keyword', 'Klasifikasi search intent', 'Ekspor daftar kata kunci'],
  },
  'keyword-clustering': {
    title: 'Keyword Clustering',
    icon: 'layers',
    status: 'COMING SOON',
    badgeType: 'src-off',
    description: 'Pengelompokan semantik ratusan kata kunci agar 1 topik tidak saling kanibalisasi.',
    requirement: 'Tersedia setelah modul Keyword Research diaktifkan.',
    plannedFeatures: ['Clustering berbasis intent', 'Struktur silo halaman target', 'Rekomendasi brief artikel'],
  },
  'article-generator': {
    title: 'SEO Article Generator',
    icon: 'file-text',
    status: 'IN DEVELOPMENT',
    badgeType: 'src-demo',
    description: 'Penyusunan outline dan draf artikel original berkualitas tinggi berbasis search intent dengan tinjauan editor manusia.',
    requirement: 'Memerlukan konfigurasi penyedia AI backend terpisah. Tidak ada API key di frontend.',
    plannedFeatures: ['Outline H1–H3 terstruktur', 'Bebas keyword stuffing', 'Checklist editorial pra-publikasi'],
  },
  'seo-audit': {
    title: 'Website SEO Audit',
    icon: 'shield-check',
    status: 'IN DEVELOPMENT',
    badgeType: 'src-demo',
    description: 'Audit on-page (title, meta description, heading hierarchy, canonical, Open Graph, dan structured data).',
    requirement: 'Audit dijalankan hanya setelah pemilik proyek menekan tombol scan secara eksplisit (tanpa crawling otomatis).',
    plannedFeatures: ['Skor kesehatan on-page transparan', 'Daftar prioritas perbaikan', 'Validasi Open Graph & canonical'],
  },
  'sitemap-analyzer': {
    title: 'Sitemap Analyzer',
    icon: 'git-branch',
    status: 'IN DEVELOPMENT',
    badgeType: 'src-demo',
    description: 'Validasi file sitemap XML, sitemap index, duplikasi URL, dan tautan sitemap di robots.txt.',
    requirement: 'Berjalan berdasarkan permintaan pengguna atau data resmi Google Search Console API.',
    plannedFeatures: ['Validasi XML & <lastmod>', 'Deteksi duplikasi URL', 'Cek referensi sitemap di robots.txt'],
  },
  'organic-traffic': {
    title: 'Organic Traffic',
    icon: 'trending-up',
    status: 'IN DEVELOPMENT',
    badgeType: 'src-demo',
    description: 'Analisis klik, impresi, CTR, tren halaman, dan peluang optimasi berbasis data resmi Google Search Console.',
    requirement: 'NOT CONNECTED — hubungkan Google Search Console pada menu Settings untuk mengaktifkan grafik live.',
    plannedFeatures: ['Tren klik & impresi harian', 'Identifikasi peluang CTR', 'Segmentasi query & landing page'],
  },
  'rank-tracker': {
    title: 'Rank Tracker',
    icon: 'bar-chart',
    status: 'COMING SOON',
    badgeType: 'src-off',
    description: 'Pemantauan posisi rata-rata keyword dari waktu ke waktu tanpa klaim jaminan ranking #1 Google.',
    requirement: 'Membutuhkan sumber data posisi rata-rata Search Console atau penyedia pelacakan resmi.',
    plannedFeatures: ['Histori posisi rata-rata', 'Segmentasi brand vs non-brand', 'Pemantauan desktop vs mobile'],
  },
};

interface ModulePreviewPanelProps {
  moduleKey: string;
  onOpenSettings: () => void;
  onOpenProjects: () => void;
}

export const ModulePreviewPanel: React.FC<ModulePreviewPanelProps> = ({ moduleKey, onOpenSettings, onOpenProjects }) => {
  const meta = MODULE_META[moduleKey];
  if (!meta) return null;

  return (
    <section className="dash-card">
      <div className="dash-card-head">
        <div>
          <h3>{meta.title}</h3>
          <p>{meta.description}</p>
        </div>
        <span className={`src-badge ${meta.badgeType}`}>{meta.status} · NOT CONNECTED</span>
      </div>

      <div className="info-callout">
        <Icon name="lock" size={16} />
        <p>{meta.requirement}</p>
      </div>

      <ul className="modal-list dash-feature-list">
        {meta.plannedFeatures.map((f) => (
          <li key={f}><Icon name="check" size={15} /> <span>{f}</span></li>
        ))}
      </ul>

      <p className="muted-sm">
        Tidak ada angka palsu atau data simulasi yang ditampilkan sebagai data live di dashboard ini.
      </p>

      <div className="dash-inline-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={onOpenSettings}>
          Pengaturan &amp; Koneksi Google
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={onOpenProjects}>
          Kelola Website Projects
        </button>
      </div>
    </section>
  );
};

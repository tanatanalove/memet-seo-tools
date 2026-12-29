import React from 'react';
import { Icon } from './Icons';

const GROWTH_CAPABILITIES = [
  { icon: 'trending-up', title: 'Deteksi Halaman Potensial', desc: 'Temukan halaman yang mulai naik impresi namun belum maksimal meraih klik organik.' },
  { icon: 'sparkles', title: 'Keyword Mulai Berimpresi', desc: 'Pantau kueri baru yang masuk ke halaman 2–3 Google untuk diprioritaskan optimasinya.' },
  { icon: 'target', title: 'Peluang Optimasi CTR', desc: 'Identifikasi halaman berimpresi tinggi dengan CTR rendah untuk evaluasi title & description.' },
  { icon: 'bar-chart', title: 'Analisis Performa Halaman', desc: 'Bandingkan kontribusi klik, engagement, dan konversi antar halaman layanan dan artikel.' },
  { icon: 'file-text', title: 'Rekomendasi Refresh Konten', desc: 'Prioritaskan pembaruan artikel lama agar tetap relevan, akurat, dan informatif.' },
  { icon: 'globe', title: 'Monitoring Pertumbuhan Organik', desc: 'Lacak tren jangka panjang tanpa mencampur trafik brand, non-brand, dan internal.' },
];

export const OrganicGrowthSection: React.FC = () => (
  <section className="section">
    <div className="container">
      <div className="section-heading">
        <p className="eyebrow">05 · ORGANIC GROWTH INTELLIGENCE</p>
        <h2>Ubah Data Pencarian Menjadi Keputusan Pertumbuhan yang Nyata</h2>
        <p className="section-lead">
          Fokus pada peluang yang sudah divalidasi oleh sinyal pencarian aktual — bukan menebak-nebak topik secara acak.
        </p>
      </div>

      <div className="growth-grid">
        {GROWTH_CAPABILITIES.map((c) => (
          <article key={c.title} className="growth-card">
            <span className="growth-icon">
              <Icon name={c.icon} size={20} />
            </span>
            <h3>{c.title}</h3>
            <p>{c.desc}</p>
          </article>
        ))}
      </div>
    </div>
  </section>
);

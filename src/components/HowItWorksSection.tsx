import React from 'react';

const STEPS = [
  { num: '1', title: 'Hubungkan Website & GSC', desc: 'Daftarkan domain Anda dan hubungkan Google Search Console secara read-only untuk data indeks serta performa resmi.' },
  { num: '2', title: 'Audit & Temukan Peluang', desc: 'Jalankan audit teknikal, validasi sitemap, riset keyword cluster, dan identifikasi halaman prioritas.' },
  { num: '3', title: 'Optimasi & Produksi Konten', desc: 'Perbaiki hambatan on-page serta terbitkan artikel komprehensif berdasarkan search intent yang jelas.' },
  { num: '4', title: 'Pantau Pertumbuhan Organik', desc: 'Evaluasi klik, impresi, CTR, dan konversi secara berkala untuk iterasi strategi SEO berkelanjutan.' },
];

export const HowItWorksSection: React.FC = () => (
  <section id="cara-kerja" className="section section-alt">
    <div className="container">
      <div className="section-heading">
        <p className="eyebrow">06 · CARA KERJA</p>
        <h2>Empat Langkah Sistematis dari Audit hingga Pertumbuhan</h2>
        <p className="section-lead">
          Alur kerja dirancang sederhana bagi pemilik bisnis, mendalam bagi SEO specialist, dan terstruktur bagi tim agensi.
        </p>
      </div>

      <div className="steps-grid">
        {STEPS.map((st) => (
          <article key={st.num} className="step-card">
            <span className="step-circle">{st.num}</span>
            <h3>{st.title}</h3>
            <p>{st.desc}</p>
          </article>
        ))}
      </div>
    </div>
  </section>
);

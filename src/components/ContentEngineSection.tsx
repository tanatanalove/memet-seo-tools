import React from 'react';
import { CONTENT_ENGINE_STEPS } from '../data/seoData';

export const ContentEngineSection: React.FC = () => (
  <section className="section section-alt">
    <div className="container">
      <div className="section-heading">
        <p className="eyebrow">04 · AI SEO CONTENT ENGINE</p>
        <h2>Alur Produksi Konten Berkualitas — Bukan Artikel Massal</h2>
        <p className="section-lead">
          Setiap konten disusun dari pemahaman search intent dan kebutuhan pembaca nyata, bebas keyword stuffing, dan melewati evaluasi editorial sebelum publikasi.
        </p>
      </div>

      <div className="pipeline-grid">
        {CONTENT_ENGINE_STEPS.map((s) => (
          <article key={s.step} className="pipeline-card">
            <span className="step-num">{s.step}</span>
            <h3>{s.title}</h3>
            <p>{s.desc}</p>
          </article>
        ))}
      </div>
    </div>
  </section>
);

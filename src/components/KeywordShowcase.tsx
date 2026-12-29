import React, { useState } from 'react';
import { DEMO_KEYWORDS } from '../data/seoData';

const SEEDS = Object.keys(DEMO_KEYWORDS);

export const KeywordShowcase: React.FC = () => {
  const [seed, setSeed] = useState<string>(SEEDS[0]);
  const rows = DEMO_KEYWORDS[seed] || [];

  return (
    <section id="fitur" className="section section-alt">
      <div className="container">
        <div className="section-heading">
          <p className="eyebrow">02 · KEYWORD RESEARCH SHOWCASE</p>
          <h2>Riset Keyword Lebih Tajam dengan Konteks Intent &amp; Cluster</h2>
          <p className="section-lead">
            Temukan variasi long-tail, kelompokkan topik semantik, evaluasi tingkat kesulitan, dan petakan peluang konten komersial maupun edukasi secara sistematis.
          </p>
        </div>

        <div className="showcase-card">
          <div className="showcase-toolbar">
            <div className="seed-group">
              <span className="toolbar-label">Seed Keyword:</span>
              {SEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={seed === s}
                  className={`seed-chip${seed === s ? ' is-active' : ''}`}
                  onClick={() => setSeed(s)}
                >
                  {s}
                </button>
              ))}
            </div>
            <span className="demo-badge">DEMO DATA — ILUSTRATIF</span>
          </div>

          <div className="table-wrap">
            <table className="seo-table">
              <thead>
                <tr>
                  <th>Keyword Variation / Long-Tail</th>
                  <th>Cluster</th>
                  <th>Search Intent</th>
                  <th className="num">Est. Volume</th>
                  <th className="num">KD</th>
                  <th className="num">Est. CPC</th>
                  <th>Content Opportunity</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.keyword}>
                    <td className="kw-cell">{r.keyword}</td>
                    <td><span className="chip-subtle">{r.cluster}</span></td>
                    <td><span className={`intent-pill intent-${r.intent.toLowerCase()}`}>{r.intent}</span></td>
                    <td className="num mono">{r.volume}</td>
                    <td className="num">
                      <span className={`kd-pill ${r.kd <= 25 ? 'kd-easy' : 'kd-mid'}`}>{r.kd}</span>
                    </td>
                    <td className="num mono">{r.cpc}</td>
                    <td className="muted-cell">{r.opportunity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="showcase-footnote">
            Seluruh angka volume, KD, dan CPC di atas adalah data contoh (DEMO) untuk memperlihatkan struktur antarmuka. Integrasi data keyword resmi akan dihubungkan saat rilis modul.
          </p>
        </div>
      </div>
    </section>
  );
};

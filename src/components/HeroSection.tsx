import React from 'react';
import { Icon } from './Icons';

const CHART_POINTS = [
  { x: 0, y: 120, m: 'Jul' },
  { x: 75, y: 108, m: 'Agu' },
  { x: 150, y: 94, m: 'Sep' },
  { x: 225, y: 80, m: 'Okt' },
  { x: 300, y: 54, m: 'Nov' },
  { x: 375, y: 34, m: 'Des' },
  { x: 450, y: 18, m: 'Est' },
];

const LINE_PATH = CHART_POINTS.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
const AREA_PATH = `${LINE_PATH} L450,140 L0,140 Z`;

export const HeroSection: React.FC = () => (
  <section id="beranda" className="hero">
    <div className="hero-glow hero-glow-1" aria-hidden="true" />
    <div className="hero-glow hero-glow-2" aria-hidden="true" />
    <div className="container hero-grid">
      <div className="hero-copy">
        <div className="badge-pill">
          <span className="dot-pulse" aria-hidden="true" />
          <span>Platform SEO Intelligence · Ekosistem Memet Digital</span>
        </div>

        <h1>
          SEO Intelligence untuk <span>Menguasai Pencarian Google.</span>
        </h1>

        <p className="hero-lead">
          Riset keyword lebih dalam, temukan peluang indexing, optimalkan artikel, audit website, dan bangun pertumbuhan trafik organik dari satu platform.
        </p>

        <div className="hero-cta">
          <a href="#tools" className="btn btn-primary btn-lg">
            <span>Jelajahi SEO Tools</span>
            <Icon name="arrow-right" size={17} />
          </a>
          <a href="#fitur" className="btn btn-outline btn-lg">
            Lihat Fitur
          </a>
        </div>

        <p className="hero-note">
          <Icon name="shield-check" size={15} />
          <span>Transparan &amp; berbasis data nyata — tanpa klaim jaminan peringkat #1 Google.</span>
        </p>
      </div>

      <div className="hero-visual" aria-label="Mockup ilustratif dashboard MEMET SEO TOOLS">
        <div className="mock-window">
          <div className="mock-topbar">
            <div className="mock-dots" aria-hidden="true">
              <span /><span /><span />
            </div>
            <div className="mock-url">workspace.seo.memet.web.id/overview</div>
            <span className="demo-badge">DEMO</span>
          </div>

          <div className="mock-body">
            <div className="mock-kpis">
              <div className="mock-kpi">
                <span>Indexed URLs</span>
                <strong>64 / 73</strong>
                <small className="pos">Cakupan aktif</small>
              </div>
              <div className="mock-kpi">
                <span>SEO Health</span>
                <strong>92<em>/100</em></strong>
                <small className="pos">On-page bersih</small>
              </div>
              <div className="mock-kpi">
                <span>Peluang Keyword</span>
                <strong>128</strong>
                <small className="teal">Intent komersial</small>
              </div>
              <div className="mock-kpi">
                <span>Avg Position</span>
                <strong>14.2</strong>
                <small className="muted">Simulasi 90 hari</small>
              </div>
            </div>

            <div className="mock-chart-card">
              <div className="mock-card-head">
                <strong>Organic Traffic Trend</strong>
                <span className="mono-chip">ILUSTRATIF · 6 BLN</span>
              </div>
              <svg viewBox="0 0 460 156" className="hero-svg" role="img" aria-label="Grafik tren trafik organik ilustratif">
                <defs>
                  <linearGradient id="seoAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#14B8A6" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#14B8A6" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {[30, 70, 110].map((y) => (
                  <line key={y} x1="0" y1={y} x2="450" y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray="4 4" />
                ))}
                <path d={AREA_PATH} fill="url(#seoAreaGrad)" />
                <path d={LINE_PATH} fill="none" stroke="#14B8A6" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
                {CHART_POINTS.map((p) => (
                  <g key={p.m}>
                    <circle cx={p.x} cy={p.y} r="3.5" fill="#0B1220" stroke="#2DD4BF" strokeWidth="2" />
                    <text x={p.x} y="152" textAnchor={p.x === 0 ? 'start' : p.x === 450 ? 'end' : 'middle'} fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
                      {p.m}
                    </text>
                  </g>
                ))}
              </svg>
            </div>

            <div className="mock-bottom-grid">
              <div className="mock-list-card">
                <div className="mock-card-head">
                  <strong>Ranking Overview</strong>
                  <span className="muted-xs">DEMO</span>
                </div>
                <div className="rank-row"><span>Top 3</span><div className="mini-bar"><i style={{ width: '28%' }} /></div><b>12</b></div>
                <div className="rank-row"><span>Top 10</span><div className="mini-bar"><i style={{ width: '54%' }} /></div><b>34</b></div>
                <div className="rank-row"><span>Top 20</span><div className="mini-bar"><i style={{ width: '78%' }} /></div><b>61</b></div>
              </div>
              <div className="mock-list-card">
                <div className="mock-card-head">
                  <strong>Content Performance</strong>
                  <span className="muted-xs">DEMO</span>
                </div>
                <div className="perf-row"><span>/jasa-website-perusahaan</span><b>+CTR</b></div>
                <div className="perf-row"><span>/artikel/panduan-seo</span><b>Rising</b></div>
                <div className="perf-row"><span>/jasa-toko-online</span><b>Audit</b></div>
              </div>
            </div>
          </div>
        </div>
        <p className="mockup-disclaimer">
          *Mockup antarmuka di atas menggunakan data ilustratif (DEMO), bukan statistik pelanggan nyata.
        </p>
      </div>
    </div>
  </section>
);

import React from 'react';
import { Icon } from './Icons';

export const IndexIntelligenceSection: React.FC = () => (
  <section className="section">
    <div className="container split-grid">
      <div>
        <p className="eyebrow">03 · GOOGLE INDEX INTELLIGENCE</p>
        <h2>Ketahui URL Mana yang Terindeks &amp; Mana yang Perlu Perbaikan</h2>
        <p className="section-lead left">
          Visualisasi status cakupan halaman dan gambar dalam satu layar — membantu Anda mendeteksi halaman belum terindeks, masalah canonical, atau bottleneck crawl lebih cepat.
        </p>

        <ul className="feature-list">
          <li><Icon name="check" size={16} /> <span>Perbandingan Total Discovered, Indexed, dan Not Indexed URLs.</span></li>
          <li><Icon name="check" size={16} /> <span>Tren cakupan indeks mingguan untuk mengukur hasil optimasi.</span></li>
          <li><Icon name="check" size={16} /> <span>Ringkasan kesiapan Google Image Indexing (sitemap gambar &amp; alt text).</span></li>
          <li><Icon name="check" size={16} /> <span>Prioritas perbaikan berdasarkan status HTTP &amp; canonical.</span></li>
        </ul>

        <div className="info-callout">
          <Icon name="lock" size={16} />
          <p>
            <strong>Catatan Transparansi Data:</strong> Data pengindeksan resmi memerlukan integrasi <em>read-only</em> dengan Google Search Console dan sumber data terotorisasi milik pemilik domain.
          </p>
        </div>
      </div>

      <div className="index-mockup">
        <div className="mock-card-head">
          <strong>Page &amp; Image Indexing Overview</strong>
          <span className="demo-badge">DEMO</span>
        </div>

        <div className="index-stats">
          <div>
            <span>Discovered</span>
            <strong>142</strong>
          </div>
          <div className="ok">
            <span>Indexed</span>
            <strong>118</strong>
          </div>
          <div className="warn">
            <span>Not Indexed</span>
            <strong>24</strong>
          </div>
        </div>

        <div className="progress-stack">
          <div className="progress-meta"><span>Page Indexing Coverage</span><strong>83.1%</strong></div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: '83.1%' }} />
          </div>
        </div>

        <div className="progress-stack">
          <div className="progress-meta"><span>Image Sitemap Valid</span><strong>94.0%</strong></div>
          <div className="progress-track">
            <div className="progress-fill teal-alt" style={{ width: '94%' }} />
          </div>
        </div>

        <div className="reason-list">
          <div className="reason-row"><span>Discovered — currently not indexed</span><b>11</b></div>
          <div className="reason-row"><span>Crawled — currently not indexed</span><b>7</b></div>
          <div className="reason-row"><span>Alternate page with canonical</span><b>4</b></div>
          <div className="reason-row"><span>Redirect / Excluded cleanly</span><b>2</b></div>
        </div>

        <div className="trend-mini">
          <span className="muted-xs">Indexing Trend (Ilustratif)</span>
          <div className="mini-bars">
            {[42, 48, 56, 62, 71, 79, 86, 94].map((h, i) => (
              <span key={i} style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  </section>
);

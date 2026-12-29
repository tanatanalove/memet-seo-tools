import React, { useState } from 'react';
import { SEO_TOOLS, type SeoToolItem } from '../data/seoData';
import { Icon } from './Icons';

interface EcosystemSectionProps {
  onSelectTool: (tool: SeoToolItem) => void;
}

const CATEGORIES = ['Semua', 'Indexing', 'Keywords', 'Content', 'Technical', 'Growth'] as const;

function statusClass(status: SeoToolItem['status']) {
  if (status === 'In Development') return 'status-dev';
  if (status === 'Coming Soon') return 'status-soon';
  return 'status-planned';
}

export const EcosystemSection: React.FC<EcosystemSectionProps> = ({ onSelectTool }) => {
  const [activeCat, setActiveCat] = useState<(typeof CATEGORIES)[number]>('Semua');
  const filtered = activeCat === 'Semua' ? SEO_TOOLS : SEO_TOOLS.filter((t) => t.category === activeCat);

  return (
    <section id="tools" className="section">
      <div className="container">
        <div className="section-heading">
          <p className="eyebrow">01 · SEO TOOLS ECOSYSTEM</p>
          <h2>15 Modul SEO Terintegrasi dalam Satu Pusat Kendali</h2>
          <p className="section-lead">
            Dari pemeriksaan indeks Google hingga strategi konten berbasis cluster — setiap modul dirancang saling terhubung untuk alur kerja SEO yang terstruktur.
          </p>
        </div>

        <div className="filter-pills" role="tablist" aria-label="Filter kategori SEO tools">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={activeCat === cat}
              className={`filter-pill${activeCat === cat ? ' is-active' : ''}`}
              onClick={() => setActiveCat(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="tools-grid">
          {filtered.map((tool) => (
            <button
              key={tool.id}
              type="button"
              className="tool-card"
              onClick={() => onSelectTool(tool)}
            >
              <div className="tool-top">
                <span className="tool-icon">
                  <Icon name={tool.icon} size={20} />
                </span>
                <span className={`status-badge ${statusClass(tool.status)}`}>{tool.status}</span>
              </div>
              <h3>{tool.name}</h3>
              <p>{tool.shortDesc}</p>
              <span className="tool-cta">
                <span>Lihat detail modul</span>
                <Icon name="arrow-right" size={14} />
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};

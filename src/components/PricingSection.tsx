import React from 'react';
import { PRICING_TIERS } from '../data/seoData';
import { Icon } from './Icons';

interface PricingSectionProps {
  onSelectTier: (tierName: string) => void;
}

export const PricingSection: React.FC<PricingSectionProps> = ({ onSelectTier }) => (
  <section id="harga" className="section">
    <div className="container">
      <div className="section-heading">
        <p className="eyebrow">07 · PRICING PREVIEW</p>
        <h2>Dirancang untuk Bertumbuh Bersama Kebutuhan SEO Anda</h2>
        <p className="section-lead">
          Harga final belum ditetapkan dan sistem pembayaran belum dibuka pada fase pra-rilis ini. Daftarkan minat Anda untuk informasi akses awal.
        </p>
      </div>

      <div className="pricing-grid">
        {PRICING_TIERS.map((tier) => (
          <article key={tier.name} className={`price-card${tier.highlight ? ' is-featured' : ''}`}>
            <div className="price-head">
              <span className="price-badge">{tier.badge}</span>
              <h3>{tier.name}</h3>
              <p>{tier.tagline}</p>
            </div>
            <div className="price-placeholder">
              <span>Harga final menyusul</span>
            </div>
            <ul className="price-features">
              {tier.features.map((f) => (
                <li key={f}><Icon name="check" size={15} /> <span>{f}</span></li>
              ))}
            </ul>
            <button
              type="button"
              className={`btn btn-full ${tier.highlight ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => onSelectTier(tier.name)}
            >
              {tier.cta}
            </button>
          </article>
        ))}
      </div>
    </div>
  </section>
);

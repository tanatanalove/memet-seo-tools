import React, { useState } from 'react';
import { FAQ_ITEMS } from '../data/seoData';
import { Icon } from './Icons';

export const FaqSection: React.FC = () => {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section id="faq" className="section section-alt">
      <div className="container narrow">
        <div className="section-heading">
          <p className="eyebrow">08 · FAQ</p>
          <h2>Pertanyaan yang Sering Diajukan</h2>
        </div>

        <div className="faq-list">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openIdx === idx;
            return (
              <div key={item.q} className={`faq-item${isOpen ? ' is-open' : ''}`}>
                <button
                  type="button"
                  className="faq-q"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                >
                  <span>{item.q}</span>
                  <Icon name="chevron-down" size={18} className="faq-chev" />
                </button>
                {isOpen && (
                  <div className="faq-a">
                    <p>{item.a}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

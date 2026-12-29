import React from 'react';
import { BrandLogo } from './BrandLogo';

interface FooterProps {
  onOpenLegal: (kind: 'docs' | 'privacy' | 'terms') => void;
  onOpenAuth: (mode: 'login' | 'start') => void;
}

export const Footer: React.FC<FooterProps> = ({ onOpenLegal, onOpenAuth }) => (
  <footer id="tentang" className="footer">
    <div className="container footer-grid">
      <div className="footer-brand">
        <BrandLogo />
        <p className="footer-desc">
          Menjadi pusat kendali SEO yang lengkap untuk riset keyword, audit website, indexing intelligence, content optimization, dan organic growth.
        </p>
        <p className="footer-tagline">Own the Search. Dominate Organic Growth.</p>
      </div>

      <div className="footer-col">
        <h3>Navigasi</h3>
        <ul>
          <li><a href="#beranda">Beranda</a></li>
          <li><a href="#tools">SEO Tools</a></li>
          <li><a href="#fitur">Fitur Utama</a></li>
          <li><a href="#cara-kerja">Cara Kerja</a></li>
          <li><a href="#harga">Pricing Preview</a></li>
          <li><a href="#faq">FAQ</a></li>
        </ul>
      </div>

      <div className="footer-col">
        <h3>Platform</h3>
        <ul>
          <li><button type="button" className="footer-link-btn" onClick={() => onOpenAuth('start')}>Daftar Akses Awal</button></li>
          <li><button type="button" className="footer-link-btn" onClick={() => onOpenAuth('login')}>Login Workspace</button></li>
          <li><button type="button" className="footer-link-btn" onClick={() => onOpenLegal('docs')}>Dokumentasi</button></li>
          <li><a href="https://memet.web.id/" target="_blank" rel="noopener noreferrer">Memet Digital</a></li>
        </ul>
      </div>

      <div className="footer-col">
        <h3>Legal &amp; Kontak</h3>
        <ul>
          <li><button type="button" className="footer-link-btn" onClick={() => onOpenLegal('privacy')}>Kebijakan Privasi</button></li>
          <li><button type="button" className="footer-link-btn" onClick={() => onOpenLegal('terms')}>Syarat Layanan</button></li>
          <li><a href="mailto:halo@memet.web.id">halo@memet.web.id</a></li>
        </ul>
      </div>
    </div>

    <div className="container footer-bottom">
      <span>&copy; 2026 MEMET SEO TOOLS — Dikembangkan oleh Memet Digital (memet.web.id).</span>
      <span className="mono">seo.memet.web.id · Pre-Release Preview</span>
    </div>
  </footer>
);

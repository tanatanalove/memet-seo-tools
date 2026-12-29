import React, { useState, useEffect } from 'react';
import { BrandLogo } from './BrandLogo';
import { Icon } from './Icons';

interface NavbarProps {
  onOpenAuth: (mode: 'login' | 'start') => void;
}

const NAV_LINKS = [
  { href: '#beranda', label: 'Beranda' },
  { href: '#tools', label: 'Tools' },
  { href: '#fitur', label: 'Fitur' },
  { href: '#cara-kerja', label: 'Cara Kerja' },
  { href: '#tentang', label: 'Tentang' },
];

export const Navbar: React.FC<NavbarProps> = ({ onOpenAuth }) => {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className={`navbar${scrolled ? ' is-scrolled' : ''}`}>
      <div className="container nav-inner">
        <a href="#beranda" className="brand-link">
          <BrandLogo />
        </a>

        <nav className={`nav-links${menuOpen ? ' is-open' : ''}`} aria-label="Navigasi utama">
          {NAV_LINKS.map((link) => (
            <a key={link.href} href={link.href} onClick={() => setMenuOpen(false)}>
              {link.label}
            </a>
          ))}
          <div className="nav-mobile-actions">
            <button type="button" className="btn btn-ghost btn-full" onClick={() => { setMenuOpen(false); onOpenAuth('login'); }}>
              Login
            </button>
            <button type="button" className="btn btn-primary btn-full" onClick={() => { setMenuOpen(false); onOpenAuth('start'); }}>
              Mulai Sekarang
            </button>
          </div>
        </nav>

        <div className="nav-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenAuth('login')}>
            Login
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenAuth('start')}>
            Mulai Sekarang
          </button>
          <button
            type="button"
            className="menu-toggle"
            aria-label={menuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Icon name={menuOpen ? 'x' : 'menu'} size={20} />
          </button>
        </div>
      </div>
    </header>
  );
};

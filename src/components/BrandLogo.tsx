import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false }) => (
  <span className="brand">
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 36 36" fill="none" width="32" height="32">
        <rect width="36" height="36" rx="10" fill="#0B1220" />
        <rect x="1" y="1" width="34" height="34" rx="9" stroke="#14B8A6" strokeOpacity="0.45" strokeWidth="1.5" />
        <circle cx="16.5" cy="16.5" r="7.5" stroke="#14B8A6" strokeWidth="2.4" />
        <path d="M12.5 18.8L15.4 15.9L17.8 17.8L20.8 13.8" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M22.2 22.2L27.5 27.5" stroke="#2DD4BF" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
    </span>
    {!compact && (
      <span className="brand-text">
        <strong>MEMET <span>SEO TOOLS</span></strong>
        <small>Search Intelligence Platform</small>
      </span>
    )}
  </span>
);

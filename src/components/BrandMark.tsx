import React from 'react';
import tconnectLogo from '../assets/tconnect-logo-dark.png';
import { TCONNECT_ENTITY } from '../shared/agreementContent.ts';

interface BrandMarkProps {
  compact?: boolean;
  onClick?: () => void;
}

/**
 * Official T-Connect logo adapted for light surfaces (charcoal lettering + orange leaf).
 * Clicking the logo opens the T-Connect website.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ compact = false, onClick }) => {
  const image = (
    <img
      src={tconnectLogo}
      alt="T-Connect"
      width={326}
      height={66}
      className={`block w-auto object-contain select-none ${
        compact ? 'h-6 max-w-[140px]' : 'h-7 sm:h-8 max-w-[168px]'
      }`}
    />
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/40 rounded-md py-1 cursor-pointer"
      >
        {image}
      </button>
    );
  }

  return (
    <a
      href={TCONNECT_ENTITY.websiteUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Visit T-Connect website"
      className="inline-flex items-center whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/40 rounded-md py-1 transition-opacity hover:opacity-80"
    >
      {image}
    </a>
  );
};

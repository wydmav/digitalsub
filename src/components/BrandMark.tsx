import React from 'react';
import { TCONNECT_ENTITY } from '../shared/agreementContent.ts';

interface BrandMarkProps {
  compact?: boolean;
}

/**
 * Clean T-Connect wordmark matching the Master Subscriber Agreement v2.0 letterhead.
 * Always links directly to https://www.tconnect.africa as requested.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ compact = false }) => {
  return (
    <a
      href={TCONNECT_ENTITY.websiteUrl}
      target="_blank"
      rel="noopener noreferrer"
      title="Visit www.tconnect.africa"
      className="group inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/40 rounded-md py-1"
    >
      <span
        className={`font-display font-bold tracking-[0.22em] text-[#1D1D1F] transition-colors group-hover:text-black ${
          compact ? 'text-[15px]' : 'text-[17px]'
        }`}
      >
        T-CONNECT
      </span>
      <svg
        viewBox="0 0 20 14"
        className={`${compact ? 'h-3 w-4' : 'h-3.5 w-4.5'} -mt-2.5 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5`}
        aria-hidden="true"
      >
        <path
          d="M3.2 12.2C1.2 10.6 2.1 6.1 5.9 3.6C9.4 1.3 14.3 0.7 18.2 1.2C17.2 5.4 15.1 9.6 11.1 11.8C8.3 13.3 5 13.6 3.2 12.2Z"
          fill="#EA580C"
        />
      </svg>
    </a>
  );
};

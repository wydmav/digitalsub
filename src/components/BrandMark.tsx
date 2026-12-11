import React from 'react';

interface BrandMarkProps {
  compact?: boolean;
  onClick?: () => void;
}

/**
 * Clean T-Connect wordmark matching the Master Subscriber Agreement v2.0 letterhead.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ compact = false, onClick }) => {
  const content = (
    <>
      <span
        className={`font-display font-bold tracking-[0.22em] text-[#1D1D1F] ${
          compact ? 'text-[15px]' : 'text-[17px]'
        }`}
      >
        T-CONNECT
      </span>
      <svg
        viewBox="0 0 20 14"
        className={`${compact ? 'h-3 w-4' : 'h-3.5 w-4.5'} -mt-2.5 shrink-0`}
        aria-hidden="true"
      >
        <path
          d="M3.2 12.2C1.2 10.6 2.1 6.1 5.9 3.6C9.4 1.3 14.3 0.7 18.2 1.2C17.2 5.4 15.1 9.6 11.1 11.8C8.3 13.3 5 13.6 3.2 12.2Z"
          fill="#EA580C"
        />
      </svg>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/40 rounded-md py-1 cursor-pointer"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 py-1 select-none">
      {content}
    </div>
  );
};

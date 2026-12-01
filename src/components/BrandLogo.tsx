import React from 'react';

interface BrandLogoProps {
  className?: string;
  showIcon?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = '',
  showIcon = true,
}) => {
  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      {showIcon && (
        <svg
          width="28"
          height="28"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect
            x="2"
            y="2"
            width="28"
            height="28"
            rx="8"
            className="fill-slate-900 dark:fill-white/10 stroke-violet-500/50"
            strokeWidth="1.25"
          />
          <path
            d="M16 6.5L24.5 11.4V20.6L16 25.5L7.5 20.6V11.4L16 6.5Z"
            className="stroke-cyan-400"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M16 6.5V16M16 16L24.5 11.4M16 16L7.5 11.4M16 16V25.5"
            className="stroke-violet-400"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="16" r="2.2" className="fill-cyan-300" />
        </svg>
      )}
      <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
        SHARESPACE
      </span>
    </span>
  );
};

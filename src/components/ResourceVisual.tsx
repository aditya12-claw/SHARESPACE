import React, { useState } from 'react';
import {
  BookOpen,
  Calculator,
  Camera,
  Cpu,
  Dumbbell,
  Hammer,
  Lamp,
  Layers,
  Monitor,
  Music,
  Package,
  Palette,
  Sparkles,
} from 'lucide-react';
import type { ResourceCategory } from '../shared/types';

interface ResourceVisualProps {
  src: string;
  alt: string;
  category: ResourceCategory;
  className?: string;
}

function getCategoryIcon(category: ResourceCategory) {
  switch (category) {
    case 'Books':
    case 'Study Materials':
      return BookOpen;
    case 'Calculators':
      return Calculator;
    case 'Electronics':
      return Cpu;
    case 'Cameras':
    case 'Photography Equipment':
      return Camera;
    case 'Sports Equipment':
      return Dumbbell;
    case 'Musical Instruments':
      return Music;
    case 'Tools':
      return Hammer;
    case 'Event Decorations':
      return Sparkles;
    case 'Furniture':
      return Lamp;
    case 'Creative Equipment':
      return Palette;
    case 'Workspace':
      return Monitor;
    default:
      return Package;
  }
}

export const ResourceVisual: React.FC<ResourceVisualProps> = ({
  src,
  alt,
  category,
  className = 'w-full aspect-[4/3]',
}) => {
  const [failed, setFailed] = useState(false);
  const Icon = getCategoryIcon(category);

  const isSvgPlaceholder = !src || src.startsWith('svg:') || failed;

  if (isSvgPlaceholder) {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-br from-slate-100 via-slate-200/70 to-violet-100/60 dark:from-slate-900 dark:via-[#11182B] dark:to-violet-950/50 flex items-center justify-center border-b border-slate-200/70 dark:border-white/10 ${className}`}
        role="img"
        aria-label={alt}
      >
        <svg
          className="absolute inset-0 w-full h-full opacity-20 dark:opacity-25 pointer-events-none"
          viewBox="0 0 400 300"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <pattern id={`grid-${category.replace(/\s+/g, '')}`} width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M 32 0 L 0 0 0 32" fill="none" stroke="currentColor" strokeWidth="0.6" className="text-slate-400 dark:text-slate-600" />
            </pattern>
          </defs>
          <rect width="400" height="300" fill={`url(#grid-${category.replace(/\s+/g, '')})`} />
          <circle cx="200" cy="150" r="88" className="stroke-violet-500/40" strokeWidth="1" />
          <circle cx="200" cy="150" r="56" className="stroke-cyan-500/40" strokeWidth="1" strokeDasharray="4 4" />
        </svg>
        <div className="relative z-10 flex flex-col items-center gap-2.5 text-center px-4">
          <div className="w-14 h-14 rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-white/15 flex items-center justify-center shadow-sm">
            <Icon className="w-7 h-7 text-violet-600 dark:text-cyan-400" />
          </div>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-violet-500" aria-hidden="true" />
            {category}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-slate-200 dark:bg-slate-900 ${className}`}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    </div>
  );
};

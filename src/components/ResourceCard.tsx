import React, { useState } from 'react';
import { Heart, MapPin } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ResourceListing } from '../shared/types';
import { formatINR } from '../shared/currency';
import { ResourceVisual } from './ResourceVisual';

interface ResourceCardProps {
  resource: ResourceListing;
}

export const ResourceCard: React.FC<ResourceCardProps> = ({ resource }) => {
  const { navigate, favoriteIds, toggleFavorite } = useApp();
  const isFav = favoriteIds.includes(resource.id);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (typeof window !== 'undefined') {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (window.matchMedia('(pointer: coarse)').matches) return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -py * 6, ry: px * 6 });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 0, ry: 0 });
  };

  return (
    <article
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        transform: `perspective(1000px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        transition: 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      className="group rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] overflow-hidden flex flex-col hover:border-violet-500/50 dark:hover:border-cyan-400/40"
    >
      <div className="relative">
        <button
          type="button"
          onClick={() => navigate('resource-detail', resource.id)}
          className="block w-full text-left focus-visible:outline-2 focus-visible:outline-violet-500"
          aria-label={`View ${resource.title}`}
        >
          <ResourceVisual
            src={resource.images[0] || 'svg:other'}
            alt={resource.title}
            category={resource.category}
            className="w-full aspect-[4/3]"
          />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleFavorite(resource.id);
          }}
          aria-label={isFav ? `Remove ${resource.title} from favorites` : `Save ${resource.title} to favorites`}
          className="absolute top-2.5 right-2.5 w-9 h-9 rounded-lg bg-white/90 dark:bg-[#070B14]/85 border border-slate-200 dark:border-white/15 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-rose-500 transition-colors"
        >
          <Heart className={`w-4 h-4 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`} />
        </button>
      </div>

      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {resource.category}
            <span aria-hidden="true"> · </span>
            {resource.condition}
            {resource.isDemo ? ' · Demo Sample' : ''}
          </p>

          <button
            type="button"
            onClick={() => navigate('resource-detail', resource.id)}
            className="mt-1 text-left w-full"
          >
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white leading-snug line-clamp-2 group-hover:text-violet-600 dark:group-hover:text-cyan-400 transition-colors">
              {resource.title}
            </h3>
          </button>

          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1 truncate">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="truncate">{resource.generalLocation}</span>
          </p>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex items-center justify-between gap-2">
          <div className="tabular-nums">
            {resource.isFree ? (
              <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                Free to borrow
              </span>
            ) : (
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                ${formatINR(resource.pricePerDay)}
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400">/day</span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => navigate('resource-detail', resource.id)}
            className="text-xs font-semibold text-violet-600 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0"
          >
            View details
          </button>
        </div>
      </div>
    </article>
  );
};

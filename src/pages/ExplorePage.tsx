import React, { useMemo, useState } from 'react';
import { Filter, LayoutGrid, Map as MapIcon, Search, SlidersHorizontal, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ResourceCard } from '../components/ResourceCard';
import { CommunityExploreMap } from '../components/CommunityMap';
import { readDemoStorage, writeDemoStorage } from '../lib/demoStorage';
import { RESOURCE_CATEGORIES } from '../shared/types';

type SortOption = 'recommended' | 'recent' | 'price-asc' | 'price-desc';

export const ExplorePage: React.FC = () => {
  const {
    resources,
    exploreCategoryFilter,
    setExploreCategoryFilter,
    navigate,
    user,
  } = useApp();

  const [query, setQuery] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState<number>(200);
  const [conditionFilter, setConditionFilter] = useState<string>('All');
  const [neededDate, setNeededDate] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('recommended');
  const [displayMode, setDisplayMode] = useState<'grid' | 'map'>('grid');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    const cached = readDemoStorage().recentSearches;
    return cached && cached.length > 0
      ? cached
      : ['Camera', 'Calculator', 'Drill', 'Projector'];
  });
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const suggestions = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.trim().toLowerCase();
    return resources
      .filter((r) => r.title.toLowerCase().includes(q) || r.category.toLowerCase().includes(q))
      .slice(0, 4);
  }, [query, resources]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const loc = locationFilter.trim().toLowerCase();

    const list = resources.filter((r) => {
      if (exploreCategoryFilter !== 'All' && r.category !== exploreCategoryFilter) return false;
      if (q && !`${r.title} ${r.description} ${r.category}`.toLowerCase().includes(q)) return false;
      if (loc && !r.generalLocation.toLowerCase().includes(loc)) return false;
      if (freeOnly && !r.isFree) return false;
      if (!r.isFree && maxPrice < 200 && r.pricePerDay > maxPrice) return false;
      if (conditionFilter !== 'All' && r.condition !== conditionFilter) return false;
      if (neededDate) {
        if (neededDate < r.availableFrom || neededDate > r.availableTo) return false;
        if (r.blockedDates.includes(neededDate)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'recent') {
      sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } else if (sortBy === 'price-asc') {
      sorted.sort((a, b) => (a.isFree ? 0 : a.pricePerDay) - (b.isFree ? 0 : b.pricePerDay));
    } else if (sortBy === 'price-desc') {
      sorted.sort((a, b) => (b.isFree ? 0 : b.pricePerDay) - (a.isFree ? 0 : a.pricePerDay));
    } else {
      sorted.sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured) || b.viewCount - a.viewCount);
    }
    return sorted;
  }, [
    resources,
    exploreCategoryFilter,
    query,
    locationFilter,
    freeOnly,
    maxPrice,
    conditionFilter,
    neededDate,
    sortBy,
  ]);

  const clearFilters = () => {
    setQuery('');
    setExploreCategoryFilter('All');
    setLocationFilter('');
    setFreeOnly(false);
    setMaxPrice(200);
    setConditionFilter('All');
    setNeededDate('');
    setSortBy('recommended');
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      setRecentSearches((prev) => {
        const next = [trimmed, ...prev.filter((t) => t !== trimmed)].slice(0, 6);
        writeDemoStorage({ recentSearches: next });
        return next;
      });
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Explore Community Resources
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Search by item, area, availability date, and budget. Exact street addresses are never shown publicly.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(user ? 'create-request' : 'signup')}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 whitespace-nowrap shrink-0"
          >
            Post a Request
          </button>
          <button
            type="button"
            onClick={() => navigate(user ? 'add-resource' : 'signup')}
            className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500 whitespace-nowrap shrink-0"
          >
            List Resource
          </button>
        </div>
      </div>

      {/* Search Bar & Recent Searches */}
      <div className="space-y-3">
        <form onSubmit={handleSearchSubmit} className="relative flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="explore-search" className="sr-only">
              Search resources
            </label>
            <input
              id="explore-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search cameras, graphing calculators, drills, textbooks..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0D1424] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            {suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 z-20 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0D1424] shadow-lg divide-y divide-slate-100 dark:divide-white/10">
                {suggestions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => navigate('resource-detail', s.id)}
                    className="w-full px-3.5 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-white/5 flex items-center justify-between"
                  >
                    <span className="font-medium text-slate-900 dark:text-white truncate">{s.title}</span>
                    <span className="text-slate-500 dark:text-slate-400 shrink-0 ml-2">{s.category}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="explore-sort" className="sr-only">
              Sort listings
            </label>
            <select
              id="explore-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="min-w-0 flex-1 sm:flex-initial px-3 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0D1424] text-sm text-slate-800 dark:text-slate-100"
            >
              <option value="recommended">Sort: Recommended</option>
              <option value="recent">Sort: Recently Added</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
            </select>

            <div className="inline-flex rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0D1424] p-0.5">
              <button
                type="button"
                onClick={() => setDisplayMode('grid')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors ${
                  displayMode === 'grid'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
                aria-label="Grid view"
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                Grid
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('map')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors ${
                  displayMode === 'map'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
                aria-label="Map view"
              >
                <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
                Map
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowMobileFilters((v) => !v)}
              className="lg:hidden inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-white/15 text-sm font-medium text-slate-800 dark:text-slate-100"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              Filters
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Recent searches:</span>
          {recentSearches.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => setQuery(term)}
              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 hover:border-violet-500 transition-colors"
            >
              {term}
            </button>
          ))}
        </div>
      </div>

      {/* Main Filter + Grid Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <aside
          className={`lg:col-span-3 p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-5 ${
            showMobileFilters ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Filter className="w-4 h-4 text-violet-500" aria-hidden="true" />
              Filter Marketplace
            </h2>
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-violet-600 dark:text-cyan-400 hover:underline"
            >
              Clear all
            </button>
          </div>

          <div>
            <label htmlFor="filter-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Category
            </label>
            <select
              id="filter-category"
              value={exploreCategoryFilter}
              onChange={(e) => setExploreCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm text-slate-900 dark:text-white"
            >
              <option value="All">All 14 Categories</option>
              {RESOURCE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-location" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              General Area / Campus
            </label>
            <input
              id="filter-location"
              type="text"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              placeholder="e.g. North Campus, Downtown"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label htmlFor="filter-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Available On Date
            </label>
            <input
              id="filter-date"
              type="date"
              value={neededDate}
              onChange={(e) => setNeededDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label htmlFor="filter-condition" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Condition
            </label>
            <select
              id="filter-condition"
              value={conditionFilter}
              onChange={(e) => setConditionFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm text-slate-900 dark:text-white"
            >
              <option value="All">Any condition</option>
              <option value="New">New</option>
              <option value="Like New">Like New</option>
              <option value="Good">Good</option>
              <option value="Fair">Fair</option>
            </select>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-white/10">
            <label className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={freeOnly}
                onChange={(e) => setFreeOnly(e.target.checked)}
                className="rounded border-slate-300 text-violet-600 focus:ring-violet-500"
              />
              Free sharing only
            </label>

            {!freeOnly && (
              <div>
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mb-1">
                  <span>Max daily price</span>
                  <span className="font-mono tabular-nums">
                    {maxPrice >= 200 ? '$200+/day' : `$${maxPrice}/day`}
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={200}
                  step={5}
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(Number(e.target.value))}
                  aria-label="Maximum daily price"
                  className="w-full accent-violet-600"
                />
              </div>
            )}
          </div>
        </aside>

        <div className="lg:col-span-9 space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <p className="tabular-nums">
              Showing <span className="font-semibold text-slate-900 dark:text-white">{filtered.length}</span> matching resource{filtered.length === 1 ? '' : 's'}
            </p>
            {(exploreCategoryFilter !== 'All' || query || freeOnly || locationFilter || neededDate) && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 text-violet-600 dark:text-cyan-400 hover:underline"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                Reset filters
              </button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="p-12 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-center space-y-4">
              <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                No listings matched your current filters
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Try broadening your location or date filters, or post a community request so nearby owners can respond.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-sm font-medium text-slate-800 dark:text-slate-100"
                >
                  Clear Filters
                </button>
                <button
                  type="button"
                  onClick={() => navigate(user ? 'create-request' : 'signup')}
                  className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold"
                >
                  Post a Request
                </button>
              </div>
            </div>
          ) : displayMode === 'map' ? (
            <CommunityExploreMap
              resources={filtered}
              onOpenDetail={(id) => navigate('resource-detail', id)}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
              {filtered.map((item) => (
                <ResourceCard key={item.id} resource={item} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

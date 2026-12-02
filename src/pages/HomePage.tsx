import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  Compass,
  Leaf,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useApp } from '../context/AppContext';
const HeroScene3D = React.lazy(() =>
  import('../components/HeroScene3D').then((module) => ({ default: module.HeroScene3D }))
);
import { ResourceCard } from '../components/ResourceCard';
import { RESOURCE_CATEGORIES } from '../shared/types';

export const HomePage: React.FC = () => {
  const [showInteractivePreview, setShowInteractivePreview] = useState(false);
  const {
    navigate,
    resources,
    demandRadar,
    demoModeActive,
    user,
    setExploreCategoryFilter,
  } = useApp();

  const recentListings = resources.slice(0, 4);
  const featuredCategories = RESOURCE_CATEGORIES.slice(0, 8);

  const handle3DCategoryClick = (category: string) => {
    setExploreCategoryFilter(category);
    navigate('explore');
  };

  return (
    <div className="space-y-24 pb-12">
      {/* Hero Section */}
      <section className="relative pt-10 lg:pt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="lg:col-span-5 space-y-6"
            >
              <p className="text-xs font-medium text-violet-600 dark:text-cyan-400 tracking-wide">
                Community &amp; Campus Resource Marketplace
              </p>

              <h1
                className="font-display font-bold tracking-tight text-slate-950 dark:text-white leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.65rem)', textWrap: 'balance' }}
              >
                Everything you need.{' '}
                <br />
                Already exists somewhere.
              </h1>

              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Discover, share, and access resources within your community. Give unused things a new purpose without buying what you only need for a few days.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setExploreCategoryFilter('All');
                    navigate('explore');
                  }}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-500 transition-colors whitespace-nowrap shrink-0"
                >
                  Explore Resources
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate(user ? 'add-resource' : 'signup')}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-slate-300 dark:border-white/20 text-slate-800 dark:text-slate-100 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
                >
                  List Your Resource
                </button>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-white/10 grid grid-cols-3 gap-4 tabular-nums">
                <div>
                  <p className="text-xl font-bold text-slate-900 dark:text-white">
                    {resources.length}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Active listings{demoModeActive ? ' (Demo)' : ''}
                  </p>
                </div>
                <div>
                  <p className="text-xl font-bold text-slate-900 dark:text-white">
                    {RESOURCE_CATEGORIES.length}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Resource categories
                  </p>
                </div>
                <div>
                  <p className="text-xl font-bold text-slate-900 dark:text-white">
                    {demandRadar?.totalOpenRequests ?? 0}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Open community requests
                  </p>
                </div>
              </div>
            </motion.div>

            <div className="lg:col-span-7">
              {showInteractivePreview ? (
                <React.Suspense
                  fallback={
                    <div
                      className="relative w-full h-[420px] lg:h-[520px] rounded-2xl border border-slate-200 dark:border-white/10 bg-[#090F1E] overflow-hidden flex items-center justify-center"
                      role="status"
                      aria-live="polite"
                    >
                      <p className="text-sm text-slate-300">Loading interactive resource preview…</p>
                    </div>
                  }
                >
                  <HeroScene3D onSelectCategory={handle3DCategoryClick} />
                </React.Suspense>
              ) : (
                <div className="relative w-full h-[420px] lg:h-[520px] rounded-2xl border border-slate-200 dark:border-white/10 bg-[#090F1E] overflow-hidden flex items-center justify-center p-6">
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(124,58,237,0.22),transparent_48%),radial-gradient(circle_at_78%_22%,rgba(34,211,238,0.12),transparent_35%)]" aria-hidden="true" />
                  <div className="relative z-10 max-w-md text-center space-y-5">
                    <div className="mx-auto grid grid-cols-2 gap-3 max-w-[260px]">
                      {[
                        { label: 'Cameras & optics', icon: Camera },
                        { label: 'Books & study', icon: Search },
                        { label: 'Tools & makerspace', icon: Compass },
                        { label: 'Creative gear', icon: Sparkles },
                      ].map(({ label, icon: Icon }) => (
                        <div key={label} className="rounded-xl border border-white/10 bg-white/[0.05] px-3 py-4 text-slate-200">
                          <Icon className="w-6 h-6 mx-auto text-cyan-300" aria-hidden="true" />
                          <p className="mt-2 text-[11px]">{label}</p>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-sm font-semibold text-white">Interactive Resource Constellation</p>
                      <p className="text-xs leading-relaxed text-slate-400">Explore the 3D preview when you're ready. The marketplace is available without it.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowInteractivePreview(true)}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white hover:bg-violet-500 transition-colors"
                    >
                      <Sparkles className="w-4 h-4" aria-hidden="true" />
                      Load interactive 3D preview
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 01. How SHARESPACE Works */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              01. How SHARESPACE works
            </h2>
            <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-2xl">
              From finding idle equipment nearby to confirming safe pickup and return, every step leaves a clear record.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('how-it-works')}
            className="text-sm font-semibold text-violet-600 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0 self-start md:self-auto"
          >
            Read full workflow
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              step: '01',
              title: 'Discover or Request',
              desc: 'Search local listings by category, budget, and dates—or post a request so matching owners get notified.',
              icon: Search,
            },
            {
              step: '02',
              title: 'Smart Matching',
              desc: 'Our transparent rule-based matcher scores listings by category, keywords, area, dates, and budget.',
              icon: Compass,
            },
            {
              step: '03',
              title: 'Book & Coordinate',
              desc: 'Owners accept or decline requests, prevent overlapping dates, and arrange public handover in chat.',
              icon: CalendarCheck,
            },
            {
              step: '04',
              title: 'Confirm & Review',
              desc: 'Both parties confirm handover and return on the timeline before unlocking verified transaction reviews.',
              icon: ShieldCheck,
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col justify-between gap-4"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-violet-600 dark:text-cyan-400">
                    {item.step}
                  </span>
                  <Icon className="w-5 h-5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 02. Popular Categories */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              02. Popular categories
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Browse 14 structured categories built for students, makers, and neighborhood communities.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('categories')}
            className="text-sm font-semibold text-violet-600 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0 self-start md:self-auto"
          >
            View all 14 categories
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {featuredCategories.map((cat) => {
            const count = resources.filter((r) => r.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setExploreCategoryFilter(cat);
                  navigate('explore');
                }}
                className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-left hover:border-violet-500/50 dark:hover:border-cyan-400/40 transition-colors"
              >
                <p className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  {cat}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {count} listing{count === 1 ? '' : 's'}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 03. Recently Listed Resources */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              03. Recently listed resources
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              {demoModeActive
                ? 'Sample catalog items currently loaded in Demo Mode. You can create and book listings live.'
                : 'Available items shared by members in your local area.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setExploreCategoryFilter('All');
              navigate('explore');
            }}
            className="text-sm font-semibold text-violet-600 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0 self-start md:self-auto"
          >
            Browse full marketplace
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {recentListings.map((item) => (
            <ResourceCard key={item.id} resource={item} />
          ))}
        </div>
      </section>

      {/* 04. Why SHARESPACE & Demand Radar */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 p-8 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                <Leaf className="w-4 h-4" aria-hidden="true" />
                Sustainability &amp; Access
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                Share idle capacity. Cut duplicate purchases.
              </h2>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                Most drills, graphing calculators, cameras, and camping packs sit unused over 90% of the year. Sharing across a campus or neighborhood lowers cost for borrowers while keeping durable hardware circulating longer.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 dark:border-white/10">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Free &amp; Affordable Lending</h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Owners choose free community sharing or set modest daily rates with optional deposits.
                </p>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Built-in Safety Guards</h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Prohibited items are blocked, exact home addresses stay hidden, and reviews require completed handovers.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 p-8 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-900 text-white flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-violet-300">
                <Radio className="w-4 h-4" aria-hidden="true" />
                DEMAND RADAR
              </div>
              <h2 className="font-display text-2xl font-bold">
                See what your community needs right now
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                Aggregated, privacy-preserving demand trends highlight unfulfilled local requests so you know which unused items are most helpful to list.
              </p>
            </div>

            <div className="space-y-2.5 border-t border-white/10 pt-4">
              {(demandRadar?.topRequestedItems || []).slice(0, 3).map((item) => (
                <div key={item.term} className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 truncate pr-3">{item.term}</span>
                  <span className="font-mono text-cyan-300 shrink-0 tabular-nums">
                    {item.count} req · {item.category}
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => navigate('demand-radar')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 text-slate-950 text-sm font-semibold hover:bg-cyan-400 transition-colors"
            >
              Open Demand Radar
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* 05. Trust, Safety & Demo Testimonials */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="mb-8">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            04. Sample community scenarios (Demo Mode)
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Illustrative scenarios showing how students and neighbors use SHARESPACE. Real member reviews appear on listings after completed bookings.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              quote:
                'Needed a mirrorless camera for a 3-day architecture documentary without spending $1,400. Matched with a neighbor two blocks from campus.',
              author: 'Maya Lin · Demo Scenario',
              role: 'Graduate Architecture Student',
            },
            {
              quote:
                'Listed my audio interface and studio mic between freelance sessions. Confirming handover and return dates keeps every loan organized.',
              author: 'Alex Rivera · Demo Scenario',
              role: 'Independent Sound Designer',
            },
            {
              quote:
                'Shared my engineering textbooks and TI-84 calculator for free during finals week. Zero clutter in my closet and helpful for first-year students.',
              author: 'Sam Patel · Demo Scenario',
              role: 'Mechanical Engineering Senior',
            },
          ].map((t) => (
            <blockquote
              key={t.author}
              className="p-6 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] flex flex-col justify-between gap-4"
            >
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                &ldquo;{t.quote}&rdquo;
              </p>
              <footer className="pt-3 border-t border-slate-100 dark:border-white/10">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{t.author}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t.role}</p>
              </footer>
            </blockquote>
          ))}
        </div>
      </section>

      {/* 06. CTA Banner */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="p-8 sm:p-12 rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-950/80 via-[#0F172A] to-cyan-950/60 text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              Ready to circulate what you own?
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold">
              Turn unused gear into shared community access.
            </h2>
            <p className="text-sm text-slate-300">
              Create an account or try Demo Mode right away—no payment card required.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => navigate(user ? 'add-resource' : 'signup')}
              className="px-5 py-3 rounded-lg bg-white text-slate-950 text-sm font-semibold hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              {user ? 'Create a Listing' : 'Create Free Account'}
            </button>
            <button
              type="button"
              onClick={() => navigate('safety')}
              className="px-5 py-3 rounded-lg border border-white/25 text-white text-sm font-semibold hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              Safety Guidelines
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};

import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandLogo } from './BrandLogo';

export const Navbar: React.FC = () => {
  const { view, navigate, user, setExploreCategoryFilter } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);

  const goExploreAll = () => {
    setExploreCategoryFilter('All');
    navigate('explore');
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#070B14]/95">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => {
            navigate('home');
            setMobileOpen(false);
          }}
          className="text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-500 rounded-md whitespace-nowrap shrink-0"
          aria-label="SHARESPACE Home"
        >
          <BrandLogo />
        </button>

        {/* Zone 2: 5 concise single-line text nav links */}
        <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300" aria-label="Main Navigation">
          <button
            type="button"
            onClick={goExploreAll}
            className={`hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              view === 'explore' ? 'text-violet-600 dark:text-cyan-400 font-semibold' : ''
            }`}
          >
            Explore
          </button>
          <button
            type="button"
            onClick={() => navigate('categories')}
            className={`hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              view === 'categories' ? 'text-violet-600 dark:text-cyan-400 font-semibold' : ''
            }`}
          >
            Categories
          </button>
          <button
            type="button"
            onClick={() => navigate('requests')}
            className={`hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              view === 'requests' || view === 'demand-radar'
                ? 'text-violet-600 dark:text-cyan-400 font-semibold'
                : ''
            }`}
          >
            Requests
          </button>
          <a
            href="/demand-radar"
            onClick={(event) => {
              event.preventDefault();
              navigate('demand-radar');
              setMobileOpen(false);
            }}
            className={`hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              view === 'demand-radar' ? 'text-violet-600 dark:text-cyan-400 font-semibold' : ''
            }`}
          >
            Demand Radar
          </a>
          <button
            type="button"
            onClick={() => navigate('how-it-works')}
            className={`hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              view === 'how-it-works' ? 'text-violet-600 dark:text-cyan-400 font-semibold' : ''
            }`}
          >
            How it works
          </button>
          <button
            type="button"
            onClick={() => navigate('about')}
            className={`hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              view === 'about' ? 'text-violet-600 dark:text-cyan-400 font-semibold' : ''
            }`}
          >
            About
          </button>
          <button
            type="button"
            onClick={() => navigate('locations')}
            className={`hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              view === 'locations' ? 'text-violet-600 dark:text-cyan-400 font-semibold' : ''
            }`}
          >
            Locations
          </button>
          <button
            type="button"
            onClick={() => navigate('pricing')}
            className={`hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              view === 'pricing' ? 'text-violet-600 dark:text-cyan-400 font-semibold' : ''
            }`}
          >
            Pricing
          </button>
        </nav>

        {/* Zone 3: 1 primary action + mobile menu trigger */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => {
                navigate(user.role === 'admin' ? 'admin' : 'dashboard');
                setMobileOpen(false);
              }}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold rounded-lg bg-violet-600 text-white hover:bg-violet-500 transition-colors whitespace-nowrap shrink-0"
            >
              {user.role === 'admin' ? 'Admin Console' : 'Dashboard'}
            </button>
          ) : (
            <div className="hidden sm:flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  navigate('login');
                  setMobileOpen(false);
                }}
                className="text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  navigate('signup');
                  setMobileOpen(false);
                }}
                className="inline-flex items-center justify-center px-4 py-2 text-sm font-semibold rounded-lg bg-violet-600 text-white hover:bg-violet-500 transition-colors whitespace-nowrap shrink-0"
              >
                Get started
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1120] px-4 py-4 space-y-1">
          <button
            type="button"
            onClick={goExploreAll}
            className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Explore Resources
          </button>
          <button
            type="button"
            onClick={() => {
              navigate('categories');
              setMobileOpen(false);
            }}
            className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Categories
          </button>
          <button
            type="button"
            onClick={() => {
              navigate('requests');
              setMobileOpen(false);
            }}
            className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Request Board & Demand Radar
          </button>
          <a
            href="/demand-radar"
            onClick={(event) => {
              event.preventDefault();
              navigate('demand-radar');
              setMobileOpen(false);
            }}
            className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Demand Radar
          </a>
          <button
            type="button"
            onClick={() => {
              navigate('how-it-works');
              setMobileOpen(false);
            }}
            className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            How it works
          </button>
          <button
            type="button"
            onClick={() => {
              navigate('about');
              setMobileOpen(false);
            }}
            className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            About
          </button>
          <button
            type="button"
            onClick={() => {
              navigate('locations');
              setMobileOpen(false);
            }}
            className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Locations &amp; Meetups
          </button>
          <button
            type="button"
            onClick={() => {
              navigate('pricing');
              setMobileOpen(false);
            }}
            className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Pricing
          </button>
          <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-2">
            {user ? (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigate('bookings');
                      setMobileOpen(false);
                    }}
                    className="px-3 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                  >
                    Bookings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigate('favorites');
                      setMobileOpen(false);
                    }}
                    className="px-3 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                  >
                    Favorites
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigate('profile', user.id);
                      setMobileOpen(false);
                    }}
                    className="px-3 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                  >
                    Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigate('safety');
                      setMobileOpen(false);
                    }}
                    className="px-3 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                  >
                    Trust &amp; Safety
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigate('settings');
                      setMobileOpen(false);
                    }}
                    className="px-3 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                  >
                    Settings
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigate(user.role === 'admin' ? 'admin' : 'dashboard');
                    setMobileOpen(false);
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-violet-600 text-white text-sm font-semibold text-center"
                >
                  {user.role === 'admin' ? 'Admin Console' : 'Dashboard'}
                </button>
              </>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigate('login');
                    setMobileOpen(false);
                  }}
                  className="flex-1 py-2.5 px-4 rounded-lg border border-slate-300 dark:border-white/15 text-slate-800 dark:text-slate-100 text-sm font-medium text-center"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigate('signup');
                    setMobileOpen(false);
                  }}
                  className="flex-1 py-2.5 px-4 rounded-lg bg-violet-600 text-white text-sm font-semibold text-center"
                >
                  Get started
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
};

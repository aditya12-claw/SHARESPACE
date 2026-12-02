import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandLogo } from './BrandLogo';

export const Footer: React.FC = () => {
  const { navigate, theme, toggleTheme, demoModeActive, supabaseSchemaPending, user } = useApp();

  return (
    <footer className="border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#060912] mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-10">
          <div className="space-y-3">
            <BrandLogo />
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xs">
              Share what you don&apos;t use. Access what you need. Built for local communities, students, and campuses.
            </p>
            <div className="pt-1 flex items-center gap-3">
              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                    Light Mode
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-violet-600" aria-hidden="true" />
                    Dark Mode
                  </>
                )}
              </button>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Marketplace</h3>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li>
                <button type="button" onClick={() => navigate('explore')} className="hover:text-slate-900 dark:hover:text-white">
                  Explore Resources
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('categories')} className="hover:text-slate-900 dark:hover:text-white">
                  All 14 Categories
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('requests')} className="hover:text-slate-900 dark:hover:text-white">
                  Request Board
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('demand-radar')} className="hover:text-slate-900 dark:hover:text-white">
                  Demand Radar
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Trust &amp; Guides</h3>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li>
                <button type="button" onClick={() => navigate('how-it-works')} className="hover:text-slate-900 dark:hover:text-white">
                  How It Works
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('safety')} className="hover:text-slate-900 dark:hover:text-white">
                  Trust &amp; Safety
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('guidelines')} className="hover:text-slate-900 dark:hover:text-white">
                  Community Guidelines
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('faq')} className="hover:text-slate-900 dark:hover:text-white">
                  FAQ
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Account &amp; Legal</h3>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li>
                <button type="button" onClick={() => navigate(user ? 'dashboard' : 'login')} className="hover:text-slate-900 dark:hover:text-white">
                  {user ? 'My Dashboard' : 'Sign In'}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('about')} className="hover:text-slate-900 dark:hover:text-white">
                  About SHARESPACE
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('privacy')} className="hover:text-slate-900 dark:hover:text-white">
                  Privacy Policy Template
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('terms')} className="hover:text-slate-900 dark:hover:text-white">
                  Terms of Service Template
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('contact')} className="hover:text-slate-900 dark:hover:text-white">
                  Contact &amp; Support
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('locations')} className="hover:text-slate-900 dark:hover:text-white">
                  Locations &amp; Meetups
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('pricing')} className="hover:text-slate-900 dark:hover:text-white">
                  Pricing &amp; Plans
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-200 dark:border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <p>&copy; {new Date().getFullYear()} SHARESPACE. Built for sustainable community sharing.</p>
          <p>
            {supabaseSchemaPending
              ? 'Supabase keys detected (run migrations 001–005 in SQL Editor) · Demo Mode fallback active'
              : demoModeActive
                ? 'Demo Mode active (local SQLite fallback · sample catalog labeled · no real financial transactions)'
                : 'Connected to Supabase PostgreSQL (Live Mode · RLS enforced)'}
          </p>
        </div>
      </div>
    </footer>
  );
};

import React from 'react';
import {
  Bell,
  Calendar,
  Heart,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Package,
  Radio,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { AppView } from '../context/AppContext';

interface WorkspaceLayoutProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}

export const WorkspaceLayout: React.FC<WorkspaceLayoutProps> = ({
  title,
  subtitle,
  action,
  children,
}) => {
  const { view, navigate, user, notifications, conversations, logout } = useApp();

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Sign in required
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Please sign in or try Demo Mode to access your SHARESPACE workspace.
        </p>
        <button
          type="button"
          onClick={() => navigate('login')}
          className="px-5 py-2.5 rounded-lg bg-violet-600 text-white text-sm font-semibold"
        >
          Go to Sign In
        </button>
      </div>
    );
  }

  const unreadNotifs = notifications.filter((n) => !n.isRead).length;
  const unreadMsgs = conversations.reduce((s, c) => s + c.unreadCount, 0);

  const navItems: { id: AppView; label: string; icon: React.FC<{ className?: string }>; badge?: number }[] = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'my-resources', label: 'My Resources', icon: Package },
    { id: 'bookings', label: 'Bookings', icon: Calendar },
    { id: 'requests', label: 'Requests', icon: Search },
    { id: 'demand-radar', label: 'Demand Radar', icon: Radio },
    { id: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadMsgs },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifs },
    { id: 'favorites', label: 'Favorites', icon: Heart },
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'safety', label: 'Trust & Safety', icon: ShieldCheck },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <aside className="lg:col-span-3 space-y-4">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
            <p className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
              {user.displayName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              @{user.username} · {user.cityArea}
            </p>
            {user.isDemo && (
              <p className="mt-1.5 text-[11px] font-medium text-cyan-600 dark:text-cyan-400">
                Demo Mode Session
              </p>
            )}
          </div>

          <nav
            className="flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0"
            aria-label="Workspace Navigation"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id, item.id === 'profile' ? user.id : null)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {item.label}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="font-mono text-[11px] tabular-nums opacity-90">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}

            {user.role === 'admin' && (
              <button
                type="button"
                onClick={() => navigate('admin')}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                  view === 'admin'
                    ? 'bg-cyan-600 text-white'
                    : 'text-cyan-700 dark:text-cyan-400 hover:bg-cyan-500/10'
                }`}
              >
                <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />
                Admin Console
              </button>
            )}

            <button
              type="button"
              onClick={logout}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              Sign Out
            </button>
          </nav>
        </aside>

        <section className="lg:col-span-9 space-y-6 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-white/10">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>
              )}
            </div>
            {action}
          </div>
          {children}
        </section>
      </div>
    </div>
  );
};

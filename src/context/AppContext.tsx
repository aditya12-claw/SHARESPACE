import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch, setMemoryAuthToken } from '../lib/api';
import {
  clearDemoUserStorage,
  readDemoStorage,
  writeDemoStorage,
} from '../lib/demoStorage';
import {
  getSupabaseClientConfig,
  supabaseAuth,
  verifySupabaseSchemaReady,
  type SupabasePublicKeySource,
} from '../lib/supabase';
import {
  bookingsService,
  favoritesService,
  messagingService,
  notificationsService,
  profilesService,
  requestsService,
  resourcesService,
  safetyService,
  settingsService,
} from '../lib/supabaseServices';
import { computeDemandRadar, type DemandRadarSummary } from '../shared/matching';
import type {
  Booking,
  CommunityRequest,
  Conversation,
  NotificationItem,
  PlatformSettings,
  ReliabilityMetrics,
  ResourceListing,
  UserProfile,
} from '../shared/types';

export type AppView =
  | 'home'
  | 'explore'
  | 'resource-detail'
  | 'categories'
  | 'how-it-works'
  | 'about'
  | 'contact'
  | 'locations'
  | 'pricing'
  | 'faq'
  | 'guidelines'
  | 'safety'
  | 'privacy'
  | 'terms'
  | 'login'
  | 'signup'
  | 'forgot-password'
  | 'reset-password'
  | 'dashboard'
  | 'profile'
  | 'edit-profile'
  | 'my-resources'
  | 'add-resource'
  | 'edit-resource'
  | 'requests'
  | 'create-request'
  | 'request-detail'
  | 'demand-radar'
  | 'bookings'
  | 'booking-detail'
  | 'messages'
  | 'notifications'
  | 'favorites'
  | 'settings'
  | 'admin';

const VALID_VIEWS = new Set<string>([
  'home', 'explore', 'resource-detail', 'categories', 'how-it-works', 'about',
  'contact', 'locations', 'pricing', 'faq', 'guidelines', 'safety', 'privacy',
  'terms', 'login', 'signup', 'forgot-password', 'reset-password', 'dashboard',
  'profile', 'edit-profile', 'my-resources', 'add-resource', 'edit-resource',
  'requests', 'create-request', 'request-detail', 'demand-radar', 'bookings',
  'booking-detail', 'messages', 'notifications', 'favorites', 'settings', 'admin',
]);

const PUBLIC_ROUTE_VIEWS = new Set<AppView>([
  'home', 'explore', 'resource-detail', 'categories', 'how-it-works', 'about',
  'contact', 'locations', 'pricing', 'faq', 'guidelines', 'safety', 'privacy',
  'terms', 'login', 'signup', 'forgot-password', 'requests', 'demand-radar',
]);

function readRouteFromLocation(): { view: AppView; param: string | null } | null {
  const params = new URLSearchParams(window.location.search);
  if (params.get('autostart') === '1') return { view: 'explore', param: null };
  if (params.get('resource')) return { view: 'resource-detail', param: params.get('resource') };

  const hash = window.location.hash.replace(/^#/, '');
  if (hash.includes('type=recovery')) return { view: 'reset-password', param: null };
  if (hash) {
    const parts = hash.split('/');
    const hashView = parts[0];
    if (hashView && VALID_VIEWS.has(hashView)) {
      return {
        view: hashView as AppView,
        param: parts.length > 1 && parts[1] ? decodeURIComponent(parts.slice(1).join('/')) : null,
      };
    }
  }

  const segments = window.location.pathname.split('/').filter(Boolean);
  if (segments[0] === 'resource' && segments[1]) {
    return { view: 'resource-detail', param: decodeURIComponent(segments[1]) };
  }
  const slug = (segments[0] || 'home') as AppView;
  return PUBLIC_ROUTE_VIEWS.has(slug) ? { view: slug, param: null } : null;
}

function routePathForView(view: AppView, param: string | null): string | null {
  if (!PUBLIC_ROUTE_VIEWS.has(view)) return null;
  if (view === 'home') return '/';
  if (view === 'resource-detail' && param) return `/resource/${encodeURIComponent(param)}`;
  return `/${view}`;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface AppContextValue {
  view: AppView;
  viewParam: string | null;
  navigate: (view: AppView, param?: string | null) => void;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  demoModeActive: boolean;
  supabaseConnected: boolean;
  supabaseSchemaPending: boolean;
  supabaseKeySource: SupabasePublicKeySource;
  supabaseStatusError: string | null;
  user: UserProfile | null;
  reliability: ReliabilityMetrics | null;
  authLoading: boolean;
  resources: ResourceListing[];
  requests: CommunityRequest[];
  demandRadar: DemandRadarSummary | null;
  bookings: Booking[];
  favoriteIds: string[];
  notifications: NotificationItem[];
  conversations: Conversation[];
  settings: PlatformSettings | null;
  exploreCategoryFilter: string;
  setExploreCategoryFilter: (cat: string) => void;
  recentlyViewedIds: string[];
  recordRecentlyViewed: (id: string) => void;
  refreshAll: () => Promise<void>;
  refreshUserData: () => Promise<void>;
  loginDemo: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  toggleFavorite: (resourceId: string) => Promise<void>;
  toasts: ToastItem[];
  pushToast: (type: ToastItem['type'], message: string) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialCache = readDemoStorage();
  const initialClientCfg = getSupabaseClientConfig();

  const [view, setView] = useState<AppView>(() => {
    const route = readRouteFromLocation();
    if (route) return route.view;
    if (initialCache.lastView && VALID_VIEWS.has(initialCache.lastView)) {
      return initialCache.lastView as AppView;
    }
    return 'home';
  });

  const [viewParam, setViewParam] = useState<string | null>(() => {
    const route = readRouteFromLocation();
    if (route) return route.param;
    return initialCache.lastViewParam ?? null;
  });

  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    initialCache.theme === 'light' ? 'light' : 'dark'
  );
  const [demoModeActive, setDemoModeActive] = useState(true);
  const [supabaseConnected, setSupabaseConnected] = useState(false);
  const [supabaseSchemaPending, setSupabaseSchemaPending] = useState(false);
  const [supabaseKeySource, setSupabaseKeySource] = useState<SupabasePublicKeySource>(
    initialClientCfg.keySource
  );
  const [supabaseStatusError, setSupabaseStatusError] = useState<string | null>(null);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [reliability, setReliability] = useState<ReliabilityMetrics | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [resources, setResources] = useState<ResourceListing[]>(
    () => initialCache.resourcesSnapshot || []
  );
  const [requests, setRequests] = useState<CommunityRequest[]>(
    () => initialCache.requestsSnapshot || []
  );
  const [demandRadar, setDemandRadar] = useState<DemandRadarSummary | null>(null);
  const [bookings, setBookings] = useState<Booking[]>(
    () => initialCache.bookingsSnapshot || []
  );
  const [favoriteIds, setFavoriteIds] = useState<string[]>(
    () => initialCache.favoriteIdsSnapshot || []
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [exploreCategoryFilter, setExploreCategoryFilter] = useState<string>('All');
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(
    () => initialCache.recentlyViewedIds || []
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const activeLiveModeRef = useRef<boolean>(false);

  const pushToast = useCallback((type: ToastItem['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-1), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    writeDemoStorage({ theme });
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const navigate = useCallback((nextView: AppView, param: string | null = null) => {
    setView(nextView);
    setViewParam(param);
    writeDemoStorage({ lastView: nextView, lastViewParam: param });

    const publicPath = routePathForView(nextView, param);
    const nextLocation = publicPath ?? (param
      ? `#${nextView}/${encodeURIComponent(param)}`
      : `#${nextView}`);
    const currentLocation = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (currentLocation !== nextLocation) window.history.pushState(null, '', nextLocation);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const syncFromLocation = () => {
      const route = readRouteFromLocation();
      if (!route) {
        setView('home');
        setViewParam(null);
        return;
      }
      setView(route.view);
      setViewParam(route.param);
      writeDemoStorage({ lastView: route.view, lastViewParam: route.param });
    };
    window.addEventListener('hashchange', syncFromLocation);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncFromLocation);
      window.removeEventListener('popstate', syncFromLocation);
    };
  }, []);

  const recordRecentlyViewed = useCallback((id: string) => {
    setRecentlyViewedIds((prev) => {
      const next = [id, ...prev.filter((x) => x !== id)].slice(0, 6);
      writeDemoStorage({ recentlyViewedIds: next });
      return next;
    });
  }, []);

  const resolveSupabaseLiveReadiness = useCallback(async (): Promise<boolean> => {
    const cfg = getSupabaseClientConfig();
    setSupabaseKeySource(cfg.keySource);
    if (!cfg.configured) {
      activeLiveModeRef.current = false;
      setSupabaseConnected(false);
      setSupabaseSchemaPending(false);
      setSupabaseStatusError(null);
      setDemoModeActive(true);
      return false;
    }

    const probe = await verifySupabaseSchemaReady();
    if (probe.schemaReady) {
      activeLiveModeRef.current = true;
      setSupabaseConnected(true);
      setSupabaseSchemaPending(false);
      setSupabaseStatusError(null);
      setDemoModeActive(false);
      return true;
    }

    activeLiveModeRef.current = false;
    setSupabaseConnected(false);
    setSupabaseSchemaPending(true);
    setSupabaseStatusError(probe.error);
    setDemoModeActive(true);
    return false;
  }, []);

  const loadLivePublicData = useCallback(async (blockedIds: string[] = []) => {
    const [setRes, resRes, reqRes] = await Promise.all([
      settingsService.getPlatformSettings(),
      resourcesService.listActive(blockedIds),
      requestsService.listAll(blockedIds),
    ]);
    if (setRes.ok && setRes.data) setSettings(setRes.data);
    const loadedResources = resRes.ok && resRes.data ? resRes.data : [];
    const loadedRequests = reqRes.ok && reqRes.data ? reqRes.data : [];
    setResources(loadedResources);
    setRequests(loadedRequests);
    setDemandRadar(computeDemandRadar(loadedRequests, loadedResources));
  }, []);

  const loadDemoPublicData = useCallback(async () => {
    try {
      const [healthRes, resData, reqData] = await Promise.all([
        apiFetch<{ demoModeActive: boolean; settings: PlatformSettings }>('/api/health'),
        apiFetch<{ resources: ResourceListing[] }>('/api/resources'),
        apiFetch<{ requests: CommunityRequest[]; demandRadar: DemandRadarSummary }>('/api/requests'),
      ]);
      setDemoModeActive(healthRes.demoModeActive);
      setSettings(healthRes.settings);
      setResources(resData.resources);
      setRequests(reqData.requests);
      setDemandRadar(reqData.demandRadar);
      writeDemoStorage({
        resourcesSnapshot: resData.resources.slice(0, 40),
        requestsSnapshot: reqData.requests.slice(0, 40),
      });
    } catch {
      // Keep cached/graceful state
    }
  }, []);

  const refreshLiveUserData = useCallback(async () => {
    try {
      const session = await supabaseAuth.getSession();
      if (!session?.user) {
        setUser(null);
        setReliability(null);
        setBookings([]);
        setFavoriteIds([]);
        setNotifications([]);
        setConversations([]);
        await loadLivePublicData([]);
        return;
      }

      const profileRes = await profilesService.getOwnSessionProfile(session.user);
      if (!profileRes.ok || !profileRes.data) {
        setUser(null);
        setReliability(null);
        return;
      }

      const currentUser = profileRes.data.user;
      setUser(currentUser);
      setReliability(profileRes.data.reliability);

      const [bookRes, favRes, notifRes, convRes, blocksRes] = await Promise.all([
        bookingsService.listForUser(currentUser.id),
        favoritesService.listIds(currentUser.id),
        notificationsService.listForUser(currentUser.id),
        messagingService.listConversationsForUser(currentUser.id),
        safetyService.listBlockedUsers(currentUser.id),
      ]);

      setBookings(bookRes.ok && bookRes.data ? bookRes.data : []);
      setFavoriteIds(favRes.ok && favRes.data ? favRes.data : []);
      setNotifications(notifRes.ok && notifRes.data ? notifRes.data : []);
      setConversations(convRes.ok && convRes.data ? convRes.data : []);

      const blockedIds =
        blocksRes.ok && blocksRes.data ? blocksRes.data.map((b) => b.id) : [];
      await loadLivePublicData(blockedIds);
    } catch {
      setUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, [loadLivePublicData]);

  const refreshDemoUserData = useCallback(async () => {
    try {
      let me = await apiFetch<{ user: UserProfile | null; reliability?: ReliabilityMetrics }>(
        '/api/auth/me'
      );

      // If cookie wasn't retained (e.g. iframe storage quirk) but user had an active *.demo persona, restore cleanly
      if (!me.user) {
        const cachedDemoEmail = readDemoStorage().demoUserEmail;
        if (cachedDemoEmail && cachedDemoEmail.endsWith('.demo')) {
          try {
            const resumed = await apiFetch<{ token: string; user: UserProfile }>(
              '/api/auth/demo-login',
              {
                method: 'POST',
                body: JSON.stringify({ email: cachedDemoEmail }),
              }
            );
            setMemoryAuthToken(resumed.token);
            me = await apiFetch<{ user: UserProfile | null; reliability?: ReliabilityMetrics }>(
              '/api/auth/me'
            );
          } catch {
            writeDemoStorage({ demoUserEmail: null });
          }
        }
      }

      setUser(me.user);
      setReliability(me.reliability || null);

      if (me.user) {
        if (me.user.isDemo) {
          writeDemoStorage({ demoUserEmail: me.user.email });
        }
        const [bookRes, favRes, notifRes, convRes] = await Promise.all([
          apiFetch<{ bookings: Booking[] }>('/api/bookings'),
          apiFetch<{ favoriteIds: string[] }>('/api/favorites'),
          apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
          apiFetch<{ conversations: Conversation[] }>('/api/conversations'),
        ]);
        setBookings(bookRes.bookings);
        setFavoriteIds(favRes.favoriteIds);
        setNotifications(notifRes.notifications);
        setConversations(convRes.conversations);
        writeDemoStorage({
          bookingsSnapshot: bookRes.bookings.slice(0, 40),
          favoriteIdsSnapshot: favRes.favoriteIds,
        });
      } else {
        setBookings([]);
        setFavoriteIds([]);
        setNotifications([]);
        setConversations([]);
      }
    } catch {
      setUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const refreshUserData = useCallback(async () => {
    if (activeLiveModeRef.current) {
      await refreshLiveUserData();
    } else {
      await refreshDemoUserData();
    }
  }, [refreshDemoUserData, refreshLiveUserData]);

  const refreshAll = useCallback(async () => {
    const isLive = await resolveSupabaseLiveReadiness();
    if (isLive) {
      await refreshLiveUserData();
    } else {
      await Promise.all([loadDemoPublicData(), refreshDemoUserData()]);
    }
  }, [loadDemoPublicData, refreshDemoUserData, refreshLiveUserData, resolveSupabaseLiveReadiness]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!supabaseAuth.isReady()) return undefined;
    return supabaseAuth.onAuthStateChange((event) => {
      if (!activeLiveModeRef.current) return;
      if (event === 'PASSWORD_RECOVERY') {
        navigate('reset-password');
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        void refreshLiveUserData();
      }
    });
  }, [navigate, refreshLiveUserData]);

  const loginDemo = useCallback(
    async (email: string) => {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setMemoryAuthToken(res.token);
      writeDemoStorage({ demoUserEmail: res.user.email });
      await refreshAll();
      pushToast('success', `Signed in to Demo Mode as ${res.user.displayName}`);
      navigate(res.user.role === 'admin' ? 'admin' : 'dashboard');
    },
    [navigate, pushToast, refreshAll]
  );

  const logout = useCallback(async () => {
    if (activeLiveModeRef.current) {
      await supabaseAuth.signOut();
    } else {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    }
    setMemoryAuthToken(null);
    clearDemoUserStorage();
    setUser(null);
    setReliability(null);
    setBookings([]);
    setFavoriteIds([]);
    setNotifications([]);
    setConversations([]);
    pushToast('info', 'Signed out cleanly.');
    navigate('home');
  }, [navigate, pushToast]);

  const toggleFavorite = useCallback(
    async (resourceId: string) => {
      if (!user) {
        pushToast('info', 'Sign in to save resources to your favorites.');
        navigate('login');
        return;
      }

      let saved = false;
      if (activeLiveModeRef.current) {
        const res = await favoritesService.toggle(user.id, resourceId);
        if (!res.ok || !res.data) {
          pushToast('error', res.error || 'Could not update favorite.');
          return;
        }
        saved = res.data.saved;
      } else {
        const res = await apiFetch<{ saved: boolean }>(`/api/favorites/${resourceId}`, {
          method: 'POST',
        });
        saved = res.saved;
      }

      setFavoriteIds((prev) => {
        const next = saved
          ? [...new Set([...prev, resourceId])]
          : prev.filter((id) => id !== resourceId);
        writeDemoStorage({ favoriteIdsSnapshot: next });
        return next;
      });
      pushToast('success', saved ? 'Saved to favorites.' : 'Removed from favorites.');
    },
    [navigate, pushToast, user]
  );

  return (
    <AppContext.Provider
      value={{
        view,
        viewParam,
        navigate,
        theme,
        toggleTheme,
        demoModeActive,
        supabaseConnected,
        supabaseSchemaPending,
        supabaseKeySource,
        supabaseStatusError,
        user,
        reliability,
        authLoading,
        resources,
        requests,
        demandRadar,
        bookings,
        favoriteIds,
        notifications,
        conversations,
        settings,
        exploreCategoryFilter,
        setExploreCategoryFilter,
        recentlyViewedIds,
        recordRecentlyViewed,
        refreshAll,
        refreshUserData,
        loginDemo,
        logout,
        toggleFavorite,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

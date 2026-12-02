import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { ToastContainer } from './components/ToastContainer';
import { HomePage } from './pages/HomePage';
import { ExplorePage } from './pages/ExplorePage';
import { ResourceDetailPage } from './pages/ResourceDetailPage';
import {
  AboutPage,
  CategoriesPage,
  FaqPage,
  GuidelinesPage,
  HowItWorksPage,
  PrivacyPage,
  SafetyPage,
  TermsPage,
} from './pages/InfoPages';
import {
  ForgotPasswordPage,
  LoginPage,
  ResetPasswordPage,
  SignupPage,
} from './pages/AuthPages';
import { DashboardPage } from './pages/DashboardPage';
import { MyResourcesPage, ResourceFormPage } from './pages/MyResourcesPage';
import {
  CreateRequestPage,
  DemandRadarPage,
  RequestDetailPage,
  RequestsBoardPage,
} from './pages/RequestsAndRadarPages';
import { BookingDetailPage, BookingsListPage } from './pages/BookingsPages';
import { FavoritesPage, MessagesPage, NotificationsPage } from './pages/CommunicationPages';
import { EditProfilePage, ProfilePage, SettingsPage } from './pages/ProfileAndSettingsPages';
import { AdminPage } from './pages/AdminPage';
import { ContactPage, LocationsPage, PricingPage } from './pages/ContactLocationsPages';

const AppShell: React.FC = () => {
  const {
    view,
    demoModeActive,
    supabaseConnected,
    supabaseSchemaPending,
    settings,
    user,
    navigate,
  } = useApp();
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const renderView = () => {
    switch (view) {
      case 'home':
        return <HomePage />;
      case 'explore':
        return <ExplorePage />;
      case 'resource-detail':
        return <ResourceDetailPage />;
      case 'categories':
        return <CategoriesPage />;
      case 'how-it-works':
        return <HowItWorksPage />;
      case 'about':
        return <AboutPage />;
      case 'contact':
        return <ContactPage />;
      case 'locations':
        return <LocationsPage />;
      case 'pricing':
        return <PricingPage />;
      case 'faq':
        return <FaqPage />;
      case 'guidelines':
        return <GuidelinesPage />;
      case 'safety':
        return <SafetyPage />;
      case 'privacy':
        return <PrivacyPage />;
      case 'terms':
        return <TermsPage />;
      case 'login':
        return <LoginPage />;
      case 'signup':
        return <SignupPage />;
      case 'forgot-password':
        return <ForgotPasswordPage />;
      case 'reset-password':
        return <ResetPasswordPage />;
      case 'dashboard':
        return <DashboardPage />;
      case 'my-resources':
        return <MyResourcesPage />;
      case 'add-resource':
        return <ResourceFormPage mode="create" />;
      case 'edit-resource':
        return <ResourceFormPage mode="edit" />;
      case 'requests':
        return <RequestsBoardPage />;
      case 'create-request':
        return <CreateRequestPage />;
      case 'request-detail':
        return <RequestDetailPage />;
      case 'demand-radar':
        return <DemandRadarPage />;
      case 'bookings':
        return <BookingsListPage />;
      case 'booking-detail':
        return <BookingDetailPage />;
      case 'messages':
        return <MessagesPage />;
      case 'notifications':
        return <NotificationsPage />;
      case 'favorites':
        return <FavoritesPage />;
      case 'profile':
        return <ProfilePage />;
      case 'edit-profile':
        return <EditProfilePage />;
      case 'settings':
        return <SettingsPage />;
      case 'admin':
        return <AdminPage />;
      default:
        return <HomePage />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#070B14] dark:text-slate-100">
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <Navbar />
      {settings?.maintenanceNotice && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs text-center py-1.5 px-4">
          {settings.maintenanceNotice}
        </div>
      )}
      {supabaseSchemaPending && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 text-amber-800 dark:text-amber-200 text-[11px] sm:text-xs text-center py-1.5 px-4 flex flex-wrap items-center justify-center gap-2">
          <span>
            Supabase URL &amp; public key detected, but migrations 001–005 are not applied yet — running in Demo Mode fallback.
          </span>
          <button
            type="button"
            onClick={() => navigate(user ? 'settings' : 'login')}
            className="underline font-semibold hover:opacity-80"
          >
            {user ? 'Open Setup Check' : 'Sign In / Setup'}
          </button>
        </div>
      )}
      {!supabaseSchemaPending && demoModeActive && view !== 'home' && (
        <div className="bg-slate-100 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/10 text-[11px] text-slate-600 dark:text-slate-400 text-center py-1.5 px-4">
          Demo Mode Active · Local SQLite fallback with sample listings &amp; requests · No live payments processed
        </div>
      )}
      {supabaseConnected && view !== 'home' && (
        <div className="bg-emerald-500/10 border-b border-emerald-500/25 text-[11px] text-emerald-700 dark:text-emerald-300 text-center py-1.5 px-4">
          Live Supabase Connected · PostgreSQL + RLS active · Reference pricing only (no live payments)
        </div>
      )}
      <main id="main-content" className="flex-1" tabIndex={-1}>{renderView()}</main>
      <Footer />
      <ToastContainer />
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

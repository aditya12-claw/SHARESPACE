import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { ToastContainer } from './components/ToastContainer';
// Load workspace screens on demand so the homepage does not download every route's code.
const HomePage = React.lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const ExplorePage = React.lazy(() => import('./pages/ExplorePage').then((m) => ({ default: m.ExplorePage })));
const ResourceDetailPage = React.lazy(() => import('./pages/ResourceDetailPage').then((m) => ({ default: m.ResourceDetailPage })));

const AboutPage = React.lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.AboutPage })));
const CategoriesPage = React.lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.CategoriesPage })));
const FaqPage = React.lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.FaqPage })));
const GuidelinesPage = React.lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.GuidelinesPage })));
const HowItWorksPage = React.lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.HowItWorksPage })));
const PrivacyPage = React.lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.PrivacyPage })));
const SafetyPage = React.lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.SafetyPage })));
const TermsPage = React.lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.TermsPage })));

const ForgotPasswordPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.ForgotPasswordPage })));
const LoginPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.LoginPage })));
const ResetPasswordPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.ResetPasswordPage })));
const SignupPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.SignupPage })));

const DashboardPage = React.lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const MyResourcesPage = React.lazy(() => import('./pages/MyResourcesPage').then((m) => ({ default: m.MyResourcesPage })));
const ResourceFormPage = React.lazy(() => import('./pages/MyResourcesPage').then((m) => ({ default: m.ResourceFormPage })));

const CreateRequestPage = React.lazy(() => import('./pages/RequestsAndRadarPages').then((m) => ({ default: m.CreateRequestPage })));
const DemandRadarPage = React.lazy(() => import('./pages/RequestsAndRadarPages').then((m) => ({ default: m.DemandRadarPage })));
const RequestDetailPage = React.lazy(() => import('./pages/RequestsAndRadarPages').then((m) => ({ default: m.RequestDetailPage })));
const RequestsBoardPage = React.lazy(() => import('./pages/RequestsAndRadarPages').then((m) => ({ default: m.RequestsBoardPage })));

const BookingDetailPage = React.lazy(() => import('./pages/BookingsPages').then((m) => ({ default: m.BookingDetailPage })));
const BookingsListPage = React.lazy(() => import('./pages/BookingsPages').then((m) => ({ default: m.BookingsListPage })));

const FavoritesPage = React.lazy(() => import('./pages/CommunicationPages').then((m) => ({ default: m.FavoritesPage })));
const MessagesPage = React.lazy(() => import('./pages/CommunicationPages').then((m) => ({ default: m.MessagesPage })));
const NotificationsPage = React.lazy(() => import('./pages/CommunicationPages').then((m) => ({ default: m.NotificationsPage })));

const EditProfilePage = React.lazy(() => import('./pages/ProfileAndSettingsPages').then((m) => ({ default: m.EditProfilePage })));
const ProfilePage = React.lazy(() => import('./pages/ProfileAndSettingsPages').then((m) => ({ default: m.ProfilePage })));
const SettingsPage = React.lazy(() => import('./pages/ProfileAndSettingsPages').then((m) => ({ default: m.SettingsPage })));

const AdminPage = React.lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const ContactPage = React.lazy(() => import('./pages/ContactLocationsPages').then((m) => ({ default: m.ContactPage })));
const LocationsPage = React.lazy(() => import('./pages/ContactLocationsPages').then((m) => ({ default: m.LocationsPage })));
const PricingPage = React.lazy(() => import('./pages/ContactLocationsPages').then((m) => ({ default: m.PricingPage })));

const PUBLIC_PAGE_META: Partial<Record<string, { title: string; description: string; indexable: boolean }>> = {
  home: {
    title: "SHARESPACE | Borrow & Lend Useful Things Locally",
    description: "Join SHARESPACE, an India-focused community marketplace for sharing books, tools, cameras, electronics and everyday equipment.",
    indexable: true,
  },
  explore: {
    title: "Explore Shared Resources | SHARESPACE",
    description: "Explore community-listed books, cameras, electronics, sports gear and tools. Browse resources by category and general area.",
    indexable: true,
  },
  categories: {
    title: "Browse 14 Sharing Categories | SHARESPACE",
    description: "Browse books, study materials, calculators, electronics, cameras, sports equipment, tools, furniture and more on SHARESPACE.",
    indexable: true,
  },
  "how-it-works": {
    title: "How SHARESPACE Works | Borrow and Lend Locally",
    description: "Learn how to list items, make borrowing requests, agree on safe meetups and build trust in the SHARESPACE community.",
    indexable: true,
  },
  about: {
    title: "About SHARESPACE | Community Resource Sharing in India",
    description: "SHARESPACE is building a simpler way for students and local communities in India to access useful things without buying everything.",
    indexable: true,
  },
  locations: {
    title: "Community Locations and Meetups | SHARESPACE",
    description: "Explore member-listed city, neighbourhood and campus areas. SHARESPACE does not publish members' exact home addresses.",
    indexable: true,
  },
  pricing: {
    title: "Plans and Launch Pricing Preview | SHARESPACE",
    description: "See SHARESPACE's free community access and proposed featured-listing, business and campus partner plans. Paid checkout is not active yet.",
    indexable: true,
  },
  requests: {
    title: "Community Borrowing Requests | SHARESPACE",
    description: "See what people in the community are looking to borrow and discover opportunities to share useful resources.",
    indexable: true,
  },
  "demand-radar": {
    title: "Community Demand Radar | SHARESPACE",
    description: "Explore aggregated community demand signals and understand which shared resources people are looking for.",
    indexable: true,
  },
  faq: {
    title: "Frequently Asked Questions | SHARESPACE",
    description: "Get answers about borrowing, lending, listings, bookings, meetups, privacy and trust on SHARESPACE.",
    indexable: true,
  },
  guidelines: {
    title: "Community Guidelines | SHARESPACE",
    description: "Read the rules for responsible listings, respectful communication and safe resource sharing on SHARESPACE.",
    indexable: true,
  },
  safety: {
    title: "Trust and Safety | SHARESPACE",
    description: "Learn how SHARESPACE approaches member safety, secure communication, reporting and responsible meetups.",
    indexable: true,
  },
  contact: {
    title: "Contact and Support | SHARESPACE",
    description: "Find the available in-platform support routes for SHARESPACE listings, bookings, account questions and safety reports.",
    indexable: false,
  },
  privacy: {
    title: "Privacy Information Draft | SHARESPACE",
    description: "Draft privacy information for SHARESPACE. This document is a starter template and is not a final legal policy.",
    indexable: false,
  },
  terms: {
    title: "Terms of Service Draft | SHARESPACE",
    description: "Draft terms for SHARESPACE. This document is a starter template and is not a final legal agreement.",
    indexable: false,
  },
  login: {
    title: "Sign In | SHARESPACE",
    description: "Sign in to your SHARESPACE community account.",
    indexable: false,
  },
  signup: {
    title: "Join SHARESPACE Early Access",
    description: "Join the SHARESPACE early-access list and receive updates about community resource sharing in India.",
    indexable: false,
  },
  "forgot-password": {
    title: "Password Recovery | SHARESPACE",
    description: "Recover access to your SHARESPACE account.",
    indexable: false,
  },
  "reset-password": {
    title: "Reset Password | SHARESPACE",
    description: "Set a new password for your SHARESPACE account.",
    indexable: false,
  },
};

const AppShell: React.FC = () => {
  const {
    view,
    viewParam,
    resources,
    demoModeActive,
    supabaseConnected,
    supabaseSchemaPending,
    settings,
    user,
    navigate,
  } = useApp();
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const page = PUBLIC_PAGE_META[view];
    const resource = view === 'resource-detail'
      ? resources.find((item) => item.id === viewParam && item.status === 'active' && !item.isDemo)
      : undefined;
    const title = resource
      ? `${resource.title} near ${resource.generalLocation} | SHARESPACE`
      : page?.title || 'SHARESPACE | Community Resource Sharing';
    const description = resource
      ? `View ${resource.title}, listed in ${resource.generalLocation}. Check details, availability and booking information on SHARESPACE.`
      : page?.description || 'Share useful resources with students and local communities in India.';
    const indexable = resource ? true : Boolean(page?.indexable);

    document.title = title;
    const ensureMeta = (selector: string, attribute: string, value: string) => {
      let element = document.head.querySelector<HTMLMetaElement>(selector);
      if (!element) {
        element = document.createElement('meta');
        element.setAttribute(attribute, selector.includes('property=') ? selector.match(/property="([^"]+)"/)?.[1] || '' : selector.match(/name="([^"]+)"/)?.[1] || '');
        document.head.appendChild(element);
      }
      element.content = value;
    };
    ensureMeta('meta[name="description"]', 'name', description);
    ensureMeta('meta[name="robots"]', 'name', indexable ? 'index,follow,max-image-preview:large' : 'noindex,nofollow');
    ensureMeta('meta[property="og:title"]', 'property', title);
    ensureMeta('meta[property="og:description"]', 'property', description);
    ensureMeta('meta[property="og:url"]', 'property', window.location.href.split('#')[0]);
    ensureMeta('meta[name="twitter:title"]', 'name', title);
    ensureMeta('meta[name="twitter:description"]', 'name', description);

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    if (indexable) {
      const canonicalPath = resource
        ? `/resource/${encodeURIComponent(resource.id)}`
        : view === 'home' ? '/' : `/${view}`;
      canonical.href = `${window.location.origin}${canonicalPath}`;
    } else {
      canonical.remove();
    }
  }, [view, viewParam, resources]);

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
      <main id="main-content" className="flex-1" tabIndex={-1}>
        <React.Suspense
          fallback={
            <div
              className="min-h-[45vh] flex items-center justify-center px-4 text-sm text-slate-500 dark:text-slate-400"
              role="status"
              aria-live="polite"
            >
              Loading SHARESPACE…
            </div>
          }
        >
          {renderView()}
        </React.Suspense>
      </main>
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

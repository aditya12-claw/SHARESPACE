import React from 'react';
import {
  ArrowRight,
  Building2,
  Compass,
  Globe2,
  HelpCircle,
  MapPin,
  MessageCircle,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

const pageShell = 'max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-8';
const panel = 'rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] p-6 sm:p-8';

export const ContactPage: React.FC = () => {
  const { navigate, user } = useApp();

  return (
    <div className={pageShell}>
      <header className="space-y-3">
        <p className="text-xs font-semibold tracking-[0.18em] text-violet-600 dark:text-cyan-400 uppercase">
          SHARESPACE · Help Centre
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white">
          Contact &amp; Support
        </h1>
        <p className="max-w-2xl text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300">
          Need help with a listing, booking, account, or community safety? Choose the route that matches your issue.
        </p>
      </header>

      <section className={panel}>
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-xl bg-violet-500/10 text-violet-600 dark:text-cyan-400">
            <Globe2 className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Online-first community platform
            </h2>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              SHARESPACE operates through this website. A public customer-support phone number, support email address, walk-in office, and public pickup centre have not been published, so we do not display unverified contact details.
            </p>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <article className={panel}>
          <MessageCircle className="w-5 h-5 text-violet-600 dark:text-cyan-400" aria-hidden="true" />
          <h2 className="mt-3 font-semibold text-slate-900 dark:text-white">Booking &amp; listing help</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Open the relevant listing or booking and keep coordination in its private message thread.
          </p>
          <button
            type="button"
            onClick={() => navigate(user ? 'messages' : 'login')}
            className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
          >
            {user ? 'Open messages' : 'Sign in to continue'} <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </article>

        <article className={panel}>
          <ShieldCheck className="w-5 h-5 text-violet-600 dark:text-cyan-400" aria-hidden="true" />
          <h2 className="mt-3 font-semibold text-slate-900 dark:text-white">Safety &amp; reports</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Report suspicious listings, unsafe behaviour, or disputes through the platform's safety tools.
          </p>
          <button
            type="button"
            onClick={() => navigate('safety')}
            className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
          >
            Trust &amp; Safety <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </article>

        <article className={panel}>
          <HelpCircle className="w-5 h-5 text-violet-600 dark:text-cyan-400" aria-hidden="true" />
          <h2 className="mt-3 font-semibold text-slate-900 dark:text-white">General questions</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Read how borrowing, lending, verification, meetups, and member privacy work.
          </p>
          <button
            type="button"
            onClick={() => navigate('faq')}
            className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
          >
            Read FAQs <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </article>
      </section>

      <section className={panel}>
        <div className="flex items-start gap-3">
          <Building2 className="w-5 h-5 mt-0.5 text-slate-500" aria-hidden="true" />
          <div>
            <h2 className="font-semibold text-slate-900 dark:text-white">Office &amp; phone directory</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              No verified public office address or customer-support phone line is currently listed for this platform. Member handovers happen at mutually agreed meetup points after a booking is approved—not at a SHARESPACE branch.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};

export const LocationsPage: React.FC = () => {
  const { resources, navigate, demoModeActive, setExploreCategoryFilter } = useApp();
  const liveAreas = Array.from(
    new Set(
      resources
        .filter((resource) => !resource.isDemo && resource.status === 'active')
        .map((resource) => resource.generalLocation.trim())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  const openExplore = () => {
    setExploreCategoryFilter('All');
    navigate('explore');
  };

  return (
    <div className={pageShell}>
      <header className="space-y-3">
        <p className="text-xs font-semibold tracking-[0.18em] text-violet-600 dark:text-cyan-400 uppercase">
          SHARESPACE · Community Coverage
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white">
          Locations &amp; Meetups
        </h1>
        <p className="max-w-2xl text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300">
          SHARESPACE is an online-first, India-focused community marketplace. Availability is built around member listings in cities, neighbourhoods, and campus areas—not a chain of company branches.
        </p>
      </header>

      <section className={panel}>
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-xl bg-violet-500/10 text-violet-600 dark:text-cyan-400">
            <Compass className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Explore real member-listed areas
            </h2>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Locations appear as members publish active resources. We do not claim coverage in a city until member listings are available there.
            </p>
          </div>
        </div>

        {liveAreas.length > 0 ? (
          <div className="mt-5 flex flex-wrap gap-2">
            {liveAreas.map((area) => (
              <span
                key={area}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-white/15 px-3 py-2 text-sm text-slate-700 dark:text-slate-200"
              >
                <MapPin className="w-3.5 h-3.5 text-violet-600 dark:text-cyan-400" aria-hidden="true" />
                {area}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-5 rounded-xl bg-slate-50 dark:bg-white/5 p-4 text-sm text-slate-600 dark:text-slate-400">
            {demoModeActive
              ? 'No verified live member areas are available to display yet. Demo/sample locations are intentionally not presented as real service coverage.'
              : 'No active member locations have been published yet. Check back as the community grows.'}
          </p>
        )}

        <button
          type="button"
          onClick={openExplore}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500"
        >
          Browse available resources <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <article className={panel}>
          <h2 className="font-semibold text-slate-900 dark:text-white">No public branch addresses</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            SHARESPACE does not currently publish a walk-in office, warehouse, or universal pickup address. Do not travel to an address unless it is confirmed directly with the other member for your booking.
          </p>
        </article>
        <article className={panel}>
          <h2 className="font-semibold text-slate-900 dark:text-white">Your exact home address stays private</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Public listings should show a general city, neighbourhood, or campus area only. Agree on a suitable meetup point in private messages after the booking is approved.
          </p>
          <button
            type="button"
            onClick={() => navigate('safety')}
            className="mt-4 text-sm font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
          >
            Read meetup safety guidelines
          </button>
        </article>
      </section>
    </div>
  );
};


export const PricingPage: React.FC = () => {
  const { navigate } = useApp();
  const plans = [
    {
      name: 'Community',
      price: 'Free',
      billing: 'To join',
      description: 'For students and neighbours who want to borrow or lend useful items.',
      features: ['Create a member profile', 'Browse local resources', 'Post borrowing requests', 'Message members and coordinate meetups'],
    },
    {
      name: 'Featured Listing',
      price: '₹49',
      billing: 'per featured listing · planned',
      description: 'Give a useful item extra visibility when your community needs it.',
      features: ['One-time listing boost', 'Featured placement in browse results', 'Standard member trust and safety tools'],
    },
    {
      name: 'Business',
      price: '₹299',
      billing: 'per month · planned',
      description: 'For local shops, creators, and equipment providers sharing inventory.',
      features: ['Business profile presence', 'Multiple resource listings', 'Promotional visibility options', 'Community demand insights'],
    },
    {
      name: 'Campus Partner',
      price: '₹2,999',
      billing: 'per year · planned',
      description: 'For colleges, clubs, and campus communities coordinating shared resources.',
      features: ['Campus community onboarding', 'Institutional resource categories', 'Partner visibility', 'Demand and participation insights'],
    },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <header className="max-w-3xl space-y-3">
        <p className="text-xs font-semibold tracking-[0.18em] text-violet-600 dark:text-cyan-400 uppercase">
          SHARESPACE · India launch
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white">
          Simple plans for sharing more
        </h1>
        <p className="text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300">
          Start with the community. Optional visibility and partner plans are planned for local businesses and campuses.
        </p>
      </header>

      <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
        <strong>Launch pricing preview:</strong> Featured and partner prices are proposed INR rates only. Online payments are not enabled and no fee is being collected through SHARESPACE yet.
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {plans.map((plan) => (
          <article key={plan.name} className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] p-5 flex flex-col gap-4">
            <div className="space-y-2">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">{plan.name}</h2>
              <div className="flex items-end gap-2">
                <span className="font-display text-3xl font-extrabold text-slate-900 dark:text-white">{plan.price}</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{plan.billing}</p>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{plan.description}</p>
            </div>
            <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 flex-1">
              {plan.features.map((feature) => (
                <li key={feature} className="flex gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => navigate('signup')}
              className="w-full rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500"
            >
              Get launch updates
            </button>
          </article>
        ))}
      </section>

      <div className="text-xs text-slate-500 dark:text-slate-400">
        Prices may change before checkout launches. Any paid features will appear only after payment processing, receipts, refunds, and merchant verification are ready.
      </div>
    </div>
  );
};

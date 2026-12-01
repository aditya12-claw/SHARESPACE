-- SHARESPACE PostgreSQL + Supabase Initial Schema & Row-Level Security Policies
-- Apply this migration in your Supabase SQL Editor when connecting a live PostgreSQL database.

create extension if not exists "pgcrypto";

-- 1. Categories
create table if not exists public.categories (
  id serial primary key,
  slug text unique not null,
  name text unique not null,
  description text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- 2. Profiles (linked to auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  username text unique not null,
  display_name text not null,
  bio text not null default '',
  city_area text not null default '',
  avatar_url text,
  preferred_categories text[] not null default '{}',
  email_verified boolean not null default false,
  identity_verified boolean not null default false,
  show_activity_publicly boolean not null default true,
  allow_request_alerts boolean not null default true,
  is_demo boolean not null default false,
  is_suspended boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Admin Roles (server-enforced authorization)
create table if not exists public.admin_roles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  role text not null check (role in ('admin', 'moderator')),
  granted_at timestamptz not null default now()
);

-- 4. Resources
create table if not exists public.resources (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null,
  category text not null references public.categories(name),
  general_location text not null,
  is_free boolean not null default false,
  price_per_day numeric(10, 2) not null default 0 check (price_per_day >= 0),
  deposit_amount numeric(10, 2) not null default 0 check (deposit_amount >= 0),
  min_duration_days integer not null default 1 check (min_duration_days >= 1),
  max_duration_days integer not null default 14 check (max_duration_days >= min_duration_days),
  condition text not null check (condition in ('New', 'Like New', 'Good', 'Fair')),
  rules text not null default '',
  handover_details text not null default '',
  status text not null default 'active' check (status in ('active', 'paused', 'archived', 'removed')),
  view_count integer not null default 0,
  is_featured boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_resources_owner on public.resources(owner_id);
create index if not exists idx_resources_category_status on public.resources(category, status);

-- 5. Resource Images
create table if not exists public.resource_images (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.resources(id) on delete cascade,
  image_url text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- 6. Resource Availability
create table if not exists public.resource_availability (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid unique not null references public.resources(id) on delete cascade,
  available_from date not null,
  available_to date not null,
  blocked_dates date[] not null default '{}',
  updated_at timestamptz not null default now()
);

-- 7. Requests
create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  category text not null references public.categories(name),
  description text not null,
  general_location text not null,
  needed_from date not null,
  needed_to date not null,
  max_budget_per_day numeric(10, 2) not null default 0,
  wants_free_only boolean not null default false,
  preferred_condition text not null default 'Good',
  urgency text not null default 'Flexible' check (urgency in ('Flexible', 'This Week', 'Urgent')),
  additional_details text not null default '',
  status text not null default 'Open' check (status in ('Open', 'Matching', 'Matched', 'Fulfilled', 'Cancelled')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

-- 8. Bookings
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.resources(id) on delete cascade,
  borrower_id uuid not null references public.profiles(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  total_days integer not null check (total_days >= 1),
  estimated_total numeric(10, 2) not null default 0,
  deposit_amount numeric(10, 2) not null default 0,
  status text not null default 'Pending' check (status in (
    'Pending', 'Accepted', 'Declined', 'Cancelled',
    'Handover Pending', 'Active', 'Return Pending', 'Completed', 'Disputed'
  )),
  purpose_note text not null default '',
  handover_borrower_confirmed boolean not null default false,
  handover_owner_confirmed boolean not null default false,
  return_borrower_confirmed boolean not null default false,
  return_owner_confirmed boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bookings_no_self_booking check (borrower_id <> owner_id),
  constraint bookings_valid_dates check (start_date <= end_date)
);

-- 9. Booking Events
create table if not exists public.booking_events (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- 10. Conversations & Messages
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete set null,
  resource_id uuid references public.resources(id) on delete set null,
  participant_a uuid not null references public.profiles(id) on delete cascade,
  participant_b uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- 11. Favorites
create table if not exists public.favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, resource_id)
);

-- 12. Reviews (Strictly 1 per completed booking, no self-reviews)
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid unique not null references public.bookings(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  reviewee_id uuid not null references public.profiles(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null,
  owner_response text,
  is_reported boolean not null default false,
  created_at timestamptz not null default now(),
  constraint reviews_no_self check (reviewer_id <> reviewee_id)
);

-- 13. Reports & Disputes
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('user', 'listing', 'review', 'dispute')),
  target_id text not null,
  reason text not null,
  details text not null default '',
  status text not null default 'open' check (status in ('open', 'under_review', 'resolved', 'dismissed')),
  admin_notes text,
  created_at timestamptz not null default now()
);

-- 14. Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  link_view text,
  link_id text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- 15. User Blocks
create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

-- 16. Verification Records
create table if not exists public.verification_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  verification_type text not null check (verification_type in ('email', 'campus_id', 'government_id')),
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

-- 17. Platform Settings
create table if not exists public.platform_settings (
  id integer primary key default 1,
  commission_percent numeric(5, 2) not null default 0,
  featured_listing_fee numeric(10, 2) not null default 0,
  business_plan_monthly numeric(10, 2) not null default 0,
  institutional_annual numeric(10, 2) not null default 0,
  payments_enabled boolean not null default false,
  maintenance_notice text not null default '',
  updated_at timestamptz not null default now()
);

-- Helper function for server-enforced Admin / Moderator checks
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_roles
    where user_id = auth.uid() and role in ('admin', 'moderator')
  );
$$;

-- Enable Row-Level Security across all tables
alter table public.categories enable row level security;
alter table public.profiles enable row level security;
alter table public.admin_roles enable row level security;
alter table public.resources enable row level security;
alter table public.resource_images enable row level security;
alter table public.resource_availability enable row level security;
alter table public.requests enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_events enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.favorites enable row level security;
alter table public.reviews enable row level security;
alter table public.reports enable row level security;
alter table public.notifications enable row level security;
alter table public.user_blocks enable row level security;
alter table public.verification_records enable row level security;
alter table public.platform_settings enable row level security;

-- Public & Member RLS Policies
create policy "Categories readable by everyone" on public.categories for select using (true);
create policy "Admins manage categories" on public.categories for all using (public.is_admin());

create policy "Profiles readable by everyone" on public.profiles for select using (true);
create policy "Users insert own profile" on public.profiles for insert with check (auth.uid() = id);
create policy "Users update own profile" on public.profiles for update using (auth.uid() = id or public.is_admin());

create policy "Users view own admin role" on public.admin_roles for select using (auth.uid() = user_id or public.is_admin());

create policy "Active listings readable" on public.resources for select using (status = 'active' or owner_id = auth.uid() or public.is_admin());
create policy "Owners manage own listings" on public.resources for all using (owner_id = auth.uid() or public.is_admin()) with check (owner_id = auth.uid() or public.is_admin());

create policy "Listing images follow listing visibility" on public.resource_images for select using (
  exists (select 1 from public.resources r where r.id = resource_id and (r.status = 'active' or r.owner_id = auth.uid() or public.is_admin()))
);
create policy "Owners manage listing images" on public.resource_images for all using (
  exists (select 1 from public.resources r where r.id = resource_id and (r.owner_id = auth.uid() or public.is_admin()))
);

create policy "Availability readable for visible listings" on public.resource_availability for select using (
  exists (select 1 from public.resources r where r.id = resource_id and (r.status = 'active' or r.owner_id = auth.uid() or public.is_admin()))
);
create policy "Owners manage listing availability" on public.resource_availability for all using (
  exists (select 1 from public.resources r where r.id = resource_id and (r.owner_id = auth.uid() or public.is_admin()))
);

create policy "Requests readable by community" on public.requests for select using (true);
create policy "Requesters manage own requests" on public.requests for all using (requester_id = auth.uid() or public.is_admin()) with check (requester_id = auth.uid() or public.is_admin());

create policy "Participants view bookings" on public.bookings for select using (auth.uid() = borrower_id or auth.uid() = owner_id or public.is_admin());
create policy "Borrowers create bookings" on public.bookings for insert with check (auth.uid() = borrower_id and borrower_id <> owner_id);
create policy "Participants update bookings" on public.bookings for update using (auth.uid() = borrower_id or auth.uid() = owner_id or public.is_admin());

create policy "Booking events visible to participants" on public.booking_events for select using (
  exists (select 1 from public.bookings b where b.id = booking_id and (b.borrower_id = auth.uid() or b.owner_id = auth.uid() or public.is_admin()))
);
create policy "Participants insert booking events" on public.booking_events for insert with check (
  auth.uid() = actor_id and exists (select 1 from public.bookings b where b.id = booking_id and (b.borrower_id = auth.uid() or b.owner_id = auth.uid() or public.is_admin()))
);

create policy "Participants view conversations" on public.conversations for select using (auth.uid() = participant_a or auth.uid() = participant_b);
create policy "Participants create conversations" on public.conversations for insert with check (auth.uid() = participant_a or auth.uid() = participant_b);

create policy "Participants view messages" on public.messages for select using (
  exists (select 1 from public.conversations c where c.id = conversation_id and (c.participant_a = auth.uid() or c.participant_b = auth.uid()))
);
create policy "Participants send messages" on public.messages for insert with check (
  auth.uid() = sender_id and exists (select 1 from public.conversations c where c.id = conversation_id and (c.participant_a = auth.uid() or c.participant_b = auth.uid()))
);

create policy "Participants manage favorites" on public.favorites for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Reviews readable by everyone" on public.reviews for select using (true);
create policy "Completed borrowers submit review" on public.reviews for insert with check (
  auth.uid() = reviewer_id and reviewer_id <> reviewee_id and exists (
    select 1 from public.bookings b where b.id = booking_id and b.borrower_id = auth.uid() and b.status = 'Completed'
  )
);
create policy "Owners reply or admins delete reviews" on public.reviews for update using (auth.uid() = reviewee_id or public.is_admin());
create policy "Admins remove flagged reviews" on public.reviews for delete using (public.is_admin());

create policy "Reporters and admins view reports" on public.reports for select using (auth.uid() = reporter_id or public.is_admin());
create policy "Authenticated users file reports" on public.reports for insert with check (auth.uid() = reporter_id);
create policy "Admins manage reports" on public.reports for update using (public.is_admin());

create policy "Users manage own notifications" on public.notifications for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own blocks" on public.user_blocks for all using (auth.uid() = blocker_id) with check (auth.uid() = blocker_id);
create policy "Users view own verifications" on public.verification_records for select using (auth.uid() = user_id or public.is_admin());
create policy "Platform settings readable, admin writable" on public.platform_settings for select using (true);
create policy "Admins update platform settings" on public.platform_settings for all using (public.is_admin());

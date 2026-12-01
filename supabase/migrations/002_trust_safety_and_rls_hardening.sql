-- SHARESPACE Migration 002: Trust & Safety Schema Parity, Indexes, Constraints, Storage, and RLS Security Hardening
-- Run after 001_initial_schema.sql in your Supabase SQL Editor or via Supabase CLI (`supabase db push`).

-- =============================================================================
-- 1. SCHEMA PARITY WITH APPLICATION TYPES & LOCAL SQLITE PROTOTYPE
-- =============================================================================

alter table public.profiles
  add column if not exists phone_verified boolean not null default false,
  add column if not exists phone_last4 text,
  add column if not exists restriction_level text not null default 'none';

alter table public.profiles
  drop constraint if exists profiles_restriction_level_check;
alter table public.profiles
  add constraint profiles_restriction_level_check
  check (restriction_level in ('none', 'warning', 'restricted', 'suspended'));

alter table public.bookings
  add column if not exists condition_checklist jsonb not null default '{}'::jsonb,
  add column if not exists handover_photos text[] not null default '{}',
  add column if not exists return_photos text[] not null default '{}';

alter table public.reports
  add column if not exists category text not null default 'suspicious_listing',
  add column if not exists evidence_urls text[] not null default '{}';

alter table public.reports
  drop constraint if exists reports_category_check;
alter table public.reports
  add constraint reports_category_check
  check (category in (
    'suspicious_listing',
    'misleading_info',
    'harassment',
    'unsafe_behavior',
    'booking_dispute',
    'fraud_concern',
    'review_abuse'
  ));

alter table public.verification_records
  add column if not exists is_demo_verification boolean not null default false;

alter table public.verification_records
  drop constraint if exists verification_records_verification_type_check;
alter table public.verification_records
  add constraint verification_records_verification_type_check
  check (verification_type in ('email', 'phone', 'identity', 'campus_id', 'government_id'));

alter table public.verification_records
  drop constraint if exists verification_records_status_check;
alter table public.verification_records
  add constraint verification_records_status_check
  check (status in ('pending', 'verified', 'rejected', 'not_integrated'));

-- Moderation audit logs (present in runtime API, previously missing in 001 SQL)
create table if not exists public.moderation_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id) on delete cascade,
  actor_name text not null,
  action_type text not null,
  target_type text not null,
  target_id text not null,
  summary text not null,
  created_at timestamptz not null default now()
);

-- =============================================================================
-- 2. ADDITIONAL CONSTRAINTS & FOREIGN KEY INDEXES
-- =============================================================================

alter table public.resource_availability
  drop constraint if exists resource_availability_valid_window;
alter table public.resource_availability
  add constraint resource_availability_valid_window
  check (available_from <= available_to);

alter table public.requests
  drop constraint if exists requests_valid_dates;
alter table public.requests
  add constraint requests_valid_dates
  check (needed_from <= needed_to);

alter table public.requests
  drop constraint if exists requests_non_negative_budget;
alter table public.requests
  add constraint requests_non_negative_budget
  check (max_budget_per_day >= 0);

alter table public.requests
  drop constraint if exists requests_preferred_condition_check;
alter table public.requests
  add constraint requests_preferred_condition_check
  check (preferred_condition in ('New', 'Like New', 'Good', 'Fair'));

alter table public.conversations
  drop constraint if exists conversations_distinct_participants;
alter table public.conversations
  add constraint conversations_distinct_participants
  check (participant_a <> participant_b);

alter table public.user_blocks
  drop constraint if exists user_blocks_no_self_block;
alter table public.user_blocks
  add constraint user_blocks_no_self_block
  check (blocker_id <> blocked_id);

alter table public.platform_settings
  drop constraint if exists platform_settings_singleton_id;
alter table public.platform_settings
  add constraint platform_settings_singleton_id
  check (id = 1);

create index if not exists idx_resource_images_resource_order on public.resource_images(resource_id, sort_order);
create index if not exists idx_requests_requester on public.requests(requester_id);
create index if not exists idx_requests_category_status on public.requests(category, status);
create index if not exists idx_bookings_resource on public.bookings(resource_id);
create index if not exists idx_bookings_borrower on public.bookings(borrower_id);
create index if not exists idx_bookings_owner on public.bookings(owner_id);
create index if not exists idx_bookings_resource_status_dates on public.bookings(resource_id, status, start_date, end_date);
create index if not exists idx_booking_events_booking on public.booking_events(booking_id, created_at);
create index if not exists idx_conversations_participants on public.conversations(participant_a, participant_b);
create index if not exists idx_messages_conversation_created on public.messages(conversation_id, created_at);
create index if not exists idx_reviews_resource on public.reviews(resource_id);
create index if not exists idx_reviews_reviewee on public.reviews(reviewee_id);
create index if not exists idx_reports_reporter on public.reports(reporter_id);
create index if not exists idx_reports_status_created on public.reports(status, created_at desc);
create index if not exists idx_notifications_user_unread on public.notifications(user_id, is_read, created_at desc);
create index if not exists idx_user_blocks_blocked on public.user_blocks(blocked_id);
create index if not exists idx_verification_records_user on public.verification_records(user_id);
create index if not exists idx_moderation_logs_created on public.moderation_logs(created_at desc);

-- =============================================================================
-- 3. SECURITY HELPERS & INTEGRITY TRIGGERS
-- =============================================================================

create or replace function public.is_privileged_context()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    or (auth.uid() is null and current_user in ('postgres', 'supabase_admin'))
    or public.is_admin();
$$;

create or replace function public.is_active_member(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and p.is_suspended = false
      and p.restriction_level not in ('restricted', 'suspended')
  );
$$;

create or replace function public.users_blocked(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_blocks ub
    where (ub.blocker_id = p_user_a and ub.blocked_id = p_user_b)
       or (ub.blocker_id = p_user_b and ub.blocked_id = p_user_a)
  );
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_resources_updated_at on public.resources;
create trigger trg_resources_updated_at
  before update on public.resources
  for each row execute function public.set_updated_at();

drop trigger if exists trg_resource_availability_updated_at on public.resource_availability;
create trigger trg_resource_availability_updated_at
  before update on public.resource_availability
  for each row execute function public.set_updated_at();

drop trigger if exists trg_bookings_updated_at on public.bookings;
create trigger trg_bookings_updated_at
  before update on public.bookings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_platform_settings_updated_at on public.platform_settings;
create trigger trg_platform_settings_updated_at
  before update on public.platform_settings
  for each row execute function public.set_updated_at();

-- Prevent members from self-escalating verification, suspension, restriction, or demo flags
create or replace function public.guard_profile_sensitive_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_internal_auth_sync boolean :=
    pg_trigger_depth() > 1
    and current_setting('sharespace.internal_auth_sync', true) = 'on';
begin
  if new.is_demo then
    new.identity_verified := false;
  end if;

  if not public.is_privileged_context() then
    if new.id is distinct from old.id
      or new.phone_verified is distinct from old.phone_verified
      or new.phone_last4 is distinct from old.phone_last4
      or new.identity_verified is distinct from old.identity_verified
      or new.is_suspended is distinct from old.is_suspended
      or new.restriction_level is distinct from old.restriction_level
      or new.is_demo is distinct from old.is_demo
      or new.created_at is distinct from old.created_at
      or (
        not v_is_internal_auth_sync
        and (
          new.email is distinct from old.email
          or new.email_verified is distinct from old.email_verified
        )
      )
    then
      raise exception 'Forbidden modification of server-managed profile verification or moderation fields';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_profile_sensitive_columns on public.profiles;
create trigger trg_guard_profile_sensitive_columns
  before update on public.profiles
  for each row execute function public.guard_profile_sensitive_columns();

-- Prevent overlapping confirmed bookings & enforce booking workflow state transitions
create or replace function public.guard_booking_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_borrower boolean;
  v_is_owner boolean;
  v_has_overlap boolean;
  v_res record;
  v_avail record;
  v_total_days integer;
  v_blocked_conflict boolean;
begin
  if tg_op = 'INSERT' then
    select r.owner_id, r.is_free, r.price_per_day, r.deposit_amount,
           r.min_duration_days, r.max_duration_days, r.status
    into v_res
    from public.resources r
    where r.id = new.resource_id;

    if not found then
      raise exception 'Referenced resource listing does not exist';
    end if;

    if new.owner_id is distinct from v_res.owner_id then
      raise exception 'Booking owner must match the listing owner';
    end if;

    if new.borrower_id = new.owner_id then
      raise exception 'You cannot book your own listing';
    end if;

    if new.end_date < new.start_date then
      raise exception 'Booking end_date must be on or after start_date';
    end if;

    v_total_days := (new.end_date - new.start_date) + 1;
    new.total_days := v_total_days;

    if not public.is_privileged_context() then
      if v_res.status <> 'active' then
        raise exception 'This listing is not currently accepting bookings';
      end if;

      if v_total_days < v_res.min_duration_days or v_total_days > v_res.max_duration_days then
        raise exception 'Booking duration must be between % and % days', v_res.min_duration_days, v_res.max_duration_days;
      end if;

      select ra.available_from, ra.available_to, ra.blocked_dates
      into v_avail
      from public.resource_availability ra
      where ra.resource_id = new.resource_id;

      if found then
        if new.start_date < v_avail.available_from or new.end_date > v_avail.available_to then
          raise exception 'Selected dates are outside the listing availability window';
        end if;

        select exists (
          select 1
          from unnest(coalesce(v_avail.blocked_dates, '{}'::date[])) as bd
          where bd >= new.start_date and bd <= new.end_date
        ) into v_blocked_conflict;

        if v_blocked_conflict then
          raise exception 'Selected range includes dates blocked by the owner';
        end if;
      end if;

      -- Enforce server-authoritative pricing & safe initial status on member inserts
      new.estimated_total := case
        when v_res.is_free then 0
        else round((v_res.price_per_day * v_total_days)::numeric, 2)
      end;
      new.deposit_amount := coalesce(v_res.deposit_amount, 0);
      new.status := 'Pending';
      new.handover_borrower_confirmed := false;
      new.handover_owner_confirmed := false;
      new.return_borrower_confirmed := false;
      new.return_owner_confirmed := false;
      new.is_demo := false;
    end if;

    select exists (
      select 1 from public.bookings b
      where b.resource_id = new.resource_id
        and b.status in ('Accepted', 'Handover Pending', 'Active', 'Return Pending')
        and daterange(b.start_date, b.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
    ) into v_has_overlap;

    if v_has_overlap then
      raise exception 'Booking dates conflict with an already confirmed or active booking';
    end if;

    return new;
  end if;

  if public.is_privileged_context() then
    if new.status in ('Accepted', 'Handover Pending', 'Active', 'Return Pending')
      and old.status = 'Pending'
    then
      select exists (
        select 1 from public.bookings b
        where b.resource_id = new.resource_id
          and b.id <> new.id
          and b.status in ('Accepted', 'Handover Pending', 'Active', 'Return Pending')
          and daterange(b.start_date, b.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
      ) into v_has_overlap;

      if v_has_overlap then
        raise exception 'Cannot accept booking due to overlapping dates';
      end if;
    end if;
    return new;
  end if;

  -- Lock core booking metadata for non-admin updates
  if new.id is distinct from old.id
    or new.resource_id is distinct from old.resource_id
    or new.borrower_id is distinct from old.borrower_id
    or new.owner_id is distinct from old.owner_id
    or new.start_date is distinct from old.start_date
    or new.end_date is distinct from old.end_date
    or new.total_days is distinct from old.total_days
    or new.estimated_total is distinct from old.estimated_total
    or new.deposit_amount is distinct from old.deposit_amount
    or new.purpose_note is distinct from old.purpose_note
    or new.created_at is distinct from old.created_at
    or new.is_demo is distinct from old.is_demo
  then
    raise exception 'Core booking terms cannot be modified directly';
  end if;

  v_is_borrower := (v_uid = old.borrower_id);
  v_is_owner := (v_uid = old.owner_id);

  if not v_is_borrower and not v_is_owner then
    raise exception 'Only booking participants may update a booking';
  end if;

  -- Each participant may only toggle their own handover/return confirmation flags
  if v_is_borrower then
    if new.handover_owner_confirmed is distinct from old.handover_owner_confirmed
      or new.return_owner_confirmed is distinct from old.return_owner_confirmed
    then
      raise exception 'Borrower cannot modify owner confirmation flags';
    end if;
  end if;

  if v_is_owner then
    if new.handover_borrower_confirmed is distinct from old.handover_borrower_confirmed
      or new.return_borrower_confirmed is distinct from old.return_borrower_confirmed
    then
      raise exception 'Owner cannot modify borrower confirmation flags';
    end if;
  end if;

  -- Terminal states cannot transition via member JWT
  if old.status in ('Declined', 'Cancelled', 'Completed') and new.status is distinct from old.status then
    raise exception 'Terminal booking status cannot be changed';
  end if;

  -- Validate allowed member status transitions
  if new.status is distinct from old.status then
    if old.status = 'Pending' then
      if new.status in ('Accepted', 'Handover Pending', 'Declined') and not v_is_owner then
        raise exception 'Only the listing owner can accept or decline a pending booking';
      elsif new.status = 'Cancelled' and not v_is_borrower then
        raise exception 'Only the borrower can cancel a pending booking';
      elsif new.status not in ('Accepted', 'Handover Pending', 'Declined', 'Cancelled') then
        raise exception 'Invalid transition from Pending';
      end if;

      if new.status in ('Accepted', 'Handover Pending') then
        select exists (
          select 1 from public.bookings b
          where b.resource_id = new.resource_id
            and b.id <> new.id
            and b.status in ('Accepted', 'Handover Pending', 'Active', 'Return Pending')
            and daterange(b.start_date, b.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
        ) into v_has_overlap;
        if v_has_overlap then
          raise exception 'Cannot accept booking due to overlapping confirmed dates';
        end if;
      end if;

    elsif old.status in ('Accepted', 'Handover Pending') then
      if new.status = 'Active' and not (new.handover_borrower_confirmed and new.handover_owner_confirmed) then
        raise exception 'Both borrower and owner must confirm handover before booking becomes Active';
      elsif new.status not in ('Handover Pending', 'Active', 'Cancelled', 'Disputed') then
        raise exception 'Invalid transition from Handover Pending';
      end if;

    elsif old.status in ('Active', 'Return Pending') then
      if new.status = 'Completed' and not (new.return_borrower_confirmed and new.return_owner_confirmed) then
        raise exception 'Both borrower and owner must confirm return before booking becomes Completed';
      elsif new.status not in ('Return Pending', 'Completed', 'Disputed') then
        raise exception 'Invalid transition from Active or Return Pending';
      end if;

    elsif old.status = 'Disputed' then
      raise exception 'Only platform moderation may resolve a disputed booking';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_booking_integrity on public.bookings;
create trigger trg_guard_booking_integrity
  before insert or update on public.bookings
  for each row execute function public.guard_booking_integrity();

-- Restrict reviewee updates strictly to owner_response
create or replace function public.guard_review_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_privileged_context() then
    if auth.uid() is distinct from old.reviewee_id then
      raise exception 'Only the listing owner or moderation may update this review';
    end if;

    if new.id is distinct from old.id
      or new.booking_id is distinct from old.booking_id
      or new.resource_id is distinct from old.resource_id
      or new.reviewer_id is distinct from old.reviewer_id
      or new.reviewee_id is distinct from old.reviewee_id
      or new.rating is distinct from old.rating
      or new.comment is distinct from old.comment
      or new.is_reported is distinct from old.is_reported
      or new.created_at is distinct from old.created_at
    then
      raise exception 'Review ratings, comments, and moderation flags cannot be altered by the reviewee';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_review_update on public.reviews;
create trigger trg_guard_review_update
  before update on public.reviews
  for each row execute function public.guard_review_update();

-- Restrict message updates strictly to marking is_read = true by the recipient
create or replace function public.guard_message_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_privileged_context() then
    if auth.uid() = old.sender_id then
      raise exception 'Senders cannot edit or mark their own messages as read';
    end if;

    if new.id is distinct from old.id
      or new.conversation_id is distinct from old.conversation_id
      or new.sender_id is distinct from old.sender_id
      or new.body is distinct from old.body
      or new.created_at is distinct from old.created_at
      or new.is_read = false
    then
      raise exception 'Recipients may only mark incoming messages as read';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_message_update on public.messages;
create trigger trg_guard_message_update
  before update on public.messages
  for each row execute function public.guard_message_update();

-- =============================================================================
-- 4. SAFE PUBLIC PROFILE VIEW & HARDENED RLS POLICIES
-- =============================================================================

-- Safe public profile projection omitting private email & phone_last4 PII
create or replace view public.public_profiles as
select
  id,
  username,
  display_name,
  bio,
  city_area,
  avatar_url,
  preferred_categories,
  email_verified,
  phone_verified,
  identity_verified,
  restriction_level,
  show_activity_publicly,
  is_demo,
  created_at
from public.profiles
where is_suspended = false;

grant select on public.public_profiles to anon, authenticated;

alter table public.moderation_logs enable row level security;

-- Drop unsafe or incomplete 001 policies before recreating hardened versions
drop policy if exists "Admins manage categories" on public.categories;
create policy "Admins manage categories" on public.categories
  for all
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Profiles readable by everyone" on public.profiles;
create policy "Users read own profile or admins read all" on public.profiles
  for select
  using (auth.uid() = id or public.is_admin());

drop policy if exists "Users insert own profile" on public.profiles;
create policy "Users insert own profile" on public.profiles
  for insert
  with check (
    auth.uid() = id
    and email_verified = false
    and phone_verified = false
    and identity_verified = false
    and is_suspended = false
    and restriction_level = 'none'
    and is_demo = false
  );

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles
  for update
  using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

drop policy if exists "Owners manage own listings" on public.resources;
create policy "Owners manage own listings" on public.resources
  for all
  using (owner_id = auth.uid() or public.is_admin())
  with check (
    public.is_admin()
    or (owner_id = auth.uid() and is_demo = false and public.is_active_member(auth.uid()))
  );

drop policy if exists "Owners manage listing images" on public.resource_images;
create policy "Owners manage listing images" on public.resource_images
  for all
  using (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and (r.owner_id = auth.uid() or public.is_admin())
    )
  )
  with check (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and (r.owner_id = auth.uid() or public.is_admin())
    )
  );

drop policy if exists "Owners manage listing availability" on public.resource_availability;
create policy "Owners manage listing availability" on public.resource_availability
  for all
  using (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and (r.owner_id = auth.uid() or public.is_admin())
    )
  )
  with check (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and (r.owner_id = auth.uid() or public.is_admin())
    )
  );

drop policy if exists "Requesters manage own requests" on public.requests;
create policy "Requesters manage own requests" on public.requests
  for all
  using (requester_id = auth.uid() or public.is_admin())
  with check (
    public.is_admin()
    or (requester_id = auth.uid() and is_demo = false and public.is_active_member(auth.uid()))
  );

drop policy if exists "Borrowers create bookings" on public.bookings;
create policy "Borrowers create bookings" on public.bookings
  for insert
  with check (
    auth.uid() = borrower_id
    and borrower_id <> owner_id
    and status = 'Pending'
    and handover_borrower_confirmed = false
    and handover_owner_confirmed = false
    and return_borrower_confirmed = false
    and return_owner_confirmed = false
    and is_demo = false
    and public.is_active_member(auth.uid())
    and not public.users_blocked(borrower_id, owner_id)
    and exists (
      select 1 from public.resources r
      where r.id = resource_id
        and r.owner_id = owner_id
        and r.status = 'active'
    )
  );

drop policy if exists "Participants update bookings" on public.bookings;
create policy "Participants update bookings" on public.bookings
  for update
  using (auth.uid() = borrower_id or auth.uid() = owner_id or public.is_admin())
  with check (auth.uid() = borrower_id or auth.uid() = owner_id or public.is_admin());

drop policy if exists "Participants create conversations" on public.conversations;
create policy "Participants create conversations" on public.conversations
  for insert
  with check (
    (auth.uid() = participant_a or auth.uid() = participant_b)
    and participant_a <> participant_b
    and public.is_active_member(auth.uid())
    and not public.users_blocked(participant_a, participant_b)
  );

drop policy if exists "Participants send messages" on public.messages;
create policy "Participants send messages" on public.messages
  for insert
  with check (
    auth.uid() = sender_id
    and public.is_active_member(auth.uid())
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (c.participant_a = auth.uid() or c.participant_b = auth.uid())
        and not public.users_blocked(c.participant_a, c.participant_b)
    )
  );

drop policy if exists "Recipients mark messages read" on public.messages;
create policy "Recipients mark messages read" on public.messages
  for update
  using (
    auth.uid() <> sender_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (c.participant_a = auth.uid() or c.participant_b = auth.uid())
    )
  )
  with check (
    auth.uid() <> sender_id
    and is_read = true
  );

drop policy if exists "Owners reply or admins delete reviews" on public.reviews;
create policy "Owners reply or admins update reviews" on public.reviews
  for update
  using (auth.uid() = reviewee_id or public.is_admin())
  with check (auth.uid() = reviewee_id or public.is_admin());

drop policy if exists "Admins manage reports" on public.reports;
create policy "Admins manage reports" on public.reports
  for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins manage verification records" on public.verification_records;
create policy "Admins manage verification records" on public.verification_records
  for all
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins read moderation logs" on public.moderation_logs;
create policy "Admins read moderation logs" on public.moderation_logs
  for select
  using (public.is_admin());

drop policy if exists "Admins write moderation logs" on public.moderation_logs;
create policy "Admins write moderation logs" on public.moderation_logs
  for insert
  with check (public.is_admin() and auth.uid() = actor_id);

drop policy if exists "Admins update platform settings" on public.platform_settings;
create policy "Admins update platform settings" on public.platform_settings
  for all
  using (public.is_admin())
  with check (public.is_admin());

-- =============================================================================
-- 5. SUPABASE STORAGE BUCKETS & ACCESS POLICIES (IDEMPOTENT)
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('resource-images', 'resource-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('safety-evidence', 'safety-evidence', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Public read resource images" on storage.objects;
create policy "Public read resource images" on storage.objects
  for select
  using (bucket_id = 'resource-images');

drop policy if exists "Users upload own resource images" on storage.objects;
create policy "Users upload own resource images" on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'resource-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users delete own resource images" on storage.objects;
create policy "Users delete own resource images" on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'resource-images'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

drop policy if exists "Users upload own safety evidence" on storage.objects;
create policy "Users upload own safety evidence" on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'safety-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Owners and admins read safety evidence" on storage.objects;
create policy "Owners and admins read safety evidence" on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'safety-evidence'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

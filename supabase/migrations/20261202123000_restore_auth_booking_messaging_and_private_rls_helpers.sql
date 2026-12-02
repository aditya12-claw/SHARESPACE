
-- Internal schema is deliberately not exposed through the Supabase Data API.
create schema if not exists sharespace_private;
revoke all on schema sharespace_private from public;
grant usage on schema sharespace_private to anon, authenticated;

-- Private SECURITY DEFINER helpers let RLS perform narrowly-scoped checks without
-- exposing those privileged implementations as callable public RPCs.
create or replace function sharespace_private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_roles r
    where r.user_id = auth.uid() and r.role in ('admin', 'moderator')
  );
$$;
revoke all on function sharespace_private.is_admin() from public, anon, authenticated;
grant execute on function sharespace_private.is_admin() to authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select sharespace_private.is_admin();
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create or replace function sharespace_private.is_active_member(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id = auth.uid()
    and exists (
      select 1
      from public.profiles p
      where p.id = p_user_id
        and p.is_suspended = false
        and p.restriction_level not in ('restricted', 'suspended')
    );
$$;
revoke all on function sharespace_private.is_active_member(uuid) from public, anon, authenticated;
grant execute on function sharespace_private.is_active_member(uuid) to authenticated;

create or replace function public.is_active_member(p_user_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select sharespace_private.is_active_member(p_user_id);
$$;
revoke all on function public.is_active_member(uuid) from public, anon;
grant execute on function public.is_active_member(uuid) to authenticated;

create or replace function sharespace_private.users_blocked(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null
      or (auth.uid() <> p_user_a and auth.uid() <> p_user_b)
    then false
    else exists (
      select 1
      from public.user_blocks ub
      where (ub.blocker_id = p_user_a and ub.blocked_id = p_user_b)
         or (ub.blocker_id = p_user_b and ub.blocked_id = p_user_a)
    )
  end;
$$;
revoke all on function sharespace_private.users_blocked(uuid, uuid) from public, anon, authenticated;
grant execute on function sharespace_private.users_blocked(uuid, uuid) to authenticated;

create or replace function public.users_blocked(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select sharespace_private.users_blocked(p_user_a, p_user_b);
$$;
revoke all on function public.users_blocked(uuid, uuid) from public, anon;
grant execute on function public.users_blocked(uuid, uuid) to authenticated;


-- SHARESPACE Migration 004: Supabase Auth <-> Public Profiles Synchronization Triggers
-- Automatically provisions public.profiles when a user signs up via Supabase Auth,
-- and syncs real email confirmation into profiles.email_verified + verification_records.

create or replace function sharespace_private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_base_username text;
  v_username text;
  v_display_name text;
  v_city_area text;
  v_email_verified boolean;
begin
  v_email := lower(coalesce(new.email, ''));
  if v_email = '' then
    return new;
  end if;

  v_base_username := regexp_replace(
    lower(coalesce(new.raw_user_meta_data->>'username', split_part(v_email, '@', 1))),
    '[^a-z0-9_]',
    '_',
    'g'
  );
  if length(v_base_username) < 3 then
    v_base_username := 'member_' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;
  v_base_username := left(v_base_username, 22);

  if exists (select 1 from public.profiles where username = v_base_username) then
    v_username := v_base_username || '_' || substr(replace(new.id::text, '-', ''), 1, 5);
  else
    v_username := v_base_username;
  end if;

  v_display_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    split_part(v_email, '@', 1)
  );
  v_city_area := coalesce(
    nullif(trim(new.raw_user_meta_data->>'city_area'), ''),
    'Local Community'
  );
  v_email_verified := (new.email_confirmed_at is not null);

  insert into public.profiles (
    id,
    email,
    username,
    display_name,
    city_area,
    email_verified,
    phone_verified,
    identity_verified,
    restriction_level,
    is_demo,
    is_suspended
  )
  values (
    new.id,
    v_email,
    v_username,
    v_display_name,
    v_city_area,
    v_email_verified,
    false,
    false,
    'none',
    false,
    false
  )
  on conflict (id) do nothing;

  if v_email_verified then
    insert into public.verification_records (
      user_id,
      verification_type,
      status,
      is_demo_verification,
      verified_at
    )
    select new.id, 'email', 'verified', false, new.email_confirmed_at
    where not exists (
      select 1 from public.verification_records
      where user_id = new.id and verification_type = 'email' and status = 'verified'
    );
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function sharespace_private.handle_new_auth_user();

create or replace function sharespace_private.sync_auth_email_verified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(coalesce(new.email, ''));
begin
  if (new.email_confirmed_at is not null and old.email_confirmed_at is null)
     or (v_email <> '' and v_email is distinct from lower(coalesce(old.email, '')))
  then
    perform set_config('sharespace.internal_auth_sync', 'on', true);

    update public.profiles
    set email = case when v_email <> '' then v_email else email end,
        email_verified = case
          when new.email_confirmed_at is not null then true
          else email_verified
        end,
        updated_at = now()
    where id = new.id;

    perform set_config('sharespace.internal_auth_sync', 'off', true);

    if new.email_confirmed_at is not null then
      insert into public.verification_records (
        user_id,
        verification_type,
        status,
        is_demo_verification,
        verified_at
      )
      select new.id, 'email', 'verified', false, new.email_confirmed_at
      where not exists (
        select 1 from public.verification_records
        where user_id = new.id and verification_type = 'email' and status = 'verified'
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_email_confirmed on auth.users;
create trigger on_auth_user_email_confirmed
  after update of email_confirmed_at, email on auth.users
  for each row execute function sharespace_private.sync_auth_email_verified();


-- SHARESPACE Migration 005: Publishable-Key Safe RPCs & Cross-User Notification/Messaging Triggers
-- Run after 004_auth_profile_trigger.sql in your Supabase SQL Editor.
-- Purely additive: zero DROP TABLE, TRUNCATE, DELETE, or destructive changes.

-- =============================================================================
-- 1. SAFE PUBLIC RPCs (Avoid exposing private booking/report rows to public queries)
-- =============================================================================

-- Increment listing view counter safely under strict RLS
create or replace function public.increment_resource_views(p_resource_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.resources
  set view_count = view_count + 1
  where id = p_resource_id
    and status = 'active';
end;
$$;

revoke all on function public.increment_resource_views(uuid) from public, anon, authenticated;

-- Return non-PII booked date ranges for an active listing's availability calendar
create or replace function sharespace_private.get_resource_booked_ranges(p_resource_id uuid)
returns table (
  start_date date,
  end_date date,
  status text
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.start_date, b.end_date, b.status
  from public.bookings b
  join public.resources r on r.id = b.resource_id
  where b.resource_id = p_resource_id
    and r.status = 'active'
    and b.status in ('Accepted', 'Handover Pending', 'Active', 'Return Pending')
  order by b.start_date asc;
$$;

revoke all on function sharespace_private.get_resource_booked_ranges(uuid) from public, anon, authenticated;
grant execute on function sharespace_private.get_resource_booked_ranges(uuid) to anon, authenticated;

-- Return aggregated, non-PII trust & reliability counts for any public member profile
create or replace function sharespace_private.get_member_trust_stats(p_user_id uuid)
returns table (
  completed_bookings integer,
  total_bookings_count integer,
  cancellations_count integer,
  on_time_confirmations_count integer,
  verified_reviews_count integer,
  average_rating numeric,
  resolved_reports_against integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with user_bookings as (
    select
      b.status,
      b.handover_borrower_confirmed,
      b.handover_owner_confirmed,
      b.return_borrower_confirmed,
      b.return_owner_confirmed
    from public.bookings b
    where b.borrower_id = p_user_id or b.owner_id = p_user_id
  ),
  user_reviews as (
    select r.rating
    from public.reviews r
    where r.reviewee_id = p_user_id
  ),
  upheld_reports as (
    select count(*)::integer as cnt
    from public.reports rep
    where rep.target_type = 'user'
      and rep.target_id = p_user_id::text
      and rep.status = 'resolved'
  )
  select
    coalesce((select count(*)::integer from user_bookings where status = 'Completed'), 0) as completed_bookings,
    coalesce((select count(*)::integer from user_bookings), 0) as total_bookings_count,
    coalesce((select count(*)::integer from user_bookings where status = 'Cancelled'), 0) as cancellations_count,
    coalesce((
      select count(*)::integer
      from user_bookings
      where status = 'Completed'
        and handover_borrower_confirmed = true
        and handover_owner_confirmed = true
        and return_borrower_confirmed = true
        and return_owner_confirmed = true
    ), 0) as on_time_confirmations_count,
    coalesce((select count(*)::integer from user_reviews), 0) as verified_reviews_count,
    (select round(avg(rating)::numeric, 2) from user_reviews) as average_rating,
    coalesce((select cnt from upheld_reports), 0) as resolved_reports_against;
$$;

revoke all on function sharespace_private.get_member_trust_stats(uuid) from public, anon, authenticated;
grant execute on function sharespace_private.get_member_trust_stats(uuid) to anon, authenticated;

-- =============================================================================
-- 2. CROSS-USER NOTIFICATION, CHAT & REPORT TRIGGERS (Works with Publishable Key)
-- =============================================================================

-- Auto-create conversation thread and notify listing owner when a booking is requested
create or replace function sharespace_private.handle_booking_created_side_effects()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_borrower_name text;
begin
  select r.title into v_title from public.resources r where r.id = new.resource_id;
  select p.display_name into v_borrower_name from public.profiles p where p.id = new.borrower_id;

  if not exists (
    select 1 from public.conversations c
    where (
      (c.participant_a = new.borrower_id and c.participant_b = new.owner_id)
      or (c.participant_a = new.owner_id and c.participant_b = new.borrower_id)
    )
    and c.resource_id is not distinct from new.resource_id
  ) then
    insert into public.conversations (booking_id, resource_id, participant_a, participant_b)
    values (new.id, new.resource_id, new.borrower_id, new.owner_id);
  end if;

  insert into public.notifications (user_id, type, title, body, link_view, link_id)
  values (
    new.owner_id,
    'booking_request',
    'New Booking Request',
    coalesce(v_borrower_name, 'A community member') || ' requested "' || coalesce(v_title, 'your resource') || '" (' || new.start_date::text || ' to ' || new.end_date::text || ').',
    'booking-detail',
    new.id::text
  );

  return new;
end;
$$;

drop trigger if exists trg_booking_created_side_effects on public.bookings;
create trigger trg_booking_created_side_effects
  after insert on public.bookings
  for each row execute function sharespace_private.handle_booking_created_side_effects();

-- Notify counterparty cleanly on booking status transitions
create or replace function sharespace_private.handle_booking_status_side_effects()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_actor uuid := auth.uid();
  v_counterparty uuid;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  select r.title into v_title from public.resources r where r.id = new.resource_id;
  v_counterparty := case when v_actor = new.owner_id then new.borrower_id else new.owner_id end;

  if old.status = 'Pending' and new.status in ('Accepted', 'Handover Pending') then
    insert into public.notifications (user_id, type, title, body, link_view, link_id)
    values (
      new.borrower_id,
      'booking_accepted',
      'Booking Accepted',
      'Your request for "' || coalesce(v_title, 'a shared resource') || '" was accepted. Coordinate handover and confirm condition together.',
      'booking-detail',
      new.id::text
    );
  elsif old.status = 'Pending' and new.status = 'Declined' then
    insert into public.notifications (user_id, type, title, body, link_view, link_id)
    values (
      new.borrower_id,
      'booking_declined',
      'Booking Declined',
      'Your request for "' || coalesce(v_title, 'a shared resource') || '" was declined.',
      'booking-detail',
      new.id::text
    );
  elsif new.status = 'Cancelled' then
    if v_actor is distinct from new.owner_id and v_actor is distinct from new.borrower_id then
      insert into public.notifications (user_id, type, title, body, link_view, link_id)
      values
        (new.borrower_id, 'booking_update', 'Booking Cancelled', 'A booking for "' || coalesce(v_title, 'a shared resource') || '" was cancelled.', 'booking-detail', new.id::text),
        (new.owner_id, 'booking_update', 'Booking Cancelled', 'A booking for "' || coalesce(v_title, 'a shared resource') || '" was cancelled.', 'booking-detail', new.id::text);
    else
      insert into public.notifications (user_id, type, title, body, link_view, link_id)
      values (
        v_counterparty,
        'booking_update',
        'Booking Cancelled',
        'A booking for "' || coalesce(v_title, 'a shared resource') || '" was cancelled.',
        'booking-detail',
        new.id::text
      );
    end if;
  elsif new.status = 'Active' then
    insert into public.notifications (user_id, type, title, body, link_view, link_id)
    values
      (new.borrower_id, 'booking_update', 'Handover Confirmed', '"' || coalesce(v_title, 'Shared resource') || '" is now Active after two-party handover confirmation.', 'booking-detail', new.id::text),
      (new.owner_id, 'booking_update', 'Handover Confirmed', '"' || coalesce(v_title, 'Shared resource') || '" is now Active after two-party handover confirmation.', 'booking-detail', new.id::text);
  elsif new.status = 'Completed' then
    insert into public.notifications (user_id, type, title, body, link_view, link_id)
    values
      (new.borrower_id, 'review_reminder', 'Booking Completed — Leave a Verified Review', 'Both parties confirmed return of "' || coalesce(v_title, 'the resource') || '". Share your verified transaction review.', 'booking-detail', new.id::text),
      (new.owner_id, 'booking_update', 'Booking Completed', 'Return confirmed by both parties for "' || coalesce(v_title, 'your resource') || '".', 'booking-detail', new.id::text);
  elsif new.status = 'Disputed' then
    if v_actor is distinct from new.owner_id and v_actor is distinct from new.borrower_id then
      insert into public.notifications (user_id, type, title, body, link_view, link_id)
      values
        (new.borrower_id, 'moderation', 'Booking Dispute Opened', 'A dispute was opened on "' || coalesce(v_title, 'a booking') || '" and queued for moderation review.', 'booking-detail', new.id::text),
        (new.owner_id, 'moderation', 'Booking Dispute Opened', 'A dispute was opened on "' || coalesce(v_title, 'a booking') || '" and queued for moderation review.', 'booking-detail', new.id::text);
    else
      insert into public.notifications (user_id, type, title, body, link_view, link_id)
      values (
        v_counterparty,
        'moderation',
        'Booking Dispute Opened',
        'A dispute was opened on "' || coalesce(v_title, 'a booking') || '" and queued for moderation review.',
        'booking-detail',
        new.id::text
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_booking_status_side_effects on public.bookings;
create trigger trg_booking_status_side_effects
  after update of status on public.bookings
  for each row execute function sharespace_private.handle_booking_status_side_effects();

-- Notify the message recipient when a new message is inserted
create or replace function sharespace_private.handle_new_message_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
  v_sender_name text;
begin
  select
    case when c.participant_a = new.sender_id then c.participant_b else c.participant_a end
  into v_recipient
  from public.conversations c
  where c.id = new.conversation_id;

  if v_recipient is null or v_recipient = new.sender_id then
    return new;
  end if;

  select p.display_name into v_sender_name from public.profiles p where p.id = new.sender_id;

  insert into public.notifications (user_id, type, title, body, link_view, link_id)
  values (
    v_recipient,
    'new_message',
    'New message from ' || coalesce(v_sender_name, 'a member'),
    left(new.body, 140),
    'messages',
    new.conversation_id::text
  );

  return new;
end;
$$;

drop trigger if exists trg_new_message_notification on public.messages;
create trigger trg_new_message_notification
  after insert on public.messages
  for each row execute function sharespace_private.handle_new_message_notification();

-- Automatically mark a review as flagged when a member files a review_abuse/review report
create or replace function sharespace_private.handle_report_created_side_effects()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.target_type = 'review' then
    update public.reviews
    set is_reported = true
    where id::text = new.target_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_report_created_side_effects on public.reports;
create trigger trg_report_created_side_effects
  after insert on public.reports
  for each row execute function sharespace_private.handle_report_created_side_effects();



-- The public PostgREST wrappers are SECURITY INVOKER; the data-limited helpers live
-- in a non-exposed schema and are granted only to the roles that need these APIs.
create or replace function public.get_resource_booked_ranges(p_resource_id uuid)
returns table (start_date date, end_date date, status text)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from sharespace_private.get_resource_booked_ranges(p_resource_id);
$$;
revoke all on function public.get_resource_booked_ranges(uuid) from public;
grant execute on function public.get_resource_booked_ranges(uuid) to anon, authenticated;

create or replace function public.get_member_trust_stats(p_user_id uuid)
returns table (
  completed_bookings integer,
  total_bookings_count integer,
  cancellations_count integer,
  on_time_confirmations_count integer,
  verified_reviews_count integer,
  average_rating numeric,
  resolved_reports_against integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from sharespace_private.get_member_trust_stats(p_user_id);
$$;
revoke all on function public.get_member_trust_stats(uuid) from public;
grant execute on function public.get_member_trust_stats(uuid) to anon, authenticated;



-- Allow the report-created trigger to set the moderation flag, but not direct user updates.
create or replace function public.guard_review_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_internal_moderation_sync boolean :=
    pg_catalog.pg_trigger_depth() > 1
    and pg_catalog.current_setting('sharespace.internal_moderation_sync', true) = 'on';
begin
  if not public.is_privileged_context() and not v_internal_moderation_sync then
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
revoke all on function public.guard_review_update() from public, anon, authenticated;

-- Public and authenticated access to private helpers is intentionally limited to
-- the two read-only aggregate APIs. Trigger functions are never direct RPCs.
revoke all on function sharespace_private.handle_new_auth_user() from public, anon, authenticated;
revoke all on function sharespace_private.sync_auth_email_verified() from public, anon, authenticated;
revoke all on function sharespace_private.handle_booking_created_side_effects() from public, anon, authenticated;
revoke all on function sharespace_private.handle_booking_status_side_effects() from public, anon, authenticated;
revoke all on function sharespace_private.handle_new_message_notification() from public, anon, authenticated;
revoke all on function sharespace_private.handle_report_created_side_effects() from public, anon, authenticated;

-- Harden the older trigger helpers too. Their table/function references are schema-qualified.
alter function public.guard_booking_integrity() set search_path = '';
alter function public.guard_message_update() set search_path = '';
alter function public.guard_profile_sensitive_columns() set search_path = '';
alter function public.is_privileged_context() set search_path = '';



-- Restrict write/owner/admin policies to signed-in members. Public read policies remain public.
alter policy "Admins manage categories" on public.categories to authenticated;
alter policy "Users view own admin role" on public.admin_roles to authenticated;
alter policy "Booking events visible to participants" on public.booking_events to authenticated;
alter policy "Participants insert booking events" on public.booking_events to authenticated;
alter policy "Borrowers create bookings" on public.bookings to authenticated;
alter policy "Participants update bookings" on public.bookings to authenticated;
alter policy "Participants view bookings" on public.bookings to authenticated;
alter policy "Participants create conversations" on public.conversations to authenticated;
alter policy "Participants view conversations" on public.conversations to authenticated;
alter policy "Participants manage favorites" on public.favorites to authenticated;
alter policy "Participants view messages" on public.messages to authenticated;
alter policy "Participants send messages" on public.messages to authenticated;
alter policy "Recipients mark messages read" on public.messages to authenticated;
alter policy "Admins read moderation logs" on public.moderation_logs to authenticated;
alter policy "Admins write moderation logs" on public.moderation_logs to authenticated;
alter policy "Users manage own notifications" on public.notifications to authenticated;
alter policy "Admins update platform settings" on public.platform_settings to authenticated;
alter policy "Users insert own profile" on public.profiles to authenticated;
alter policy "Users read own profile or admins read all" on public.profiles to authenticated;
alter policy "Users update own profile" on public.profiles to authenticated;
alter policy "Admins manage reports" on public.reports to authenticated;
alter policy "Authenticated users file reports" on public.reports to authenticated;
alter policy "Reporters and admins view reports" on public.reports to authenticated;
alter policy "Requesters manage own requests" on public.requests to authenticated;
alter policy "Owners manage listing availability" on public.resource_availability to authenticated;
alter policy "Owners manage listing images" on public.resource_images to authenticated;
alter policy "Owners manage own listings" on public.resources to authenticated;
alter policy "Admins remove flagged reviews" on public.reviews to authenticated;
alter policy "Completed borrowers submit review" on public.reviews to authenticated;
alter policy "Owners reply or admins update reviews" on public.reviews to authenticated;
alter policy "Users manage own blocks" on public.user_blocks to authenticated;
alter policy "Admins manage verification records" on public.verification_records to authenticated;
alter policy "Users view own verifications" on public.verification_records to authenticated;

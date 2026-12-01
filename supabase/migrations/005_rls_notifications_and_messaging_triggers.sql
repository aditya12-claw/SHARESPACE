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
set search_path = public
as $$
begin
  update public.resources
  set view_count = view_count + 1
  where id = p_resource_id
    and status = 'active';
end;
$$;

grant execute on function public.increment_resource_views(uuid) to anon, authenticated;

-- Return non-PII booked date ranges for an active listing's availability calendar
create or replace function public.get_resource_booked_ranges(p_resource_id uuid)
returns table (
  start_date date,
  end_date date,
  status text
)
language sql
stable
security definer
set search_path = public
as $$
  select b.start_date, b.end_date, b.status
  from public.bookings b
  join public.resources r on r.id = b.resource_id
  where b.resource_id = p_resource_id
    and r.status = 'active'
    and b.status in ('Accepted', 'Handover Pending', 'Active', 'Return Pending')
  order by b.start_date asc;
$$;

grant execute on function public.get_resource_booked_ranges(uuid) to anon, authenticated;

-- Return aggregated, non-PII trust & reliability counts for any public member profile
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
security definer
set search_path = public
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

grant execute on function public.get_member_trust_stats(uuid) to anon, authenticated;

-- =============================================================================
-- 2. CROSS-USER NOTIFICATION, CHAT & REPORT TRIGGERS (Works with Publishable Key)
-- =============================================================================

-- Auto-create conversation thread and notify listing owner when a booking is requested
create or replace function public.handle_booking_created_side_effects()
returns trigger
language plpgsql
security definer
set search_path = public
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
  for each row execute function public.handle_booking_created_side_effects();

-- Notify counterparty cleanly on booking status transitions
create or replace function public.handle_booking_status_side_effects()
returns trigger
language plpgsql
security definer
set search_path = public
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
  for each row execute function public.handle_booking_status_side_effects();

-- Notify the message recipient when a new message is inserted
create or replace function public.handle_new_message_notification()
returns trigger
language plpgsql
security definer
set search_path = public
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
  for each row execute function public.handle_new_message_notification();

-- Automatically mark a review as flagged when a member files a review_abuse/review report
create or replace function public.handle_report_created_side_effects()
returns trigger
language plpgsql
security definer
set search_path = public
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
  for each row execute function public.handle_report_created_side_effects();

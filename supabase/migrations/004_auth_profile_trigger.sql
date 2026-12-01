-- SHARESPACE Migration 004: Supabase Auth <-> Public Profiles Synchronization Triggers
-- Automatically provisions public.profiles when a user signs up via Supabase Auth,
-- and syncs real email confirmation into profiles.email_verified + verification_records.

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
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
  for each row execute function public.handle_new_auth_user();

create or replace function public.sync_auth_email_verified()
returns trigger
language plpgsql
security definer
set search_path = public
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
  for each row execute function public.sync_auth_email_verified();

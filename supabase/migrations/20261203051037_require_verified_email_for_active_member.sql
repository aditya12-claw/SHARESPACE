create or replace function sharespace_private.is_active_member(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select p_user_id = auth.uid()
    and exists (
      select 1
      from public.profiles p
      where p.id = p_user_id
        and p.email_verified is true
        and p.is_suspended = false
        and p.restriction_level not in ('restricted', 'suspended')
    );
$function$;

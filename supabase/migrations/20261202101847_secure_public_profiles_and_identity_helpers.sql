BEGIN;

GRANT SELECT (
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
) ON TABLE public.profiles TO anon, authenticated;

DROP POLICY IF EXISTS "Public profiles are readable" ON public.profiles;
CREATE POLICY "Public profiles are readable"
  ON public.profiles
  FOR SELECT
  TO anon, authenticated
  USING (is_suspended = false);

ALTER VIEW public.public_profiles
  SET (security_invoker = true);

CREATE OR REPLACE FUNCTION public.is_active_member(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT p_user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = p_user_id
        AND p.is_suspended = false
        AND p.restriction_level NOT IN ('restricted', 'suspended')
    );
$function$;

CREATE OR REPLACE FUNCTION public.users_blocked(p_user_a uuid, p_user_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL
      OR (auth.uid() <> p_user_a AND auth.uid() <> p_user_b)
    THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.user_blocks ub
      WHERE (ub.blocker_id = p_user_a AND ub.blocked_id = p_user_b)
         OR (ub.blocker_id = p_user_b AND ub.blocked_id = p_user_a)
    )
  END;
$function$;

COMMIT;

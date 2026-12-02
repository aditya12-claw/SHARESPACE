CREATE OR REPLACE VIEW public.public_profiles
WITH (security_invoker = true)
AS
SELECT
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
FROM public.profiles;

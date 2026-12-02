
-- API table privileges are separate from RLS policies.
-- Public roles receive only the SELECT surface that is intentionally public.
GRANT SELECT ON TABLE
  public.categories,
  public.platform_settings,
  public.requests,
  public.resource_availability,
  public.resource_images,
  public.resources,
  public.reviews
TO anon;

-- The security-invoker public profile view must not require broad access to
-- private profile columns such as email, phone_last4, or account controls.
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
) ON TABLE public.profiles TO anon;

-- Signed-in members may perform operations which are then filtered by RLS.
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT ON TABLE public.admin_roles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.resources TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.resource_images TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.resource_availability TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.requests TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.bookings TO authenticated;
GRANT SELECT, INSERT ON TABLE public.booking_events TO authenticated;
GRANT SELECT, INSERT ON TABLE public.conversations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.favorites TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.reviews TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.reports TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_blocks TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.verification_records TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.platform_settings TO authenticated;
GRANT SELECT, INSERT ON TABLE public.moderation_logs TO authenticated;

GRANT USAGE, SELECT ON SEQUENCE public.categories_id_seq TO authenticated;

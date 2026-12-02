
CREATE TABLE IF NOT EXISTS public.early_access_signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  city_area text NOT NULL,
  interest text NOT NULL CHECK (interest IN ('borrow', 'lend', 'both', 'institution')),
  consented_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT early_access_email_normalized CHECK (email = lower(btrim(email))),
  CONSTRAINT early_access_email_length CHECK (char_length(email) BETWEEN 6 AND 254),
  CONSTRAINT early_access_email_shape CHECK (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  CONSTRAINT early_access_city_area_length CHECK (char_length(btrim(city_area)) BETWEEN 2 AND 80),
  CONSTRAINT early_access_email_unique UNIQUE (email)
);

ALTER TABLE public.early_access_signups ENABLE ROW LEVEL SECURITY;

GRANT INSERT ON TABLE public.early_access_signups TO anon, authenticated;
GRANT SELECT ON TABLE public.early_access_signups TO authenticated;

DROP POLICY IF EXISTS "Anyone can join the early access list" ON public.early_access_signups;
CREATE POLICY "Anyone can join the early access list"
  ON public.early_access_signups
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    email = lower(btrim(email))
    AND char_length(email) BETWEEN 6 AND 254
    AND char_length(btrim(city_area)) BETWEEN 2 AND 80
    AND interest IN ('borrow', 'lend', 'both', 'institution')
  );

DROP POLICY IF EXISTS "Admins can read the early access list" ON public.early_access_signups;
CREATE POLICY "Admins can read the early access list"
  ON public.early_access_signups
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

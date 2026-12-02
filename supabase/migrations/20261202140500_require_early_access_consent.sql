ALTER TABLE public.early_access_signups
  ADD COLUMN IF NOT EXISTS consent_given boolean NOT NULL DEFAULT false;

DROP POLICY IF EXISTS "Anyone can join the early access list" ON public.early_access_signups;
CREATE POLICY "Anyone can join the early access list"
  ON public.early_access_signups
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    consent_given IS TRUE
    AND email = lower(btrim(email))
    AND char_length(email) BETWEEN 6 AND 254
    AND char_length(btrim(city_area)) BETWEEN 2 AND 80
    AND interest IN ('borrow', 'lend', 'both', 'institution')
  );

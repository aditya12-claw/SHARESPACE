
-- Public listing reads must not invoke privileged admin helpers for anon callers.
-- Admins retain their own authenticated SELECT policy for non-public rows.
DROP POLICY IF EXISTS "Active listings readable" ON public.resources;
CREATE POLICY "Active listings readable"
  ON public.resources
  FOR SELECT
  TO anon, authenticated
  USING (status = 'active' OR owner_id = auth.uid());

DROP POLICY IF EXISTS "Admins read all resources" ON public.resources;
CREATE POLICY "Admins read all resources"
  ON public.resources
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Listing images follow listing visibility" ON public.resource_images;
CREATE POLICY "Listing images follow listing visibility"
  ON public.resource_images
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.resources r
      WHERE r.id = resource_id
        AND (r.status = 'active' OR r.owner_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Admins read all listing images" ON public.resource_images;
CREATE POLICY "Admins read all listing images"
  ON public.resource_images
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Availability readable for visible listings" ON public.resource_availability;
CREATE POLICY "Availability readable for visible listings"
  ON public.resource_availability
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.resources r
      WHERE r.id = resource_id
        AND (r.status = 'active' OR r.owner_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Admins read all listing availability" ON public.resource_availability;
CREATE POLICY "Admins read all listing availability"
  ON public.resource_availability
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

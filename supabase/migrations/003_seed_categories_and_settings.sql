-- SHARESPACE Migration 003: Required Default Categories & Platform Settings Seed
-- Idempotent seed script. Does NOT create demo user records in auth.users.
-- Demo Mode users/listings remain isolated in local SQLite (is_demo = true) until real Supabase Auth signups occur.

insert into public.categories (slug, name, description, sort_order)
values
  ('books', 'Books', 'Books shared within your local community', 1),
  ('study-materials', 'Study Materials', 'Study Materials shared within your local community', 2),
  ('calculators', 'Calculators', 'Calculators shared within your local community', 3),
  ('electronics', 'Electronics', 'Electronics shared within your local community', 4),
  ('cameras', 'Cameras', 'Cameras shared within your local community', 5),
  ('photography-equipment', 'Photography Equipment', 'Photography Equipment shared within your local community', 6),
  ('sports-equipment', 'Sports Equipment', 'Sports Equipment shared within your local community', 7),
  ('musical-instruments', 'Musical Instruments', 'Musical Instruments shared within your local community', 8),
  ('tools', 'Tools', 'Tools shared within your local community', 9),
  ('event-decorations', 'Event Decorations', 'Event Decorations shared within your local community', 10),
  ('furniture', 'Furniture', 'Furniture shared within your local community', 11),
  ('creative-equipment', 'Creative Equipment', 'Creative Equipment shared within your local community', 12),
  ('workspace', 'Workspace', 'Workspace shared within your local community', 13),
  ('other', 'Other', 'Other shared within your local community', 14)
on conflict (slug) do nothing;

insert into public.platform_settings (
  id,
  commission_percent,
  featured_listing_fee,
  business_plan_monthly,
  institutional_annual,
  payments_enabled,
  maintenance_notice
)
values (1, 5, 4, 29, 490, false, '')
on conflict (id) do nothing;

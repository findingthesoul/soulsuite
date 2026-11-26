-- Supabase exposes the public schema through its auto-generated Data API
-- (PostgREST). This app never uses that API for data — all reads/writes go
-- through Prisma with the postgres role — but without RLS every table,
-- including Host.googleRefreshToken, was readable and writable by anyone
-- holding the (public) anon key. Flagged by Supabase security advisor
-- 2026-08-31 (rls_disabled_in_public, sensitive_columns_exposed).
--
-- Fix: enable RLS on every table with no policies (deny-all for the API
-- roles; the postgres table owner that Prisma uses bypasses RLS), and revoke
-- the anon/authenticated grants outright — including default privileges, so
-- tables Prisma creates in future migrations are never exposed either.

DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

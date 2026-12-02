-- The app reaches Postgres directly over JDBC as the table owner and never uses Supabase's
-- Data API (PostgREST). Supabase's default privileges still grant anon and authenticated full
-- access to every new table in public; with RLS off, any such table would be readable and
-- writable by anyone holding the project's anon key. Revoke those defaults so new tables start
-- private, and revoke anything already granted.
--
-- Guarded on the Supabase roles existing, so plain Postgres (tests, local, pgen) skips it.
do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon')
        and exists (select 1 from pg_roles where rolname = 'authenticated') then
        alter default privileges in schema public revoke all on tables    from anon, authenticated;
        alter default privileges in schema public revoke all on sequences from anon, authenticated;
        alter default privileges in schema public revoke all on functions from anon, authenticated;
        revoke all on all tables    in schema public from anon, authenticated;
        revoke all on all sequences in schema public from anon, authenticated;
        revoke all on all functions in schema public from anon, authenticated;
    end if;
end
$$;

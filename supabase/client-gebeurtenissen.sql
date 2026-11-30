-- supabase/client-gebeurtenissen.sql  (30 nov 2026, live gezet)
-- Markeringen in de gewichtsgrafiek: ziek, vakantie, blessure, enz. De coach
-- zet ze; de klant mag ze lezen. Alleen toevoegen.
create table if not exists public.client_gebeurtenissen (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  van date not null,
  tot date,
  soort text not null default 'anders',
  notitie text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists client_gebeurtenissen_klant on public.client_gebeurtenissen (client_id, van);
alter table public.client_gebeurtenissen enable row level security;
revoke all on public.client_gebeurtenissen from anon;
revoke all on public.client_gebeurtenissen from authenticated;
grant select, insert, update, delete on public.client_gebeurtenissen to authenticated;
drop policy if exists cg_coach on public.client_gebeurtenissen;
create policy cg_coach on public.client_gebeurtenissen for all to authenticated
  using ((select rls_is_coach())) with check ((select rls_is_coach()));
drop policy if exists cg_klant_lezen on public.client_gebeurtenissen;
create policy cg_klant_lezen on public.client_gebeurtenissen for select to authenticated
  using (client_id in (select rls_mijn_client_ids()));

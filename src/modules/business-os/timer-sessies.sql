-- Timersessies in de tijdaudit (4 dec 2026, Kersten). Live gezet via execute_sql.
-- Elke afgeronde timer (stop, afvinken, sluiten of vervangen) wordt één rij:
-- welke taak, van wanneer tot wanneer, gepland vs. gewerkt, afgevinkt of niet.
-- GinoTijd toont ze naast de gemeten tijd (weekagenda + dag), zodat je ziet wat
-- je van plan was en waar je tijd echt heen ging.
-- Nieuwe tabel, niets weggehaald: oude app-versies merken er niets van.

create table if not exists public.business_os_timer_sessies (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null default auth.uid(),
  taak_titel text not null,
  taak_soort text,          -- kaart | taak | eigen
  taak_id text,
  project_id uuid,
  start_at timestamptz not null,
  eind_at timestamptz not null,
  gepland_min integer,
  gewerkt_min integer not null default 0,
  afgevinkt boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists business_os_timer_sessies_coach_start
  on public.business_os_timer_sessies (coach_id, start_at);

alter table public.business_os_timer_sessies enable row level security;

drop policy if exists timer_sessies_eigen_lezen on public.business_os_timer_sessies;
create policy timer_sessies_eigen_lezen on public.business_os_timer_sessies
  for select to authenticated using (coach_id = auth.uid());

drop policy if exists timer_sessies_eigen_schrijven on public.business_os_timer_sessies;
create policy timer_sessies_eigen_schrijven on public.business_os_timer_sessies
  for insert to authenticated with check (coach_id = auth.uid());

revoke all on public.business_os_timer_sessies from anon;
revoke update, delete, truncate on public.business_os_timer_sessies from authenticated;
grant select, insert on public.business_os_timer_sessies to authenticated;

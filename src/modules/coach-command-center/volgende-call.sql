-- Volgende call per klant (4 dec 2026, Kersten). Live gezet via execute_sql.
-- Zichtbaar als balkje boven de trajectlijn in Coach Inzicht (VolgendeCallBalk.jsx).
--
-- Twee bronnen:
-- 1. agenda_events (Google Agenda-sync): klantcall/opstartcall die bij deze klant
--    hoort. Koppeling op naam (spaties/hoofdletters genegeerd): contact_naam of
--    titel = volledige naam, of alleen de voornaam als die uniek is onder de
--    actieve klanten van de coach. Of expliciet via client_volgende_call.agenda_event_id.
-- 2. client_volgende_call: afspraken die (nog) niet in de agenda staan. Hier
--    schrijven de AI's in (agenda-check, call-transcript) en de coach zelf:
--      insert into client_volgende_call (client_id, coach_id, gepland_op, precies, bron, notitie)
--      values (<clients.id>, <coach>, '2027-01-08 15:00+01', false, 'call-transcript', 'Over 4 weken evaluatie');
--    precies = false: alleen ongeveer (week/dag), true: vaste tijd.
--    agenda_event_id invullen als de AI de agenda-afspraak al kent (koppelt ook
--    namen als "DJ ROSH" die de naamregel niet vindt).
-- Nieuw, niets weggehaald: oude app-versies merken er niets van.

create table if not exists public.client_volgende_call (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  coach_id uuid default auth.uid(),
  gepland_op timestamptz not null,
  precies boolean not null default false,
  bron text not null default 'coach',          -- coach | agenda-check | call-transcript | ...
  notitie text,
  agenda_event_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists client_volgende_call_client on public.client_volgende_call (client_id, created_at desc);

alter table public.client_volgende_call enable row level security;
drop policy if exists volgende_call_coach_lezen on public.client_volgende_call;
create policy volgende_call_coach_lezen on public.client_volgende_call for select to authenticated
  using (exists (select 1 from public.clients c where c.id = client_id and c.coach_id = auth.uid()));
drop policy if exists volgende_call_coach_schrijven on public.client_volgende_call;
create policy volgende_call_coach_schrijven on public.client_volgende_call for insert to authenticated
  with check (exists (select 1 from public.clients c where c.id = client_id and c.coach_id = auth.uid()));
revoke all on public.client_volgende_call from anon;
revoke update, delete, truncate on public.client_volgende_call from authenticated;
grant select, insert on public.client_volgende_call to authenticated;

create or replace function public.volgende_call_v1(p_client_id uuid)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  with k as (
    select c.id, c.coach_id,
      lower(regexp_replace(trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), '\s+', ' ', 'g')) as vol,
      lower(trim(coalesce(c.first_name, ''))) as voor
    from clients c where c.id = p_client_id and c.coach_id = auth.uid()
  ),
  voornaam_uniek as (
    select (select count(*) from clients c2, k
            where c2.coach_id = k.coach_id and c2.status = 'active'
              and lower(trim(coalesce(c2.first_name, ''))) = k.voor) = 1 as uniek
  ),
  calls as (
    select a.id, a.start_at, a.end_at, a.titel, a.soort
    from agenda_events a, k, voornaam_uniek u
    where a.coach_id = k.coach_id
      and a.soort in ('klantcall', 'opstartcall')
      and a.hele_dag is not true
      and k.vol <> ''
      and (
        lower(regexp_replace(trim(coalesce(a.contact_naam, '')), '\s+', ' ', 'g')) = k.vol
        or lower(regexp_replace(trim(coalesce(a.titel, '')), '\s+', ' ', 'g')) like k.vol || ' %'
        or (u.uniek and k.voor <> '' and (
              lower(trim(coalesce(a.contact_naam, ''))) = k.voor
              or lower(regexp_replace(trim(coalesce(a.titel, '')), '\s+', ' ', 'g')) like k.voor || ' en %'))
        or a.id in (select v.agenda_event_id from client_volgende_call v where v.client_id = p_client_id and v.agenda_event_id is not null)
      )
  ),
  afspraak as (
    select v.gepland_op, v.precies, v.bron, v.notitie, v.created_at
    from client_volgende_call v
    where v.client_id = p_client_id and v.gepland_op > now() - interval '1 day'
    order by v.created_at desc limit 1
  )
  select jsonb_build_object(
    'volgende', (select jsonb_build_object('start_at', start_at, 'titel', titel, 'soort', soort)
                 from calls where start_at > now() order by start_at limit 1),
    'vorige',   (select jsonb_build_object('start_at', start_at, 'titel', titel, 'soort', soort)
                 from calls where start_at <= now() order by start_at desc limit 1),
    'afspraak', (select to_jsonb(afspraak) from afspraak)
  )
  from k
$function$;

grant execute on function public.volgende_call_v1(uuid) to authenticated;
revoke execute on function public.volgende_call_v1(uuid) from public, anon;

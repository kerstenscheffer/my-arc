-- src/modules/lead-management/lead-sop-dag.sql  (4 dec 2026)
-- SOP per dag: wat je hebt afgevinkt (lead_sop_dag, per coach per dag) en de
-- cijfers van die dag achter de stappen (get_sop_dagstats). Alleen erbij gezet.

create table if not exists public.lead_sop_dag (
  coach_id      uuid not null default auth.uid(),
  datum         date not null,
  af            jsonb not null default '[]'::jsonb check (jsonb_typeof(af) = 'array'),
  bijgewerkt_op timestamptz not null default now(),
  primary key (coach_id, datum)
);
alter table public.lead_sop_dag enable row level security;
revoke all on public.lead_sop_dag from anon, authenticated;
grant select, insert, update on public.lead_sop_dag to authenticated;
drop policy if exists lead_sop_dag_lezen on public.lead_sop_dag;
create policy lead_sop_dag_lezen on public.lead_sop_dag for select to authenticated using (coach_id = auth.uid());
drop policy if exists lead_sop_dag_schrijven on public.lead_sop_dag;
create policy lead_sop_dag_schrijven on public.lead_sop_dag for insert to authenticated with check (coach_id = auth.uid());
drop policy if exists lead_sop_dag_wijzigen on public.lead_sop_dag;
create policy lead_sop_dag_wijzigen on public.lead_sop_dag for update to authenticated using (coach_id = auth.uid()) with check (coach_id = auth.uid());

-- Cijfers van één dag (Nederlandse tijd). Security invoker: RLS bepaalt wat je ziet.
--   nieuw       = nieuwe leads op het bord (team, zoals de stats-balk)
--   reacties    = reactie-klikjes (+1) van jou
--   opvolgingen = opvolgberichten van jou (lead_followup_events soort followup)
--   dm_lijst    = DM's uit de lijst van jou (soort outreach)
--   lijst_morgen= staat er een Gino-label voor de dag erna op DM vandaag
create or replace function public.get_sop_dagstats(p_dag date)
returns jsonb language sql stable security invoker set search_path = public as $$
  with g as (
    select (p_dag::timestamp at time zone 'Europe/Amsterdam') as van,
           ((p_dag + 1)::timestamp at time zone 'Europe/Amsterdam') as tot
  )
  select jsonb_build_object(
    'nieuw', (select count(*) from call_leads c, g where c.created_at >= g.van and c.created_at < g.tot and c.deleted_at is null),
    'reacties', (select greatest(0, coalesce(sum(r.delta), 0)) from lead_reaction_events r, g where r.coach_id = auth.uid() and r.created_at >= g.van and r.created_at < g.tot),
    'opvolgingen', (select count(*) from lead_followup_events f, g where f.coach_id = auth.uid() and f.soort = 'followup' and f.created_at >= g.van and f.created_at < g.tot),
    'dm_lijst', (select count(*) from lead_followup_events f, g where f.coach_id = auth.uid() and f.soort = 'outreach' and f.created_at >= g.van and f.created_at < g.tot),
    'lijst_morgen', exists (select 1 from lead_sectie_label l where l.sectie_id = '58971839-30c9-424c-b69e-f7519d53a684' and l.voor_datum = p_dag + 1)
  )
$$;
revoke all on function public.get_sop_dagstats(date) from public, anon;
grant execute on function public.get_sop_dagstats(date) to authenticated;

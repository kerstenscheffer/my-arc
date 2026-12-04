-- dm-lijst-v5.sql  (3 dec 2026)
--
-- REGEL (Kersten, 3 dec 2026): wie een DM kreeg en daarna reageert staat NOOIT in
-- "📨 DM vandaag". Die hoort in "Gesprek insta". In DM vandaag staan alleen mannen
-- die nog geen DM kregen. Er gaat niets naar een lead: alleen lead_section_items
-- en lead_movements.
--
-- WAT ER MISGING (1 t/m 3 dec)
--   di 1 dec  100 DM's uit de kolom, 11 mannen reageerden (+1 op de kaart). Ze
--             bleven in DM vandaag staan: een reactie verplaatste daar niets.
--   wo 2 dec  05:31 routine, stap 1: alle 100 als 'dm_gestuurd' terug naar hun
--             oude kolom, ook de 11 (6 daarvan een stil-kolom).
--             07:45 de 11 met de hand terug in DM vandaag, bovenaan (position
--             -10..0, beweging 'dm_lijst'), boven de 100 nieuwe van 07:36.
--   do 3 dec  05:31 routine: hun DM-tag (1 dec) is ouder dan de plaatsing (2 dec),
--             dus stap 1 zag ze niet; 111 in de kolom >= 50 = overgeslagen. Ze
--             bleven bovenaan staan en de nieuwe lijst leek daardoor oud.
--
-- WAT ER NU VOOR ZORGT DAT HET NIET MEER KAN
--   dm_vandaag_is_reageerder   de regel: DM sinds 17 nov + daarna een reactie
--   dm_vandaag_reageerder_weg  staat zo iemand in DM vandaag -> Gesprek insta,
--                              met een gewone rij in lead_movements
--   trigger op lead_reaction_events   bij elke +1: direct uit de kolom
--   trigger op lead_section_items     wie een reageerder in DM vandaag zet of daar
--                              aanraakt (routine, handwerk met SQL, slepen op het
--                              bord, ManyChat) ziet hem meteen naar Gesprek insta gaan
--   get_dm_list_v5             v4 zonder reageerders (per persoon)
--   dm_list_fill_v5            v4 + stap 0 (vangnet) + stap 2 slaat reageerders over
--   dm_list_fill_v4            geeft door aan v5. De routine roept nog steeds
--                              dm_list_fill_v3(coach, fee25b17, 100, 50) aan:
--                              v3 -> v4 -> v5. Niets weggehaald of hernoemd.
--
-- ZET DUS NOOIT MEER een reageerder met de hand in DM vandaag ("die volgt hij eerst
-- op"): de trigger zet hem toch in Gesprek insta. Opvolgen doet Kersten daar.
--
-- "DM gehad"   = een rij in lead_campaign_tags met tagged_at vanaf p_dm_sinds
--                (17 nov 2026) of call_leads.campaign_message_sent_at vanaf dan.
--                Geteld vanaf de EERSTE DM sinds die datum.
-- "Gereageerd" = daarna netto een +1 in lead_reaction_events (een +1 en -1 achter
--                elkaar is een misklik en telt niet), of first_reply_at /
--                manychat_antwoord_at na die DM.
-- Reageert iemand zonder DM (bv. op een story), dan blijft hij staan: hij moet
-- zijn DM nog krijgen.
--
-- Stand opvragen:
--   select groep, count(*) from get_dm_list_v5('5a0135ac-3188-499d-8682-ed6a179e5541', 100000) group by 1;
-- Proefrun die zichzelf terugdraait (aanroep van de routine):
--   do $$ declare r record; begin
--     select * into r from dm_list_fill_v3('5a0135ac-3188-499d-8682-ed6a179e5541',
--                                          'fee25b17-793a-4b18-8278-64c767304a99', 100, 50);
--     raise exception 'PROEFRUN %', row_to_json(r); end $$;
-- Terugdraaien: deel 5 hieronder zonder het blok (= dm-lijst-v4.sql deel 2) en
--   de twee triggers uitzetten met: alter table ... disable trigger <naam>.

-- ---------------------------------------------------------------------------
-- 1. De regel
-- ---------------------------------------------------------------------------
-- Bewust security invoker: een klant-account ziet door RLS geen leads en krijgt
-- dus altijd false. De triggers en de vuller draaien als eigenaar en zien alles.
create or replace function public.dm_vandaag_is_reageerder(
  p_lead_id  uuid,
  p_dm_sinds timestamptz default '2026-11-17 00:00:00+01'
)
returns boolean
language sql
stable
set search_path to 'public'
as $function$
  with dm as (
    select least(
             (select min(t.tagged_at) from lead_campaign_tags t
               where t.lead_id = p_lead_id and t.tagged_at >= p_dm_sinds),
             (select l.campaign_message_sent_at from call_leads l
               where l.id = p_lead_id and l.campaign_message_sent_at >= p_dm_sinds)
           ) as dm_at
  )
  select coalesce((
    select coalesce((select sum(e.delta) from lead_reaction_events e
                      where e.lead_id = p_lead_id and e.created_at > d.dm_at), 0) > 0
           or coalesce((select l.first_reply_at > d.dm_at or l.manychat_antwoord_at > d.dm_at
                          from call_leads l where l.id = p_lead_id), false)
      from dm d
     where d.dm_at is not null
  ), false);
$function$;

-- ---------------------------------------------------------------------------
-- 2. De verplaatsing: reageerder in DM vandaag -> Gesprek insta
-- ---------------------------------------------------------------------------
-- Geeft true als de lead verplaatst is. Doet niets als hij niet in DM vandaag
-- staat of geen reageerder is. De rij in lead_movements is dezelfde als die van
-- het bord bij slepen (logMovement): geen sale- of call-velden.
--   p_outcome  'dm_reactie' = automatisch (zo vind je ze terug); null = precies
--              als een verplaatsing met de hand.
-- Staat dezelfde Instagram-naam op een andere kaart al verder (Call voorgesteld,
-- Sales Call, Sale), dan gaat deze kaart terug naar de kolom waar hij vandaan
-- kwam: alleen de dubbele plek in DM vandaag verdwijnt.
create or replace function public.dm_vandaag_reageerder_weg(
  p_lead_id uuid,
  p_outcome text default 'dm_reactie'
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_item lead_section_items;
  v_dm   lead_sections;
  v_doel lead_sections;
  v_lead call_leads;
begin
  select i.* into v_item from lead_section_items i where i.lead_id = p_lead_id limit 1;
  if v_item.id is null then return false; end if;

  select s.* into v_dm from lead_sections s
   where s.id = v_item.section_id and trim(s.title) = '📨 DM vandaag';
  if v_dm.id is null then return false; end if;

  if not dm_vandaag_is_reageerder(p_lead_id) then return false; end if;

  select l.* into v_lead from call_leads l where l.id = p_lead_id;

  if v_item.previous_section_id is not null and exists (
       select 1
         from call_leads c
         join lead_section_items i on i.lead_id = c.id
         join lead_sections s on s.id = i.section_id
        where c.id <> p_lead_id and c.deleted_at is null
          and lower(trim(c.first_name)) = lower(trim(v_lead.first_name))
          and trim(s.title) in ('Call voorgesteld', 'Sales Call', 'Sale 🏆')) then
    select s.* into v_doel from lead_sections s where s.id = v_item.previous_section_id;
  end if;

  if v_doel.id is null then
    select s.* into v_doel from lead_sections s
     where s.coach_id = v_dm.coach_id and trim(s.title) ~* 'gesprek.*insta|insta.*gesprek'
     order by (trim(s.title) = 'Gesprek insta') desc, s.position
     limit 1;
  end if;
  if v_doel.id is null or v_doel.id = v_dm.id then return false; end if;

  insert into lead_movements (lead_id, lead_name, from_section_id, from_section_title,
                              to_section_id, to_section_title, coach_id, moved_at, outcome_type)
  values (p_lead_id,
          coalesce(nullif(trim(coalesce(v_lead.first_name, '') || ' ' || coalesce(v_lead.last_name, '')), ''), 'Unknown'),
          v_dm.id, v_dm.title, v_doel.id, v_doel.title, v_dm.coach_id, now(), p_outcome);

  update lead_section_items
     set section_id = v_doel.id, position = 0, moved_at = now(),
         previous_section_id = null, previous_section_title = null, previous_section_color = null
   where id = v_item.id;

  return true;
end $function$;

-- ---------------------------------------------------------------------------
-- 3. Triggers: direct bij een reactie, en bij elke plaatsing in de kolom
-- ---------------------------------------------------------------------------
-- Een fout hier mag het loggen van een reactie of een verplaatsing op het bord
-- nooit breken: daarom het lege exception-blok.
create or replace function public.trg_dm_vandaag_na_reactie()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.lead_id is not null and new.delta > 0 then
    begin
      perform dm_vandaag_reageerder_weg(new.lead_id);
    exception when others then
      null;
    end;
  end if;
  return null;
end $function$;

create or replace trigger dm_vandaag_na_reactie
  after insert on public.lead_reaction_events
  for each row execute function public.trg_dm_vandaag_na_reactie();

create or replace function public.trg_dm_vandaag_geen_reageerder()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.lead_id is null or new.section_id is null then return null; end if;
  if not exists (select 1 from lead_sections s
                  where s.id = new.section_id and trim(s.title) = '📨 DM vandaag') then
    return null;
  end if;
  begin
    perform dm_vandaag_reageerder_weg(new.lead_id);
  exception when others then
    null;
  end;
  return null;
end $function$;

create or replace trigger dm_vandaag_geen_reageerder
  after insert or update on public.lead_section_items
  for each row execute function public.trg_dm_vandaag_geen_reageerder();

-- ---------------------------------------------------------------------------
-- 4. De selectie: get_dm_list_v4 zonder reageerders
-- ---------------------------------------------------------------------------
-- Enige verschil met v4: x_reageerder. Iemand met een DM sinds 17 nov en daarna
-- een reactie komt in geen van beide groepen (v4 liet zo iemand in groep 2 toe
-- als de reactie geen beweging naar Gesprek insta had gegeven; 3 dec: 2 van de 87).
create or replace function public.get_dm_list_v5(
  p_coach_id    uuid,
  p_limit       integer     default 100,
  p_dm_sinds    timestamptz default '2026-11-17 00:00:00+01',
  p_ronde_start timestamptz default '2026-12-01 00:00:00+01',
  p_wacht_dagen integer     default 10
)
returns table(pos integer, lead_id uuid, handle text, groep integer, sectie text,
              laatste_reactie timestamptz, dm_at timestamptz)
language sql
stable
set search_path to 'public'
set work_mem to '16MB'
as $function$
with team as (select unnest(team_coach_ids(p_coach_id)) as coach_id),
client_names as materialized (
  select lower(trim(c.first_name || ' ' || coalesce(c.last_name,''))) as fullname,
         lower(split_part(coalesce(c.email,''), '@', 1)) as mailhandle, lower(c.email) as email
  from clients c where c.coach_id in (select t.coach_id from team t)
),
kern as materialized (  -- mannen die ooit reageerden (rij-niveau)
  select cl.id, lower(trim(cl.first_name)) as k
  from call_leads cl
  where cl.deleted_at is null and cl.coach_id in (select t.coach_id from team t)
    and cl.gender = 'male' and cl.first_reply_at is not null
),
rij as materialized (   -- alle leadrijen van dezelfde Instagram-naam (ook dubbelen, ook verwijderd)
  select cl.id, lower(trim(cl.first_name)) as k, cl.first_name, cl.email, cl.gender, cl.deleted_at,
         cl.first_reply_at, cl.is_snoozed,
         (cl.id in (select kk.id from kern kk)) as is_kern,
         i.id as item_id, trim(s.title) as sectie,
         greatest(cl.first_reply_at, (select max(e.created_at) from lead_reaction_events e where e.lead_id = cl.id and e.delta > 0)) as laatste_reactie,
         greatest((select max(t.tagged_at) from lead_campaign_tags t where t.lead_id = cl.id and t.tagged_at >= p_dm_sinds),
                  case when cl.campaign_message_sent_at >= p_dm_sinds then cl.campaign_message_sent_at end) as dm_at
  from call_leads cl
  left join lead_section_items i on i.lead_id = cl.id
  left join lead_sections s on s.id = i.section_id
  where lower(trim(cl.first_name)) in (select kk.k from kern kk)
),
vlag as materialized (
  select r.*,
    (exists (select 1 from lead_movements m where m.lead_id = r.id and m.order_value > 0 and m.reverted_at is null)) as x_sale,
    (exists (select 1 from lead_movements m where m.lead_id = r.id and m.reverted_at is null
              and (trim(m.to_section_title) = 'Sales Call' or m.call_happened or m.call_date is not null))) as x_salescall,
    (exists (select 1 from client_names cn where cn.fullname = r.k
               or (cn.mailhandle <> '' and cn.mailhandle = r.k)
               or (r.email is not null and cn.email = lower(r.email)))
     or exists (select 1 from lead_movements m where m.lead_id = r.id and m.client_id is not null)) as x_klant,
    (r.deleted_at is null and r.sectie in ('Niet geschikt','Sale verloren')) as x_ng_sv,
    (r.deleted_at is null and r.sectie in ('Sale 🏆','Sales Call','No Show')) as x_sale_sectie,
    (r.deleted_at is null and r.sectie = 'Call voorgesteld') as x_callvoorstel,
    (exists (select 1 from dm_lijst_overslaan o where o.lead_id = r.id and o.tot >= (now() at time zone 'Europe/Amsterdam')::date)) as x_overslaan,
    (r.deleted_at is null and (r.sectie in ('Gesprek insta','Gesprek Whatsapp','💤 Snooze') or coalesce(r.is_snoozed, false))) as x_gesprek,
    (r.deleted_at is null and r.gender = 'female') as x_vrouw,
    (r.deleted_at is null and r.sectie = '📨 DM vandaag') as x_staat_er_al,
    (exists (select 1 from lead_movements m where m.lead_id = r.id and m.moved_at > r.dm_at
              and trim(m.to_section_title) in ('Gesprek insta','Call voorgesteld','Sales Call','Gesprek Whatsapp'))) as x_beweging_na_dm,
    (r.dm_at is not null and dm_vandaag_is_reageerder(r.id, p_dm_sinds)) as x_reageerder
  from rij r
),
persoon as materialized (
  select v.k,
    (bool_or(v.x_sale) or bool_or(v.x_salescall) or bool_or(v.x_klant) or bool_or(v.x_ng_sv) or bool_or(v.x_sale_sectie)
       or bool_or(v.x_callvoorstel) or bool_or(v.x_overslaan) or bool_or(v.x_gesprek) or bool_or(v.x_vrouw)
       or bool_or(v.x_reageerder)
       or not (v.k ~ '^[a-z0-9._]+$')) as uitgesloten,
    bool_or(v.x_staat_er_al) as x_staat_er_al,
    max(v.dm_at) as dm_at, bool_or(v.x_beweging_na_dm) as x_beweging_na_dm,
    max(v.laatste_reactie) filter (where v.deleted_at is null) as laatste_reactie
  from vlag v group by v.k
),
kies as materialized (   -- per persoon één rij om te plaatsen: de kernrij met de meest recente reactie
  select distinct on (v.k) v.k, v.id as lead_id, v.first_name, v.sectie
  from vlag v where v.is_kern and v.item_id is not null
  order by v.k, v.laatste_reactie desc, v.first_reply_at desc, v.id
),
goed as materialized (
  select c.lead_id, c.first_name, c.sectie, p.laatste_reactie, p.dm_at,
    case when p.dm_at is null then 1
         when p.dm_at < p_ronde_start and p.dm_at <= now() - make_interval(days => p_wacht_dagen)
              and not p.x_beweging_na_dm then 2
         else 0 end as groep
  from persoon p join kies c on c.k = p.k
  where not p.uitgesloten and not p.x_staat_er_al
)
select (row_number() over (order by g.groep, g.laatste_reactie desc nulls last, g.lead_id))::integer as pos,
       g.lead_id, g.first_name as handle, g.groep, g.sectie, g.laatste_reactie, g.dm_at
from goed g
where g.groep in (1, 2)
order by g.groep, g.laatste_reactie desc nulls last, g.lead_id
limit p_limit;
$function$;

-- ---------------------------------------------------------------------------
-- 5. De kolom vullen: dm_list_fill_v4 + reageerders
-- ---------------------------------------------------------------------------
-- Verschil met v4:
--   Stap 0  (nieuw) vangnet: staat er toch een reageerder in de kolom, dan gaat
--           hij naar Gesprek insta. Telt mee in "gestuurd" (hij kreeg zijn DM).
--   Stap 1  ongewijzigd: DM gehad en niet gereageerd -> terug naar de oude kolom.
--           Wie wel reageerde is al weg (trigger of stap 0), dus niemand gaat na
--           een reactie nog terug naar een stil-kolom.
--   Stap 2  herstelt geen reageerders.
--   Stap 5  leest get_dm_list_v5.
-- De uitkomst heeft dezelfde kolommen: de routine leest ze ongewijzigd.
create or replace function public.dm_list_fill_v5(
  p_coach_id       uuid,
  p_limit          integer default 100,
  p_skip_threshold integer default 50
)
returns table(actie text, gestuurd integer, hersteld integer, teruggezet integer, geplaatst integer, staat_nu integer)
language plpgsql
security definer
set search_path to 'public'
set work_mem to '16MB'
as $function$
declare
  v_sec_id uuid;
  v_weg int := 0;
  v_sent int := 0;
  v_fix int := 0;
  v_back int := 0;
  v_put int := 0;
  v_cnt int := 0;
  r record;
begin
  select id into v_sec_id from lead_sections
   where coach_id = p_coach_id and trim(title) = '📨 DM vandaag' limit 1;
  if v_sec_id is null then raise exception 'sectie DM vandaag ontbreekt'; end if;

  -- STAP 0: reageerders (DM gehad, daarna gereageerd) horen niet in de kolom -> Gesprek insta
  for r in
    select i.lead_id from lead_section_items i
     where i.section_id = v_sec_id and dm_vandaag_is_reageerder(i.lead_id)
  loop
    if dm_vandaag_reageerder_weg(r.lead_id) then v_weg := v_weg + 1; end if;
  end loop;

  -- STAP 1: DM gestuurd sinds de lead in de kolom kwam (welke campagne ook) -> uit de kolom
  with done as (
    select i.id as item_id, i.lead_id, i.previous_section_id, i.previous_section_title,
           l.first_name, l.last_name
    from lead_section_items i
    join call_leads l on l.id = i.lead_id
    where i.section_id = v_sec_id and i.previous_section_id is not null
      and (
        exists (select 1 from lead_campaign_tags t
                where t.lead_id = i.lead_id and t.tagged_at > i.moved_at)
        or l.campaign_message_sent_at > i.moved_at
      )
  ), mv as (
    insert into lead_movements (lead_id, from_section_id, from_section_title, to_section_id, to_section_title, moved_at, coach_id, lead_first_name, lead_last_name, lead_name, outcome_type)
    select lead_id, v_sec_id, '📨 DM vandaag', previous_section_id, previous_section_title, now(), p_coach_id,
           first_name, last_name, trim(coalesce(first_name,'')||' '||coalesce(last_name,'')), 'dm_gestuurd'
    from done returning lead_id
  ), upd as (
    update lead_section_items i
       set section_id = d.previous_section_id, moved_at = now(),
           previous_section_id = null, previous_section_title = null, previous_section_color = null
      from done d where i.id = d.item_id
    returning 1
  )
  select count(*) into v_sent from upd;
  v_sent := v_sent + v_weg;

  -- STAP 2: herstel leads die automatisch naar een stil-kolom zijn geschoven
  --         (alleen als er sinds de plaatsing geen DM uit is gegaan; nooit een reageerder)
  with placed as (
    select lm.lead_id, max(lm.moved_at) as placed_at
    from lead_movements lm
    where lm.coach_id = p_coach_id and lm.outcome_type = 'dm_lijst'
      and lm.moved_at > now() - interval '3 days'
    group by lm.lead_id
  ), lost as (
    select p.lead_id, i.id as item_id, i.section_id as from_id,
           s.title as from_title, s.color as from_color, l.first_name, l.last_name
    from placed p
    join lead_section_items i on i.lead_id = p.lead_id
    join lead_sections s on s.id = i.section_id
    join call_leads l on l.id = p.lead_id and l.deleted_at is null
    where i.section_id <> v_sec_id
      and trim(s.title) in ('1 Dag Stil','2 Dagen Stil','3+ Dagen Stil','📵 Follow up stil')
      and not exists (select 1 from lead_campaign_tags t
                      where t.lead_id = p.lead_id and t.tagged_at > p.placed_at)
      and not coalesce(l.campaign_message_sent_at > p.placed_at, false)
      and not exists (
        select 1 from lead_movements m
        where m.lead_id = p.lead_id and trim(m.from_section_title) = '📨 DM vandaag'
          and m.moved_at >= p.placed_at
      )
      and not dm_vandaag_is_reageerder(p.lead_id)
  ), mv as (
    insert into lead_movements (lead_id, from_section_id, from_section_title, to_section_id, to_section_title, moved_at, coach_id, lead_first_name, lead_last_name, lead_name, outcome_type)
    select lead_id, from_id, from_title, v_sec_id, '📨 DM vandaag', now(), p_coach_id,
           first_name, last_name, trim(coalesce(first_name,'')||' '||coalesce(last_name,'')), 'dm_hersteld'
    from lost returning lead_id
  ), upd as (
    update lead_section_items i
       set section_id = v_sec_id, moved_at = now(),
           previous_section_id = o.from_id, previous_section_title = o.from_title, previous_section_color = o.from_color
      from lost o where i.id = o.item_id
    returning 1
  )
  select count(*) into v_fix from upd;

  -- STAP 3: staat de lijst nog te vol? Dan geen nieuwe lijst.
  select count(*) into v_cnt from lead_section_items where section_id = v_sec_id;
  if v_cnt >= p_skip_threshold then
    return query select 'overgeslagen'::text, v_sent, v_fix, 0, 0, v_cnt;
    return;
  end if;

  -- STAP 4: rest = niet gestuurd -> terug naar de oude kolom
  with old as (
    select i.id as item_id, i.lead_id, i.previous_section_id, i.previous_section_title,
           l.first_name, l.last_name
    from lead_section_items i join call_leads l on l.id = i.lead_id
    where i.section_id = v_sec_id and i.previous_section_id is not null
  ), mv as (
    insert into lead_movements (lead_id, from_section_id, from_section_title, to_section_id, to_section_title, moved_at, coach_id, lead_first_name, lead_last_name, lead_name, outcome_type)
    select lead_id, v_sec_id, '📨 DM vandaag', previous_section_id, previous_section_title, now(), p_coach_id,
           first_name, last_name, trim(coalesce(first_name,'')||' '||coalesce(last_name,'')), 'dm_niet_gestuurd'
    from old returning lead_id
  ), upd as (
    update lead_section_items i
       set section_id = o.previous_section_id, moved_at = now(),
           previous_section_id = null, previous_section_title = null, previous_section_color = null
      from old o where i.id = o.item_id
    returning 1
  )
  select count(*) into v_back from upd;

  -- STAP 5: nieuwe lijst erin: groep 1, daarna groep 2 (get_dm_list_v5, zonder reageerders)
  with pick as (
    select d.lead_id, d.pos
    from get_dm_list_v5(p_coach_id, p_limit) d
  ), cur as (
    select distinct on (p.lead_id)
           p.lead_id, p.pos, i.id as item_id, i.section_id as from_id, s.title as from_title, s.color as from_color,
           l.first_name, l.last_name
    from pick p
    join lead_section_items i on i.lead_id = p.lead_id
    join lead_sections s on s.id = i.section_id
    join call_leads l on l.id = p.lead_id
    where i.section_id <> v_sec_id
    order by p.lead_id, i.moved_at desc nulls last
  ), mv as (
    insert into lead_movements (lead_id, from_section_id, from_section_title, to_section_id, to_section_title, moved_at, coach_id, lead_first_name, lead_last_name, lead_name, outcome_type)
    select lead_id, from_id, from_title, v_sec_id, '📨 DM vandaag', now(), p_coach_id,
           first_name, last_name, trim(coalesce(first_name,'')||' '||coalesce(last_name,'')), 'dm_lijst'
    from cur returning lead_id
  ), upd as (
    update lead_section_items i
       set section_id = v_sec_id, position = c.pos, moved_at = now(),
           previous_section_id = c.from_id, previous_section_title = c.from_title, previous_section_color = c.from_color
      from cur c where i.id = c.item_id
    returning 1
  )
  select count(*) into v_put from upd;

  select count(*) into v_cnt from lead_section_items where section_id = v_sec_id;
  return query select 'gevuld'::text, v_sent, v_fix, v_back, v_put, v_cnt;
end $function$;

-- ---------------------------------------------------------------------------
-- 6. dm_list_fill_v4 geeft door aan v5
-- ---------------------------------------------------------------------------
-- Zelfde werkwijze als op 2 dec bij v3: de live functie lezen en direct na
-- "begin" een blok invoegen. De oude v4-code staat er nog onder maar loopt niet
-- meer. Rechten en instellingen blijven staan.
do $do$
declare v_def text; v_pos int;
  v_ins text := $ins$  -- 3 dec 2026: v4 geeft door aan dm_list_fill_v5 (wie na een DM reageert
  -- gaat naar Gesprek insta en komt niet meer in de kolom, zie dm-lijst-v5.sql).
  -- De code hieronder is de oude v4 en loopt niet meer.
  return query select f.actie, f.gestuurd, f.hersteld, f.teruggezet, f.geplaatst, f.staat_nu
               from dm_list_fill_v5(p_coach_id, p_limit, p_skip_threshold) f;
  return;

$ins$;
begin
  select pg_get_functiondef('public.dm_list_fill_v4(uuid,integer,integer)'::regprocedure) into v_def;
  if position('dm_list_fill_v5' in v_def) > 0 then return; end if;   -- staat er al in
  v_pos := position(E'\nbegin\n' in v_def);
  if v_pos = 0 then raise exception 'begin niet gevonden'; end if;
  execute left(v_def, v_pos + 6) || v_ins || substr(v_def, v_pos + 7);
end $do$;

-- ---------------------------------------------------------------------------
-- 7. Rechten
-- ---------------------------------------------------------------------------
-- De verplaatser en de vuller raken leads van de hele coach: niet vanuit de app.
revoke all on function public.dm_vandaag_reageerder_weg(uuid, text) from public, anon, authenticated;
grant execute on function public.dm_vandaag_reageerder_weg(uuid, text) to service_role;

revoke all on function public.dm_list_fill_v5(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.dm_list_fill_v5(uuid, integer, integer) to service_role;

revoke all on function public.dm_vandaag_is_reageerder(uuid, timestamptz) from public, anon;
grant execute on function public.dm_vandaag_is_reageerder(uuid, timestamptz) to authenticated, service_role;

revoke all on function public.get_dm_list_v5(uuid, integer, timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.get_dm_list_v5(uuid, integer, timestamptz, timestamptz, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Uitkomst en test (3 dec 2026, 14:40)
-- ---------------------------------------------------------------------------
-- Eenmalig, echt: de 11 reageerders van 1 dec uit DM vandaag naar Gesprek insta
--   select dm_vandaag_reageerder_weg(lead_id, null)   -- outcome leeg, zoals het bord
-- bartvanderweken, geralddraaijer, jeroendruppers, martijnm040, mauricem91,
-- nobbyjanssen, raymondvanelburg, remco73zw, robbert5934, stephann_93, yowi.janssen.
-- Kolom 108 -> 97 (de 100 van 2 dec 07:36 min 3 die Kersten die middag zelf
-- verwijderde). Niemand stond op een andere kaart al verder in het bord.
-- Nagelezen: 0 reageerders in de kolom, 0 met een DM sinds 17 nov van vóór de
-- plaatsing, de 97 onaangeroerd (zelfde moved_at, position 1..100).
--
-- Proefruns in dezelfde aanroep, teruggedraaid met een subtransactie
-- (begin ... raise exception using errcode 'P9999' ... exception when sqlstate
-- 'P9999'), DM's nagespeeld met tag_lead_campaign:
--   routine terwijl de 11 er nog stonden -> stap 0: 11 naar Gesprek insta
--                                           ('dm_reactie'), 0 terug naar de oude kolom
--   DM + daarna +1                       -> direct in Gesprek insta, 1 rij
--   die man met SQL terug in de kolom    -> blijft in Gesprek insta
--   +1 en -1 (misklik)                   -> mag in de kolom staan
--   +1 zonder DM                         -> blijft in de kolom
--   iedereen DM, 2 reageren, routine     -> gestuurd 99, geplaatst 100 (87 groep 1,
--                                           13 groep 2), 0 reageerders in de kolom
-- Stand get_dm_list_v5: groep 1 = 91, groep 2 = 85.
-- Niet getest: een +1 vanaf het bord zelf (ingelogd als coach). De triggers
-- draaien als eigenaar (security definer), net als tag_lead_campaign; het bord
-- luistert al live naar lead_section_items en zet de kaart dan zelf om.
-- De uitvoerbestanden van die dag: ~/Gino/dm-vandaag/.

-- ---------------------------------------------------------------------------
-- 9. 4 dec 2026: groep 1 is op, en wat "echt nieuw" is
-- ---------------------------------------------------------------------------
-- Kersten vroeg om "echt 100 nieuwe". De routine had om 05:31 100 uit groep 1
-- geplaatst (0 tags sinds 17 nov), maar 14 hoorden er niet:
--   11  mannen van het call-voorstel van 19-20 nov. Dat is met de hand in Instagram
--       gestuurd en heeft dus geen tag; het enige spoor is dm_lijst_overslaan. Hun
--       "tot" (3 dec) was net verlopen en door hun recente reactie stonden ze op
--       positie 1 t/m 11.
--    3  leads uit mei 2026 met een voornaam als first_name (danny, Dylan, dirkjan).
--       De regex '^[a-z0-9._]+$' laat die door, de DM-knop opent dan een vreemd profiel.
-- Met de hand via execute_sql, zelfde vorm als stap 4 (outcome 'dm_niet_gestuurd',
-- niets als verstuurd gelogd): die 14 terug naar previous_section_id. Daarnaast:
--   update dm_lijst_overslaan set tot = '2026-12-31' ...  (de 25 van het call-voorstel)
--   insert into dm_lijst_overslaan ... tot '2027-12-31'   (danny, Dylan, dirkjan, victor,
--                                                          Marcootje: geen bruikbare naam)
-- Kolom daarna 86; get_dm_list_v5: groep 1 = 0, groep 2 = 85.
--
-- LET OP voor de volgende vulling
--   Een DM met de hand (call-voorstel) telt voor Kersten ook als DM. Zet zo iemand in
--   dm_lijst_overslaan en kijk bij elke vulvraag welke rijen daar net verlopen zijn:
--   die staan de ochtend erna bovenaan.
--   Groep 2 (DM 19-30 nov, niet gereageerd) is in zijn woorden niet nieuw. v5 plaatst
--   ze nog wel zodra groep 1 leeg is (ma 7 dec). Zijn keuze voor de volgende groep
--   stond op 4 dec open; pas de selectie pas aan als hij gekozen heeft.

-- ---------------------------------------------------------------------------
-- 10. 4 dec 2026 (middag): volgende groep gekozen, zie dm-lijst-nooit-gereageerd.sql
-- ---------------------------------------------------------------------------
-- Kersten koos: eerst de 85 van groep 2, daarna mannen die nooit reageerden
-- (nieuwste lead eerst). Voor za 5 dec met de hand geplaatst: 85 + 15. Daarna is
-- get_dm_list_v5 leeg (groep 1 = 0, groep 2 = 0): de routine ruimt nog wel op,
-- maar plaatst niets meer. Gino vult na elke ronde zelf, met label.

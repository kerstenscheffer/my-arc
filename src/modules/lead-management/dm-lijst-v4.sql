-- dm-lijst-v4.sql  (2 dec 2026)
--
-- De kolom "📨 DM vandaag" vult zichzelf weer elke werkdag: de handselectie van
-- 1 dec (dm-lijst-opvolging-december.sql, "mannen die ooit reageerden") staat nu
-- in twee functies. Er gaat niets naar een lead: alleen lead_section_items +
-- lead_movements, precies zoals dm_list_fill_v3.
--
--   get_dm_list_v4    de selectie (alleen lezen)
--   dm_list_fill_v4   opruimen + vullen; stap 1 t/m 4 letterlijk v3, stap 5 leest v4
--   dm_list_fill_v3   ongewijzigd, op één regel na: aangeroepen met de campagne van
--                     de tweede ronde (fee25b17, die groep is op) geeft hij door aan
--                     dm_list_fill_v4. De routine trig_01KCz2oaCDTkD4LC1DapFAij roept
--                     v3 met precies dat id aan (ma t/m vr 05:30) en hoeft dus niet
--                     aangepast. Elk ander campagne-id loopt de oude v3-code.
--
-- DE SELECTIE (per PERSOON = lower(trim(first_name)), zie het december-bestand)
--   Man, ooit gereageerd, geen sale, nooit Sales Call of call_date, geen klant,
--   niet in Niet geschikt / Sale verloren / Sale / Sales Call / No Show /
--   Call voorgesteld / Gesprek insta / Gesprek Whatsapp / Snooze, niet in
--   dm_lijst_overslaan, geen dubbele rij als vrouw, naam is een Instagram-handle.
--   "DM gehad" = een campagne-tag (welke campagne ook) of campaign_message_sent_at
--   sinds p_dm_sinds (17 nov 2026).
--     groep 1  geen DM sinds 17 nov
--     groep 2  wel een DM, vóór de start van deze ronde (p_ronde_start, 1 dec),
--              minstens p_wacht_dagen (10) geleden en daarna geen beweging naar
--              Gesprek insta / Call voorgesteld / Sales Call / Gesprek Whatsapp
--     wie sinds 1 dec een DM kreeg is klaar voor deze ronde en komt niet terug.
--   Volgorde: groep 1 eerst, dan groep 2; binnen de groep de meest recente
--   reactie bovenaan. Geen afkoeling op eigen lijstbewegingen: wie 's ochtends
--   als niet gestuurd is teruggezet staat dezelfde ochtend weer bovenaan.
--   De groep is eindig. 2 dec 2026 06:30: groep 1 = 191, groep 2 = 87.
--
-- PAARSE DM-KNOP: KanbanBoard neemt de nieuwste actieve campagne van de coach.
--   Dat is 'Week menu' (9415304b…, 1 dec 05:50). v4 heeft geen eigen campagne
--   nodig: maak er dus geen aan, anders springt de knop naar die nieuwe.
--
-- SINDS 3 DEC 2026 geeft dm_list_fill_v4 live door aan dm_list_fill_v5 (blok
-- direct na "begin", zie dm-lijst-v5.sql). Wie na een DM reageert gaat naar
-- Gesprek insta en komt nooit meer in de kolom; get_dm_list_v5 vervangt
-- get_dm_list_v4 als selectie. Onderstaande tekst is v4 zonder dat blok.
--
-- VALKUILEN (blijven gelden)
--   Nooit twee keer op één ochtend draaien en geen pg_cron naast de routine.
--   Opgelost in v5 (3 dec): wie na de DM reageerde en in de kolom bleef staan ging
--   in stap 1 als 'dm_gestuurd' terug naar zijn oude kolom, ook een stil-kolom
--   (2 dec: 6 van de 11). Reageerders gaan nu naar Gesprek insta.
--
-- Stand opvragen:
--   select groep, count(*) from get_dm_list_v4('5a0135ac-3188-499d-8682-ed6a179e5541', 100000) group by 1;
-- Proefrun die zichzelf terugdraait:
--   do $$ declare r record; begin
--     select * into r from dm_list_fill_v4('5a0135ac-3188-499d-8682-ed6a179e5541', 100, 50);
--     raise exception 'PROEFRUN %', row_to_json(r); end $$;

-- ---------------------------------------------------------------------------
-- 1. De selectie
-- ---------------------------------------------------------------------------
create or replace function public.get_dm_list_v4(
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
              and trim(m.to_section_title) in ('Gesprek insta','Call voorgesteld','Sales Call','Gesprek Whatsapp'))) as x_beweging_na_dm
  from rij r
),
persoon as materialized (
  select v.k,
    (bool_or(v.x_sale) or bool_or(v.x_salescall) or bool_or(v.x_klant) or bool_or(v.x_ng_sv) or bool_or(v.x_sale_sectie)
       or bool_or(v.x_callvoorstel) or bool_or(v.x_overslaan) or bool_or(v.x_gesprek) or bool_or(v.x_vrouw)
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

revoke all on function public.get_dm_list_v4(uuid, integer, timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.get_dm_list_v4(uuid, integer, timestamptz, timestamptz, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. De kolom vullen. Stap 1 t/m 4 = dm_list_fill_v3 (zonder ronde-campagne:
--    gestuurd = een tag van welke campagne ook, of een campagnebericht, van na
--    de plaatsing). Stap 5 leest get_dm_list_v4.
-- ---------------------------------------------------------------------------
create or replace function public.dm_list_fill_v4(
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
  v_sent int := 0;
  v_fix int := 0;
  v_back int := 0;
  v_put int := 0;
  v_cnt int := 0;
begin
  select id into v_sec_id from lead_sections
   where coach_id = p_coach_id and trim(title) = '📨 DM vandaag' limit 1;
  if v_sec_id is null then raise exception 'sectie DM vandaag ontbreekt'; end if;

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

  -- STAP 2: herstel leads die automatisch naar een stil-kolom zijn geschoven
  --         (alleen als er sinds de plaatsing geen DM uit is gegaan)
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

  -- STAP 5: nieuwe lijst erin: groep 1, daarna groep 2 (get_dm_list_v4)
  with pick as (
    select d.lead_id, d.pos
    from get_dm_list_v4(p_coach_id, p_limit) d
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

-- Verplaatst leads voor de hele coach, dus niet aanroepbaar vanuit de app.
revoke all on function public.dm_list_fill_v4(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.dm_list_fill_v4(uuid, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 3. dm_list_fill_v3: doorverwijzing voor de campagne van de tweede ronde
-- ---------------------------------------------------------------------------
-- Live gezet op 2 dec 2026 door deze regels direct na "begin" in de bestaande
-- v3 te zetten (de rest van v3 is ongewijzigd, md5 van de oude body was gelijk
-- aan dm-lijst-tweede-ronde.sql deel 5). Rechten en instellingen bleven staan.
-- Terugdraaien = deel 5 van dm-lijst-tweede-ronde.sql opnieuw draaien.
--
--   if p_campaign_id = 'fee25b17-793a-4b18-8278-64c767304a99'::uuid then
--     return query select f.actie, f.gestuurd, f.hersteld, f.teruggezet, f.geplaatst, f.staat_nu
--                  from dm_list_fill_v4(p_coach_id, p_limit, p_skip_threshold) f;
--     return;
--   end if;
--
-- Zo gedaan (leest de live functie en voegt alleen het blok in):
do $do$
declare v_def text; v_pos int;
  v_ins text := $ins$  -- 2 dec 2026: de tweede ronde (fee25b17) is op. De routine roept v3 nog met
  -- dat campagne-id aan; die aanroep gaat door naar dm_list_fill_v4 (selectie
  -- "ooit gereageerd", zie dm-lijst-v4.sql). Elk ander id: de code hieronder.
  if p_campaign_id = 'fee25b17-793a-4b18-8278-64c767304a99'::uuid then
    return query select f.actie, f.gestuurd, f.hersteld, f.teruggezet, f.geplaatst, f.staat_nu
                 from dm_list_fill_v4(p_coach_id, p_limit, p_skip_threshold) f;
    return;
  end if;

$ins$;
begin
  select pg_get_functiondef('public.dm_list_fill_v3(uuid,uuid,integer,integer)'::regprocedure) into v_def;
  if position('dm_list_fill_v4' in v_def) > 0 then return; end if;   -- staat er al in
  v_pos := position(E'\nbegin\n' in v_def);
  if v_pos = 0 then raise exception 'begin niet gevonden'; end if;
  execute left(v_def, v_pos + 6) || v_ins || substr(v_def, v_pos + 7);
end $do$;

-- ---------------------------------------------------------------------------
-- 4. Uitkomst en test (2 dec 2026)
-- ---------------------------------------------------------------------------
-- 05:31  routine (v3 oud): de 90 van 1 dec allemaal 'dm_gestuurd', terug naar
--        hun oude kolom (44 Follow up stil, 28 Call afgewezen, 12 3+ Dagen Stil,
--        6 Latr-flw-up). 0 nieuw geplaatst, kolom leeg.
-- 07:36  select * from dm_list_fill_v4(coach, 100, 50)  ->  gevuld, 100 geplaatst,
--        alle 100 groep 1. Over: groep 1 = 91, groep 2 = 87.
-- 07:45  de 11 mannen die op 1 dec na de DM reageerden met de hand terug in de
--        kolom, bovenaan (opdracht Kersten: die volgt hij eerst op). Beweging
--        'dm_lijst', previous_section_* = de kolom waar de routine ze om 05:31
--        neerzette, position -10..0 (het bord sorteert op position; de 100 staan
--        op 1..100 en zijn niet aangeraakt). Kolom: 111 man, 11 met een tag van
--        1 dec. DIT WAS FOUT (Kersten, 3 dec): reageerders horen in Gesprek insta
--        en nooit in deze kolom. Rechtgezet en dichtgezet in dm-lijst-v5.sql. De routine van 3 dec behandelt ze als elke andere lead op de lijst:
--        opnieuw een DM via de knop = 'dm_gestuurd', anders bij minder dan 50 in
--        de kolom 'dm_niet_gestuurd'; beide keren terug naar de oude kolom. Stap 5
--        kiest ze niet opnieuw (DM sinds 1 dec).
-- Proefrun via de aanroep van de routine (dm_list_fill_v3 met fee25b17), DM's
-- nagespeeld met tag_lead_campaign, alles teruggedraaid met raise exception:
--   60 gestuurd, 3 naar stil geschoven  -> gestuurd 60, hersteld 3, teruggezet 40,
--                                          geplaatst 100 (de 40 + 60 nieuwe)
--   30 gestuurd                         -> overgeslagen, 70 blijven staan
--   alles gestuurd, 3 dagen achter elkaar -> 100 (91 groep 1 + 9 groep 2), 78, 0
-- Let op bij naspelen: lead_campaign_tags heeft één open tag per lead
-- (lead_campaign_tags_een_open_per_lead); gebruik tag_lead_campaign, geen insert.

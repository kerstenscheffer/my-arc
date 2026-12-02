-- dm-lijst-opvolging-december.sql  (1 dec 2026)
--
-- Eenmalige handvulling van de kolom "📨 DM vandaag": 100 mannen die OOIT
-- reageerden en waar niets uit kwam. Met de hand gedraaid via execute_sql, in
-- één keer (stap A + B). Geen functie, geen schemawijziging. Er gaat niets naar
-- een lead: alleen lead_section_items + een regel 'dm_lijst' in lead_movements,
-- precies zoals dm_list_fill_v3 stap 5 (zie dm-lijst-tweede-ronde.sql).
--
-- Uitkomst 1 dec 2026 06:31: 100 geplaatst, allemaal groep 1.
--   539 leadrijen (man + gereageerd) = 532 personen
--   380 over na de uitsluitingen: groep 1 = 291, groep 2 = 87, 2 met beweging
--   Na vandaag: groep 1 nog 191, groep 2 nog 87.
--
-- Campagne van deze ronde: 'Opvolging december | mannen die reageerden'
--   outreach_campaigns.id = c9dcf405-b125-4372-81fb-6aa395fe23b5
--   Bericht woordelijk gekopieerd van 'Follow up - Ben je nog bezig?' (03ec9554…),
--   de tekst die Kersten op 19 nov zelf koos. Als nieuwste actieve campagne is
--   dit vanzelf de paarse DM-knop in de kolom (KanbanBoard: standaardCampagne).
--
-- WAT ANDERS IS DAN get_dm_list_v2 (en waarom de routine dit niet zelf kan):
--   1. Ooit gereageerd, geen ondergrens. v2 pakt alleen eerste reactie sinds
--      1 sep 2026: dat zijn maar 31 van de 291 in groep 1.
--   2. De tweede-ronde-DM staat NIET onder fee25b17 (0 tags). Kersten stuurde op
--      19 nov 97 DM's onder 03ec9554 ('Follow up - Ben je nog bezig?'). Groep 2
--      = tag van fee25b17 of 03ec9554 sinds 19 nov 09:20 UTC.
--   3. Per PERSOON, niet per rij: dezelfde Instagram-naam staat soms 2 of 3
--      keer in call_leads (ook met hoofdletters: Bartekeje/bartekeje, en met
--      een tweede rij zonder reactie of zonder geslacht).
--      Een uitsluiting of een DM op één rij geldt voor de hele persoon; staat
--      een dubbele rij als vrouw, dan valt de persoon af (paulien1978).
--   4. Strenger op calls: wie ooit naar Sales Call ging of een call_date heeft
--      valt af, ook No Show en Sale verloren (v2 laat die door).
--   5. Geen afkoeling op eigen lijstbewegingen. v2 sluit 3 dagen uit na ELKE
--      beweging, dus ook na 'dm_niet_gestuurd'; daardoor gaf de routine op
--      1 dec 0 leads (de 36 van 30 nov waren die ochtend net teruggezet).
--   6. Volgorde: meest recente reactie (first_reply_at of de laatste +1 in
--      lead_reaction_events), niet de eerste reactie.
--
-- DE ROUTINE (trig_01KCz2oaCDTkD4LC1DapFAij, dm_list_fill_v3 met fee25b17)
-- ruimt deze lijst de volgende ochtend goed op (gestuurd = uit de kolom, bij
-- minder dan 50 over gaat de rest terug), maar vult niet uit deze groep aan.
-- Daarvoor is een vulfunctie nodig met de selectie hieronder (v4) en het nieuwe
-- campagne-id in de routine. Nog niet gebouwd.
-- 2 DEC 2026: gebouwd, zie dm-lijst-v4.sql. De routine is niet aangepast: v3 geeft
-- voor fee25b17 door aan dm_list_fill_v4. Kersten stuurde de 100 van 1 dec onder
-- 'Week menu' (9415304b…), niet onder c9dcf405; v4 telt daarom elke campagne-tag
-- sinds 17 nov als DM.

-- ---------------------------------------------------------------------------
-- Stap A: nieuwe campagne
-- ---------------------------------------------------------------------------
insert into outreach_campaigns (id, coach_id, platform, name, status, message_text)
select 'c9dcf405-b125-4372-81fb-6aa395fe23b5'::uuid, '5a0135ac-3188-499d-8682-ed6a179e5541'::uuid, 'instagram',
       'Opvolging december | mannen die reageerden', 'active', c.message_text
from outreach_campaigns c
where c.id = '03ec9554-14c2-4c35-87de-219fd76850c6'
  and not exists (select 1 from outreach_campaigns x where x.id = 'c9dcf405-b125-4372-81fb-6aa395fe23b5');

-- ---------------------------------------------------------------------------
-- Stap B: selectie + plaatsen. Alleen kijken = alles t/m "goed" en dan
--   select groep, count(*) from goed group by 1;
-- groep 1 = nog geen tweede-ronde-DM, groep 2 = wel, 10+ dagen geleden en
-- sindsdien geen beweging naar Gesprek insta / Call voorgesteld / Sales Call.
-- ---------------------------------------------------------------------------
with team as (select unnest(team_coach_ids('5a0135ac-3188-499d-8682-ed6a179e5541')) as coach_id),
client_names as materialized (
  select lower(trim(c.first_name || ' ' || coalesce(c.last_name,''))) as fullname,
         lower(split_part(coalesce(c.email,''), '@', 1)) as mailhandle, lower(c.email) as email
  from clients c where c.coach_id in (select coach_id from team)
),
kern as materialized (  -- mannen die ooit reageerden (rij-niveau)
  select cl.id, lower(trim(cl.first_name)) as k
  from call_leads cl
  where cl.deleted_at is null and cl.coach_id in (select coach_id from team)
    and cl.gender = 'male' and cl.first_reply_at is not null
),
rij as materialized (   -- alle leadrijen van dezelfde Instagram-naam (ook dubbelen, ook verwijderd)
  select cl.id, lower(trim(cl.first_name)) as k, cl.first_name, cl.last_name, cl.email, cl.gender, cl.deleted_at,
         cl.first_reply_at, cl.is_snoozed, cl.last_contacted_at, cl.last_followup_sent_at, cl.campaign_message_sent_at,
         (cl.id in (select id from kern)) as is_kern,
         i.id as item_id, i.section_id, s.title as sectie_raw, trim(s.title) as sectie, s.color as sectie_kleur,
         greatest(cl.first_reply_at, (select max(e.created_at) from lead_reaction_events e where e.lead_id = cl.id and e.delta > 0)) as laatste_reactie,
         (select min(t.tagged_at) from lead_campaign_tags t where t.lead_id = cl.id
            and t.campaign_id in ('fee25b17-793a-4b18-8278-64c767304a99','03ec9554-14c2-4c35-87de-219fd76850c6')
            and t.tagged_at >= '2026-11-19T09:20:01Z') as r2_at
  from call_leads cl
  left join lead_section_items i on i.lead_id = cl.id
  left join lead_sections s on s.id = i.section_id
  where lower(trim(cl.first_name)) in (select k from kern)
),
vlag as materialized (
  select r.*,
    (exists (select 1 from lead_movements m where m.lead_id=r.id and m.order_value>0 and m.reverted_at is null)) as x_sale,
    (exists (select 1 from lead_movements m where m.lead_id=r.id and m.reverted_at is null
              and (trim(m.to_section_title)='Sales Call' or m.call_happened or m.call_date is not null))) as x_salescall,
    (exists (select 1 from client_names cn where cn.fullname = r.k
               or (cn.mailhandle <> '' and cn.mailhandle = r.k)
               or (r.email is not null and cn.email = lower(r.email)))
     or exists (select 1 from lead_movements m where m.lead_id=r.id and m.client_id is not null)) as x_klant,
    (r.deleted_at is null and r.sectie in ('Niet geschikt','Sale verloren')) as x_ng_sv,
    (r.deleted_at is null and r.sectie in ('Sale 🏆','Sales Call','No Show')) as x_sale_sectie,
    (r.deleted_at is null and r.sectie = 'Call voorgesteld') as x_callvoorstel,
    (exists (select 1 from dm_lijst_overslaan o where o.lead_id=r.id and o.tot >= (now() at time zone 'Europe/Amsterdam')::date)) as x_overslaan,
    (r.deleted_at is null and (r.sectie in ('Gesprek insta','Gesprek Whatsapp','💤 Snooze') or coalesce(r.is_snoozed,false))) as x_gesprek,
    (r.deleted_at is null and r.gender = 'female') as x_vrouw,
    (r.deleted_at is null and r.sectie = '📨 DM vandaag') as x_staat_er_al,
    (exists (select 1 from lead_movements m where m.lead_id=r.id and m.moved_at > r.r2_at
              and trim(m.to_section_title) in ('Gesprek insta','Call voorgesteld','Sales Call','Gesprek Whatsapp'))) as x_beweging_na_r2,
    (exists (select 1 from lead_reaction_events e where e.lead_id=r.id and e.delta>0 and e.created_at > r.r2_at)) as x_reactie_na_r2
  from rij r
),
persoon as materialized (
  select k,
    bool_or(x_sale) as x_sale, bool_or(x_salescall) as x_salescall, bool_or(x_klant) as x_klant, bool_or(x_ng_sv) as x_ng_sv,
    bool_or(x_sale_sectie) as x_sale_sectie, bool_or(x_callvoorstel) as x_callvoorstel, bool_or(x_overslaan) as x_overslaan,
    bool_or(x_gesprek) as x_gesprek, bool_or(x_vrouw) as x_vrouw, bool_or(x_staat_er_al) as x_staat_er_al,
    not (k ~ '^[a-z0-9._]+$') as x_geen_handle,
    min(r2_at) as r2_at, bool_or(x_beweging_na_r2) as x_beweging_na_r2, bool_or(x_reactie_na_r2) as x_reactie_na_r2,
    max(laatste_reactie) filter (where deleted_at is null) as laatste_reactie,
    greatest(max(last_contacted_at), max(last_followup_sent_at), max(campaign_message_sent_at)) as laatste_contact,
    count(*) filter (where is_kern) as n_kern, count(*) filter (where deleted_at is null) as n_rijen
  from vlag group by k
),
kies as materialized (   -- per persoon één rij om te plaatsen: de kernrij met de meest recente reactie
  select distinct on (v.k) v.k, v.id as lead_id, v.first_name, v.last_name, v.item_id, v.section_id as from_id,
         v.sectie_raw as from_title, v.sectie_kleur as from_color, v.sectie, v.first_reply_at
  from vlag v where v.is_kern and v.item_id is not null
  order by v.k, v.laatste_reactie desc, v.first_reply_at desc, v.id
),
goed as materialized (
  select p.*, c.lead_id, c.first_name, c.last_name, c.item_id, c.from_id, c.from_title, c.from_color, c.sectie, c.first_reply_at,
    case when p.r2_at is null then 1
         when p.r2_at <= now() - interval '10 days' and not p.x_beweging_na_r2 then 2
         else 0 end as groep
  from persoon p join kies c on c.k = p.k
  where not (p.x_sale or p.x_salescall or p.x_klant or p.x_ng_sv or p.x_sale_sectie or p.x_callvoorstel
             or p.x_overslaan or p.x_gesprek or p.x_vrouw or p.x_geen_handle)
)
, pick as materialized (
  select g.*, (row_number() over (order by g.laatste_reactie desc, g.lead_id))::integer as pos
  from goed g
  where g.groep = 1 and not g.x_staat_er_al
  order by g.laatste_reactie desc, g.lead_id
  -- vult aan tot 100; wat er al staat blijft staan
  limit greatest(0, 100 - (select count(*) from lead_section_items where section_id = '58971839-30c9-424c-b69e-f7519d53a684'))
), mv as (
  insert into lead_movements (lead_id, from_section_id, from_section_title, to_section_id, to_section_title, moved_at, coach_id, lead_first_name, lead_last_name, lead_name, outcome_type)
  select lead_id, from_id, from_title, '58971839-30c9-424c-b69e-f7519d53a684'::uuid, '📨 DM vandaag', now(), '5a0135ac-3188-499d-8682-ed6a179e5541'::uuid,
         first_name, last_name, trim(coalesce(first_name,'')||' '||coalesce(last_name,'')), 'dm_lijst'
  from pick returning lead_id
), upd as (
  update lead_section_items i
     set section_id = '58971839-30c9-424c-b69e-f7519d53a684'::uuid, position = p.pos, moved_at = now(),
         previous_section_id = p.from_id, previous_section_title = p.from_title, previous_section_color = p.from_color
    from pick p where i.id = p.item_id and i.section_id = p.from_id
  returning 1
)
select (select count(*) from pick) as gekozen, (select count(*) from mv) as bewegingen, (select count(*) from upd) as geplaatst;

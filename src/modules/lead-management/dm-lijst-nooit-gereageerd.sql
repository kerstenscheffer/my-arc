-- dm-lijst-nooit-gereageerd.sql  (vr 4 dec 2026, lijst voor za 5 dec)
--
-- Handvulling van "📨 DM vandaag" nadat de groep "ooit gereageerd" op raakte.
-- Kersten koos op 4 dec 13:29 de volgende groep: mannen die NOOIT reageerden,
-- nieuwste lead eerst. Met de hand gedraaid via execute_sql, in één aanroep
-- (de drie stappen hieronder). Geen functie, geen schemawijziging. Er gaat niets
-- naar een lead: alleen lead_section_items + lead_movements, zelfde vorm als
-- dm_list_fill_v5 (stap 0, 1 en 5).
--
-- NIEUWE WERKWIJZE (Kersten, 4 dec): na elke outreach-ronde zet Gino meteen de
-- lijst voor de volgende outreach-dag klaar (di t/m za) en schrijft er een label
-- bij (lead_sectie_label, zie sectie-label.sql). De routine draait alleen ma t/m
-- vr 05:30 en kent deze groep niet.
--
-- UITKOMST 4 dec 13:40
--   Stond er: 64, alle 64 kregen die ochtend hun DM (Week menu), 0 reageerders.
--   Terug naar hun vorige kolom als 'dm_gestuurd': 57 Follow up stil,
--   4 Latr-flw-up, 3 Call afgewezen.
--   Geplaatst: 100. Positie 1-85 = get_dm_list_v5 groep 2 (ooit gereageerd,
--   opvolg-DM op 19 nov, daarna stil). Positie 86-100 = nooit gereageerd,
--   8 daarvan kregen nog nooit een DM, 7 de challenge-DM van 9-11 nov.
--   Over daarna: ooit gereageerd 0, nooit gereageerd 2.007.
--   Label: '100 mannen · 85 eerder gereageerd, 15 nooit gereageerd'.
--
-- DE GROEP "NOOIT GEREAGEERD" (per PERSOON = lower(trim(first_name)))
--   Kern: man, first_reply_at leeg. Een persoon valt af als ÉÉN van zijn rijen:
--   ooit reageerde (first_reply_at, reply_count, manychat_antwoord_at, netto +1),
--   een DM kreeg sinds 17 nov (tag van welke campagne ook, campaign_message_sent_at,
--   of last_contacted_at / last_followup_sent_at / first_dm_sent_at),
--   op dm_lijst_overslaan staat, een sale, salescall, no-show of call_date heeft,
--   klant is, als vrouw staat, of in Niet geschikt / Sale verloren / Sale /
--   Sales Call / No Show / Call voorgesteld / Gesprek insta / Gesprek Whatsapp /
--   Snooze / DM vandaag staat. Naam moet een Instagram-handle zijn.
--   Volgorde: nieuwste lead eerst (created_at).
--   LET OP verderop in de groep: rijen met lead_source 'Instagram' (hoofdletter,
--   t/m aug 2026) hebben soms een voornaam als first_name (danny, Dylan). De
--   regex laat die door. De nieuwste ~1.700 komen uit de Instagram-sync
--   (lead_source 'instagram', last_name = handle) en zijn in orde. Loop de namen
--   van elke lijst na voor je het label schrijft.
--
-- VALKUIL 4 DEC: previous_section_id naar een verwijderde kolom
--   Die dag zijn vier "📵 Follow up stil"-kolommen samengevoegd
--   (follow-up-stil-een.sql). lead_movements is omgezet, previous_section_id op
--   lead_section_items NIET: 22 kaarten in DM vandaag wezen nog naar de
--   verwijderde fe6e021d-…. Terugzetten zoals dm_list_fill_v5 stap 1 dat doet
--   (section_id = previous_section_id) loopt dan vast op de foreign key, en dan
--   faalt de hele routine. Stap 1 hieronder valt daarom terug op de kolom waar de
--   laatste plaatsing vandaan kwam. Na deze run wijst geen kaart in DM vandaag meer
--   naar een verwijderde kolom. Wie ooit weer kolommen samenvoegt: ook
--   previous_section_id omzetten.
--
-- DE ROUTINE (ma 7 dec 05:30, dm_list_fill_v3 → v4 → v5), nagespeeld en teruggedraaid:
--   niets verstuurd       -> overgeslagen, de 100 blijven staan
--   alle 100 verstuurd    -> gestuurd 100, geplaatst 0, kolom leeg
--   v5 kent alleen "ooit gereageerd" en die groep is op. Zolang Gino na elke ronde
--   zelf vult staat de kolom op 50+ en slaat de routine over. Moet de routine dit
--   zelf doen, dan is er een v6 nodig met de selectie hieronder als functie.
--
-- CONTROLE NA HET SCHRIJVEN (apart gedraaid, alles 0 behalve de aantallen):
--   100 in de kolom, 85 + 15, volgorde 1-85 / 86-100, 0 dubbele personen,
--   0 reageerders, 0 reacties na de laatste DM, groep 1 alleen DM op 19 nov,
--   groep 2 geen DM sinds 17 nov, 0 op de overslaan-lijst, 0 met al een tag van
--   Week menu (de paarse knop zet dus een nieuwe tag en de vuller ziet hem).
--
-- STAP 0 (v5 stap 0): reageerders horen niet in de kolom -> Gesprek insta
select count(*) filter (where x.weg) as reageerders_weg
from (select dm_vandaag_reageerder_weg(i.lead_id) as weg
        from lead_section_items i
       where i.section_id = '58971839-30c9-424c-b69e-f7519d53a684'
         and dm_vandaag_is_reageerder(i.lead_id)) x;

-- STAP 1 (v5 stap 1): DM gehad -> terug naar de vorige kolom, 'dm_gestuurd'.
-- Bestaat de vorige kolom niet meer (4 dec: vier "Follow up stil"-kolommen zijn
-- samengevoegd, previous_section_id wijst bij 22 kaarten nog naar een verwijderde),
-- dan de kolom waar de laatste plaatsing vandaan kwam (lead_movements is bij de
-- samenvoeging wel omgezet).
with done as (
  select i.id as item_id, i.lead_id, l.first_name, l.last_name,
         coalesce(ps.id, ms.id) as doel_id, coalesce(ps.title, ms.title) as doel_title
  from lead_section_items i
  join call_leads l on l.id = i.lead_id
  left join lead_sections ps on ps.id = i.previous_section_id
  left join lateral (
    select s.id, s.title
      from lead_movements m join lead_sections s on s.id = m.from_section_id
     where m.lead_id = i.lead_id and m.to_section_id = i.section_id
       and m.outcome_type in ('dm_lijst', 'dm_hersteld')
     order by m.moved_at desc limit 1) ms on true
  where i.section_id = '58971839-30c9-424c-b69e-f7519d53a684'
    and i.previous_section_id is not null
    and (exists (select 1 from lead_campaign_tags t
                  where t.lead_id = i.lead_id
                    and (t.tagged_at > i.moved_at or t.tagged_at >= '2026-11-17 00:00:00+01'))
         or l.campaign_message_sent_at > i.moved_at
         or l.campaign_message_sent_at >= '2026-11-17 00:00:00+01')
), mv as (
  insert into lead_movements (lead_id, from_section_id, from_section_title, to_section_id, to_section_title, moved_at, coach_id, lead_first_name, lead_last_name, lead_name, outcome_type)
  select lead_id, '58971839-30c9-424c-b69e-f7519d53a684'::uuid, '📨 DM vandaag', doel_id, doel_title, now(), '5a0135ac-3188-499d-8682-ed6a179e5541'::uuid,
         first_name, last_name, trim(coalesce(first_name,'')||' '||coalesce(last_name,'')), 'dm_gestuurd'
  from done where doel_id is not null returning lead_id
), upd as (
  update lead_section_items i
     set section_id = d.doel_id, moved_at = now(),
         previous_section_id = null, previous_section_title = null, previous_section_color = null
    from done d where i.id = d.item_id and d.doel_id is not null
  returning 1
)
select (select count(*) from done) as dm_gehad, (select count(*) from mv) as bewegingen, (select count(*) from upd) as teruggezet;

-- STAP 5 (v5 stap 5): de lijst erin.
--   groep 1 = get_dm_list_v5 groep 2: mannen die ooit reageerden, DM 19-30 nov, daarna stil
--   groep 2 = mannen die nooit reageerden, nieuwste lead eerst, tot 100
with team as (select unnest(team_coach_ids('5a0135ac-3188-499d-8682-ed6a179e5541')) as coach_id),
client_names as materialized (
  select lower(trim(c.first_name || ' ' || coalesce(c.last_name,''))) as fullname,
         lower(split_part(coalesce(c.email,''), '@', 1)) as mailhandle, lower(c.email) as email
  from clients c where c.coach_id in (select t.coach_id from team t)
),
kern as materialized (  -- mannen die nooit reageerden (rij-niveau)
  select cl.id, lower(trim(cl.first_name)) as k
  from call_leads cl
  where cl.deleted_at is null and cl.coach_id in (select t.coach_id from team t)
    and cl.gender = 'male' and cl.first_reply_at is null
),
rij as materialized (   -- alle leadrijen van dezelfde Instagram-naam (ook dubbelen, ook verwijderd)
  select cl.id, lower(trim(cl.first_name)) as k, cl.first_name, cl.last_name, cl.email, cl.gender, cl.deleted_at,
         cl.first_reply_at, cl.reply_count, cl.manychat_antwoord_at, cl.is_snoozed, cl.created_at,
         (cl.id in (select kk.id from kern kk)) as is_kern,
         i.id as item_id, trim(s.title) as sectie,
         greatest((select max(t.tagged_at) from lead_campaign_tags t where t.lead_id = cl.id and t.tagged_at >= '2026-11-17 00:00:00+01'),
                  case when cl.campaign_message_sent_at >= '2026-11-17 00:00:00+01' then cl.campaign_message_sent_at end) as dm_at,
         greatest(cl.last_contacted_at, cl.last_followup_sent_at, cl.first_dm_sent_at, cl.last_dm_interaction at time zone 'UTC') as contact_at,
         coalesce((select sum(e.delta) from lead_reaction_events e where e.lead_id = cl.id), 0) as reacties
  from call_leads cl
  left join lead_section_items i on i.lead_id = cl.id
  left join lead_sections s on s.id = i.section_id
  where lower(trim(cl.first_name)) in (select kk.k from kern kk)
),
vlag as materialized (
  select r.*,
    (exists (select 1 from lead_movements m where m.lead_id = r.id and m.order_value > 0 and m.reverted_at is null)) as x_sale,
    (exists (select 1 from lead_movements m where m.lead_id = r.id and m.reverted_at is null
              and (trim(m.to_section_title) in ('Sales Call','No Show') or m.call_happened or m.call_date is not null))) as x_salescall,
    (exists (select 1 from client_names cn where cn.fullname = r.k
               or (cn.mailhandle <> '' and cn.mailhandle = r.k)
               or (r.email is not null and cn.email = lower(r.email)))
     or exists (select 1 from lead_movements m where m.lead_id = r.id and m.client_id is not null)) as x_klant,
    (r.deleted_at is null and r.sectie in ('Niet geschikt','Sale verloren')) as x_ng_sv,
    (r.deleted_at is null and r.sectie in ('Sale 🏆','Sales Call','No Show')) as x_sale_sectie,
    (r.deleted_at is null and r.sectie = 'Call voorgesteld') as x_callvoorstel,
    (exists (select 1 from dm_lijst_overslaan o where o.lead_id = r.id and o.tot >= date '2026-12-05')) as x_overslaan,
    (r.deleted_at is null and (r.sectie in ('Gesprek insta','Gesprek Whatsapp','💤 Snooze') or coalesce(r.is_snoozed, false))) as x_gesprek,
    (r.deleted_at is null and r.gender = 'female') as x_vrouw,
    (r.deleted_at is null and r.sectie = '📨 DM vandaag') as x_staat_er_al,
    (r.first_reply_at is not null or coalesce(r.reply_count,0) > 0 or r.manychat_antwoord_at is not null or r.reacties > 0) as x_gereageerd,
    (r.dm_at is not null) as x_dm,
    coalesce(r.contact_at >= '2026-11-17 00:00:00+01', false) as x_contact
  from rij r
),
persoon as materialized (
  select v.k,
    (bool_or(v.x_sale) or bool_or(v.x_salescall) or bool_or(v.x_klant) or bool_or(v.x_ng_sv) or bool_or(v.x_sale_sectie)
      or bool_or(v.x_callvoorstel) or bool_or(v.x_overslaan) or bool_or(v.x_gesprek) or bool_or(v.x_vrouw) or bool_or(v.x_staat_er_al)
      or bool_or(v.x_gereageerd) or bool_or(v.x_dm) or bool_or(v.x_contact) or not (v.k ~ '^[a-z0-9._]+$')) as uitgesloten
  from vlag v group by v.k
),
kies as materialized (   -- per persoon één rij: de nieuwste kernrij met een plek op het bord
  select distinct on (v.k) v.k, v.id as lead_id, v.created_at
  from vlag v where v.is_kern and v.item_id is not null
  order by v.k, v.created_at desc, v.id
),
nooit as materialized (
  select c.* from persoon p join kies c on c.k = p.k where not p.uitgesloten
),
g1 as materialized (
  select d.lead_id, (row_number() over (order by d.pos))::int as pos
  from get_dm_list_v5('5a0135ac-3188-499d-8682-ed6a179e5541', 100000) d where d.groep = 2
),
g2 as materialized (
  select n.lead_id, ((select count(*) from g1) + row_number() over (order by n.created_at desc, n.lead_id))::int as pos
  from nooit n where n.lead_id not in (select g.lead_id from g1 g)
),
pick as materialized (
  select u.lead_id, u.pos from (select * from g1 union all select * from g2) u
  order by u.pos
  limit greatest(0, 100 - (select count(*) from lead_section_items where section_id = '58971839-30c9-424c-b69e-f7519d53a684'))
), cur as (
  select distinct on (p.lead_id)
         p.lead_id, p.pos, i.id as item_id, i.section_id as from_id, s.title as from_title, s.color as from_color,
         l.first_name, l.last_name
  from pick p
  join lead_section_items i on i.lead_id = p.lead_id
  join lead_sections s on s.id = i.section_id
  join call_leads l on l.id = p.lead_id
  where i.section_id <> '58971839-30c9-424c-b69e-f7519d53a684'
  order by p.lead_id, i.moved_at desc nulls last
), mv as (
  insert into lead_movements (lead_id, from_section_id, from_section_title, to_section_id, to_section_title, moved_at, coach_id, lead_first_name, lead_last_name, lead_name, outcome_type)
  select lead_id, from_id, from_title, '58971839-30c9-424c-b69e-f7519d53a684'::uuid, '📨 DM vandaag', now(), '5a0135ac-3188-499d-8682-ed6a179e5541'::uuid,
         first_name, last_name, trim(coalesce(first_name,'')||' '||coalesce(last_name,'')), 'dm_lijst'
  from cur returning lead_id
), upd as (
  update lead_section_items i
     set section_id = '58971839-30c9-424c-b69e-f7519d53a684'::uuid, position = c.pos, moved_at = now(),
         previous_section_id = c.from_id, previous_section_title = c.from_title, previous_section_color = c.from_color
    from cur c where i.id = c.item_id
  returning 1
)
select (select count(*) from pick) as gekozen, (select count(*) from mv) as bewegingen, (select count(*) from upd) as geplaatst;

-- UITKOMST van deze run
select jsonb_build_object(
  'bewegingen', (select jsonb_object_agg(x.k, x.n) from (
      select coalesce(m.outcome_type, '-') || ': ' || trim(m.from_section_title) || ' → ' || trim(m.to_section_title) as k, count(*) as n
      from lead_movements m where m.moved_at = now() group by 1) x),
  'kolom_nu', (select count(*) from lead_section_items where section_id = '58971839-30c9-424c-b69e-f7519d53a684'),
  'geplaatst_nu', (select count(*) from lead_section_items where section_id = '58971839-30c9-424c-b69e-f7519d53a684' and moved_at = now()),
  'positie', (select jsonb_build_object('min', min(position), 'max', max(position)) from lead_section_items where section_id = '58971839-30c9-424c-b69e-f7519d53a684')
) as uitkomst;

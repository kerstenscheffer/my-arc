-- tool-koppeling.sql  (4 dec 2026)
--
-- DOEL: Kersten ziet op het leadbord in één oogopslag welke Instagram-lead de
-- weekmenu-tool (/mijn-menu) of de split-tool (/mijn-split) invulde. Dat zijn de
-- mannen die een call-voorstel krijgen. Er gaat NIETS naar een lead: alleen
-- call_leads, lead_section_items en lead_movements.
--
-- HOE HET WAS
--   Kersten stuurt een DM (campagne Week menu, lead_campaign_tags). Zegt een man
--   ja, dan krijgt hij met de hand de link. Vult hij de tool in, dan maakt
--   submit_mijn_menu een NIEUWE rij in call_leads (lead_source mijn_menu, alleen
--   voornaam en e-mail). De Instagram-rij van dezelfde man (first_name = zijn
--   Instagram-naam) wist daar niets van. Week van 30 nov: 12 invullers, 0
--   call-voorstellen uit de ronde.
--
-- WAT ER NU IS
--   call_leads.tool_ingevuld_at    op de Instagram-rij: wanneer hij invulde
--   call_leads.tool_lead_id        op de Instagram-rij: de tool-rij
--   call_leads.gekoppelde_lead_id  op de tool-rij: de Instagram-rij
--   koppel_tool_invuller(tool_rij [, invulmoment])   zoekt en koppelt
--   submit_mijn_menu / submit_mijn_split             roepen hem aan (zelfde naam en
--                                                    parameters; een fout in de
--                                                    koppeling breekt het invullen niet)
--   get_kanban_board_lui / get_board_sectie          geven op een tool-rij ook
--                                                    'gekoppelde_lead_naam' terug
--                                                    (zie bord-lui-laden.sql)
--   Geen foreign keys: PostgREST-embeds van call_leads blijven zoals ze waren.
--
-- DE REGEL (koppel_tool_invuller)
--   Kandidaten: leads van hetzelfde team, niet verwijderd, geen tool-rij, met een
--   rij in lead_campaign_tags in de 14 dagen vóór het invullen, waarvan first_name
--   de voornaam van de invuller bevat (hoofdletterongevoelig).
--     - Voornaam = het eerste woord. Korter dan 3 letters of met een punt
--       (B.A.H): niet koppelen.
--     - Staat de hele voornaam in geen enkele naam, dan tellen de eerste 4
--       letters (Sebastiaan -> sebas...). Staat hij wel ergens helemaal in, dan
--       tellen alleen die: een hele voornaam is sterker dan vier letters.
--     - Een Instagram-rij die al bij een andere invuller hoort (ander e-mailadres)
--       is geen kandidaat. Zelfde adres (menu én split) mag wel; de nieuwste wint.
--   1 kandidaat                                   -> koppelen
--   meerdere, bij precies 1 is de Instagram-naam
--     gelijk aan het deel voor de @ van zijn mail -> koppelen (toegevoegd op 4 dec:
--                                                    bas_bollen@... = bas_bollen,
--                                                    johnnynieboer1992@... = johnnynieboer;
--                                                    de naam moet 3 tekens langer zijn
--                                                    dan de voornaam, anders zegt het niets)
--   meerdere, precies 1 in Gesprek insta          -> koppelen
--   anders                                        -> niet koppelen
--
-- STAP 3: staat de gekoppelde Instagram-lead in 1 Dag Stil, 2 Dagen Stil,
--   3+ Dagen Stil of Follow up stil, dan gaat hij naar Gesprek insta met een rij
--   in lead_movements zoals het bord die schrijft (outcome_type 'tool_ingevuld',
--   zo vind je ze terug; previous_section leeg, last_touched nu). Alle andere
--   kolommen (Call voorgesteld, Sales Call, Sale, Call afgewezen, Latr-flw-up,
--   Niet geschikt, Nieuwe volgers, DM vandaag) blijven met rust. Dit loopt ook
--   als de rij al gekoppeld was: nog een keer aanroepen zet een afgedwaalde lead
--   terug, maar maakt nooit een tweede beweging als hij al goed staat.
--
-- BORD (na release): groen label "Tool ingevuld" met de dag op de Instagram-kaart,
--   de Instagram-naam op de tool-kaart (KanbanCard.jsx), in Gesprek insta staan
--   de invullers bovenaan, nieuwste eerst (KanbanBoard.jsx), en de stil-automaat
--   laat een invuller in Gesprek insta staan (LeadManagementService.js,
--   checkAndMoveStaleLeads). Oude app-versies negeren de nieuwe velden.
--
-- De regel uit dm-lijst-v5.sql blijft werken: wie in Gesprek insta staat komt
-- niet in DM vandaag (x_gesprek), en dit raakt DM vandaag zelf niet aan.
--
-- Stand opvragen:
--   select t.first_name, t.lead_source, ig.first_name as instagram, ig.tool_ingevuld_at
--     from call_leads t left join call_leads ig on ig.id = t.gekoppelde_lead_id
--    where t.lead_source in ('mijn_menu','mijn_split') order by t.created_at desc;
-- Opnieuw proberen voor rijen die nog niet gekoppeld zijn (als eigenaar):
--   select first_name, koppel_tool_invuller(id) from call_leads
--    where lead_source in ('mijn_menu','mijn_split') and gekoppelde_lead_id is null
--      and deleted_at is null and created_at >= now() - interval '14 days';
-- Terugdraaien: de aanroep uit de twee submit-functies halen. De kolommen blijven
--   staan (oude en nieuwe code lezen ze); leegmaken kan met een update.

-- ---------------------------------------------------------------------------
-- 1. Kolommen
-- ---------------------------------------------------------------------------
alter table public.call_leads
  add column if not exists tool_ingevuld_at   timestamptz,
  add column if not exists tool_lead_id       uuid,
  add column if not exists gekoppelde_lead_id uuid;

comment on column public.call_leads.tool_ingevuld_at   is 'Instagram-rij: moment waarop deze man /mijn-menu of /mijn-split invulde (koppel_tool_invuller).';
comment on column public.call_leads.tool_lead_id       is 'Instagram-rij: id van de tool-rij (lead_source mijn_menu / mijn_split) van dezelfde man.';
comment on column public.call_leads.gekoppelde_lead_id is 'Tool-rij (mijn_menu / mijn_split): id van de Instagram-rij van dezelfde man.';

-- ---------------------------------------------------------------------------
-- 2. De koppeling
-- ---------------------------------------------------------------------------
-- p_ingevuld_at: leeg = created_at van de tool-rij. Bij een tweede keer invullen
-- met hetzelfde adres geeft de submit-functie now() mee.
-- lock_timeout: draait binnen het invullen van een anonieme bezoeker (3 s). Een
-- wachtende lock geeft dan een gewone fout die de submit-functie opvangt, in
-- plaats van een afgebroken statement (dat vangt "when others" niet).
-- Uitkomst: jsonb met gekoppeld, reden, instagram, kandidaten, kolom, verplaatst.
create or replace function public.koppel_tool_invuller(
  p_lead_id     uuid,
  p_ingevuld_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
set lock_timeout to '1500ms'
as $function$
declare
  v_tool    call_leads;
  v_moment  timestamptz;
  v_naam    text;
  v_mail    text;
  v_gesprek lead_sections;
  v_n       int := 0;
  v_n_mail  int := 0;
  v_n_gesp  int := 0;
  v_enige   uuid;
  v_op_mail uuid;
  v_in_gesp uuid;
  v_namen   text;
  v_kies    uuid;
  v_regel   text;
  v_ig      call_leads;
  v_item    lead_section_items;
  v_van     lead_sections;
  v_verplaatst boolean := false;
begin
  select l.* into v_tool from call_leads l where l.id = p_lead_id;
  if v_tool.id is null or v_tool.deleted_at is not null
     or coalesce(v_tool.lead_source, '') not in ('mijn_menu', 'mijn_split') then
    return jsonb_build_object('gekoppeld', false, 'reden', 'geen tool-rij');
  end if;

  if v_tool.gekoppelde_lead_id is not null then
    -- Al gekoppeld: niets opnieuw zoeken, wel stap 3 (stil-kolom -> Gesprek insta).
    v_kies  := v_tool.gekoppelde_lead_id;
    v_regel := 'was al gekoppeld';
    select l.* into v_ig from call_leads l where l.id = v_kies;
    if v_ig.id is null or v_ig.deleted_at is not null then
      return jsonb_build_object('gekoppeld', true, 'reden', v_regel, 'lead_id', v_kies, 'verplaatst', false);
    end if;
  else
    v_moment := coalesce(p_ingevuld_at, v_tool.created_at, now());
    v_naam   := lower((regexp_split_to_array(trim(coalesce(v_tool.first_name, '')), '\s+'))[1]);
    v_mail   := regexp_replace(lower(split_part(coalesce(v_tool.email, ''), '@', 1)), '[^a-z0-9]', '', 'g');

    if coalesce(length(v_naam), 0) < 3 or position('.' in coalesce(v_tool.first_name, '')) > 0 then
      return jsonb_build_object('gekoppeld', false, 'reden', 'voornaam te kort of met punten', 'voornaam', v_tool.first_name);
    end if;

    with tags as (
      select distinct g.lead_id
        from lead_campaign_tags g
       where g.tagged_at <= v_moment and g.tagged_at > v_moment - interval '14 days'
    ), basis as (
      select c.id, c.first_name,
             (position(v_naam in lower(c.first_name)) > 0) as vol,
             regexp_replace(lower(c.first_name), '[^a-z0-9]', '', 'g') as kaal,
             coalesce(trim(s.title) ~* 'gesprek.*insta|insta.*gesprek', false) as in_gesprek
        from tags t
        join call_leads c on c.id = t.lead_id
        left join lead_section_items i on i.lead_id = c.id
        left join lead_sections s on s.id = i.section_id
       where c.deleted_at is null
         and c.id <> v_tool.id
         and c.team_id = v_tool.team_id
         and coalesce(c.lead_source, '') not in ('mijn_menu', 'mijn_split')
         and position(left(v_naam, 4) in lower(c.first_name)) > 0
         and not (c.tool_lead_id is not null and c.tool_lead_id <> v_tool.id
                  and not exists (select 1 from call_leads o
                                   where o.id = c.tool_lead_id
                                     and lower(coalesce(o.email, '')) = lower(coalesce(v_tool.email, ''))))
    ), kand as (
      select b.*,
             (length(b.kaal) >= length(v_naam) + 3 and position(b.kaal in v_mail) > 0) as op_mail
        from basis b
       where b.vol or not exists (select 1 from basis x where x.vol)
    )
    select count(*)::int,
           count(*) filter (where k.op_mail)::int,
           count(*) filter (where k.in_gesprek)::int,
           (array_agg(k.id))[1],
           (array_agg(k.id) filter (where k.op_mail))[1],
           (array_agg(k.id) filter (where k.in_gesprek))[1],
           string_agg(trim(k.first_name), ', ' order by k.first_name)
      into v_n, v_n_mail, v_n_gesp, v_enige, v_op_mail, v_in_gesp, v_namen
      from kand k;

    if v_n = 0 then
      return jsonb_build_object('gekoppeld', false, 'reden', 'geen kandidaat', 'voornaam', v_tool.first_name, 'kandidaten', 0);
    elsif v_n = 1 then
      v_kies := v_enige;   v_regel := 'enige kandidaat';
    elsif v_n_mail = 1 then
      v_kies := v_op_mail; v_regel := 'e-mail gelijk aan Instagram-naam';
    elsif v_n_gesp = 1 then
      v_kies := v_in_gesp; v_regel := 'enige in Gesprek insta';
    else
      return jsonb_build_object('gekoppeld', false, 'reden', 'meerdere kandidaten', 'voornaam', v_tool.first_name,
                                'kandidaten', v_n, 'in_gesprek_insta', v_n_gesp, 'namen', v_namen);
    end if;

    update call_leads set gekoppelde_lead_id = v_kies where id = v_tool.id;

    update call_leads
       set tool_lead_id     = case when tool_ingevuld_at is null or v_moment >= tool_ingevuld_at then v_tool.id else tool_lead_id end,
           tool_ingevuld_at = greatest(tool_ingevuld_at, v_moment)
     where id = v_kies
    returning * into v_ig;
  end if;

  -- Stap 3: staat de Instagram-lead in een stil-kolom, dan naar Gesprek insta.
  -- Alle andere kolommen (Call voorgesteld, Sales Call, Sale, Call afgewezen,
  -- Latr-flw-up, Niet geschikt, ...) blijven met rust.
  select i.* into v_item from lead_section_items i where i.lead_id = v_kies limit 1;
  if v_item.id is not null then
    select s.* into v_van from lead_sections s where s.id = v_item.section_id;
    if lower(trim(v_van.title)) ~ '^(1 dag|2 dagen|3\+ dagen) stil$'
       or lower(v_van.title) ~ '(follow ?up|opvolg) stil' then
      select s.* into v_gesprek from lead_sections s
       where s.team_id = v_tool.team_id and trim(s.title) ~* 'gesprek.*insta|insta.*gesprek'
       order by (trim(s.title) = 'Gesprek insta') desc, s.position
       limit 1;
      if v_gesprek.id is not null and v_gesprek.id <> v_van.id then
        insert into lead_movements (lead_id, lead_name, from_section_id, from_section_title,
                                    to_section_id, to_section_title, coach_id, moved_at, outcome_type)
        values (v_kies,
                coalesce(nullif(trim(coalesce(v_ig.first_name, '') || ' ' || coalesce(v_ig.last_name, '')), ''), 'Unknown'),
                v_van.id, v_van.title, v_gesprek.id, v_gesprek.title, v_gesprek.coach_id, now(), 'tool_ingevuld');

        update lead_section_items
           set section_id = v_gesprek.id, position = 0, moved_at = now(),
               previous_section_id = null, previous_section_title = null,
               previous_section_color = null, moved_to_stale_at = null
         where id = v_item.id;

        update call_leads set last_touched = now() where id = v_kies;
        v_verplaatst := true;
      end if;
    end if;
  end if;

  return jsonb_build_object('gekoppeld', true, 'reden', v_regel, 'voornaam', v_tool.first_name,
                            'lead_id', v_kies, 'instagram', trim(v_ig.first_name), 'kandidaten', v_n,
                            'kolom', trim(v_van.title), 'verplaatst', v_verplaatst);
end $function$;

-- Raakt leads van het hele team: niet vanuit de app. De submit-functies draaien
-- als eigenaar en mogen hem dus wel aanroepen.
revoke all on function public.koppel_tool_invuller(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.koppel_tool_invuller(uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Aanroep vanuit het invullen
-- ---------------------------------------------------------------------------
-- submit_mijn_menu staat in src/pages/mijn-menu/mijn-menu.sql. submit_mijn_split
-- had geen eigen bestand in de repo en staat daarom hier. Beide: zelfde naam en
-- parameters als voorheen, alleen de twee blokken met koppel_tool_invuller erbij.
create or replace function public.submit_mijn_split(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare
  v_coach  uuid := '5a0135ac-3188-499d-8682-ed6a179e5541';
  v_team   uuid := '1379fd75-ca62-4362-98a2-639a429f4201';
  v_sectie uuid := 'a1d1ead0-0000-4000-8000-000000000002';
  v_naam   text := left(nullif(trim(coalesce(p->>'voornaam', '')), ''), 80);
  v_email  text := lower(trim(coalesce(p->>'email', '')));
  v_notitie text := left(nullif(p->>'samenvatting', ''), 1000);
  v_antw   jsonb := case when jsonb_typeof(p->'antwoorden') = 'array' then p->'antwoorden' else null end;
  v_lead   uuid;
begin
  if v_naam is null then raise exception 'voornaam ontbreekt'; end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(v_email) > 254 then
    raise exception 'e-mail ongeldig';
  end if;

  -- Zelfde adres nog een keer: geen tweede kaart, wel de nieuwste antwoorden.
  select id into v_lead from call_leads
  where lead_source = 'mijn_split' and lower(email) = v_email
  order by created_at desc limit 1;

  if v_lead is not null then
    update call_leads set
      first_name = v_naam, notes = coalesce(v_notitie, notes),
      prequal_answers = coalesce(v_antw, prequal_answers),
      lead_goal = coalesce(nullif(p->>'doel', ''), lead_goal),
      last_touched = now()
    where id = v_lead;

    -- Nog niet aan een Instagram-lead gekoppeld? Dan nu proberen, met dit moment
    -- als invulmoment. Een fout hier mag het invullen nooit laten mislukken.
    begin
      perform koppel_tool_invuller(v_lead, now());
    exception when others then
      null;
    end;
    return v_lead;
  end if;

  insert into call_leads (
    first_name, last_name, email, status, priority, lead_source, coach_id, team_id, assigned_at,
    utm_source, utm_medium, utm_campaign, utm_content, referrer_url,
    lead_goal, lead_temperature, notes, prequal_answers, last_touched
  ) values (
    v_naam, '', v_email, 'new', 'medium', 'mijn_split', v_coach, v_team, now(),
    nullif(p->>'utm_source',''), nullif(p->>'utm_medium',''), nullif(p->>'utm_campaign',''),
    nullif(p->>'utm_content',''), left(nullif(p->>'referrer',''), 500),
    nullif(p->>'doel',''), 'warm', v_notitie, v_antw, now()
  ) returning id into v_lead;

  insert into lead_section_items (lead_id, section_id, position, moved_at)
  values (v_lead, v_sectie, 0, now());

  insert into lead_movements (lead_id, lead_name, from_section_id, from_section_title, to_section_id, to_section_title, coach_id, moved_at, outcome_type)
  values (v_lead, v_naam, null, 'Niet toegewezen', v_sectie, '🧲 Mijn split', v_coach, now(), 'mijn_split');

  -- Koppelen aan de Instagram-lead van dezelfde man (tool-koppeling.sql).
  -- Een fout hier mag het invullen nooit laten mislukken.
  begin
    perform koppel_tool_invuller(v_lead);
  exception when others then
    null;
  end;

  return v_lead;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Met terugwerkende kracht: tool-rijen sinds 1 dec 2026 (menu en split)
-- ---------------------------------------------------------------------------
-- Op volgorde van invullen: een Instagram-rij die al bij iemand hoort is voor de
-- volgende invuller met dezelfde voornaam geen kandidaat meer.
select x.first_name, koppel_tool_invuller(x.id) - 'lead_id' as uitkomst
  from (select l.id, l.first_name from call_leads l
         where l.lead_source in ('mijn_menu', 'mijn_split')
           and l.created_at >= '2026-12-01 00:00:00+01' and l.deleted_at is null
         order by l.created_at) x;

-- ---------------------------------------------------------------------------
-- 5. Uitkomst en test (4 dec 2026)
-- ---------------------------------------------------------------------------
-- Echt gedraaid: 12 tool-rijen sinds 1 dec (alle 12 mijn_menu, 0 mijn_split).
-- 9 gekoppeld, 0 verplaatst (8 stonden al in Gesprek insta, 1 in Call afgewezen):
--   Yowi    -> yowi.janssen     enige kandidaat
--   Remco   -> remco73zw        enige kandidaat
--   Robbert -> robbert5934      enige kandidaat
--   nobby   -> nobbyjanssen     enige kandidaat
--   Jeroen  -> jeroendruppers   4 kandidaten, enige in Gesprek insta
--   Martijn -> martijnm040      4 kandidaten, enige in Gesprek insta
--   Arjan   -> puttersarjan     2 kandidaten, enige in Gesprek insta
--   Bas     -> bas_bollen       6 kandidaten (2 in Gesprek insta), e-mail = Instagram-naam
--   John    -> johnnynieboer    2 kandidaten (0 in Gesprek insta), e-mail = Instagram-naam;
--                               staat in Call afgewezen en blijft daar
-- 3 niet gekoppeld:
--   B.A.H       voornaam met punten
--   Marco       2 kandidaten (marco_v_93 in Latr-flw-up, marcoleferink in Follow up
--               stil), geen in Gesprek insta, e-mail zegt het niet zeker
--   sebastiaan  2 kandidaten (sebastiaan.scholten in Follow up stil,
--               sebastiaanvrenegoor in Call afgewezen), geen in Gesprek insta
-- De vijf die op 4 dec met de hand gekoppeld waren (Yowi, Remco, Jeroen, Robbert,
-- nobby) en Arjan (puttersarjan) komen er precies zo uit. Nagelezen: 9 Instagram-rijen met
-- tool_ingevuld_at gelijk aan het invulmoment, 9 tool-rijen wijzen terug.
--
-- Proefruns die zichzelf terugdraaien (do-blok met raise exception):
--   lead in 3+ Dagen Stil / Follow up stil -> Gesprek insta, 1 bewegingsrij,
--                                             previous_section leeg, last_touched nu
--   lead in Call voorgesteld / Latr-flw-up -> wel gekoppeld, niet verplaatst
--   twee keer aanroepen                    -> geen tweede beweging
--   al gekoppeld, later in 1 Dag Stil      -> terug naar Gesprek insta, 1 beweging
--   andere man, zelfde voornaam, ander adres -> geen kandidaat
--   zelfde man, tweede tool (zelfde adres)   -> gekoppeld, nieuwste wint
--   Nobbie -> nobbyjanssen                   -> eerste 4 letters
--   naam van 2 letters, geen tool-rij, onbekend id -> niet koppelen, geen fout
--   tag ouder dan 14 dagen of ná het invullen      -> geen kandidaat
--   submit_mijn_menu als anon (33 ms)        -> rij op het bord, gekoppeld, lead
--                                               uit Follow up stil naar Gesprek insta
--   zelfde adres nog een keer                -> zelfde rij, geen tweede beweging
--   koppelfunctie vervangen door een die faalt -> invullen lukt toch (nieuw en opnieuw)
-- Bord: get_kanban_board_lui gaf voor en na dezelfde leads in dezelfde volgorde
--   (md5 gelijk, 24 secties, 669 leads, lead_count 11.912); get_board_sectie is
--   zonder het nieuwe veld byte voor byte gelijk. Als coach met RLS: 141 ms.
-- Niet getest: het bord zelf in de browser (label, sortering, live-update).

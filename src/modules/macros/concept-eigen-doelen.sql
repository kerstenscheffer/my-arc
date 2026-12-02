-- 2 dec 2026 (Lars): "Opnieuw maken" bij het voedingsconcept gebruikt de doelen die
-- de coach zelf instelde (clients.manual_macro_targets), in plaats van ze opnieuw uit
-- de intake te rekenen. Alleen bij opnieuw maken door de coach; de eerste keer na de
-- intake blijft het macro-voorstel gelden. Zelfde functie en parameters, dus oude
-- app-versies blijven werken. Veilig om twee keer te draaien.
do $patch$
declare
  f text := pg_get_functiondef('public.maak_intake_voedingsconcept(uuid, boolean)'::regprocedure);
  anker text := 'update clients set macro_brief = m || jsonb_build_object(''gemaakt'', now()) where id = p_client;';
begin
  if f like '%Doel door jou ingesteld%' then return; end if;
  if (length(f) - length(replace(f, anker, ''))) / length(anker) <> 1 then raise exception 'anker niet precies een keer gevonden'; end if;
  f := replace(f, anker, anker || $nieuw$

  -- Zelf ingestelde doelen van de coach winnen bij opnieuw maken.
  if p_opnieuw and v_coach and c.manual_macro_targets is true
     and c.target_calories > 0 and c.target_protein > 0 and c.target_carbs > 0 and c.target_fat > 0 then
    m := m || jsonb_build_object(
      'surplus', round(c.target_calories - (m ->> 'onderhoud')::numeric),
      'target_calories', c.target_calories, 'target_protein', c.target_protein, 'target_carbs', c.target_carbs, 'target_fat', c.target_fat,
      'brief', jsonb_build_object(
        'samenvatting', format('%s kcal op een trainingsdag: %s g eiwit, %s g koolhydraten, %s g vet.', round(c.target_calories), round(c.target_protein), round(c.target_carbs), round(c.target_fat)),
        'keuzes', jsonb_build_array(m -> 'brief' -> 'keuzes' -> 0,
          format('Doel door jou ingesteld: %s kcal, %s g eiwit, %s g koolhydraten, %s g vet. Uit de intake kwam %s kcal.', round(c.target_calories), round(c.target_protein), round(c.target_carbs), round(c.target_fat), m ->> 'target_calories')),
        'nakijken', coalesce(m -> 'brief' -> 'nakijken', '[]'::jsonb)));
  end if;$nieuw$);
  execute f;
end $patch$;

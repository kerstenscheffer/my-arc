-- supabase/zoek-martijn-30nov.sql
--
-- Zoeken bij het loggen (30 nov 2026). Martijn Roorda schreef in zijn check-in
-- dat hij dingen lastig kon vinden. Zijn zoek_log nagelopen; de meeste missers
-- (stamppot, zuurkool, biefstuk in het wisselvenster, McDonald's bij Uit eten)
-- waren al opgelost op 18 en 27 nov. Wat overbleef:
--   - koolsla / koolsalade vond geen coleslaw
--   - kippendij zette de Sahan-filet boven het basisproduct Kipdij
--   - avivo (tikfout) → aviko
--   - de Hero B'tween-repen stonden erin als "pindakaas (Hero B&#039;tween)":
--     HTML-codes in de naam en het woord "reep" ontbrak, dus "hero reep
--     pindakaas" vond hem niet. HTML-codes ook in merken weggehaald.
-- Alleen data; niets weggehaald of hernoemd aan het schema.

-- 1. HTML-codes uit namen en merken (OpenFoodFacts-import).
update public.ai_ingredients
set name = replace(replace(replace(replace(name, '&#039;', ''''), '&#39;', ''''), '&amp;', '&'), '&quot;', '"')
where name ~ '&#0?39;|&amp;|&quot;';
update public.ai_ingredients
set brand = replace(replace(replace(replace(brand, '&#039;', ''''), '&#39;', ''''), '&amp;', '&'), '&quot;', '"')
where brand ~ '&#0?39;|&amp;|&quot;';

-- 2. Hero B'tween zijn repen: zeg dat in de naam.
update public.ai_ingredients set name = 'B''tween reep pindakaas (Hero)'
where name = 'pindakaas (Hero B''tween)';
update public.ai_ingredients set name = 'B''tween reep pinda & chocolade (Hero)'
where name = 'Pinda & chocolade (Hero)';
update public.ai_ingredients set name = 'B''tween reep melkchocolade big bar (Hero)'
where name = 'B''tween Milk Chocolate Big Bar (Hero)';

-- 3. Synoniemen (hele zoekterm → zoekterm).
insert into public.zoek_synoniemen (van, naar)
select x.van, x.naar from (values
  ('koolsla', 'coleslaw'), ('koolsalade', 'coleslaw'), ('kool sla', 'coleslaw'), ('cowlsla', 'coleslaw'),
  ('coolslaw', 'coleslaw'), ('colslaw', 'coleslaw'),
  ('kippendij', 'kipdij'), ('kippendijen', 'kipdij'), ('kippendijfilet', 'kipdij'), ('kippendij filet', 'kipdij'),
  ('avivo', 'aviko')
) as x(van, naar)
where not exists (select 1 from public.zoek_synoniemen z where public.zoek_norm(z.van) = public.zoek_norm(x.van));

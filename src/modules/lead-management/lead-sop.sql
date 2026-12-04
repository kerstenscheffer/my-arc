-- src/modules/lead-management/lead-sop.sql  (4 dec 2026)
-- De SOP van het lead-bord: één lijst regels voor het hele team, aan te passen
-- in de app (SOP-knop in de werkbalk). Geen code nodig om hem te wijzigen.
-- Alleen erbij gezet: oude app-versies gebruiken deze tabel niet.

create table if not exists public.lead_sop (
  sleutel        text primary key default 'leads',
  regels         jsonb not null default '[]'::jsonb check (jsonb_typeof(regels) = 'array'),
  bijgewerkt_op  timestamptz not null default now(),
  bijgewerkt_door uuid default auth.uid()
);

alter table public.lead_sop enable row level security;
revoke all on public.lead_sop from anon, authenticated;
grant select, insert, update on public.lead_sop to authenticated;

drop policy if exists lead_sop_lezen on public.lead_sop;
create policy lead_sop_lezen on public.lead_sop for select to authenticated using (public.rls_is_coach());
drop policy if exists lead_sop_schrijven on public.lead_sop;
create policy lead_sop_schrijven on public.lead_sop for insert to authenticated with check (public.rls_is_coach());
drop policy if exists lead_sop_wijzigen on public.lead_sop;
create policy lead_sop_wijzigen on public.lead_sop for update to authenticated using (public.rls_is_coach()) with check (public.rls_is_coach());

-- Opzet (Kersten past hem daarna zelf aan).
insert into public.lead_sop (sleutel, regels, bijgewerkt_door) values ('leads', jsonb_build_array(
  'Telefoon-icoon met rode stip? Eerst de openstaande calls afhandelen: gehouden of niet, uitkomst invullen.',
  'Alle nieuwe DM''s op Instagram beantwoorden. Per lead de kaart bijwerken: juiste sectie en een notitie met doel of struggle.',
  'Kolom DM vandaag van boven naar beneden afwerken.',
  'Op "opvolgen" tikken en iedereen met een geel bolletje een opvolgbericht sturen.',
  'Na 3 keer geen reactie: naar Later opvolgen of loslaten.',
  'Nieuwe leads uit comments en lead magnets op het bord zetten.',
  'Wie interesse toont: een call voorstellen en inplannen.',
  'Na elke sales call de uitkomst invullen: close, niet nu, of nee met reden.',
  'Content van vandaag afvinken in de content-ring.',
  'Einde van de dag: Stats checken. DM''s verstuurd, reacties, calls ingepland.'
), null) on conflict (sleutel) do nothing;

-- src/modules/lead-management/sectie-label.sql  (4 dec 2026)
-- Label bovenaan een kanban-kolom, geschreven door Gino als hij een lijst
-- klaarzet (eerst voor 📨 DM vandaag): wie erin staan en wat hij heeft
-- nagekeken. Het bord toont per kolom het nieuwste label.
-- Alleen erbij gezet; oude app-versies lezen deze tabel niet.
--
-- Gino schrijft zo (één insert per keer dat hij de lijst klaarzet):
--   insert into lead_sectie_label (sectie_id, voor_datum, kop, regels)
--   values ('58971839-30c9-424c-b69e-f7519d53a684', date '2026-12-05',
--           '86 mannen · DM 19-30 nov gehad, niet gereageerd',
--           jsonb_build_array('Nagekeken: niemand heeft sinds de DM gereageerd', '⚠ 3 zonder bruikbare Instagram-naam overgeslagen'));

create table if not exists public.lead_sectie_label (
  id          uuid primary key default gen_random_uuid(),
  sectie_id   uuid not null,  -- geen foreign key: een kolom weghalen mag hier nooit op vastlopen
  voor_datum  date,
  kop         text not null check (length(trim(kop)) > 0),
  regels      jsonb not null default '[]'::jsonb check (jsonb_typeof(regels) = 'array'),
  gemaakt_door text not null default 'gino',
  gemaakt_op  timestamptz not null default now()
);
create index if not exists lead_sectie_label_sectie_idx on public.lead_sectie_label (sectie_id, gemaakt_op desc);

alter table public.lead_sectie_label enable row level security;
revoke all on public.lead_sectie_label from anon, authenticated;
grant select, insert on public.lead_sectie_label to authenticated;

drop policy if exists lead_sectie_label_lezen on public.lead_sectie_label;
create policy lead_sectie_label_lezen on public.lead_sectie_label for select to authenticated
  using (exists (select 1 from public.lead_sections s where s.id = sectie_id and s.coach_id in (select public.my_team_coach_ids())));
drop policy if exists lead_sectie_label_schrijven on public.lead_sectie_label;
create policy lead_sectie_label_schrijven on public.lead_sectie_label for insert to authenticated
  with check (exists (select 1 from public.lead_sections s where s.id = sectie_id and s.coach_id in (select public.my_team_coach_ids())));

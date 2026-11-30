-- supabase/loopplannen.sql
--
-- Hardloopplannen per klant (30 nov 2026). Kersten sleept een PDF (bv. "Elijah
-- Run plan P2") in Gino; Gino leest hem en zet hem met
-- `node scripts/pa-db.mjs loopplan '{…}'` in deze tabel, de PDF zelf gaat naar
-- de private bucket loopplannen/<client_id>/<uuid>.pdf.
-- De klant ziet het plan op de workoutpagina (LoopplanKaart.jsx): de runs van
-- deze week, het hele plan en de PDF. Alleen als er een actief plan is.
-- Alleen toevoegen; niets bestaands verandert.

create table if not exists public.client_loopplannen (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  titel text not null,
  doel text,
  start_datum date not null,                 -- maandag van week 1
  weken jsonb not null default '[]'::jsonb,  -- [{week, fase, notitie?, runs:[{naam, afstand_km, intensiteit, uitleg?, meetstaf?}]}]
  gevoel jsonb not null default '[]'::jsonb, -- [{pct, titel, tekst}]
  meetstaven jsonb not null default '[]'::jsonb, -- [{week, titel, tekst}]
  regels jsonb not null default '[]'::jsonb, -- [{titel, tekst}]
  pdf_pad text,                              -- pad in bucket loopplannen
  pdf_naam text,
  actief boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists client_loopplannen_client_idx on public.client_loopplannen (client_id, actief);

alter table public.client_loopplannen enable row level security;
revoke all on public.client_loopplannen from anon;
revoke delete on public.client_loopplannen from authenticated;

drop policy if exists clp_coach on public.client_loopplannen;
create policy clp_coach on public.client_loopplannen for all to authenticated
  using ((select public.rls_is_coach())) with check ((select public.rls_is_coach()));
drop policy if exists clp_klant_lezen on public.client_loopplannen;
create policy clp_klant_lezen on public.client_loopplannen for select to authenticated
  using (client_id in (select public.rls_mijn_client_ids()));

-- PDF's: private bucket, map per klant.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('loopplannen', 'loopplannen', false, 20971520, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists loopplannen_lezen on storage.objects;
create policy loopplannen_lezen on storage.objects for select to authenticated
  using (bucket_id = 'loopplannen' and (
    (select public.rls_is_coach())
    or (storage.foldername(name))[1] in (select c::text from public.rls_mijn_client_ids() c)
  ));
drop policy if exists loopplannen_uploaden on storage.objects;
create policy loopplannen_uploaden on storage.objects for insert to authenticated
  with check (bucket_id = 'loopplannen' and (select public.rls_is_coach()));

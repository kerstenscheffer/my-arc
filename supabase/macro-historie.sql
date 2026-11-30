-- supabase/macro-historie.sql  (30 nov 2026)
-- Macro-doelen gekoppeld aan een datum. Past de coach de macro's aan, dan
-- moeten eerdere dagen nog tegen het doel van toen gemeten worden.
-- Een trigger op clients schrijft elke wijziging van target_* weg, dus het
-- werkt voor elk codepad en elke (oude) app-versie. Alleen toevoegen.

create table if not exists public.client_macro_historie (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  geldig_vanaf timestamptz not null default now(),
  target_calories numeric, target_protein numeric, target_carbs numeric, target_fat numeric,
  bron text not null default 'trigger'
);
create index if not exists client_macro_historie_klant on public.client_macro_historie (client_id, geldig_vanaf);

alter table public.client_macro_historie enable row level security;
revoke all on public.client_macro_historie from anon;
revoke insert, update, delete on public.client_macro_historie from authenticated;
grant select on public.client_macro_historie to authenticated;
drop policy if exists cmh_lezen on public.client_macro_historie;
create policy cmh_lezen on public.client_macro_historie for select to authenticated
  using ((select rls_is_coach()) or client_id in (select rls_mijn_client_ids()));

create or replace function public.log_macro_historie() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT'
     or new.target_calories is distinct from old.target_calories
     or new.target_protein  is distinct from old.target_protein
     or new.target_carbs    is distinct from old.target_carbs
     or new.target_fat      is distinct from old.target_fat then
    insert into client_macro_historie (client_id, target_calories, target_protein, target_carbs, target_fat)
    values (new.id, new.target_calories, new.target_protein, new.target_carbs, new.target_fat);
  end if;
  return new;
end $$;

drop trigger if exists trg_macro_historie on public.clients;
create trigger trg_macro_historie after insert or update of target_calories, target_protein, target_carbs, target_fat
  on public.clients for each row execute function public.log_macro_historie();

-- src/modules/workout/gym/primaire-gym.sql  (4 dec 2026, app-issue 46ea3abb)
-- Primaire sportschool: elke nieuwe trainingsdag start hierop, tenzij de klant
-- die dag zelf wisselt. Alleen toevoegen (oude app-versies blijven werken):
--   clients.primaire_gym_id        de vaste sportschool (null = geen)
--   clients.actieve_gym_gekozen_op dag waarop actieve_gym_id voor het laatst gekozen is
alter table public.clients
  add column if not exists primaire_gym_id uuid references public.client_gyms(id) on delete set null,
  add column if not exists actieve_gym_gekozen_op date;

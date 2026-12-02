-- Live sinds 2 dec 2026. Wat er dicht is gezet en waarom.
-- 1. exec_sql(text): vervangen door een versie die alleen het vaste belverzoek van de app opslaat.

create or replace function public.exec_sql(query text) returns void language plpgsql security definer set search_path to 'public' as $f$
declare m text[];
begin
  if auth.uid() is null then return; end if;
  m := regexp_match(query, '^\s*INSERT INTO call_requests \(client_id, plan_id, reason, status\)\s+VALUES \(''([0-9a-fA-F-]{36})'', ''([0-9a-fA-F-]{36})'', ''(.*)'', ''pending''\)\s*$');
  if m is null then return; end if;
  if not (rls_is_coach() or m[1]::uuid in (select rls_mijn_client_ids())) then return; end if;
  insert into call_requests (client_id, plan_id, reason, status) values (m[1]::uuid, m[2]::uuid, left(m[3], 1000), 'pending');
exception when others then return;
end $f$;
revoke all on function public.exec_sql(text) from public, anon;
grant execute on function public.exec_sql(text) to authenticated, service_role;
-- 2. btw_aangifte: alleen voor de coach zelf.
revoke all on public.btw_aangifte from anon;
alter view public.btw_aangifte set (security_invoker = on);
-- 3. Intaketabellen: verwijderen zonder login kan niet meer.
revoke delete, truncate, references, trigger on public.user_workout_preferences, public.nutrition_preferences from anon;
-- 4. Coachfuncties die zonder login aan te roepen waren: alleen nog ingelogd.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('assign_plan','book_lead_call','book_lead_call_by_email','client_delete_preview','content_lead_stats','create_call_request','dm_list_fill','get_call_proposals_report','get_challenge_ad_daily','get_challenge_ad_stats','get_challenge_stand','get_coach_funnel_stats','get_funnel_metrics','get_lead_stats','get_prequal_afgewezen','get_prequal_afhaken','get_prequal_onafgemaakt','get_push_status','preview_notification_schedule','sync_calendly_bookings','tag_lead_campaign','weekreview_herinnering')
  loop
    execute format('revoke execute on function %s from public, anon', f.s);
    execute format('grant execute on function %s to authenticated, service_role', f.s);
  end loop;
end $$;

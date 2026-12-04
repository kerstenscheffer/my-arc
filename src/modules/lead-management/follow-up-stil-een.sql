-- 4 dec 2026 — vier "📵 Follow up stil"-secties samengevoegd tot één (live uitgevoerd).
-- Marcels bord maakte er automatisch drie extra aan (28 jul, 17 sep, 11 okt).
-- 421 leads verplaatst naar d9473400-a4ea-4924-9dcb-465302fd4753; lead_movements omgezet;
-- de drie lege secties verwijderd. Back-up: _backup_followup_stil_20261204 (items + movements)
-- en _backup_followup_stil_secties_20261204 (de secties zelf).
-- Slot tegen nieuwe dubbele:
create unique index if not exists lead_sections_een_followup_stil
  on public.lead_sections ((coalesce(team_id, coach_id)))
  where lower(title) like '%follow up stil%';
-- Terugdraaien: secties terugzetten uit _backup_followup_stil_secties_20261204, dan
-- lead_section_items/lead_movements per id terugzetten uit _backup_followup_stil_20261204.

// src/modules/business-os/timerActies.js
//
// Starten, stoppen en afvinken van de Gino-taaktimer, los van Business OS
// (4 dec 2026): de grote timer (TimerOverlay) staat op elke pagina, ook waar
// Business OS niet geladen is. Zelfde routes als voorheen in BusinessOS.jsx:
//   kaart → projectStappen.schrijfPlan (klaar: true)
//   taak  → productivity_tasks status completed + tijdlog in productivity_time_logs
//   eigen → alleen sluiten

import { supabase } from '../../lib/supabase'
import { gewerktMinuten } from './ginoTimer.js'
import { schrijfPlan, wijzigStap } from './projectStappen'

// Gewerkte tijd op een productivity_task: zelfde tijdlog als de CoachHub-timer
// (ProductivityService.logTime).
export async function logTimerTijd(s) {
  if (s?.taak?.soort !== 'taak') return
  const min = gewerktMinuten(s)
  if (min < 1) return
  const { data } = await supabase.auth.getUser().then(r => r, () => ({ data: null }))
  if (!data?.user?.id) return
  await supabase.from('productivity_time_logs').insert({
    coach_id: data.user.id, task_id: s.taak.id, task_title: s.taak.titel, category: 'overig', minutes_spent: min,
  }).then(r => r, e => ({ error: e }))
}

export async function vinkTaakAf(taak) {
  if (taak.soort === 'kaart') {
    return (await schrijfPlan(supabase, taak.projectId, wijzigStap(taak.id, { klaar: true }))).ok
  }
  if (taak.soort === 'taak') {
    const { error } = await supabase.from('productivity_tasks')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('id', taak.id)
      .then(r => r, e => ({ error: e }))
    if (error) console.error('Afvinken mislukt:', error)
    return !error
  }
  return true
}

// Taken van vandaag voor de kiezer buiten Business OS (zelfde filter als
// useVandaag daar: actief, vandaag gepland of deadline vandaag, geen herhaaltaken
// en geen beloftes).
export async function laadTakenVandaag() {
  const { data } = await supabase.auth.getUser().then(r => r, () => ({ data: null }))
  if (!data?.user?.id) return []
  const d = new Date()
  const vandaag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const { data: rijen, error } = await supabase.from('productivity_tasks')
    .select('id, title, scheduled_date, deadline, recurrence_active')
    .eq('coach_id', data.user.id)
    .eq('status', 'active')
    .or(`scheduled_date.eq.${vandaag},deadline.eq.${vandaag}`)
    .then(r => r, e => ({ data: null, error: e }))
  if (error) return []
  return (rijen || []).filter(x => !x.recurrence_active && !/^belofte/i.test(x.title || ''))
}

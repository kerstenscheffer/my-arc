// src/modules/workout/gym/gymPlan.js
//
// Wisselen "Alleen <gym>" of "Alle gyms" (4 dec 2026, app-issues 66e150a0 +
// 465d35b8, besluit Kersten 12 nov). Geen aparte overlay: we hergebruiken het
// plan per sportschool (client_gyms.schema_id, gym-plan.sql). Kiest de klant
// "Alleen deze gym" en deelt die gym zijn plan nog met een andere, dan krijgt
// hij een eigen kopie. De wissel landt daarna in die kopie; de andere gyms
// houden het oude plan. Oude app-versies merken niets: het is gewoon een plan.

const zonder = (rij, sleutels) => Object.fromEntries(Object.entries(rij).filter(([k]) => !sleutels.includes(k)))

// Deelt de actieve gym zijn plan met een andere gym? Een gym zonder eigen plan
// volgt het toegewezen plan, dus die deelt altijd mee.
export function deeltPlan(gyms, gymId, schemaId) {
  const gym = gyms.find(g => g.id === gymId)
  if (!gym) return false
  if (!gym.schema_id || gym.schema_id !== schemaId) return true
  return gyms.some(g => g.id !== gymId && (!g.schema_id || g.schema_id === schemaId))
}

// Zorgt dat de actieve gym een eigen plan heeft en geeft dat plan terug
// (het huidige als het al eigen is, anders een verse kopie).
export async function eigenPlanVoorGym(db, client, schema, gyms, gymId) {
  if (!deeltPlan(gyms, gymId, schema.id)) return schema
  const sb = db.supabase
  const gym = gyms.find(g => g.id === gymId)

  const { data: bron, error: leesFout } = await sb.from('workout_schemas').select('*').eq('id', schema.id).maybeSingle()
  if (leesFout || !bron) throw new Error(leesFout?.message || 'Plan niet gevonden')
  const { data: klant } = await sb.from('clients').select('workout_schedule').eq('id', client.id).maybeSingle()
    .then(r => r, () => ({ data: null }))
  const indeling = klant?.workout_schedule || null

  const nu = new Date().toISOString()
  const { data: kopie, error: kopieFout } = await sb.from('workout_schemas').insert({
    ...zonder(bron, ['id', 'created_at', 'updated_at']),
    name: `${bron.name || 'Plan'} · ${gym?.naam || 'gym'}`,
    client_id: client.id,
    is_template: false,
    is_canoniek: false,
    original_schema_id: bron.id,
    created_at: nu,
    updated_at: nu,
  }).select('*').single()
  if (kopieFout) throw new Error(kopieFout.message)

  // De andere gyms zonder eigen plan houden het oude plan vast; anders volgen
  // ze straks de kopie (het toegewezen plan).
  const losse = gyms.filter(g => g.id !== gymId && !g.schema_id).map(g => g.id)
  if (losse.length) {
    await sb.from('client_gyms').update({ schema_id: bron.id, workout_schedule: indeling, updated_at: nu }).in('id', losse)
  }
  // Volgorde telt: eerst de gym aan de kopie, dan het toegewezen plan. De
  // trigger trg_gym_volgt_plan houdt de gym dan op de kopie.
  await sb.from('client_gyms').update({ schema_id: kopie.id, workout_schedule: indeling, updated_at: nu }).eq('id', gymId)
  const { error: toewijsFout } = await sb.from('clients').update({ assigned_schema_id: kopie.id }).eq('id', client.id)
  if (toewijsFout) throw new Error(toewijsFout.message)

  // Wissels van deze week gaan mee, anders zijn ze in deze gym ineens weg.
  const { data: wissels } = await sb.from('client_exercise_overrides').select('*')
    .eq('client_id', client.id).eq('schema_id', bron.id)
    .then(r => r, () => ({ data: [] }))
  if (wissels?.length) {
    await sb.from('client_exercise_overrides').insert(wissels.map(w => ({ ...zonder(w, ['id', 'created_at']), schema_id: kopie.id })))
      .then(r => r, () => null)
  }
  return kopie
}

// "Alle gyms": de plannen van de andere gyms die een eigen plan hebben, waar
// op dezelfde plek dezelfde oefening staat. Daar moet de wissel ook landen.
export async function anderePlannenMetOefening(db, gyms, schemaId, dayKey, index, naam) {
  const ids = [...new Set(gyms.map(g => g.schema_id).filter(id => id && id !== schemaId))]
  if (!ids.length) return []
  const { data } = await db.supabase.from('workout_schemas').select('id, name, week_structure').in('id', ids)
    .then(r => r, () => ({ data: [] }))
  const norm = (s) => String(s || '').trim().toLowerCase()
  return (data || []).filter(s => norm(s.week_structure?.[dayKey]?.exercises?.[index]?.name) === norm(naam))
}

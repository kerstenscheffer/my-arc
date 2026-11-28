// src/modules/results/TrajectPDFService.js
// Verzamelt alle data voor de eind-van-traject-PDF van één klant:
//  - gewicht-progressie (weight_challenge_logs)
//  - before/after-foto's (ch8_progress_photos, voorkant)
//  - kracht per spiergroep (workout_sessions + workout_progress) — per spiergroep
//    de 2 meest gedane oefeningen, met start- en eindgewicht (top-set).
import EXERCISE_DATABASE from '../workout/constants/exerciseDatabase'
import { fotoUitRij, getFallbackImage } from '../workout/utils/oefeningFoto'

const MUSCLE_LABELS = {
  chest: 'Borst', back: 'Rug', legs: 'Benen', shoulders: 'Schouders',
  biceps: 'Biceps', triceps: 'Triceps', abs: 'Buik', glutes: 'Bilspieren',
  overig: 'Overig',
}
const MUSCLE_ORDER = ['chest', 'back', 'legs', 'shoulders', 'biceps', 'triceps', 'glutes', 'abs', 'overig']

// Oefeningnaam (lowercase) → spiergroep, opgebouwd uit EXERCISE_DATABASE.
function buildReverseMuscleMap() {
  const map = {}
  for (const [muscle, groups] of Object.entries(EXERCISE_DATABASE || {})) {
    for (const list of Object.values(groups || {})) {
      if (!Array.isArray(list)) continue
      for (const ex of list) { if (ex?.name) map[ex.name.toLowerCase()] = muscle }
    }
  }
  return map
}

// Zwaarste set uit een sets-array ([{reps, weight, completed}]).
function topSetWeight(sets) {
  let arr = sets
  if (typeof arr === 'string') { try { arr = JSON.parse(arr) } catch { return null } }
  if (!Array.isArray(arr)) return null
  let max = null
  for (const s of arr) {
    const w = Number(s?.weight)
    if (!isNaN(w) && (max == null || w > max)) max = w
  }
  return max
}

export default class TrajectPDFService {
  constructor(supabase) { this.supabase = supabase }

  // Intake (hoe de klant binnenkwam) + wat we nu weten: laatste weging en de
  // "waar ben je trots op"-antwoorden uit de wekelijkse check-ins.
  async getIntake(clientId) {
    const sb = this.supabase
    const KOLOMMEN = 'start_weight, current_weight, goal_weight, target_weight, current_body_fat, target_body_fat, stress_level, sleep_hours, motivation, biggest_obstacle, coaching_expectations, quick_win_2weeks, injuries, intake_slotwoord, coaching_goals_extra, intake_completed_at, coaching_start_date'
    const [cl, laatste, checkins] = await Promise.all([
      sb.from('clients').select(KOLOMMEN).eq('id', clientId).maybeSingle().then(r => r, () => ({ data: null })),
      sb.from('weight_challenge_logs').select('date, weight').eq('client_id', clientId).not('weight', 'is', null)
        .order('date', { ascending: false }).limit(1).then(r => r, () => ({ data: [] })),
      sb.from('client_checkins').select('checkin_date, trots_op, kon_beter, struggles, vastgelopen').eq('client_id', clientId)
        .order('checkin_date', { ascending: true }).then(r => r, () => ({ data: [] })),
    ])
    // Lege antwoorden ("nvt", "-", "ik vond niks lastig") tellen niet mee.
    const leeg = (t) => t.length <= 3 || /^(nvt|n\.v\.t\.?|geen|nee|-+|(ik vond )?(niks|niets)( lastig)?)\.?$/i.test(t)
    const schoon = (v) => String(v || '').trim()
    const rijen = checkins.data || []
    const trots = rijen
      .map(c => ({ datum: c.checkin_date, tekst: schoon(c.trots_op) }))
      .filter(c => !leeg(c.tekst))
    // "Wat vond je lastig": kon_beter, aangevuld met struggles/vastgelopen (oudere formulieren).
    const lastig = rijen
      .map(c => ({ datum: c.checkin_date, tekst: [...new Set([c.kon_beter, c.struggles, c.vastgelopen].map(schoon).filter(t => !leeg(t)))].join('\n') }))
      .filter(c => c.tekst)
    return { client: cl.data || {}, laatsteWeging: (laatste.data || [])[0] || null, trots, lastig }
  }

  // Alle voortgangsfoto's gegroepeerd per hoek (voor de fotokiezer in de tab).
  async getPhotoOptions(clientId) {
    const { data: photos } = await this.supabase
      .from('ch8_progress_photos').select('id, photo_url, photo_type, photo_date, metadata')
      .eq('client_id', clientId).order('photo_date', { ascending: true })
    const ph = (photos || []).filter(p => p.photo_url && p.id != null)
    const ofType = (t, syn = []) => ph.filter(p => {
      const pt = (p.photo_type || '').toLowerCase()
      const st = (p.metadata?.subtype || '').toLowerCase()
      if (st.startsWith('flex')) return false // aangespannen foto's horen niet bij de gewone hoeken
      return [t, ...syn].some(k => pt === k || st.includes(k))
    })
    const map = (arr) => arr.map(p => ({ id: p.id, url: p.photo_url, date: p.photo_date }))
    return {
      front: map(ofType('front', ['voor'])),
      side: map(ofType('side', ['zij'])),
      back: map(ofType('back', ['rug', 'achter'])),
    }
  }

  // selection (optioneel): { front: {before, after}, side: {...}, back: {...} }
  // waarbij before/after foto-id's zijn. Niet gekozen → automatisch eerste/laatste.
  async getTrajectData(clientId, selection = {}) {
    const sb = this.supabase

    // ── Gewicht ──
    const { data: weights } = await sb
      .from('weight_challenge_logs').select('date, weight')
      .eq('client_id', clientId).order('date', { ascending: true })
    const w = (weights || []).filter(x => x.weight != null)
    const weight = w.length >= 1 ? {
      first: w[0], last: w[w.length - 1], series: w,
      diff: Math.round((Number(w[w.length - 1].weight) - Number(w[0].weight)) * 10) / 10,
    } : null

    // ── Foto's ──
    const { data: photos } = await sb
      .from('ch8_progress_photos').select('id, photo_url, photo_type, photo_date, metadata')
      .eq('client_id', clientId).order('photo_date', { ascending: true })
    const ph = (photos || []).filter(p => p.photo_url)
    const isFront = (p) => {
      const s = (p.metadata?.subtype || p.photo_type || '').toLowerCase()
      return s === 'front' || s === 'voor' || s.includes('front') || s.includes('voor')
    }
    const front = ph.filter(isFront)
    const usePh = front.length >= 2 ? front : ph

    // Front/side/back before-after paren. Handmatige selectie (foto-id's) gaat vóór.
    const ofType = (t, syn = []) => ph.filter(p => {
      const pt = (p.photo_type || '').toLowerCase()
      const st = (p.metadata?.subtype || '').toLowerCase()
      if (st.startsWith('flex')) return false // aangespannen foto's horen niet bij de gewone hoeken
      return [t, ...syn].some(k => pt === k || st.includes(k))
    })
    const anglePair = (arr, sel) => {
      if (!arr.length) return null
      if (sel && (sel.before != null || sel.after != null)) {
        const find = (id) => arr.find(p => p.id === id)
        const before = find(sel.before) || arr[0]
        const after = find(sel.after) || (arr.length >= 2 ? arr[arr.length - 1] : null)
        return { before, after }
      }
      return { before: arr[0], after: arr.length >= 2 ? arr[arr.length - 1] : null }
    }
    const angles = {
      front: anglePair(ofType('front', ['voor']), selection.front),
      side: anglePair(ofType('side', ['zij']), selection.side),
      back: anglePair(ofType('back', ['rug', 'achter']), selection.back),
    }

    // Cover volgt de Front-keuze; anders eerste/laatste voorkantfoto.
    const photoPair = angles.front?.before
      ? { first: angles.front.before, last: angles.front.after || angles.front.before }
      : (usePh.length >= 2 ? { first: usePh[0], last: usePh[usePh.length - 1] } : null)

    // ── Kracht ──
    const { data: sessions } = await sb
      .from('workout_sessions').select('id, workout_date').eq('client_id', clientId)
    const sessById = new Map((sessions || []).map(s => [s.id, s.workout_date]))
    const sessionIds = [...sessById.keys()]
    let progress = []
    if (sessionIds.length) {
      const { data: prog } = await sb
        .from('workout_progress').select('session_id, exercise_name, sets')
        .in('session_id', sessionIds)
      progress = prog || []
    }
    const exMap = new Map()
    for (const row of progress) {
      const date = sessById.get(row.session_id)
      if (!date || !row.exercise_name) continue
      const top = topSetWeight(row.sets)
      if (!exMap.has(row.exercise_name)) exMap.set(row.exercise_name, { name: row.exercise_name, count: 0, entries: [] })
      const e = exMap.get(row.exercise_name)
      e.count++
      if (top != null) e.entries.push({ date, weight: top })
    }
    const muscleMap = buildReverseMuscleMap()
    const byMuscle = {}
    for (const e of exMap.values()) {
      e.entries.sort((a, b) => new Date(a.date) - new Date(b.date))
      const start = e.entries[0], end = e.entries[e.entries.length - 1]
      const muscle = muscleMap[e.name.toLowerCase()] || 'overig'
      ;(byMuscle[muscle] ||= []).push({
        name: e.name, count: e.count,
        start: start?.weight ?? null, end: end?.weight ?? null,
        series: e.entries.map(x => Number(x.weight)).filter(v => !isNaN(v)),
      })
    }
    // Per spiergroep de 2 meest gedane oefeningen, in vaste volgorde.
    const strength = MUSCLE_ORDER
      .filter(m => byMuscle[m]?.length)
      .map(m => ({
        muscle: m, label: MUSCLE_LABELS[m] || m,
        exercises: byMuscle[m].sort((a, b) => b.count - a.count).slice(0, 2),
      }))

    // ── Foto per oefening: zelfde keten als de workout-pagina (exercises-rij,
    // anders stockfoto per spiergroep). Eén query voor alle namen.
    const namen = [...new Set(strength.flatMap(g => g.exercises.map(e => e.name)))]
    if (namen.length) {
      const { data: rijen } = await sb.from('exercises')
        .select('name, thumbnail_url, video_url, fallback_video_url, image_url').in('name', namen)
        .then(r => r, () => ({ data: [] }))
      const perNaam = new Map((rijen || []).map(r => [r.name.toLowerCase(), r]))
      for (const g of strength) for (const e of g.exercises) {
        e.foto = fotoUitRij(perNaam.get(e.name.toLowerCase())) || getFallbackImage({ name: e.name })
      }
    }

    // ── Periode ──
    const allDates = [
      ...w.map(x => x.date),
      ...usePh.map(p => p.photo_date),
      ...[...sessById.values()],
    ].filter(Boolean).map(d => new Date(d)).sort((a, b) => a - b)
    const period = allDates.length ? { start: allDates[0], end: allDates[allDates.length - 1] } : null

    return {
      weight, photoPair, angles, strength, period,
      photos: usePh.map(p => ({ url: p.photo_url, date: p.photo_date })),
    }
  }
}

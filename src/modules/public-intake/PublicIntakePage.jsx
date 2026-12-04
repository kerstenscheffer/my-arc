// src/modules/public-intake/PublicIntakePage.jsx
import React, { useState, useEffect, useRef } from 'react'
import IntakePhase1 from './components/IntakePhase1'
import IntakePhase3 from './components/IntakePhase3'
import { trainingsFrequentie } from './trainingsFrequentie'
import BetalingGelukt from '../../components/BetalingGelukt'
import DatabaseService from '../../services/DatabaseService'
import { findClient, updateClient, saveBaseline, ensureClient } from '../../lib/publicIntakeApi'

const ACCOUNT_KEY = 'myarc_intake_account'
const APP_LINKS = [
  ['App Store', 'https://apps.apple.com/nl/app/my-arc/id6764539959'],
  ['Google Play', 'https://play.google.com/store/apps/details?id=com.myarcfitness.app'],
]

const supabase = DatabaseService.supabase

const isMobileCheck = () => window.innerWidth <= 768

const GOAL_LABELS = {
  fat_loss: 'Vetverlies', muscle_gain: 'Spieropbouw',
  recomp: 'Recomp', general_fitness: 'Fitter worden'
}

// ── Foutmeldingen met uitleg ──────────────────────────────────────────────────

const ERROR_TYPES = {
  EMAIL_NOT_FOUND: {
    title: 'E-mailadres niet gevonden',
    lines: [
      'Gebruik het e-mailadres waarmee je coach je heeft aangemeld.',
      'Let op: geen hoofdletters, geen spaties voor of na het adres.',
      'Voorbeeld: jan.dejong@gmail.com, niet Jan.DeJong@gmail.com',
    ],
    action: 'Controleer je e-mail van je coach en probeer opnieuw.'
  },
  SAVE_FAILED: {
    title: 'Opslaan mislukt',
    lines: [
      'Er ging iets mis bij het opslaan van je gegevens.',
      'Dit komt meestal door een tijdelijk verbindingsprobleem.',
    ],
    action: 'Wacht 10 seconden en probeer opnieuw. Werkt het nog niet? Neem contact op met je coach.'
  },
  NO_EMAIL: {
    title: 'E-mailadres kwijt',
    lines: [
      'We kunnen je e-mailadres niet meer vinden.',
      'Dit kan gebeuren als je de browser hebt gesloten en opnieuw bent begonnen.',
    ],
    action: 'Ga terug naar stap 1 en vul je gegevens opnieuw in.'
  },
  ACCOUNT_FAILED: {
    title: 'Account aanmaken lukte niet',
    lines: [
      'We konden geen account voor dit e-mailadres aanmaken.',
      'Je antwoorden zijn wel bewaard; je kunt het zo opnieuw proberen.',
    ],
    action: 'Probeer het over een minuut opnieuw. Lukt het dan nog niet? Stuur je coach een berichtje.'
  },
  CLIENT_NOT_FOUND: {
    title: 'Account niet gevonden',
    lines: [
      'Er is geen account gevonden voor dit e-mailadres.',
      'Je coach moet eerst een account voor je aanmaken.',
    ],
    action: 'Neem contact op met je coach en vraag of je account al klaarstaat.'
  },
  NETWORK: {
    title: 'Geen verbinding',
    lines: [
      'Het lijkt erop dat je geen internetverbinding hebt.',
    ],
    action: 'Controleer je wifi of mobiele data en probeer opnieuw.'
  },
  UNKNOWN: {
    title: 'Er ging iets mis',
    lines: [
      'Er is een onverwachte fout opgetreden.',
    ],
    action: 'Probeer de pagina te verversen. Blijft het fout gaan? Neem contact op met je coach.'
  }
}

function ErrorHelper({ type, isMobile, onDismiss, onRetry }) {
  const err = ERROR_TYPES[type] || ERROR_TYPES.UNKNOWN
  return (
    <div style={{
      margin: isMobile ? '0.75rem 1rem' : '0.75rem 1.25rem',
      background: 'rgba(220,38,38,0.04)',
      border: '1px solid rgba(220,38,38,0.15)',
      borderLeft: '3px solid #dc2626',
      borderRadius: '0 8px 8px 0',
      overflow: 'hidden'
    }}>
      {/* Titel */}
      <div style={{
        padding: isMobile ? '0.6rem 0.75rem 0.4rem' : '0.65rem 0.85rem 0.4rem',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <div style={{ width: '14px', height: '14px', borderRadius: '50%', background: 'rgba(220,38,38,0.15)', border: '1px solid rgba(220,38,38,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <span style={{ fontSize: '0.48rem', fontWeight: 900, color: '#dc2626', lineHeight: 1 }}>!</span>
          </div>
          <span style={{ fontSize: isMobile ? '0.72rem' : '0.75rem', fontWeight: 800, color: '#dc2626' }}>
            {err.title}
          </span>
        </div>
        {onDismiss && (
          <button onClick={onDismiss} style={{ background: 'transparent', border: 'none', color: 'rgba(220,38,38,0.4)', fontSize: '0.75rem', cursor: 'pointer', padding: '0', lineHeight: 1, fontFamily: 'inherit', touchAction: 'manipulation' }}>✕</button>
        )}
      </div>

      {/* Uitleg */}
      <div style={{ padding: isMobile ? '0 0.75rem 0.5rem' : '0 0.85rem 0.5rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
        {err.lines.map((line, i) => (
          <div key={i} style={{ display: 'flex', gap: '0.4rem', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '0.45rem', color: 'rgba(220,38,38,0.5)', marginTop: '0.15rem', flexShrink: 0 }}>→</span>
            <span style={{ fontSize: isMobile ? '0.65rem' : '0.68rem', color: 'rgba(255,255,255,0.45)', fontWeight: 500, lineHeight: 1.5 }}>{line}</span>
          </div>
        ))}
      </div>

      {/* Actie */}
      <div style={{
        padding: isMobile ? '0.4rem 0.75rem 0.6rem' : '0.4rem 0.85rem 0.65rem',
        borderTop: '1px solid rgba(220,38,38,0.08)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem'
      }}>
        <span style={{ fontSize: isMobile ? '0.6rem' : '0.62rem', color: 'rgba(255,255,255,0.25)', fontWeight: 500, lineHeight: 1.5, flex: 1 }}>
          {err.action}
        </span>
        {onRetry && (
          <button onClick={onRetry} style={{
            padding: '0.3rem 0.75rem', flexShrink: 0,
            background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.2)',
            borderRadius: '6px', color: '#dc2626',
            fontSize: '0.6rem', fontWeight: 700,
            cursor: 'pointer', fontFamily: 'inherit',
            touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent'
          }}>
            Opnieuw proberen
          </button>
        )}
      </div>
    </div>
  )
}

// ── Fout detectie helper ──────────────────────────────────────────────────────

function detectErrorType(e) {
  if (!e) return 'UNKNOWN'
  const msg = (e.message || e.toString()).toLowerCase()
  if (msg.includes('fetch') || msg.includes('network') || msg.includes('offline')) return 'NETWORK'
  return 'UNKNOWN'
}


// ── Training-antwoorden → user_workout_preferences payload ───────────────────
// Zet elk veld om naar het TYPE dat de kolom verwacht. Dit fixt de stille
// upsert-fout: bv. `avoided_exercises` is een TEXT-kolom maar het formulier
// leverde een array → de hele upsert faalde zonder error-check, waardoor alle
// training-data verloren ging.
// training_time is in de database een `time`-kolom. De weekplanner heeft een
// knop "Weet ik nog niet" die de sentinel 'onbekend' meegeeft; die stond
// zonder controle in de payload en liet Postgres de HELE upsert weigeren
// ("invalid input syntax for type time"). Gevolg: die klant kreeg bij elke
// autosave en bij afronden "Opslaan mislukt". Alles wat geen HH:MM is gaat
// hier naar null.
const tijdOfNull = (v) => {
  const s = String(v ?? '').trim()
  return /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(s) ? s : null
}

function buildWorkoutPrefs(data = {}, personalData = {}) {
  const toInt = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null }
  const toText = (v) => {
    if (v == null) return null
    if (Array.isArray(v)) { const s = v.filter(Boolean).join(', '); return s || null }
    const s = String(v).trim(); return s || null
  }
  const toArr = (v) => Array.isArray(v) ? v.filter(Boolean) : (v ? [v] : [])

  // avoided_exercises kan een array (pills, evt. al samengevoegd) of los tekst
  // veld zijn → altijd platslaan tot één tekst.
  // IntakePhase3 zet de pills al mee in avoided_exercises (als tekst); hier
  // kwamen ze er dan nog een keer bij ("Lunges, Deadlift, Lunges, Deadlift").
  // Daarom op komma splitsen en ontdubbelen.
  const avoidedParts = [...new Set((Array.isArray(data.avoided_exercises)
    ? data.avoided_exercises
    : [
        ...(Array.isArray(data.avoided_exercises_pills) ? data.avoided_exercises_pills : []),
        ...(data.avoided_exercises ? [data.avoided_exercises] : []),
      ]).flatMap(x => String(x).split(',')).map(x => x.trim()).filter(Boolean))]

  return {
    default_experience_level: toText(data.experience_level),
    default_days_per_week: toInt(data.days_per_week ?? trainingsFrequentie(personalData)),
    default_time_per_session: toInt(data.time_per_session),
    default_equipment: toArr(data.equipment),              // text[]
    default_primary_goal: toText(personalData?.primary_goal),
    training_time: tijdOfNull(data.training_time) || tijdOfNull(personalData?.training_time), // time HH:MM
    // jsonb. huidig_* = wat de klant nu doet (CurrentTrainingFlow, 10 nov 2026).
    split_preferences: {
      preferred: data.split_preference || null,
      focus: data.training_focus || null,
      // Focusspieren (18 nov 2026): het plansysteem stuurt hierop.
      focus_spieren: Array.isArray(data.focus_spieren) ? data.focus_spieren : null,
      niet_groter: Array.isArray(data.niet_groter) ? data.niet_groter : null,
      huidig_dagen: toInt(data.huidig_dagen),
      huidig_dagen_tekst: toText(data.huidig_dagen_tekst),
      huidig_schema: Array.isArray(data.huidig_schema) ? data.huidig_schema.map(x => String(x || '').trim()) : null,
      huidig_toelichting: toText(data.huidig_toelichting),
    },
    emphasize_stretch: data.emphasize_stretch ?? false,
    prioritize_compounds: data.prioritize_compounds ?? false,
    cardio_interest: toText(data.cardio_interest),
    cardio_types: toArr(data.cardio_types),                // jsonb array
    cardio_frequency: toInt(data.cardio_frequency),
    cardio_duration: toInt(data.cardio_duration),
    gym_name: toText(data.gym_name),
    injuries: toText(data.injuries),
    avoided_exercises: toText(avoidedParts),                // TEXT — was de crash
    other_limitations: toText(data.other_limitations),
    does_cardio: toText(data.does_cardio),
    training_location: toText(data.training_location),
    training_willingness: toText(data.training_willingness),
    no_training_reason: toText(data.no_training_reason),
  }
}

// ── Hoofd component ───────────────────────────────────────────────────────────

export default function PublicIntakePage() {
  const [isMobile, setIsMobile] = useState(isMobileCheck())

  const initialPhase = (() => {
    try {
      const p = parseInt(new URLSearchParams(window.location.search).get('phase'))
      return p >= 0 && p <= 4 ? p : 0
    } catch { return 0 }
  })()

  const [phase, setPhase] = useState(initialPhase)
  // De 6 Weken Challenge stuurt na betaling direct hierheen met
  // ?session_id=cs_... Dan eerst duidelijk bevestigen dat de betaling gelukt
  // is; zonder dit zag de klant alleen het intakeformulier.
  const [toonBetaald, setToonBetaald] = useState(() => {
    try { return !!new URLSearchParams(window.location.search).get('session_id') } catch { return false }
  })
  const startNaBetaling = () => {
    setToonBetaald(false)
    // session_id uit de URL halen, zodat verversen niet opnieuw de bevestiging toont.
    try {
      const url = new URL(window.location.href)
      url.searchParams.delete('session_id')
      window.history.replaceState(null, '', url.pathname + url.search + url.hash)
    } catch { /* geen URL-API: niet erg */ }
    window.scrollTo(0, 0)
  }
  const [personalData, setPersonalData] = useState({})
  const [workoutData, setWorkoutData] = useState({})
  const [saving, setSaving]     = useState(false)
  const [errorType, setErrorType] = useState(null)
  // Gezet als deze intake zojuist een account heeft aangemaakt: dan vertellen
  // we dat de klant een mail krijgt om zijn wachtwoord in te stellen.
  // Bewaard op dit apparaat: de voedingsintake is een aparte pagina, en het
  // eindscherm moet de inloggegevens nog kunnen tonen.
  const [accountInfo, zetAccountInfo] = useState(() => { try { return JSON.parse(localStorage.getItem(ACCOUNT_KEY)) } catch { return null } })
  const setAccountInfo = (info) => {
    zetAccountInfo(info)
    try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(info)) } catch { /* alleen gemak */ }
  }
  const [intakeId, setIntakeId]   = useState(null)

  useEffect(() => {
    const h = () => setIsMobile(isMobileCheck())
    window.addEventListener('resize', h)
    return () => window.removeEventListener('resize', h)
  }, [])

  // ── Auto-save ──
  useEffect(() => {
    if (!personalData?.email || phase !== 1) return
    const t = setTimeout(async () => {
      try {
        const existing = await findClient(personalData.email)
        if (!existing) return
        const age = personalData.date_of_birth ? Math.floor((Date.now() - new Date(personalData.date_of_birth)) / 31557600000) : personalData.age || null
        await updateClient(existing.id, {
          first_name: personalData.first_name || null, last_name: personalData.last_name || null,
          phone: personalData.phone || null, gender: personalData.gender || null,
          date_of_birth: personalData.date_of_birth || null, age,
          height: personalData.height ? parseInt(personalData.height) : null,
          current_weight: personalData.current_weight ? parseFloat(personalData.current_weight) : null,
          target_weight: personalData.target_weight ? parseFloat(personalData.target_weight) : null,
          primary_goal: personalData.primary_goal || null,
          motivation: personalData.motivation || null,
          activity_level: personalData.activity_level || null,
          daily_steps: personalData.daily_steps || null,
          sleep_hours: personalData.sleep_hours ? parseFloat(personalData.sleep_hours) : null,
          stress_level: personalData.stress_level ? parseFloat(personalData.stress_level) : null,
          coaching_style_pref: personalData.coaching_style_pref || null,
          biggest_obstacle: personalData.biggest_obstacle || null,
          coaching_expectations: personalData.coaching_expectations || null,
          wat_werkte_eerder: personalData.wat_werkte_eerder || null,
          waarom_gestopt: personalData.waarom_gestopt || null,
        })
      } catch(e) { console.error('Auto-save failed:', e) }
    }, 800)
    return () => clearTimeout(t)
  }, [personalData, phase])

  // ══════════ DIRECT OPSLAAN + HERVATTEN VIA EMAIL ══════════
  // Elk antwoord wordt meteen bewaard (lokaal + server-concept per email), zodat
  // niemand z'n antwoorden kwijtraakt als 'ie halverwege stopt. Bij terugkomst +
  // email-invoer worden de eerdere antwoorden hersteld.
  const DRAFT_LS_KEY = 'myarc_intake_draft'
  const resumedRef = useRef(new Set())
  const [draftRestored, setDraftRestored] = useState(false)

  // 1) Herstel direct van dit apparaat (localStorage) bij binnenkomst.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_LS_KEY)
      if (!raw) return
      const d = JSON.parse(raw)
      if (d.personalData && Object.keys(d.personalData).length) setPersonalData(d.personalData)
      if (d.workoutData && Object.keys(d.workoutData).length) setWorkoutData(d.workoutData)
      const urlPhase = new URLSearchParams(window.location.search).get('phase')
      if (!urlPhase && typeof d.phase === 'number' && d.phase > 0) { setPhase(d.phase); setDraftRestored(true) }
    } catch {}
  }, [])

  // 2) Sla elke wijziging DIRECT op — lokaal (instant) + server-concept (per email, debounced).
  useEffect(() => {
    const hasAny = Object.keys(personalData || {}).length || Object.keys(workoutData || {}).length
    if (!hasAny) return
    try { localStorage.setItem(DRAFT_LS_KEY, JSON.stringify({ personalData, workoutData, phase })) } catch {}
    const email = (personalData?.email || '').trim().toLowerCase()
    if (!email.includes('@')) return
    const t = setTimeout(() => {
      supabase.rpc('save_intake_draft', { p_email: email, p_data: { personalData, workoutData }, p_phase: phase })
        .then(({ error }) => { if (error) console.warn('Draft opslaan mislukt:', error) })
    }, 700)
    return () => clearTimeout(t)
  }, [personalData, workoutData, phase])

  // 3) Hervat via email: zodra een geldig email herkend wordt, haal server-concept op
  //    en vul lege velden aan (overschrijft niet wat de bezoeker nu typt).
  useEffect(() => {
    const email = (personalData?.email || '').trim().toLowerCase()
    if (!email.includes('@') || resumedRef.current.has(email)) return
    resumedRef.current.add(email)
    supabase.rpc('get_intake_draft', { p_email: email }).then(({ data, error }) => {
      if (error || !Array.isArray(data) || !data.length) return
      const row = data[0]
      const srvP = row?.data?.personalData || {}
      const srvW = row?.data?.workoutData || {}
      if (!Object.keys(srvP).length && !Object.keys(srvW).length) return
      setPersonalData(prev => ({ ...srvP, ...prev }))
      setWorkoutData(prev => ({ ...srvW, ...prev }))
      if (typeof row.phase === 'number' && row.phase > phase) setPhase(row.phase)
      setDraftRestored(true)
    })
  }, [personalData?.email])

  // Herstel-melding automatisch verbergen na een paar seconden.
  useEffect(() => {
    if (!draftRestored) return
    const t = setTimeout(() => setDraftRestored(false), 6000)
    return () => clearTimeout(t)
  }, [draftRestored])

  // ── Phase 1 complete ──
  const handlePhase1Complete = async (data) => {
    setPersonalData(data)
    setSaving(true)
    setErrorType(null)
    console.log('🚀 handlePhase1Complete gestart voor:', data.email)
    console.log('📦 Data ontvangen:', {
      first_name: data.first_name,
      email: data.email,
      primary_goal: data.primary_goal,
      motivation: data.motivation,
      activity_level: data.activity_level,
      daily_steps: data.daily_steps,
      cooking_time: data.cooking_time,
      preferred_training_days: data.preferred_training_days,
      coaching_style_pref: data.coaching_style_pref,
      coaching_expectations: data.coaching_expectations,
      tdee: data.tdee,
      target_calories: data.target_calories,
    })
    try {
      let existingClient = null
      try {
        existingClient = await findClient(data.email)
      } catch (lookupError) { console.error('❌ Lookup error:', lookupError); setErrorType('SAVE_FAILED'); setSaving(false); return }
      // Nog geen account? Dan maken we het hier aan. Zo loopt iemand die
      // sneller betaalt dan de coach een account aanmaakt niet meer vast.
      let nieuwAccount = false
      if (!existingClient) {
        try {
          const r = await ensureClient({ email: data.email, first_name: data.first_name, last_name: data.last_name, phone: data.phone })
          existingClient = r?.client || null
          nieuwAccount = !!r?.created
          if (nieuwAccount) setAccountInfo({ email: data.email, wachtwoord: r?.wachtwoord || null })
        } catch (e) { console.error('❌ Account aanmaken mislukt:', e) }
      }
      if (!existingClient) { console.warn('⚠️ Geen account en aanmaken lukte niet:', data.email); setErrorType('ACCOUNT_FAILED'); setSaving(false); return }

      const clientId = existingClient.id
      console.log('✅ Client gevonden, id:', clientId, '— nu opslaan...')

      let updateError = null
      try { await updateClient(clientId, {
        first_name: data.first_name, last_name: data.last_name,
        phone: data.phone, gender: data.gender,
        date_of_birth: data.date_of_birth || null, age: data.age || null,
        height: data.height ? parseInt(data.height) : null,
        current_weight: data.current_weight ? parseFloat(data.current_weight) : null,
        start_weight: data.current_weight ? parseFloat(data.current_weight) : null,
        target_weight: data.target_weight ? parseFloat(data.target_weight) : null,
        goal_weight: data.target_weight ? parseFloat(data.target_weight) : null,
        primary_goal: data.primary_goal || null, goal: data.primary_goal || null,
        goal_urgency: data.goal_urgency ? String(data.goal_urgency) : null,
        goal_deadline: data.goal_deadline_date || null,
        goal_timeline: data.goal_timeline || null,
        motivation: data.motivation || null,
        current_body_fat: data.current_body_fat ? parseFloat(data.current_body_fat) : null,
        current_body_fat_2: data.current_body_fat_2 ? parseFloat(data.current_body_fat_2) : null,
        target_body_fat: data.target_body_fat ? parseFloat(data.target_body_fat) : null,
        activity_level: data.activity_level || null,
        daily_steps: data.daily_steps || null,
        work_schedule: data.week_schedule || null,
        // Het antwoord op "Wat voor werk doe je?" ontbrak in deze mapping,
        // waardoor clients.job_type leeg bleef terwijl de klant het wél had
        // ingevuld. Alleen schrijven als er iets is: anders zou een
        // heropgeslagen intake een bestaande waarde wissen.
        ...(data.job_type ? { job_type: data.job_type } : {}),
        // Kooktijd-vraag is weg (10 nov 2026): alleen schrijven als er een
        // antwoord is, anders wist een nieuwe intake de oude waarde.
        ...(data.cooking_time ? { cooking_time: ({ minimal: 20, low: 30, moderate: 60, high: 90 }[data.cooking_time] || null) } : {}),
        preferred_training_days: data.preferred_training_days || null,
        sleep_hours: data.sleep_hours ? parseFloat(data.sleep_hours) : null,
        stress_level: data.stress_level ? String(data.stress_level) : null,
        // Alleen bij 7+ gevraagd; daaronder leeg laten.
        stress_toelichting: (data.stress_level || 5) >= 7 ? (data.stress_toelichting?.trim() || null) : null,
        medical_conditions: data.medical_conditions || null,
        coaching_style_pref: data.coaching_style_pref || null,
        previous_coaching: data.previous_coaching || null,
        biggest_obstacle: data.biggest_obstacle || null,
        coaching_expectations: data.coaching_expectations || null,
        coaching_goals_extra: data.coaching_goals_extra || null,
        wat_werkte_eerder: data.wat_werkte_eerder || null,
        waarom_gestopt: data.waarom_gestopt || null,
        // Upgrade sep 2026. Deze mapping is de plek waar een nieuw veld
        // stilletjes verdwijnt als je 'm vergeet — zie job_type. Wie hier een
        // regel bijzet, moet 'm ook in ALLOWED_UPDATE_FIELDS van
        // api/public-intake.js zetten, anders filtert de server 'm er weer uit.
        quick_win_2weeks: data.quick_win_2weeks || null,
        motivation_verbatim: data.motivation_verbatim || null,
        agenda_toelichting: data.agenda_toelichting || null,
        eigen_blokken: data.eigen_blokken || null,
        // baseline gaat NIET mee in deze update: die hoort in een eigen rij
        // (client_baselines), zie de saveBaseline hieronder.
        muscle_goal_type: data.muscle_goal_type || null,
        muscle_focus_tags: data.muscle_focus_tags || null,
        lichaam_omschrijving: data.lichaam_omschrijving || null,
        fitness_doel_tags: data.fitness_doel_tags || null,
        has_weight_goal: data.has_weight_goal ?? null,
        coaching_goal_tags: data.coaching_goal_tags || null,
        tdee: data.tdee || null, target_calories: data.target_calories || null,
        calorie_target: data.target_calories || null,
        target_protein: data.target_protein || null,
        target_carbs: data.target_carbs || null, target_fat: data.target_fat || null,
        intake_completed: true, intake_completed_at: new Date().toISOString()
      }) } catch (e) { updateError = e }

      // Nulmeting apart wegschrijven. Bewust ná de client-update en in een
      // eigen try: mislukt dit, dan is de rest van de intake al veilig
      // opgeslagen en verliest de klant niets.
      if (data.baseline) {
        try { await saveBaseline(clientId, data.baseline, 'intake') }
        catch (e) { console.warn('Nulmeting opslaan mislukt:', e?.message) }
      }


      if (updateError) {
        console.error('❌ Update mislukt:', updateError)
        setErrorType('SAVE_FAILED'); setSaving(false); return
      }

      // training_time direct opslaan in user_workout_preferences (niet-blokkerend)
      if (tijdOfNull(data.training_time)) {
        const userId = existingClient.auth_user_id || clientId
        try {
          await supabase.from('user_workout_preferences').upsert({
            user_id: userId,
            training_time: tijdOfNull(data.training_time),
            default_days_per_week: trainingsFrequentie(data),
          }, { onConflict: 'user_id' })
          console.log('✅ training_time opgeslagen:', data.training_time)
        } catch (e) {
          console.warn('⚠️ training_time opslaan mislukt (niet-blokkerend):', e)
        }
      }

      // Coach een melding sturen dat de intake is ingevuld. Via de anon-veilige
      // RPC (leidt de coach server-side af uit de client) — dezelfde route als de
      // voedingsintake, want deze pagina draait publiek/anon. Niet-blokkerend.
      try {
        await supabase.rpc('create_intake_notification', {
          p_client_id: clientId,
          p_type: 'intake_completed',
          p_priority: 'high',
          p_title: `${data.first_name || existingClient.first_name || 'Een client'} heeft de intake ingevuld`,
          p_message: nieuwAccount
            ? 'Account automatisch aangemaakt via de intake. De onboarding-intake is ingevuld en klaar om te bekijken.'
            : 'De onboarding-intake is volledig ingevuld en klaar om te bekijken.',
          p_action_type: 'review_intake',
          p_action_data: { client_id: clientId },
        })
      } catch (notifyErr) {
        console.warn('⚠️ Coach-notificatie voor intake mislukt (intake zelf is opgeslagen):', notifyErr)
      }

      // Geen tussenscherm meer ("gegevens opgeslagen", account, knop): de
      // klant gaat direct door naar voeding, zodat de intake als één geheel
      // voelt. Inloggegevens staan op het eindscherm (phase 4).
      console.log('✅ Opgeslagen! Direct door naar voeding...')
      setIntakeId(clientId)
      try {
        localStorage.setItem('myarc_intake_email', personalData.email)
        // Fase 2 meteen vastleggen: wie later terugkomt, belandt niet weer
        // aan het begin van de gegevens.
        localStorage.setItem(DRAFT_LS_KEY, JSON.stringify({ personalData: data, workoutData, phase: 2 }))
      } catch {}
      window.location.href = '/nutritionintake'
      return
    } catch(e) { console.error('❌ Save exception:', e); setErrorType(detectErrorType(e) === 'NETWORK' ? 'NETWORK' : 'SAVE_FAILED') }
    setSaving(false)
  }

  // ── Training opslaan (gedeeld: autosave + afronden) ──
  // Schrijft naar user_workout_preferences (rijke data) ÉN spiegelt de kern
  // naar clients (waar de coach-modal 'm ook uit kan lezen). CHECKT nu de
  // upsert-error, zodat een mislukking niet meer stil verdwijnt.
  const persistWorkout = async (dataArg, { completed = false } = {}) => {
    const email = personalData.email || (() => { try { return localStorage.getItem('myarc_intake_email') } catch { return null } })()
    if (!email) return { ok: false, reason: 'NO_EMAIL' }
    const client = await findClient(email)
    if (!client) return { ok: false, reason: 'CLIENT_NOT_FOUND' }

    const prefs = buildWorkoutPrefs(dataArg, personalData)
    const payload = { user_id: client.auth_user_id || client.id, ...prefs }
    if (completed) { payload.workout_completed = true; payload.workout_completed_at = new Date().toISOString() }

    const { error } = await supabase
      .from('user_workout_preferences')
      .upsert(payload, { onConflict: 'user_id' })
    if (error) { console.error('❌ user_workout_preferences upsert:', error); return { ok: false, reason: 'SAVE_FAILED', error } }

    // Spiegel de kernvelden naar clients (fallback-bron voor de coach-modal).
    const bronContent = String(dataArg?.bron_content || '').trim().slice(0, 500)
    try {
      await updateClient(client.id, {
        training_experience: prefs.default_experience_level,
        workout_days_per_week: prefs.default_days_per_week,
        training_days: prefs.default_days_per_week,
        training_time: prefs.training_time,
        gym_name: prefs.gym_name,
        injuries: prefs.injuries,
        // Afsluitende open vraag. Alleen schrijven als er iets staat, anders
        // wist een tussentijdse autosave wat de klant net had getypt.
        ...(dataArg?.intake_slotwoord ? { intake_slotwoord: dataArg.intake_slotwoord } : {}),
        // Hoe de klant bij MY ARC kwam (drie vragen vlak voor het slotwoord,
        // keuzes in bronVragen.js). Zelfde regel: alleen meesturen als er een
        // waarde is. Staan ook in ALLOWED_UPDATE_FIELDS van api/public-intake.js.
        ...(dataArg?.bron_kanaal ? { bron_kanaal: dataArg.bron_kanaal } : {}),
        ...(bronContent ? { bron_content: bronContent } : {}),
        ...(dataArg?.bron_volgduur ? { bron_volgduur: dataArg.bron_volgduur } : {}),
      })
    } catch (e) { console.warn('clients spiegel-write mislukt (niet-blokkerend):', e?.message) }

    return { ok: true, clientId: client.id }
  }

  // Directe autosave van fase 3: elk training-antwoord wordt meteen bewaard
  // (debounced), niet pas bij afronden. Zo raakt niemand z'n antwoorden kwijt.
  useEffect(() => {
    if (phase !== 3) return
    const email = (personalData?.email || '').trim()
    if (!email.includes('@')) return
    if (!Object.keys(workoutData || {}).length) return
    const t = setTimeout(() => { persistWorkout(workoutData, { completed: false }) }, 900)
    return () => clearTimeout(t)
  }, [workoutData, phase])

  // ── Phase 3 complete ──
  const handlePhase3Complete = async (data) => {
    setWorkoutData(data)
    setSaving(true)
    setErrorType(null)
    try {
      const res = await persistWorkout(data, { completed: true })
      if (!res.ok) {
        setErrorType(res.reason === 'NO_EMAIL' ? 'NO_EMAIL'
          : res.reason === 'CLIENT_NOT_FOUND' ? 'CLIENT_NOT_FOUND'
          : (res.error && detectErrorType(res.error) === 'NETWORK') ? 'NETWORK'
          : 'SAVE_FAILED')
        setSaving(false); return
      }
      setPhase(4)
      try { localStorage.removeItem('myarc_intake_email') } catch {}
      // Intake compleet: de concepten laten klaarzetten op de server. Niet
      // wachten, niets tonen aan de klant; de coach krijgt een melding.
      // Volgorde (18 nov 2026): eerst het concept-trainingsplan (edge function
      // workout-bouwer), daarna het macro-voorstel en het concept-voedingsplan
      // (database-functie maak_intake_voedingsconcept): die rekent met het
      // aantal trainingen. Dit vervangt de aanroep van plan-bouwer hier; die
      // heeft opgeslagen macro's nodig en een nieuwe klant heeft die nog niet.
      if (res.clientId) {
        supabase.functions.invoke('workout-bouwer', { body: { client_id: res.clientId } })
          .then(r => r, e => console.warn('workout-bouwer niet gestart:', e?.message || e))
          // Elk vers concept langs de feedback van de coach (edge function concept-nakijker).
          .then(() => supabase.functions.invoke('concept-nakijker', { body: { client_id: res.clientId, soort: 'workout' } }).then(r => r, () => null))
          .then(() => supabase.rpc('maak_intake_voedingsconcept', { p_client: res.clientId }))
          .then(r => { if (r?.error || r?.data?.fout) console.warn('voedingsconcept niet gemaakt:', r?.error?.message || r?.data?.fout) },
                e => console.warn('voedingsconcept niet gestart:', e?.message || e))
          // Eigen maaltijden uit de intake in het concept (edge function intake-maaltijden), daarna pas nakijken.
          .then(() => supabase.functions.invoke('intake-maaltijden', { body: { client_id: res.clientId } }).then(r => r, () => null))
          .then(() => supabase.functions.invoke('concept-nakijker', { body: { client_id: res.clientId, soort: 'voeding' } }).then(r => r, () => null))
      }
    } catch(e) { console.error('Save workout failed:', e); setErrorType(detectErrorType(e) === 'NETWORK' ? 'NETWORK' : 'SAVE_FAILED') }
    setSaving(false)
  }

  const phases = [
    { id: 'video',     label: 'INTRO' },
    { id: 'personal',  label: 'GEGEVENS' },
    { id: 'nutrition', label: 'VOEDING' },
    { id: 'workout',   label: 'TRAINING' },
    { id: 'done',      label: 'KLAAR' },
  ]

  if (toonBetaald) return <BetalingGelukt onStart={startNaBetaling} />

  return (
    <div style={{ minHeight: '100vh', background: '#000' }}>

      {/* Herstel-melding: eerdere antwoorden teruggezet. */}
      {draftRestored && (
        <div style={{
          position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 9999,
          display: 'flex', alignItems: 'center', gap: '0.5rem', maxWidth: '92vw',
          background: '#10b981', color: '#fff', padding: '0.55rem 0.9rem', borderRadius: 10,
          fontSize: '0.8rem', fontWeight: 700, boxShadow: '0 6px 20px rgba(0,0,0,0.4)',
        }}>
          <span>✓ Je eerdere antwoorden zijn hersteld. Je gaat verder waar je gebleven was.</span>
          <button onClick={() => setDraftRestored(false)} style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', fontWeight: 900, fontSize: '1rem', lineHeight: 1, flexShrink: 0 }}>×</button>
        </div>
      )}

      {/* ── Header ── */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 50,
        background: '#000', borderBottom: '1px solid rgba(255,255,255,0.06)',
        padding: isMobile ? '0.7rem 1rem' : '0.8rem 1.5rem',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between'
      }}>
        <img src="/ma-logo-header.png" alt="MY ARC" style={{ height: isMobile ? 20 : 24, width: 'auto', display: 'block' }} />
        <div style={{ fontSize: '0.48rem', fontWeight: 700, color: 'rgba(255,255,255,0.2)', letterSpacing: '0.1em', textTransform: 'uppercase' }}>Intake Formulier</div>
      </div>

      {/* ── Tabs ── */}
      <div style={{
        position: 'sticky', top: isMobile ? '41px' : '49px', zIndex: 40,
        background: '#000', borderBottom: '1px solid rgba(255,255,255,0.06)',
        display: 'flex'
      }}>
        {phases.map((p, i) => {
          const isActive    = phase === i
          const isCompleted = phase > i
          return (
            <div key={p.id} style={{
              flex: 1, padding: isMobile ? '0.55rem 0' : '0.6rem 0',
              textAlign: 'center', position: 'relative',
              cursor: 'default'
            }}>
              <div style={{
                fontSize: isMobile ? '0.42rem' : '0.45rem',
                fontWeight: isActive ? 800 : 600,
                color: isActive ? '#fff' : isCompleted ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.18)',
                textTransform: 'uppercase', letterSpacing: '0.07em',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.2rem'
              }}>
                {isCompleted && <span style={{ fontSize: '0.4rem' }}>✓</span>}
                {p.label}
              </div>
              {isActive && (
                <div style={{
                  position: 'absolute', bottom: 0, left: '15%', right: '15%',
                  height: '2px', background: 'linear-gradient(90deg, #fff, #fff)',
                  borderRadius: '1px 1px 0 0'
                }} />
              )}
            </div>
          )
        })}
      </div>

      {/* ── Phase 0: Intro + video ── */}
      {phase === 0 && (
        <div style={{ maxWidth: '520px', margin: '0 auto', padding: isMobile ? '2rem 1rem 3rem' : '3rem 1.25rem 4rem' }}>

          {/* Titel */}
          <div style={{ marginBottom: isMobile ? '1.5rem' : '2rem' }}>
            <div style={{ fontSize: isMobile ? '1.4rem' : '1.6rem', fontWeight: 900, color: '#fff', lineHeight: 1.15, marginBottom: '0.5rem', letterSpacing: '-0.02em' }}>
              Welkom bij MY ARC
            </div>
            <div style={{ fontSize: isMobile ? '0.7rem' : '0.75rem', color: 'rgba(255,255,255,0.45)', fontWeight: 700, lineHeight: 1.6 }}>
              Bekijk dit korte filmpje voordat je begint. Daarna vul je het formulier in zodat we het perfecte plan voor je kunnen maken.
            </div>
          </div>

          {/* Video block — YouTube embed */}
          <div style={{
            aspectRatio: '16/9',
            background: '#000',
            border: '1px solid rgba(255,255,255,0.06)',
            marginBottom: isMobile ? '1.25rem' : '1.5rem',
            position: 'relative', overflow: 'hidden',
          }}>
            {/* Gouden top-accent over de iframe */}
            <div style={{
              position: 'absolute', top: 0, left: 0, right: 0, height: '2px', zIndex: 2,
              background: 'linear-gradient(90deg, #fff, rgba(255,255,255,0.3), transparent)',
              pointerEvents: 'none',
            }} />
            <iframe
              src="https://www.youtube.com/embed/zVLeOFluGMM?rel=0&modestbranding=1&playsinline=1"
              title="MY ARC intake intro"
              loading="lazy"
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              style={{
                position: 'absolute', inset: 0,
                width: '100%', height: '100%', border: 0,
              }}
            />
          </div>

          {/* Beginnen knop */}
          <button onClick={() => setPhase(1)} style={{
            width: '100%', padding: isMobile ? '0.9rem' : '0.95rem',
            background: 'linear-gradient(90deg, #fff, #fff)',
            border: 'none', borderRadius: '0',
            color: '#000', fontSize: isMobile ? '0.8rem' : '0.85rem',
            fontWeight: 800, letterSpacing: '0.04em',
            cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent'
          }}
            onTouchStart={e => e.currentTarget.style.opacity = '0.85'}
            onTouchEnd={e => e.currentTarget.style.opacity = '1'}
          >
            BEGINNEN →
          </button>
        </div>
      )}

      {/* ── Phase 1: Persoonlijke gegevens ── */}
      {phase === 1 && (
        <div style={{ maxWidth: '600px', margin: '0 auto' }}>
          <IntakePhase1 data={personalData} onChange={setPersonalData} onComplete={handlePhase1Complete} isMobile={isMobile}
            onAccount={(r) => { if (r?.created) setAccountInfo({ email: r.client?.email || personalData.email, wachtwoord: r?.wachtwoord || null }) }} />
          {saving && (
            <div style={{ padding: '0.75rem 1rem', borderTop: '1px solid rgba(255,255,255,0.04)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ width: '12px', height: '12px', border: '2px solid rgba(255,255,255,0.15)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.8s linear infinite', flexShrink: 0 }} />
              <span style={{ fontSize: '0.6rem', color: 'rgba(255,255,255,0.6)', fontWeight: 700 }}>Opslaan...</span>
            </div>
          )}
          {errorType && (
            <ErrorHelper type={errorType} isMobile={isMobile} onDismiss={() => setErrorType(null)} onRetry={errorType === 'SAVE_FAILED' || errorType === 'NETWORK' ? () => { setErrorType(null) } : null} />
          )}
        </div>
      )}

      {/* ── Phase 2: Tussenstap voeding ── */}
      {phase === 2 && (
        <div style={{ maxWidth: '520px', margin: '0 auto', padding: isMobile ? '2rem 1rem 3rem' : '3rem 1.25rem 4rem' }}>
          {/* Alleen nog zichtbaar bij hervatten; normaal gaat fase 1 direct door naar /nutritionintake. */}
          <div style={{ marginTop: '1.5rem', marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.4rem' }}>
              <div style={{ width: '20px', height: '20px', borderRadius: '50%', background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <span style={{ fontSize: '0.55rem', color: '#10b981' }}>✓</span>
              </div>
              <div style={{ fontSize: isMobile ? '0.9rem' : '0.95rem', fontWeight: 800, color: '#10b981' }}>Gegevens opgeslagen</div>
            </div>
            <div style={{ fontSize: isMobile ? '0.65rem' : '0.68rem', color: 'rgba(255,255,255,0.3)', lineHeight: 1.6, paddingLeft: '1.6rem' }}>
              Nu gaan we je voedingsvoorkeuren doorlopen. Dit duurt ongeveer 3 minuten.
            </div>
          </div>

          <button onClick={() => {
            try { localStorage.setItem('myarc_intake_email', personalData.email) } catch {}
            window.location.href = '/nutritionintake'
          }} style={{
            width: '100%', padding: isMobile ? '0.9rem' : '0.95rem',
            background: 'linear-gradient(90deg, #fff, #fff)',
            border: 'none', borderRadius: '0',
            color: '#000', fontSize: isMobile ? '0.8rem' : '0.85rem',
            fontWeight: 800, letterSpacing: '0.04em',
            cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            marginBottom: '0.5rem'
          }}>
            VOEDINGSVOORKEUREN →
          </button>

          <button onClick={() => setPhase(3)} style={{
            width: '100%', padding: '0.55rem',
            background: 'transparent', border: '1px solid rgba(255,255,255,0.06)',
            color: 'rgba(255,255,255,0.25)', fontSize: '0.58rem', fontWeight: 600,
            cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            fontFamily: 'inherit'
          }}>
            Voeding al ingevuld? Ga naar training →
          </button>
        </div>
      )}

      {/* ── Phase 3: Training ── */}
      {phase === 3 && (
        <div style={{ maxWidth: '600px', margin: '0 auto' }}>
          <IntakePhase3 data={workoutData} onChange={setWorkoutData} onComplete={handlePhase3Complete} clientEmail={personalData.email} personalData={personalData} isMobile={isMobile} />

          {saving && (
            <div style={{ padding: '0.75rem 1rem', borderTop: '1px solid rgba(255,255,255,0.04)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ width: '12px', height: '12px', border: '2px solid rgba(255,255,255,0.15)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.8s linear infinite', flexShrink: 0 }} />
              <span style={{ fontSize: '0.6rem', color: 'rgba(255,255,255,0.6)', fontWeight: 700 }}>Opslaan...</span>
            </div>
          )}
          {errorType && (
            <ErrorHelper type={errorType} isMobile={isMobile} onDismiss={() => setErrorType(null)} onRetry={errorType === 'SAVE_FAILED' || errorType === 'NETWORK' ? () => setErrorType(null) : null} />
          )}
        </div>
      )}

      {/* ── Phase 4: Klaar ── */}
      {phase === 4 && (
        <div style={{ maxWidth: '520px', margin: '0 auto', padding: isMobile ? '3rem 1rem 4rem' : '4rem 1.25rem 5rem', textAlign: 'center' }}>

          {/* Check */}
          <div style={{ width: '52px', height: '52px', borderRadius: '50%', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem' }}>
            <span style={{ fontSize: '1.2rem', color: '#fff' }}>✓</span>
          </div>

          <div style={{ fontSize: isMobile ? '1.4rem' : '1.6rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em', marginBottom: '0.4rem' }}>
            Alles ingevuld{personalData.first_name ? `, ${personalData.first_name}` : ''}!
          </div>
          <div style={{ fontSize: isMobile ? '0.68rem' : '0.72rem', color: 'rgba(255,255,255,0.35)', lineHeight: 1.6, marginBottom: '2rem' }}>
            Je coach heeft nu alle informatie om jouw persoonlijke plan te maken.
          </div>

          {/* Inloggen */}
          <div style={{ marginBottom: '1.5rem', padding: '1rem', borderRadius: 16, border: '1px solid rgba(255,255,255,0.15)', textAlign: 'left' }}>
            <div style={{ fontSize: '1rem', fontWeight: 900, color: '#fff', marginBottom: '0.75rem' }}>Inloggen op de app</div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.5rem 0', borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: '0.85rem' }}>
              <span style={{ fontWeight: 700, color: 'rgba(255,255,255,0.6)' }}>E-mail</span>
              <strong style={{ color: '#fff', minWidth: 0, overflowWrap: 'anywhere', textAlign: 'right' }}>{accountInfo?.email || personalData.email}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.5rem 0', borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: '0.85rem' }}>
              <span style={{ fontWeight: 700, color: 'rgba(255,255,255,0.6)' }}>Wachtwoord</span>
              {accountInfo?.wachtwoord
                ? <strong style={{ color: '#fff', fontFamily: 'ui-monospace, monospace' }}>{accountInfo.wachtwoord}</strong>
                : <span style={{ fontWeight: 700, color: '#fff', textAlign: 'right' }}>Je eigen wachtwoord. Vergeten? Kies op het inlogscherm voor wachtwoord vergeten.</span>}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
              {APP_LINKS.map(([naam, url]) => (
                <a key={naam} href={url} target="_blank" rel="noopener noreferrer" style={{ flex: 1, padding: '0.85rem 0.5rem', borderRadius: 12, background: '#fff', color: '#000', fontSize: '0.85rem', fontWeight: 900, textAlign: 'center', textDecoration: 'none' }}>
                  {naam}
                </a>
              ))}
            </div>
          </div>

          {/* Missie kaart */}
          {(personalData.primary_goal || personalData.motivation) && (
            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', marginBottom: '1.5rem', textAlign: 'left', overflow: 'hidden' }}>
              <div style={{ padding: '0.5rem 0.85rem', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ fontSize: '0.4rem', fontWeight: 800, color: 'rgba(255,255,255,0.4)', letterSpacing: '0.1em' }}>JOUW MISSIE</div>
              </div>
              {personalData.primary_goal && (
                <div style={{ padding: '0.65rem 0.85rem', borderBottom: personalData.motivation ? '1px solid rgba(255,255,255,0.04)' : 'none', display: 'flex', gap: '1rem', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: '0.4rem', color: 'rgba(255,255,255,0.2)', fontWeight: 600, marginBottom: '0.15rem' }}>DOEL</div>
                    <div style={{ fontSize: isMobile ? '0.85rem' : '0.9rem', fontWeight: 800, color: '#fff' }}>
                      {GOAL_LABELS[personalData.primary_goal] || personalData.primary_goal}
                    </div>
                  </div>
                  {personalData.target_weight && (
                    <>
                      <div style={{ width: '1px', height: '28px', background: 'rgba(255,255,255,0.06)' }} />
                      <div>
                        <div style={{ fontSize: '0.4rem', color: 'rgba(255,255,255,0.2)', fontWeight: 600, marginBottom: '0.15rem' }}>STREEF</div>
                        <div style={{ fontSize: isMobile ? '0.85rem' : '0.9rem', fontWeight: 800, color: '#fff' }}>{personalData.target_weight} kg</div>
                      </div>
                    </>
                  )}
                </div>
              )}
              {personalData.motivation && (
                <div style={{ padding: '0.6rem 0.85rem' }}>
                  <div style={{ fontSize: '0.4rem', color: 'rgba(255,255,255,0.2)', fontWeight: 600, marginBottom: '0.2rem' }}>MOTIVATIE</div>
                  <div style={{ fontSize: isMobile ? '0.65rem' : '0.68rem', color: 'rgba(255,255,255,0.4)', fontStyle: 'italic', lineHeight: 1.5 }}>"{personalData.motivation}"</div>
                </div>
              )}
            </div>
          )}

          {/* Wat nu */}
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.04)', paddingTop: '1rem', marginBottom: '1.5rem' }}>
            <div style={{ fontSize: '0.45rem', fontWeight: 700, color: 'rgba(255,255,255,0.2)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.35rem' }}>WAT NU?</div>
            <div style={{ fontSize: isMobile ? '0.68rem' : '0.72rem', color: 'rgba(255,255,255,0.4)', lineHeight: 1.6 }}>
              Je coach neemt contact met je op om de intake call in te plannen.
            </div>
          </div>

          <div style={{ fontSize: '0.42rem', color: 'rgba(255,255,255,0.15)', fontWeight: 700, letterSpacing: '0.1em' }}>
            MY ARC · TRANSFORM YOUR LIFE
          </div>
        </div>
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}

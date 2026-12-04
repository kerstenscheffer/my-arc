// src/coach/tabs/client-info/IntakeSummaryModal.jsx
// Read-only viewer voor de 3 delen van de publieke intake (/myintake):
//   1. Persoonlijk  -> velden uit de `clients` tabel (deel 1)
//   2. Voeding      -> voedings-velden uit de `clients` tabel (deel 2)
//   3. Training     -> `user_workout_preferences` tabel (deel 3)
// Plus twee tabs die geen intake-deel zijn: de Agenda (de week zoals hij eruit
// komt) en Plan (het voorstel uit `client_plan_proposals`, wel bewerkbaar).
//
// Zwevend venster, net als het logboek in Coach Command: geen gedimde
// achtergrond, dus je kunt doorwerken op de pagina erachter, en je kunt hem
// verslepen, vergroten en inklappen. Je leest een intake naast je werk, niet
// in plaats daarvan.
import { spierNamen } from '../../../modules/public-intake/spierFocus'
import { useState, useEffect } from 'react'
import { createPortal } from '../../../client/paginaPortal'
import { BASELINE_VRAGEN } from '../../../modules/public-intake/baselineVragen'
import { BRON_KANAAL_LABELS, BRON_VOLGDUUR_LABELS } from '../../../modules/public-intake/bronVragen'
import { X, User, Utensils, Dumbbell, Clock, CalendarDays, ExternalLink, FileText, GripVertical, Minus, Maximize2, ChevronDown } from 'lucide-react'
import { useModalHost } from '../../ModalHost'
import useZwevendVenster from '../../../components/useZwevendVenster'
import ClientAgendaView from '../../../modules/client-agenda/ClientAgendaView'
import PlanVoorstelTab from './PlanVoorstelTab'
import { intakeLichaamFotos } from '../../../modules/coach-command-center/utils/intakeLichaam'
import { MAALTIJD_CONFIG } from '../../../modules/nutrition-intake/components/nutrition-flow/EatPatternFlow'

const GREEN = '#10b981'

// ---- waarde-formatters -----------------------------------------------------

const humanize = (v) =>
  String(v)
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase())

const MAPS = {
  gender: { male: 'Man', female: 'Vrouw' },
  goal: {
    fat_loss: 'Vetverlies',
    muscle_gain: 'Spieropbouw',
    recomp: 'Recompositie',
    general_fitness: 'Algemene fitness'
  },
  muscle_goal_type: { lean: 'Lean', muscular: 'Gespierd', big: 'Massa', shredded: 'Shredded' },
  goal_timeline: { 3: '3 maanden', 6: '6 maanden', 12: '12 maanden', no_rush: 'Geen haast' },
  activity_level: {
    sedentary: 'Zittend werk',
    lightly_active: 'Licht actief',
    moderately_active: 'Matig actief',
    very_active: 'Zeer actief'
  },
  // De zin erachter is precies wat de klant in de intake koos. Alleen
  // "6.000 – 8.000" tonen laat de coach zelf invullen wat dat betekent,
  // en juist die duiding is waarom de vraag zo gesteld is.
  daily_steps: {
    '4000_6000': '4.000 – 6.000 · zit veel',
    '6000_8000': '6.000 – 8.000 · loopt regelmatig, zit ook veel',
    '8000_10000': '8.000 – 10.000 · loopt meer dan hij zit',
    '10000_plus': '10.000+ · loopt de hele dag door',
  },
  coaching_style: {
    direct: 'Direct',
    motivating: 'Motiverend',
    data_driven: 'Data-gedreven',
    relaxed: 'Relaxed'
  },
  experience: { beginner: 'Beginner', intermediate: 'Gevorderd', advanced: 'Ervaren' },
  willingness: { starting: 'Wil beginnen', already: 'Traint al', no: 'Traint niet' },
  location: { gym: 'Sportschool', home: 'Thuis', both: 'Beide' },
  yes_no_soms: { yes: 'Ja', sometimes: 'Soms', no: 'Nee', maybe: 'Misschien' },
  split: {
    full_body: 'Full body',
    ppl: 'Push / Pull / Legs',
    push_pull_legs: 'Push / Pull / Legs',
    upper_lower: 'Upper / Lower',
    bro_split: 'Bro split',
    no_preference: 'Coach bepaalt',
    anders: 'Iets anders'
  },
  // Gevorderden (intermediate) kregen in CurrentTrainingFlow andere, gewone
  // woorden dan ervaren sporters. Toon wat de klant zelf zag.
  splitSimpel: {
    full_body: 'Alles in één sessie (full body)',
    upper_lower: 'Boven- en onderlichaam (upper / lower)',
    bro_split: 'Per spiergroep apart (bro split)',
    no_preference: 'Geen vaste structuur'
  },
  days: { ma: 'Ma', di: 'Di', wo: 'Wo', do: 'Do', vr: 'Vr', za: 'Za', zo: 'Zo' }
}

const fmtMap = (map) => (v) => map[v] ?? humanize(v)
const fmtBool = (v) => (v ? 'Ja' : 'Nee')
// Eigen weekblokken: "yoga — vrijdag 10:00-11:00", één per regel.
const DAG_VOLUIT = { ma: 'maandag', di: 'dinsdag', wo: 'woensdag', do: 'donderdag', vr: 'vrijdag', za: 'zaterdag', zo: 'zondag' }
const fmtBlokken = (v) => {
  if (!Array.isArray(v) || !v.length) return null
  return v.map(b => `${b.naam}: ${DAG_VOLUIT[b.dag] || b.dag} ${b.start}-${b.eind}`).join('\n')
}
const fmtArr = (map) => (v) =>
  (Array.isArray(v) ? v : [v]).map((x) => (map ? map[x] ?? humanize(x) : humanize(x))).join(', ')
const fmtDate = (v) => {
  try {
    return new Date(v).toLocaleDateString('nl-NL', { day: '2-digit', month: 'long', year: 'numeric' })
  } catch {
    return String(v)
  }
}
const fmtNum = (unit) => (v) => `${v}${unit ? ' ' + unit : ''}`
// De intake slaat "Maakt me niet uit — coach bepaalt" op als 0 trainingsdagen.
// Dat is een antwoord, geen nul: zo tonen, anders lijkt het alsof de klant
// niet wil trainen.
const fmtDagenPerWeek = (v) => (Number(v) === 0 ? 'Maakt me niet uit, coach bepaalt' : `${v} x`)

const isEmpty = (v) =>
  v === null ||
  v === undefined ||
  v === '' ||
  (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0)

// ---- voedingsintake (nutrition_preferences) --------------------------------

const N = {
  // Zelfde woorden als de klant in de intake zag (PracticalFlow GUIDANCE_OPTIONS).
  guidance: { strict: 'Strak voedingsplan', flexible: 'Plan met targets en flexibiliteit', free: 'Alleen richtlijnen' },
  // Zelfde woorden als in de intake (PracticalFlow KANT_EN_KLAAR_OPTIES).
  kantEnKlaar: { nee: 'Nee, ik kook zelf', paar_keer: 'Ja, een paar keer per week', elke_werkdag: 'Ja, elke werkdag' },
  budget: { '30-40': '€30–40 p/w', '40-60': '€40–60 p/w', '60-80': '€60–80 p/w', '80+': '€80+ p/w' },
  cooking: { graag: 'Kookt graag', neutraal: 'Neutraal', niet_graag: 'Kookt niet graag' },
  diet: { geen: 'Geen', vegetarisch: 'Vegetarisch', veganistisch: 'Veganistisch', halal: 'Halal', pescotarisch: 'Pescotarisch' },
  supps: { ja_graag: 'Ja, graag', basics: 'Alleen de basics', liever_niet: 'Liever niet', nee: 'Nee' },
  cheat: { nooit: 'Nooit', '1x_week': '1x per week', weekend: 'In het weekend', als_nodig: 'Als nodig' },
  social: { zelden: 'Zelden', '1x_week': '1x per week', vaker: 'Vaker' },
  jbn: { ja: 'Ja', beetje: 'Een beetje', nee: 'Nee' },
  jsn: { ja: 'Ja', soms: 'Soms', nee: 'Nee' },
  jn: { ja: 'Ja', nee: 'Nee' },
}

// Vat het gekozen eetpatroon per maaltijd samen tot één leesbare regel
// (sub-items + zelf-getypte items + vrije tekst).
const mealSummary = (w, meal) => {
  if (!w || typeof w !== 'object') return undefined
  const asArr = (x) => Array.isArray(x) ? x : (x && typeof x === 'object' ? Object.values(x) : [])
  // Namen zoals de klant ze zag (uit de intake-config), niet de interne ids.
  // Eigen items staan in de subs als "<cat>_custom_<tekst>": die slaan we daar
  // over, want de tekst zelf komt uit `_custom`.
  const label = {}
  ;(MAALTIJD_CONFIG[meal]?.categories || []).forEach(c => {
    label[c.id] = c.label
    c.subs.forEach(sub => { label[sub.id] = sub.label })
  })
  const subs = asArr(w[`${meal}_subs`]).filter(id => !String(id).includes('_custom_'))
  const parts = [
    ...subs.map(id => label[id] || humanize(String(id || '').replace(/_/g, ' ').trim())),
    ...asArr(w[`${meal}_custom`]).flat().map(x => String(x || '').trim()),
    ...asArr(w[`${meal}_text`]).map(x => String(x || '').trim()),
  ].filter(Boolean)
  const uniq = [...new Set(parts)]
  return uniq.length ? uniq.join(', ') : undefined
}

// nutrition_preferences (geneste JSONB) → platte keys voor de renderer.
// Alleen niet-lege waarden, zodat ze de clients-kolommen niet per ongeluk wissen.
function flattenNp(np) {
  if (!np) return {}
  const out = {}
  const put = (k, v) => { if (!isEmpty(v)) out[k] = v }
  const gl = np.guidance_level || {}, lc = np.life_context || {}, al = np.allergens || {}
  const ms = np.meal_schedule || {}, pi = np.practical_info || {}
  const sp = np.supplement_preferences || {}, cm = np.cheat_meals || {}, w = np.wishes || {}
  put('intake_guidance_level', gl.guidance_level)
  put('intake_num_meals', ms.num_meals)
  put('intake_weekly_budget', lc.weekly_budget)
  put('intake_cooking_preference', lc.cooking_preference)
  put('intake_diet_preference', al.diet_preference)
  put('intake_allergens_full', al.selected_allergens)
  put('intake_allergens_limited', al.intolerances)
  put('intake_allergens_custom', al.custom_allergens)
  put('intake_niet_lekker', w.niet_lekker)
  put('intake_niet_lekker_overig', w.niet_lekker_overig)
  put('intake_absoluut_niet', w.absoluut_niet)
  put('intake_wat_werkte', w.wat_werkte)
  put('intake_wat_werkte_toelichting', w.wat_werkte_toelichting)
  put('intake_macros_kennis', pi.macros_kennis)
  put('intake_calorieen_geteld', pi.calorieen_geteld)
  put('intake_plan_gevolgd', pi.plan_gevolgd)
  // Variatie per maaltijd → direct de planstructuur (1 / 2 / 7 gerechten).
  if (pi.variatie_per_maaltijd) {
    const tekst = { vast: 'Vast: 1 gerecht, elke dag hetzelfde', afwisselen: 'Afwisselen: 2 gerechten om en om', variatie: 'Variatie: 7 gerechten, elke dag anders' }
    const naam = { ontbijt: 'Ontbijt', lunch: 'Lunch', diner: 'Avondeten', snack: 'Snacks' }
    // Vaste volgorde: jsonb bewaart de sleutels niet in de volgorde van de dag.
    put('intake_variatie', ['ontbijt', 'lunch', 'diner', 'snack']
      .filter(k => pi.variatie_per_maaltijd[k])
      .map(k => `${naam[k]}: ${tekst[pi.variatie_per_maaltijd[k]] || pi.variatie_per_maaltijd[k]}`).join('\n') || null)
  }
  // Kant-en-klare maaltijden (Prep My Meal) in het plan, sinds 20 nov 2026.
  put('intake_kant_en_klaar', pi.kant_en_klaar)
  put('intake_supps', sp.openness)
  put('intake_supps_huidige', sp.huidige)
  put('intake_wat_werkt_goed', np.wat_werkt_goed)
  put('intake_eerder_geprobeerd', (np.current_habits || {}).eerder_geprobeerd)
  // Wat er per maaltijdmoment goed werkt, op één regel per moment.
  put('intake_werkt_per_moment', Object.entries((np.current_habits || {}).per_moment || {})
    .map(([k, v]) => (v?.werkt_goed ? `${k}: ${v.werkt_goed}` : null))
    .filter(Boolean).join('\n') || null)
  put('intake_voeding_screenshots', np.voeding_screenshots)
  // "Wat eet je nu op dagelijkse basis?": vrije tekst per moment, plus wat
  // er volgens de klant goed aan werkt. Stond wel in de database maar werd
  // nergens getoond.
  const ch = np.current_habits || {}, pm = ch.per_moment || {}
  ;['ontbijt', 'lunch', 'diner', 'snack'].forEach(k => {
    put(`intake_nu_${k}`, ch[k])
    put(`intake_nu_${k}_werkt`, pm[k]?.werkt_goed)
  })
  put('intake_nu_extras', (ch.extras || []).filter(Boolean).join('\n') || null)
  // Eigen macro targets van de klant (sinds 10 nov 2026).
  const mt = ch.macro_targets
  if (mt?.heeft === 'nee') put('intake_macro_targets', 'Nee, heeft geen eigen targets')
  else if (mt?.heeft === 'ja') {
    const delen = [
      mt.kcal && `${mt.kcal} kcal`,
      mt.eiwit && `${mt.eiwit} g eiwit`,
      mt.koolhydraten && `${mt.koolhydraten} g koolhydraten`,
      mt.vet && `${mt.vet} g vet`,
    ].filter(Boolean)
    put('intake_macro_targets', delen.length ? delen.join(' · ') : 'Ja, maar geen getallen ingevuld')
  }
  put('intake_cheat', cm.frequency)
  put('intake_sociaal', cm.social_frequency)
  put('intake_ontbijt', mealSummary(w, 'ontbijt'))
  put('intake_lunch', mealSummary(w, 'lunch'))
  put('intake_diner', mealSummary(w, 'diner'))
  put('intake_snack_lekker', mealSummary(w, 'snack'))
  put('tdee', np.tdee)
  put('target_calories', np.calorie_target)
  put('intake_surplus', np.surplus)
  return out
}

// ---- veld-definities per deel ---------------------------------------------


// ── Nulmeting ───────────────────────────────────────────────────────────────
// Eén rij per meetmoment, vijf schalen naast elkaar. Zo leg je de intake en
// een hermeting letterlijk onder elkaar en zie je in één oogopslag wat er is
// veranderd. Verschil t.o.v. de vorige meting staat erachter.
function Nulmeting({ metingen, isMobile }) {
  if (!metingen?.length) return null
  const datum = (d) => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <div style={{ marginBottom: '1.25rem' }}>
      <div style={{
        fontSize: '0.52rem', fontWeight: 800, color: 'rgba(255,255,255,0.35)',
        textTransform: 'uppercase', letterSpacing: '0.09em', marginBottom: '0.5rem',
      }}>
        Nulmeting
      </div>

      {metingen.map((m, i) => {
        const vorige = metingen[i + 1]
        return (
          <div key={m.id} style={{
            marginBottom: '0.7rem', padding: isMobile ? '0.7rem' : '0.8rem 0.9rem',
            background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 12,
          }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: '0.6rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 900, color: '#fff' }}>{datum(m.measured_at)}</span>
              <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'rgba(255,255,255,0.35)' }}>
                {m.bron === 'hermeting' ? 'hermeting' : 'bij de intake'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${isMobile ? 3 : 5}, 1fr)`, gap: 6 }}>
              {BASELINE_VRAGEN.map(v => {
                const w = m[v.veld]
                const delta = vorige && w != null && vorige[v.veld] != null ? w - vorige[v.veld] : null
                return (
                  <div key={v.veld} style={{ textAlign: 'center', padding: '0.5rem 0.2rem', background: 'rgba(255,255,255,0.04)', borderRadius: 10 }}>
                    <div style={{ fontSize: '1.25rem', fontWeight: 900, color: w == null ? 'rgba(255,255,255,0.2)' : '#fff', lineHeight: 1 }}>
                      {w ?? '—'}
                    </div>
                    {delta != null && delta !== 0 && (
                      <div style={{ fontSize: '0.6rem', fontWeight: 800, marginTop: 2, color: delta > 0 ? '#10b981' : '#ef4444' }}>
                        {delta > 0 ? `+${delta}` : delta}
                      </div>
                    )}
                    <div style={{ fontSize: '0.55rem', fontWeight: 700, color: 'rgba(255,255,255,0.3)', marginTop: 3, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {v.kort}
                    </div>
                  </div>
                )
              })}
            </div>

            {m.toelichting && (
              <div style={{ marginTop: '0.6rem', fontSize: '0.82rem', color: 'rgba(255,255,255,0.75)', lineHeight: 1.55, fontStyle: 'italic' }}>
                "{m.toelichting}"
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Screenshots uit een voedingsapp ─────────────────────────────────────────
// Klein in de lijst, klik voor volledig scherm: de getallen op zo'n screenshot
// zijn op 80 pixels onleesbaar.
function Screenshots({ urls, isMobile }) {
  const [groot, setGroot] = useState(null)
  if (!urls?.length) return null
  return (
    <div style={{ marginBottom: '1.25rem' }}>
      <div style={{
        fontSize: '0.62rem', fontWeight: 900, color: 'rgba(255,255,255,0.35)',
        textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '0.6rem',
      }}>
        Screenshots voedingsapp
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {urls.map((u, i) => (
          <button key={i} onClick={() => setGroot(u)} style={{ padding: 0, border: '1px solid rgba(255,255,255,0.15)', background: 'none', cursor: 'zoom-in', lineHeight: 0 }}>
            <img src={u} alt={`screenshot ${i + 1}`} style={{ width: isMobile ? 84 : 104, height: isMobile ? 84 : 104, objectFit: 'cover', display: 'block' }} />
          </button>
        ))}
      </div>
      {groot && createPortal(
        <div onClick={() => setGroot(null)} style={{
          position: 'fixed', inset: 0, zIndex: 2147483600,
          background: 'rgba(0,0,0,0.95)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: '1.5rem', cursor: 'zoom-out',
        }}>
          <img src={groot} alt="screenshot" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
        </div>,
        document.body
      )}
    </div>
  )
}

// ── Aangeklikte lichaamsfoto's ──────────────────────────────────────────────
// Dezelfde foto's als de klant in de intake zag. Klik voor groot.
const FOTOS_BIJ = {
  _vet: (c) => intakeLichaamFotos({ current_body_fat: c?.current_body_fat, current_body_fat_2: c?.current_body_fat_2 }).nu,
  target_body_fat: (c) => intakeLichaamFotos({ target_body_fat: c?.target_body_fat }).doel,
  muscle_goal_type: (c) => intakeLichaamFotos({ muscle_goal_type: c?.muscle_goal_type }).doel,
}

function LichaamFotos({ fotos }) {
  const [groot, setGroot] = useState(null)
  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
      {fotos.map(f => (
        <button key={f.img} type="button" onClick={() => setGroot(f)} aria-label={`${f.label} groot bekijken`}
          style={{ width: 120, padding: 0, border: 'none', background: 'none', cursor: 'zoom-in', fontFamily: 'inherit', touchAction: 'manipulation' }}>
          <img src={f.img} alt={f.label} style={{ width: '100%', aspectRatio: '2/3', objectFit: 'cover', objectPosition: 'top', borderRadius: 10, display: 'block' }} />
          <span style={{ display: 'block', marginTop: 5, fontSize: '0.85rem', fontWeight: 900, color: '#fff', textAlign: 'center' }}>{f.label}</span>
        </button>
      ))}
      {groot && createPortal(
        <div onClick={() => setGroot(null)} style={{
          position: 'fixed', inset: 0, zIndex: 2147483600, background: 'rgba(0,0,0,0.95)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem', cursor: 'zoom-out',
        }}>
          <img src={groot.img} alt={groot.label} style={{ height: '100%', maxWidth: '100%', objectFit: 'contain' }} />
        </div>,
        document.body
      )}
    </div>
  )
}

const PART1_SECTIONS = [
  {
    title: 'Basis',
    fields: [
      { key: '_naam', label: 'Naam' },
      { key: 'email', label: 'E-mail' },
      { key: 'phone', label: 'Telefoon' },
      { key: 'gender', label: 'Geslacht', fmt: fmtMap(MAPS.gender) },
      { key: '_geboren', label: 'Geboren' }
    ]
  },
  {
    title: 'Lichaam',
    fields: [
      { key: 'height', label: 'Lengte', fmt: fmtNum('cm') },
      { key: 'current_weight', label: 'Huidig gewicht', fmt: fmtNum('kg') },
      { key: '_vet', label: 'Huidig vetpercentage' }
    ]
  },
  {
    title: 'Doel',
    fields: [
      { key: 'primary_goal', label: 'Hoofddoel', fmt: fmtMap(MAPS.goal) },
      { key: 'target_weight', label: 'Streefgewicht', fmt: fmtNum('kg') },
      { key: 'has_weight_goal', label: 'Gewichtsdoel', fmt: fmtBool },
      { key: 'target_body_fat', label: 'Streef-vetpercentage', fmt: fmtNum('%') },
      { key: 'muscle_goal_type', label: 'Spierdoel', fmt: fmtMap(MAPS.muscle_goal_type) },
      { key: 'lichaam_omschrijving', label: 'Gewenst lichaam' },
      { key: 'quick_win_2weeks', label: 'Klein succes in 2 weken' },
      { key: 'motivation_verbatim', label: 'Waarom: eigen woorden' },
      { key: 'fitness_doel_tags', label: 'Fitnessdoelen', fmt: fmtArr() },
      { key: 'goal_timeline', label: 'Tijdlijn', fmt: fmtMap(MAPS.goal_timeline), alleenIngevuld: true },
      { key: 'goal_deadline', label: 'Deadline', fmt: fmtDate, alleenIngevuld: true },
      { key: 'goal_urgency', label: 'Urgentie', fmt: fmtNum('/ 10') },
      { key: 'motivation', label: 'Motivatie' }
    ]
  },
  {
    title: 'Levensstijl',
    fields: [
      { key: 'activity_level', label: 'Activiteitsniveau', fmt: fmtMap(MAPS.activity_level) },
      { key: 'daily_steps', label: 'Stappen per dag', fmt: fmtMap(MAPS.daily_steps) },
      { key: 'preferred_training_days', label: 'Trainingsdagen', fmt: fmtArr(MAPS.days) },
      { key: 'training_time', label: 'Trainingstijd' },
      { key: 'sleep_hours', label: 'Slaap', fmt: fmtNum('uur') },
      { key: 'cooking_time', label: 'Kooktijd', fmt: fmtNum('min'), alleenIngevuld: true },
      { key: 'stress_level', label: 'Stressniveau', fmt: fmtNum('/ 10') },
      { key: 'stress_toelichting', label: 'Waar komt die stress vandaan', alleenIngevuld: true }
    ]
  },
  {
    title: 'Gezondheid',
    fields: [{ key: 'medical_conditions', label: 'Medische aandoeningen' }]
  },
  {
    title: 'Coaching',
    fields: [
      { key: 'previous_coaching', label: 'Eerdere coaching' },
      { key: 'wat_werkte_eerder', label: 'Wat werkte eerder' },
      { key: 'waarom_gestopt', label: 'Waarom gestopt' },
      { key: 'biggest_obstacle', label: 'Grootste obstakel' },
      { key: 'coaching_style_pref', label: 'Coachingsstijl', fmt: fmtMap(MAPS.coaching_style) },
      { key: 'coaching_expectations', label: 'Verwachtingen' },
      { key: 'coaching_goal_tags', label: 'Coachingdoelen', fmt: fmtArr() },
      { key: 'coaching_goals_extra', label: 'Extra doelen' }
    ]
  },
  {
    // Alles wat de klant zelf heeft getypt, bij elkaar. Dit lees je als eerste
    // en het staat anders verspreid over vijf secties.
    title: 'In eigen woorden',
    fields: [
      { key: 'intake_slotwoord', label: 'Slotwoord' },
      // Hoe de klant bij MY ARC kwam (4 dec 2026). Korte regel "Label: waarde",
      // leeg = regel weg, ook als lege vragen aan staan.
      { key: 'bron_kanaal', label: 'Kwam via', fmt: fmtMap(BRON_KANAAL_LABELS), alleenIngevuld: true, kort: true },
      { key: 'bron_content', label: 'Bijgebleven', alleenIngevuld: true, kort: true },
      { key: 'bron_volgduur', label: 'Volgde al', fmt: fmtMap(BRON_VOLGDUUR_LABELS), alleenIngevuld: true, kort: true },
      { key: 'agenda_toelichting', label: 'Toelichting op de week' },
      { key: 'eigen_blokken', label: 'Eigen vaste blokken', fmt: fmtBlokken },
      { key: 'supplementen_nu', label: 'Slikt nu' }
    ]
  }
]

const PART2_SECTIONS = [
  {
    title: 'Wat eet je nu',
    fields: [
      { key: 'intake_macro_targets', label: 'Eigen macro targets' },
      { key: 'intake_nu_ontbijt', label: 'Ontbijt' },
      { key: 'intake_nu_ontbijt_werkt', label: 'Ontbijt: werkt goed', alleenIngevuld: true },
      { key: 'intake_nu_lunch', label: 'Lunch' },
      { key: 'intake_nu_lunch_werkt', label: 'Lunch: werkt goed', alleenIngevuld: true },
      { key: 'intake_nu_diner', label: 'Diner' },
      { key: 'intake_nu_diner_werkt', label: 'Diner: werkt goed', alleenIngevuld: true },
      { key: 'intake_nu_snack', label: 'Snack' },
      { key: 'intake_nu_snack_werkt', label: 'Snack: werkt goed', alleenIngevuld: true },
      { key: 'intake_nu_extras', label: 'Extra snacks', alleenIngevuld: true },
      { key: 'intake_eerder_geprobeerd', label: 'Al geprobeerd' },
      { key: 'intake_wat_werkte', label: 'Eerder een goede periode', fmt: fmtMap(N.jbn) },
      { key: 'intake_wat_werkte_toelichting', label: 'Wat deed je toen' }
    ]
  },
  {
    title: 'Begeleiding & praktisch',
    fields: [
      { key: 'intake_guidance_level', label: 'Hoe wil je begeleid worden', fmt: fmtMap(N.guidance) },
      { key: 'intake_variatie', label: 'Variatie per maaltijd', alleenIngevuld: true },
      { key: 'intake_kant_en_klaar', label: 'Kant-en-klare maaltijden', fmt: fmtMap(N.kantEnKlaar), alleenIngevuld: true },
      { key: 'intake_num_meals', label: 'Maaltijden per dag', fmt: fmtNum(), alleenIngevuld: true },
      { key: 'intake_weekly_budget', label: 'Weekbudget boodschappen', fmt: fmtMap(N.budget), alleenIngevuld: true },
      { key: 'intake_cooking_preference', label: 'Kookvoorkeur', fmt: fmtMap(N.cooking), alleenIngevuld: true }
    ]
  },
  {
    title: 'Kennis & ervaring',
    fields: [
      { key: 'intake_macros_kennis', label: "Kent macro's", fmt: fmtMap(N.jbn) },
      { key: 'intake_calorieen_geteld', label: 'Ooit calorieën geteld', fmt: fmtMap(N.jsn) },
      { key: 'intake_plan_gevolgd', label: 'Eerder voedingsplan gevolgd', fmt: fmtMap(N.jn) }
    ]
  },
  {
    title: 'Restricties & allergieën',
    fields: [
      { key: 'intake_diet_preference', label: 'Dieet', fmt: fmtMap(N.diet) },
      { key: 'intake_allergens_full', label: 'Volledig vermijden', fmt: fmtArr() },
      { key: 'intake_allergens_limited', label: 'Beperkt (intolerantie)', fmt: fmtArr() },
      { key: 'intake_allergens_custom', label: 'Overige allergieën' },
      { key: 'intake_niet_lekker', label: 'Vindt niet lekker', fmt: fmtArr() },
      { key: 'intake_niet_lekker_overig', label: 'Niet lekker: overig' },
      { key: 'intake_absoluut_niet', label: 'Absoluut niet', fmt: fmtArr() }
    ]
  },
  {
    title: 'Wat vind je lekker',
    fields: [
      { key: 'intake_ontbijt', label: 'Ontbijt: vindt lekker' },
      { key: 'intake_lunch', label: 'Lunch: vindt lekker' },
      { key: 'intake_diner', label: 'Diner: vindt lekker' },
      { key: 'intake_snack_lekker', label: 'Snack: vindt lekker', alleenIngevuld: true }
    ]
  },
  {
    title: 'Supplementen & sociaal',
    fields: [
      { key: 'intake_supps', label: 'Supplementen', fmt: fmtMap(N.supps) },
      { key: 'intake_supps_huidige', label: 'Slikt nu' },
      { key: 'intake_cheat', label: 'Cheat meals', fmt: fmtMap(N.cheat), alleenIngevuld: true },
      { key: 'intake_sociaal', label: 'Buiten de deur eten', fmt: fmtMap(N.social) }
    ]
  },
  {
    title: 'Voedingsvoorkeuren',
    fields: [
      { key: 'meals_per_day', label: 'Maaltijden per dag', alleenIngevuld: true },
      { key: 'loved_foods', label: 'Favoriete voeding', alleenIngevuld: true },
      { key: 'hated_foods', label: 'Vermijdt liever', alleenIngevuld: true },
      { key: 'allergies', label: 'Allergieën', alleenIngevuld: true },
      { key: 'cooking_skill', label: 'Kookvaardigheid', fmt: (v) => humanize(v), alleenIngevuld: true },
      { key: 'variety_preference', label: 'Variatie-voorkeur', fmt: (v) => humanize(v), alleenIngevuld: true }
    ]
  },
  {
    title: 'Berekende doelen',
    fields: [
      { key: 'tdee', label: 'TDEE', fmt: fmtNum('kcal') },
      { key: 'target_calories', label: 'Streefcalorieën', fmt: fmtNum('kcal') },
      { key: 'intake_surplus', label: 'Surplus / tekort', fmt: fmtNum('kcal') },
      { key: 'target_protein', label: 'Eiwit', fmt: fmtNum('g') },
      { key: 'target_carbs', label: 'Koolhydraten', fmt: fmtNum('g') },
      { key: 'target_fat', label: 'Vetten', fmt: fmtNum('g') }
    ]
  }
]

const PART3_SECTIONS = [
  {
    title: 'Ervaring',
    fields: [
      { key: 'training_willingness', label: 'Trainingsbereidheid', fmt: fmtMap(MAPS.willingness) },
      { key: 'no_training_reason', label: 'Reden geen training' },
      { key: 'default_experience_level', label: 'Ervaringsniveau', fmt: fmtMap(MAPS.experience) }
    ]
  },
  {
    title: 'Praktisch',
    fields: [
      { key: 'default_days_per_week', label: 'Dagen per week', fmt: fmtDagenPerWeek },
      { key: 'default_time_per_session', label: 'Tijd per sessie', fmt: fmtNum('min') },
      { key: 'training_location', label: 'Locatie', fmt: fmtMap(MAPS.location) },
      { key: 'gym_name', label: 'Sportschool' },
      { key: 'default_equipment', label: 'Materiaal', fmt: fmtArr() },
      { key: 'training_time', label: 'Trainingstijd' }
    ]
  },
  {
    title: 'Huidige training',
    fields: [
      { key: '_split_pref', label: 'Huidige training' },
      { key: '_huidig_dagen', label: 'Traint nu per week', alleenIngevuld: true },
      { key: '_huidig_schema', label: 'Schema nu', alleenIngevuld: true },
      { key: '_huidig_toelichting', label: 'Toelichting huidige training', alleenIngevuld: true },
      { key: '_split_focus', label: 'Focus', fmt: fmtArr(), alleenIngevuld: true },
      { key: '_focus_spieren', label: 'Focusspieren', alleenIngevuld: true },
      { key: '_niet_groter', label: 'Liever niet groter', alleenIngevuld: true },
      { key: 'emphasize_stretch', label: 'Nadruk op stretch', fmt: fmtBool, alleenIngevuld: true, verbergNee: true },
      { key: 'prioritize_compounds', label: 'Compound-prioriteit', fmt: fmtBool, alleenIngevuld: true, verbergNee: true }
    ]
  },
  {
    title: 'Cardio',
    fields: [
      { key: 'does_cardio', label: 'Doet cardio', fmt: fmtMap(MAPS.yes_no_soms) },
      { key: 'cardio_interest', label: 'Interesse in cardio', fmt: fmtMap(MAPS.yes_no_soms) },
      { key: 'cardio_types', label: 'Type cardio', fmt: fmtArr() },
      { key: 'cardio_frequency', label: 'Frequentie', fmt: fmtNum('x / week') },
      { key: 'cardio_duration', label: 'Duur', fmt: fmtNum('min') }
    ]
  },
  {
    title: 'Beperkingen',
    fields: [
      { key: 'injuries', label: 'Blessures' },
      // Ontdubbelen: oudere intakes schreven de gekozen oefeningen twee keer weg.
      { key: 'avoided_exercises', label: 'Vermijdt oefeningen', fmt: (v) => [...new Set(String(v).split(',').map(x => x.trim()).filter(Boolean))].join(', ') },
      { key: 'other_limitations', label: 'Overige beperkingen' }
    ]
  }
]


// ---- vraagteksten ----------------------------------------------------------
// Letterlijk overgenomen uit de intake zelf (src/modules/public-intake/
// components/phase1 en phase3, de <Q>-elementen). Zo leest de coach dezelfde
// vraag als de klant beantwoordde. Staat een veld hier niet in, dan wordt het
// label als vraag getoond.
const VRAGEN = {
  _split_pref: 'Welke split volg je nu?',
  _huidig_dagen: 'Hoeveel dagen train je nu per week?',
  _huidig_schema: 'Wat doe je op die dagen?',
  _huidig_toelichting: 'Nog iets over je huidige training',
  _focus_spieren: 'Wat wil je het meest zien groeien?',
  _niet_groter: 'Is er iets wat je liever niet groter wilt?',
  intake_guidance_level: 'Hoe wil je begeleid worden?',
  intake_macro_targets: 'Heb je macro targets voor jezelf?',
  intake_nu_ontbijt: 'Wat eet je meestal als ontbijt?',
  intake_nu_lunch: 'Wat eet je meestal als lunch?',
  intake_nu_diner: 'Wat eet je meestal als avondeten?',
  intake_nu_snack: 'Wat snack je meestal tussendoor?',
  intake_variatie: 'Hoeveel variatie wil je per maaltijd?',
  intake_kant_en_klaar: 'Wil je kant-en-klare maaltijden in je plan?',
  intake_eerder_geprobeerd: 'Wat heb je al geprobeerd met je voeding om je doel te bereiken?',
  intake_ontbijt: 'Ontbijt: wat eet je of vind je lekker?',
  intake_lunch: 'Lunch: wat eet je of vind je lekker?',
  intake_diner: 'Avondeten: wat eet je of vind je lekker?',
  intake_snack_lekker: 'Snack: wat eet je of vind je lekker?',
  first_name: 'Wat is je voornaam?',
  last_name: 'En je achternaam?',
  email: 'Wat is je e-mailadres?',
  phone: 'En je telefoonnummer?',
  gender: 'Wat is je geslacht?',
  date_of_birth: 'Wanneer ben je geboren?',
  height: 'Hoe lang ben je?',
  current_weight: 'Wat weeg je nu?',
  current_body_fat: 'Op welk lichaam lijk je het meest?',
  current_body_fat_2: 'Zat je ertussenin? (tweede keuze)',
  primary_goal: 'Wat is je hoofddoel?',
  target_weight: 'Wat is je streefgewicht?',
  has_weight_goal: 'Heb je een gewichtsdoel?',
  target_body_fat: 'Tot welk lichaam wil je?',
  muscle_goal_type: 'Wat voor lichaam wil je opbouwen?',
  lichaam_omschrijving: 'Omschrijf jouw ideale lichaam',
  fitness_doel_tags: 'Wat betekent fitter worden voor jou?',
  goal_timeline: 'Wanneer wil je dit bereiken?',
  goal_urgency: 'Hoe belangrijk is dit doel voor je?',
  motivation: 'Waarom wil je dit bereiken?',
  activity_level: 'Hoe actief ben je op dit moment?',
  daily_steps: 'Hoeveel stappen zet je gemiddeld op een dag?',
  cooking_time: 'Hoeveel tijd wil je kwijt aan koken?',
  stress_level: 'Hoeveel stress heb je op dit moment?',
  stress_toelichting: 'Waar komt die stress vandaan?',
  medical_conditions: 'Heb je medische aandoeningen?',
  previous_coaching: 'Heb je eerder coaching of een dieet gevolgd?',
  wat_werkte_eerder: 'Wat werkte er eerder wél voor jou?',
  waarom_gestopt: 'Waarom stopte je precies?',
  biggest_obstacle: 'Wat is je grootste obstakel?',
  coaching_style_pref: 'Welke coaching stijl past bij jou?',
  coaching_expectations: 'Wat verwacht je van de coaching?',
  coaching_goal_tags: 'Wat wil je halen uit dit traject, naast fysiek resultaat?',
  training_willingness: 'Wil je gaan trainen?',
  no_training_reason: 'Wat houdt je tegen?',
  default_experience_level: 'Hoe lang train je al?',
  default_time_per_session: 'Hoe lang zou je kunnen trainen per sessie?',
  training_location: 'Waar train je?',
  current_training: 'Hoe ziet je huidige training eruit?',
  injuries: 'Heb je blessures of pijn die je training beperken?',
  avoid_exercises: 'Zijn er oefeningen die je wil vermijden?',
  cardio_current: 'Doe je op dit moment al aan cardio?',
  cardio_wants: 'Wil je cardio opnemen in je schema?',
  cardio_type: 'Welke cardio doe je het liefst?',
  cardio_frequency: 'Hoe vaak per week wil je cardio doen?',
  cardio_duration: 'Hoe lang per cardiosessie?',
  preferred_training_days: 'Welke dagen wil je trainen?',
  training_time: 'Hoe laat train je meestal?',
  sleep_hours: 'Hoeveel slaap je per nacht?',
  default_days_per_week: 'Hoeveel dagen per week wil je trainen?',
}


// ---- weekindeling in tekst ------------------------------------------------
// clients.work_schedule bevat per dag wat de klant in de weekbouwer heeft
// aangeklikt: [{ start, end, type }] met type 'kantoor' | 'slaap' | 'training'
// | 'horeca' | 'fysiek' | … Het agenda-plaatje toont dat visueel; hieronder
// staat wát er is ingevuld, in woorden. Beide hebben nut: het plaatje voor de
// verhoudingen, de tekst om te zien welk antwoord erachter zit.
const DAG_NL = { ma: 'Maandag', di: 'Dinsdag', wo: 'Woensdag', do: 'Donderdag', vr: 'Vrijdag', za: 'Zaterdag', zo: 'Zondag' }
const DAG_ORDE = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']
const TYPE_NL = {
  kantoor: 'Kantoor of thuis', fysiek: 'Fysiek werk', horeca: 'Horeca',
  winkel: 'Winkel', anders: 'Werk', werk: 'Werk',
  slaap: 'Slaap', training: 'Training',
}

function WeekInTekst({ client }) {
  const ws = client?.work_schedule
  const heeftWeek = ws && typeof ws === 'object' && Object.keys(ws).length > 0

  const losseAntwoorden = [
    { vraag: 'Wat voor werk doe je?', antwoord: client?.job_type || null },
    { vraag: 'Hoeveel slaap je per nacht?', antwoord: client?.sleep_hours ? `${client.sleep_hours} uur` : null },
    { vraag: 'Hoe laat train je meestal?', antwoord: client?.training_time ? String(client.training_time).slice(0, 5) : null },
    {
      vraag: 'Op welke dagen wil of kan je trainen?',
      antwoord: Array.isArray(client?.preferred_training_days) && client.preferred_training_days.length
        ? client.preferred_training_days.map(d => DAG_NL[d] || d).join(', ')
        : null,
    },
  ]

  return (
    <div style={{ marginTop: '1rem' }}>
      <div style={{
        fontSize: '0.52rem', fontWeight: 800, letterSpacing: '0.09em',
        textTransform: 'uppercase', color: 'rgba(255,255,255,0.35)', marginBottom: '0.5rem',
      }}>
        Wat is ingevuld
      </div>

      <div style={{
        display: 'flex', flexDirection: 'column',
        borderTop: '1px solid rgba(255,255,255,0.05)',
      }}>
        {losseAntwoorden.map(r => (
          <div key={r.vraag} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '0.6rem 0', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
            <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'rgba(255,255,255,0.4)' }}>{r.vraag}</span>
            <span style={{
              fontSize: '0.8rem', fontWeight: r.antwoord ? 700 : 600,
              color: r.antwoord ? '#fff' : 'rgba(255,255,255,0.25)',
              fontStyle: r.antwoord ? 'normal' : 'italic', lineHeight: 1.4,
            }}>
              {r.antwoord || 'niet ingevuld'}
            </span>
          </div>
        ))}

        {DAG_ORDE.filter(d => heeftWeek && Array.isArray(ws[d]) && ws[d].length).map(d => {
          // Dubbele regels komen voor in de opgeslagen data (dezelfde baan
          // twee keer weggeschreven); ontdubbelen op tijd+type.
          const gezien = new Set()
          const items = ws[d].filter(it => {
            const k = `${it.type}|${it.start}|${it.end}`
            if (gezien.has(k)) return false
            gezien.add(k); return true
          })
          return (
            <div key={d} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '0.6rem 0', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
              <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'rgba(255,255,255,0.4)' }}>
                Hoe ziet {DAG_NL[d].toLowerCase()} eruit?
              </span>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#fff', lineHeight: 1.45 }}>
                {items.map((it, i) => (
                  <span key={i}>
                    {i > 0 && <span style={{ color: 'rgba(255,255,255,0.3)' }}> · </span>}
                    {TYPE_NL[it.type] || it.type} {it.start}–{it.end}
                  </span>
                ))}
              </span>
            </div>
          )
        })}

        {!heeftWeek && (
          <div style={{ padding: '0.6rem 0', borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: '0.78rem', fontWeight: 600, fontStyle: 'italic', color: 'rgba(255,255,255,0.25)' }}>
            Weekindeling niet ingevuld, werk, slaap en training zijn niet doorgegeven.
          </div>
        )}
      </div>
    </div>
  )
}

// ---- waarom is een vraag leeg? ---------------------------------------------
//
// "niet ingevuld" zei niets: was de vraag overgeslagen, kreeg de klant hem
// niet te zien (andere route), of bestond hij nog niet toen de klant de
// intake deed? De routes volgen public-intake/components/phase1/GoalFlow en
// phase3/* (training) en nutrition-intake/components/nutrition-flow.

// Per hoofddoel de vragen die op die route niet gesteld worden.
const NIET_OP_ROUTE = {
  fat_loss: ['has_weight_goal', 'muscle_goal_type', 'lichaam_omschrijving', 'fitness_doel_tags'],
  muscle_gain: ['target_body_fat', 'fitness_doel_tags'],
  general_fitness: ['muscle_goal_type', 'lichaam_omschrijving'],
  recomp: ['target_weight', 'has_weight_goal', 'muscle_goal_type', 'lichaam_omschrijving', 'fitness_doel_tags'],
}
// Vragen met een "Overslaan"-knop of een optioneel veld, met de datum waarop
// ze in de intake kwamen (eerste commit). Wie eerder invulde kreeg ze niet.
const OPTIONEEL_SINDS = {
  lichaam_omschrijving: '2026-05-03',
  quick_win_2weeks: '2026-09-03',
  motivation_verbatim: '2026-09-03',
  // In eigen woorden: allemaal vrij in te vullen, niets verplicht.
  intake_slotwoord: '2026-09-03',      // "Overslaan en afronden"
  agenda_toelichting: '2026-09-03',    // tekstvak onder de weekplanner
  eigen_blokken: '2026-09-03',         // eigen blokken in de weekplanner
  supplementen_nu: '2026-09-03',       // tekstvak in de voedingsintake
  intake_macro_targets: '2026-11-10',  // macro-vraag bovenaan "Wat eet je nu"
}
const CARDIO_VERVOLG = ['cardio_types', 'cardio_frequency', 'cardio_duration']
// Alleen ervaren sporters krijgen deze (ExperienceFlow/CurrentTrainingFlow);
// wie 'ik ga beginnen' kiest slaat ze over.
const ALLEEN_ERVAREN = ['default_experience_level', '_split_pref', 'does_cardio']
// "Nee" wordt in de trainingsintake als leeg opgeslagen (LimitationsFlow).
const NEE_ALS_LEEG = ['injuries', 'other_limitations']

const nietGezien = (reden) => ({ tekst: `Klant heeft deze vraag niet gezien · ${reden}`, soort: 'route' })

function waaromLeeg(key, data) {
  // Persoonlijk: hoofddoel bepaalt de route.
  const doel = data?.primary_goal
  if (doel && NIET_OP_ROUTE[doel]?.includes(key)) {
    return nietGezien(`koos ${(MAPS.goal[doel] || doel).toLowerCase()}`)
  }

  // Training: bereidheid, ervaring, cardio, locatie.
  const wil = data?.training_willingness
  if (wil === 'no' && !['training_willingness', 'no_training_reason'].includes(key)) return nietGezien('wil niet trainen')
  if (key === 'no_training_reason' && wil && wil !== 'no') return nietGezien('wil wel trainen')
  if (wil === 'starting' && ALLEEN_ERVAREN.includes(key)) return nietGezien('begint net met trainen')
  if (CARDIO_VERVOLG.includes(key) && data?.cardio_interest === 'no') return nietGezien('geen interesse in cardio')
  if (key === 'gym_name' && data?.training_location && data.training_location !== 'gym') return nietGezien('traint niet in een sportschool')
  if (NEE_ALS_LEEG.includes(key) && wil && wil !== 'no') return { tekst: 'Nee', soort: 'nee' }

  // Voeding: toelichting alleen na "ja".
  if (key === 'intake_wat_werkte_toelichting' && data?.intake_wat_werkte && data.intake_wat_werkte !== 'ja') return nietGezien('had geen eerdere goede periode')

  const sinds = OPTIONEEL_SINDS[key]
  const ingevuld = data?.created_at ? String(data.created_at).slice(0, 10) : null
  if (sinds && ingevuld && ingevuld < sinds) return nietGezien('stond nog niet in de intake')
  if (sinds) return { tekst: 'Overgeslagen', soort: 'overgeslagen' }
  return { tekst: 'niet ingevuld', soort: 'leeg' }
}

// ---- render helpers --------------------------------------------------------

// Persoonlijk: samengevoegde regels, zodat er minder regels staan met
// dezelfde informatie (naam in één regel, geboortedatum + leeftijd, en de
// twee vetpercentage-keuzes als bereik).
function verrijkPersoonlijk(c) {
  if (!c) return c
  const naam = [c.first_name, c.last_name].filter(Boolean).join(' ').trim()
  const leeftijd = c.age || (c.date_of_birth ? Math.floor((Date.now() - new Date(c.date_of_birth)) / 31557600000) : null)
  const geboren = c.date_of_birth
    ? `${fmtDate(c.date_of_birth)}${leeftijd ? ` (${leeftijd} jaar)` : ''}`
    : (leeftijd ? `${leeftijd} jaar` : null)
  const v1 = c.current_body_fat, v2 = c.current_body_fat_2
  const vet = v1 && v2 && Number(v1) !== Number(v2)
    ? `${Math.min(v1, v2)} tot ${Math.max(v1, v2)}%`
    : (v1 || v2 ? `${v1 || v2}%` : null)
  return { ...c, _naam: naam || null, _geboren: geboren, _vet: vet }
}

function renderSections(sections, data, toonLeeg = true) {
  const rendered = sections
    .map((section) => {
      const rows = section.fields
        .map((f) => {
          // Vragen die op 10 nov 2026 uit de intake gingen staan op
          // alleenIngevuld: oude klanten zien hun antwoord nog, nieuwe geen
          // lege regel. emphasize_stretch wordt standaard false opgeslagen,
          // dus daar telt "nee" ook als leeg.
          const raw = f.verbergNee && data?.[f.key] === false ? null : data?.[f.key]
          const leeg = isEmpty(raw)
          const value = leeg ? null : (f.fmt ? f.fmt(raw) : String(raw))
          // Onbeantwoorde vragen blijven staan: de coach wil zien wát er
          // gevraagd is, ook als de klant het heeft overgeslagen.
          if ((leeg || isEmpty(value)) && (!toonLeeg || f.alleenIngevuld)) return null
          const isLeeg = leeg || isEmpty(value)
          return {
            label: f.label,
            kort: !!f.kort,
            vraag: VRAGEN[f.key] || f.label,
            value: isLeeg ? null : value,
            leeg: isLeeg ? waaromLeeg(f.key, data) : null,
            fotos: isLeeg ? [] : (FOTOS_BIJ[f.key]?.(data) || []),
          }
        })
        .filter(Boolean)
      return rows.length ? { title: section.title, rows } : null
    })
    .filter(Boolean)

  if (!rendered.length) {
    return (
      <div
        style={{
          padding: '2rem 1rem',
          textAlign: 'center',
          color: 'rgba(255,255,255,0.4)',
          fontSize: '0.9rem'
        }}
      >
        Dit deel van de intake is nog niet ingevuld.
      </div>
    )
  }

  return rendered.map((section) => (
    <div key={section.title} style={{ marginBottom: '1.5rem' }}>
      <div
        style={{
          fontSize: '0.52rem',
          fontWeight: 800,
          letterSpacing: '0.09em',
          textTransform: 'uppercase',
          color: 'rgba(255,255,255,0.35)',
          marginBottom: '0.5rem'
        }}
      >
        {section.title}
      </div>
      {/* Rijen met een haarlijn ertussen in plaats van kaartjes in een kaart:
          een intake is een lijst antwoorden, geen verzameling vakjes. */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          borderTop: '1px solid rgba(255,255,255,0.05)'
        }}
      >
        {/* Vraag boven, antwoord eronder. Stond eerder als label links en
            waarde rechts uitgelijnd; bij lange antwoorden werd dat een smalle
            koker tegen de rechterrand. Zo leest het als het gesprek dat het is. */}
        {section.rows.map((row) => row.kort ? (
          // Korte regel: label in het groen, antwoord erachter.
          <div
            key={row.label}
            style={{
              padding: '0.6rem 0',
              borderBottom: '1px solid rgba(255,255,255,0.05)',
              fontSize: '0.8rem', fontWeight: 700, color: '#fff',
              lineHeight: 1.4, letterSpacing: '-0.01em', wordBreak: 'break-word',
            }}
          >
            <span style={{ color: GREEN, fontWeight: 800 }}>{row.label}: </span>
            {row.value}
          </div>
        ) : (
          <div
            key={row.label}
            style={{
              display: 'flex', flexDirection: 'column', gap: 2,
              padding: '0.6rem 0',
              borderBottom: '1px solid rgba(255,255,255,0.05)'
            }}
          >
            <span
              style={{
                fontSize: '0.7rem',
                fontWeight: 700,
                color: 'rgba(255,255,255,0.4)',
                lineHeight: 1.35,
              }}
            >
              {row.vraag}
            </span>
            {/* Het woord "Antwoord:" ervoor is weg: dat de regel eronder het
                antwoord is, zie je aan de opmaak. */}
            <span
              style={{
                fontSize: '0.8rem',
                // Overgeslagen valt op (oranje): daar koos de klant bewust
                // niets. Niet gevraagd is grijs, daar valt niets te lezen.
                color: (row.value || row.leeg?.soort === 'nee') ? '#fff' : row.leeg?.soort === 'overgeslagen' ? '#f59e0b' : 'rgba(255,255,255,0.25)',
                fontWeight: (row.value || row.leeg?.soort === 'nee') ? 700 : 600,
                fontStyle: (row.value || row.leeg?.soort === 'nee') ? 'normal' : 'italic',
                wordBreak: 'break-word',
                whiteSpace: 'pre-wrap',
                letterSpacing: '-0.01em',
                lineHeight: 1.4,
              }}
            >
              {row.value || row.leeg?.tekst || 'niet ingevuld'}
            </span>
            {row.fotos.length > 0 && <LichaamFotos fotos={row.fotos} />}
          </div>
        ))}
      </div>
    </div>
  ))
}

// ---- component -------------------------------------------------------------

// `onNavigate(bestemming, client)` wordt door CoachHub ingevuld: die zet de
// klant als geselecteerd en springt naar het juiste tabblad. Zonder die prop
// verschijnen de knoppen niet — dan is er geen plek om heen te springen.
export default function IntakeSummaryModal({ db, client, isMobile, onClose, onNavigate }) {
  const modalHost = useModalHost()
  const {
    ingeklapt, setIngeklapt, herstel, vensterStijl, sleepHandvat, formaatHandvat,
  } = useZwevendVenster({ isMobile, standaard: { w: 560, h: 720 } })
  const [activeTab, setActiveTab] = useState('part1')
  // Standaard alleen wat de klant echt invulde. Lege of overgeslagen vragen
  // pas op verzoek, voor als je wil checken wat iemand heeft overgeslagen.
  const [toonLeeg, setToonLeeg] = useState(false)
  // Conceptplan laten bouwen door de plan-bouwer (edge function). Draait op de
  // server op de achtergrond; de coach krijgt een melding als het klaar is en
  // opent het in de Plan Analyzer. Gaat nooit naar de klant (concept).
  const [planStatus, setPlanStatus] = useState(null) // null | 'bezig' | 'gestart' | foutmelding
  const maakConcept = async () => {
    if (!client?.id || planStatus === 'bezig') return
    setPlanStatus('bezig')
    const { error } = await db.supabase.functions.invoke('plan-bouwer', { body: { client_id: client.id } })
    setPlanStatus(error ? `Starten mislukt: ${error.message || error}` : 'gestart')
  }
  const leegKnop = (
    <div style={{ display: 'flex', justifyContent: 'center', padding: '0.4rem 0 0.8rem' }}>
      <button onClick={() => setToonLeeg(v => !v)} style={{
        background: 'none', border: 'none', padding: '0.3rem 0.5rem', cursor: 'pointer', fontFamily: 'inherit',
        color: 'rgba(255,255,255,0.45)', fontSize: '0.75rem', fontWeight: 800, textDecoration: 'underline', textUnderlineOffset: 3,
      }}>
        {toonLeeg ? 'Verberg lege vragen' : 'Toon ook lege en overgeslagen vragen'}
      </button>
    </div>
  )
  const [training, setTraining] = useState(null)
  const [clientTraining, setClientTraining] = useState(null)
  const [loadingTraining, setLoadingTraining] = useState(true)
  const [np, setNp] = useState(null)
  const [loadingNp, setLoadingNp] = useState(true)
  // Meetmomenten: nieuwste eerst, zodat een hermeting bovenaan staat en de
  // intake-nulmeting eronder — precies zoals je ze wil vergelijken.
  const [metingen, setMetingen] = useState([])
  useEffect(() => {
    if (!client?.id || !db?.supabase) return
    let weg = false
    db.supabase
      .from('client_baselines')
      .select('*')
      .eq('client_id', client.id)
      .order('measured_at', { ascending: false })
      .then(({ data, error }) => {
        if (weg) return
        if (error) { console.warn('[IntakeSummaryModal] nulmeting laden mislukt:', error.message); return }
        setMetingen(data || [])
      }, (e) => console.warn('[IntakeSummaryModal] nulmeting laden mislukt:', e?.message))
    return () => { weg = true }
  }, [client?.id, db])


  useEffect(() => {
    let cancelled = false
    const loadTraining = async () => {
      setLoadingTraining(true)
      try {
        if (!client?.id || !db?.supabase) {
          if (!cancelled) setTraining(null)
          return
        }
        // user_workout_preferences.user_id = auth_user_id. Het klantobject
        // bevat auth_user_id niet altijd (bv. vanuit het Command Center), en
        // sommige intakes schrijven de training-antwoorden alleen naar de
        // clients-kolommen. Daarom halen we die rij hier op: voor auth_user_id
        // én als fallback-bron voor de training-velden.
        const { data: c } = await db.supabase
          .from('clients')
          .select('auth_user_id, training_experience, training_days, workout_days_per_week, preferred_training_days, training_time, training_info')
          .eq('id', client.id).single()
        if (!cancelled) setClientTraining(c || null)
        const authUserId = client?.auth_user_id || c?.auth_user_id || null
        const ids = [authUserId, client.id].filter(Boolean)
        const { data, error } = ids.length ? await db.supabase
          .from('user_workout_preferences')
          .select('*')
          .in('user_id', ids)
          .order('workout_completed_at', { ascending: false, nullsFirst: false })
          .limit(1) : { data: null, error: null }
        if (error) throw error
        if (!cancelled) setTraining(data?.[0] || null)
      } catch (e) {
        console.error('[IntakeSummaryModal] training load failed:', e)
        if (!cancelled) setTraining(null)
      } finally {
        if (!cancelled) setLoadingTraining(false)
      }
    }
    loadTraining()
    return () => {
      cancelled = true
    }
  }, [client?.id, client?.auth_user_id, db])

  // Rijke voedingsintake uit nutrition_preferences (de /nutritionintake-form).
  // De Voeding-tab toonde voorheen alleen wat verouderde clients-kolommen; deze
  // rij bevat de volledige antwoorden (geneste JSONB).
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoadingNp(true)
      try {
        if (!client?.id || !db?.supabase) { if (!cancelled) setNp(null); return }
        const { data } = await db.supabase
          .from('nutrition_preferences')
          .select('*')
          .eq('client_id', client.id)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (!cancelled) setNp(data || null)
      } catch (e) {
        console.error('[IntakeSummaryModal] nutrition_preferences load failed:', e)
        if (!cancelled) setNp(null)
      } finally {
        if (!cancelled) setLoadingNp(false)
      }
    })()
    return () => { cancelled = true }
  }, [client?.id, db])

  // Fallback vanuit de clients-kolommen → op de uwp-veldnamen die de renderer
  // gebruikt. Sommige intakes vullen alleen deze kolommen (geen uwp-rij), dan
  // zou de Training-tab anders leeg blijven.
  const clientFallback = clientTraining
    ? {
        default_experience_level: clientTraining.training_experience || undefined,
        default_days_per_week: clientTraining.training_days ?? clientTraining.workout_days_per_week ?? undefined,
        training_time: clientTraining.training_time || undefined,
        other_limitations: clientTraining.training_info || undefined,
      }
    : {}

  // Merge: uwp-waarden winnen, clients-kolommen vullen de gaten. Zo werkt de
  // Training-tab of de data nu in user_workout_preferences of op clients staat.
  const merged = { ...clientFallback, ...(training || {}) }
  const hasTrainingData = Object.values(merged).some(v => v !== undefined && v !== null && v !== '')
  const trainingData = hasTrainingData
    ? {
        ...merged,
        _split_pref: (() => {
          const v = training?.split_preferences?.preferred
          if (!v) return undefined
          const simpel = merged.default_experience_level !== 'advanced' ? MAPS.splitSimpel[v] : null
          return simpel || fmtMap(MAPS.split)(v)
        })(),
        _split_focus: training?.split_preferences?.focus,
        _focus_spieren: spierNamen(training?.split_preferences?.focus_spieren) || undefined,
        _niet_groter: spierNamen(training?.split_preferences?.niet_groter) || undefined,
        // Wat de klant nu doet (sinds 10 nov 2026)
        _huidig_dagen: (() => {
          const sp = training?.split_preferences || {}
          return sp.huidig_dagen ? `${sp.huidig_dagen} dagen` : (sp.huidig_dagen_tekst || undefined)
        })(),
        _huidig_schema: (() => {
          const s = training?.split_preferences?.huidig_schema
          return Array.isArray(s) && s.length ? s.map((v, i) => `Dag ${i + 1}: ${v}`).join('\n') : undefined
        })(),
        _huidig_toelichting: training?.split_preferences?.huidig_toelichting || undefined
      }
    : null

  const tabs = [
    { id: 'part1', label: 'Persoonlijk', icon: User },
    { id: 'part2', label: 'Voeding', icon: Utensils },
    { id: 'part3', label: 'Training', icon: Dumbbell },
    // Het eindplaatje: werk, slaap, training en maaltijden in één week.
    // Dit is waar de losse antwoorden op uitkomen, dus het hoort hier.
    { id: 'agenda', label: 'Agenda', icon: CalendarDays },
    // Geen intake-deel maar de uitkomst ervan: wat er besproken is en wat het
    // plan wordt.
    { id: 'plan', label: 'Plan', icon: FileText }
  ]

  const fullName = [client?.first_name, client?.last_name].filter(Boolean).join(' ') || 'Client'

  const venster = (
      <div
        style={{
          ...vensterStijl,
          background: '#0a0a0a',
          borderRadius: isMobile ? 0 : '14px',
          border: isMobile ? 'none' : '1px solid rgba(255,255,255,0.08)',
          // Zonder gedimde achtergrond is de schaduw wat het venster van de
          // pagina eronder scheidt.
          boxShadow: isMobile ? 'none' : '0 12px 48px rgba(0,0,0,0.85), 0 0 0 1px rgba(255,255,255,0.04)',
        }}
      >
        {/* Kop; op desktop tevens het handvat om te verslepen. */}
        <div
          {...sleepHandvat}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: isMobile ? '0.6rem 0.8rem' : '0.55rem 0.75rem',
            borderBottom: '1px solid rgba(255,255,255,0.05)',
            flexShrink: 0,
            ...(sleepHandvat.style || {})
          }}
        >
          {!isMobile && <GripVertical size={13} color="rgba(255,255,255,0.2)" style={{ flexShrink: 0 }} />}
          {/* Titel, naam en het tabblad staan op één regel; de tabbalk eronder
              kostte een hele rij voor iets waar je één keer op klikt. */}
          <div style={{
            minWidth: 0, flex: 1,
            display: 'flex', alignItems: 'baseline', gap: 6,
            whiteSpace: 'nowrap', overflow: 'hidden',
          }}>
            <span style={{ fontSize: isMobile ? '0.9rem' : '0.95rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.025em', flexShrink: 0 }}>
              Intake
            </span>
            <span style={{ fontSize: '0.66rem', fontWeight: 700, color: 'rgba(255,255,255,0.35)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {fullName}
            </span>
          </div>

          {/* Tabkeuze als dropdown. Het vinkje per tab is weg: dat je de
              intake hebt ingevuld zie je aan de antwoorden zelf. */}
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            style={{
              display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0,
              height: 26, padding: '0 0.45rem', borderRadius: 7,
              background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
              cursor: 'pointer',
            }}
          >
            {(() => {
              const Icon = (tabs.find(t => t.id === activeTab) || tabs[0]).icon
              return <Icon size={12} color="#fff" style={{ flexShrink: 0 }} />
            })()}
            <select
              value={activeTab}
              onChange={(e) => setActiveTab(e.target.value)}
              aria-label="Kies een onderdeel"
              style={{
                background: 'transparent', border: 'none', outline: 'none',
                color: '#fff', fontSize: '0.72rem', fontWeight: 800,
                fontFamily: 'inherit', cursor: 'pointer', padding: 0,
                appearance: 'none', WebkitAppearance: 'none',
              }}
            >
              {tabs.map(tab => (
                <option key={tab.id} value={tab.id} style={{ background: '#0a0a0a' }}>{tab.label}</option>
              ))}
            </select>
            <ChevronDown size={11} color="rgba(255,255,255,0.4)" style={{ flexShrink: 0 }} />
          </div>
          {!isMobile && (
            <button
              onClick={() => setIngeklapt(v => !v)}
              aria-label={ingeklapt ? 'Uitklappen' : 'Inklappen'}
              title={ingeklapt ? 'Uitklappen' : 'Inklappen'}
              style={kopKnop}
            >
              <Minus size={13} />
            </button>
          )}
          {!isMobile && (
            <button
              onClick={herstel}
              aria-label="Terug naar het midden"
              title="Terug naar het midden"
              style={kopKnop}
            >
              <Maximize2 size={13} />
            </button>
          )}
          <button
            onClick={onClose}
            aria-label="Sluiten"
            style={kopKnop}
          >
            <X size={13} />
          </button>
        </div>

        {!ingeklapt && (
        <>
        {/* Content */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '1.25rem',
            WebkitOverflowScrolling: 'touch'
          }}
        >
          {/* Doorsteek naar het gereedschap dat bij dit tabblad hoort. Je
              leest de intake meestal om er iets mee te doen; zo hoef je niet
              eerst het modal te sluiten en de klant opnieuw op te zoeken. */}
          {onNavigate && (() => {
            const doel = {
              part1:  { naar: 'command',        tekst: 'Open in Coach Command' },
              part2:  { naar: 'ai-meals',       tekst: 'Open in Plan Analyzer' },
              part3:  { naar: 'workout-builder', tekst: 'Open in Workout Builder' },
              agenda: { naar: 'client-agenda',  tekst: 'Open in Agenda' },
            }[activeTab]
            if (!doel) return null
            return (
              <button
                onClick={() => { onNavigate(doel.naar, client); onClose?.() }}
                style={{
                  width: '100%', marginBottom: '0.85rem',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                  minHeight: 44, padding: '0 0.9rem', border: 'none', borderRadius: 10,
                  background: '#fff', color: '#0a0a0a',
                  fontSize: '0.8rem', fontWeight: 900, fontFamily: 'inherit',
                  cursor: 'pointer',
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                }}
              >
                <ExternalLink size={14} strokeWidth={2.6} /> {doel.tekst}
              </button>
            )
          })()}

          {activeTab === 'agenda' && (
            <div style={{ margin: '-0.5rem -0.25rem' }}>
              <ClientAgendaView
                client={client}
                db={db}
                isMobile={isMobile}
                viewerRole="coach"
              />
              <WeekInTekst client={client} />
            </div>
          )}
          {activeTab === 'plan' && (
            <PlanVoorstelTab db={db} client={client} isMobile={isMobile} />
          )}
          {activeTab === 'part1' && (
            <>
              <Nulmeting metingen={metingen} isMobile={isMobile} />
              {renderSections(PART1_SECTIONS, verrijkPersoonlijk(client), toonLeeg)}
              {leegKnop}
            </>
          )}
          {activeTab === 'part2' &&
            (loadingNp ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  padding: '2rem',
                  color: 'rgba(255,255,255,0.5)',
                  fontSize: '0.9rem'
                }}
              >
                <Clock size={16} /> Voeding laden…
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: '0.9rem' }}>
                  <button onClick={maakConcept} disabled={planStatus === 'bezig'} style={{
                    minHeight: 40, padding: '0 1rem', borderRadius: 12, border: 'none',
                    background: '#fff', color: '#000', fontSize: '0.82rem', fontWeight: 900,
                    fontFamily: 'inherit', cursor: planStatus === 'bezig' ? 'wait' : 'pointer',
                  }}>
                    {planStatus === 'bezig' ? 'Starten…' : 'Maak conceptplan'}
                  </button>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: planStatus && planStatus !== 'bezig' && planStatus !== 'gestart' ? '#ef4444' : 'rgba(255,255,255,0.55)' }}>
                    {planStatus === 'gestart'
                      ? 'Wordt gebouwd (1 à 2 min). Je krijgt een melding, daarna staat het als concept in de Plan Analyzer.'
                      : planStatus && planStatus !== 'bezig' ? planStatus
                      : 'Bouwt een voedingsplan uit deze intake, agenda en macro\'s. Alleen als concept.'}
                  </span>
                </div>
                <Screenshots urls={np?.voeding_screenshots} isMobile={isMobile} />
                {renderSections(PART2_SECTIONS, { ...client, ...flattenNp(np) }, toonLeeg)}
                {leegKnop}
              </>
            ))}
          {activeTab === 'part3' &&
            (loadingTraining ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  padding: '2rem',
                  color: 'rgba(255,255,255,0.5)',
                  fontSize: '0.9rem'
                }}
              >
                <Clock size={16} /> Training laden…
              </div>
            ) : (
              <>
                {renderSections(PART3_SECTIONS, trainingData, toonLeeg)}
                {leegKnop}
              </>
            ))}
        </div>
        </>
        )}

        {/* Hoekje rechtsonder om het venster groter te maken. */}
        {formaatHandvat && !ingeklapt && (
          <div
            {...formaatHandvat}
            style={{
              position: 'absolute', bottom: 0, right: 0,
              width: 16, height: 16, cursor: 'se-resize',
              display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end', padding: 3,
            }}
          >
            <div style={{
              width: 8, height: 8,
              borderRight: '2px solid rgba(255,255,255,0.15)',
              borderBottom: '2px solid rgba(255,255,255,0.15)',
            }} />
          </div>
        )}
      </div>
  )

  // Geen gedimde achtergrond en geen sluiten-door-ernaast-klikken: dat is de
  // hele bedoeling van een zwevend venster. Sluiten gaat via het kruisje.
  return createPortal(venster, modalHost)
}

const kopKnop = {
  width: 24, height: 24, borderRadius: 6, flexShrink: 0,
  background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
  color: 'rgba(255,255,255,0.4)', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  padding: 0, touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
}

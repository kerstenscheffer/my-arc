// src/modules/meal-plan/components/AIAlternativesModal.jsx
// 🎯 v2.0 - Clean swap modal with smart suggestions & compare
// Props IDENTIEK: { isOpen, onClose, currentMeal, onSelectMeal, db, service }
import React, { useState, useEffect, useRef } from 'react'
import useZoekLog from './food-log/useZoekLog'
import MealCard from './day-schedule/MealCard'
import FoodLogModal from './food-log/FoodLogModal'
import { foodImageFallback, resolveFoodImage } from '../foodImageFallback'
import { niveauVoorDoel, wisselNiveauVoorDoel } from '../DayTemplateService'
import { stukVan } from './food-log/portionPresets'
import { maakWisselOpties, kiesPerGroep } from '../utils/portieSchaal'
import PartnerBestellen, { PartnerLabel } from './PartnerBestellen'
import GramInvoer from './GramInvoer'
// Hetzelfde blad als de historie in het workout-log-scherm; één vorm voor
// "extra scherm dat vanaf onderen openschuift" in de hele app.
import BladModal from '../../workout/components/todays-workout/components/BladModal'
import { X, Search, Check, ArrowUp, ArrowDown, Minus, Heart, Plus, Info, SlidersHorizontal, ArrowRight, Utensils, ChevronDown, RefreshCw, Pencil, Sandwich, Soup, Salad, Flame, CookingPot, Cookie, Drumstick, Wheat, Repeat2 } from 'lucide-react'
import { createPortal } from '../../../client/paginaPortal'

// Gedeelde cache voor wat voor iedereen gelijk is: alle maaltijden (~1,5 MB)
// en de dagmenu's/wisselopties per niveau. Tien minuten geldig; een mislukte
// ophaalpoging wordt meteen vergeten zodat de volgende het opnieuw probeert.
const GEDEELD_TTL = 10 * 60 * 1000
const gedeeld = new Map()
function haalGedeeld(sleutel, haal) {
  const rij = gedeeld.get(sleutel)
  if (rij && Date.now() - rij.tijd < GEDEELD_TTL) return rij.belofte
  const belofte = haal().catch(e => { gedeeld.delete(sleutel); throw e })
  gedeeld.set(sleutel, { tijd: Date.now(), belofte })
  return belofte
}
const haalPool = (sb) => haalGedeeld('pool', async () => {
  const { data, error } = await sb.from('ai_meals').select('*')
    .gt('calories', 0)
    .or('needs_review.is.null,needs_review.eq.false')
  if (error) throw error
  return data || []
})
const haalOpNaam = (sb, patroon) => haalGedeeld(patroon, async () => {
  const { data, error } = await sb.from('ai_meals').select('*').like('internal_name', patroon)
  if (error) throw error
  return data || []
})
// Ingrediënten (per 100 g) voor het schalen van wisselopties; per id onthouden.
const ingredientCache = new Map()
async function haalIngredienten(sb, ids) {
  const mist = ids.filter(id => !ingredientCache.has(id))
  for (let i = 0; i < mist.length; i += 120) {
    const { data } = await sb.from('ai_ingredients')
      .select('id, name, calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, eenheid, gram_per_eenheid')
      .in('id', mist.slice(i, i + 120)).then(r => r, () => ({ data: [] }))
    ;(data || []).forEach(r => ingredientCache.set(r.id, r))
  }
  return ingredientCache
}
// Gewone vetbronnen om een te mager gerecht mee aan te vullen.
const haalVetbronnen = (sb) => haalGedeeld('vetbronnen', async () => {
  const zoek = async (q) => {
    const { data } = await sb.rpc('zoek_ingredienten', { p_q: q, p_client: null, p_limit: 8 }).then(r => r, () => ({ data: [] }))
    const kand = (data || []).filter(k => Number(k.fat_per_100g) >= 40)
    return kand.find(k => k.source === 'coach' && !k.brand) || kand[0] || null
  }
  const [noten, olie] = await Promise.all([zoek('walnoten'), zoek('olijfolie')])
  return { noten, olie }
})
// Laatste uitkomst per klant + slot: opnieuw openen toont direct de lijst.
const klantCache = new Map()

// Vooraf laden zodra de maaltijdpagina opent, zodat het eerste wisselen ook
// meteen staat.
// eslint-disable-next-line react-refresh/only-export-components
export function voorladenWisselPool(sb) {
  if (sb) haalPool(sb).catch(() => {})
}

// De secties van "Mijn maaltijden" heten anders dan de log-momenten hier.
const MOMENT_NAAR_SECTIE = {
  breakfast: 'ontbijt', lunch: 'lunch', dinner: 'diner',
  // 'snack' en niet 'snacks': oude app-versies kennen alleen 'snack'.
  snack: 'snack', post_workout: 'snack', pre_workout: 'pre_workout',
}

// De coach bewaart zijn vervangers per slot ('breakfast', 'avondsnack',
// 'snack2', …). Voor de keuzelijst vertalen we die naar de zes momenten.
function slotNaarMoment(slot) {
  const v = String(slot || '').toLowerCase()
  if (v.includes('breakfast') || v.includes('ontbijt')) return 'breakfast'
  if (v.includes('lunch')) return 'lunch'
  if (v.includes('dinner') || v.includes('diner') || v.includes('avondeten')) return 'dinner'
  if (v.includes('pre')) return 'pre_workout'
  if (v.includes('post')) return 'post_workout'
  return 'snack'
}

// Avondsnack is in ai_meals geen eigen timing (die blijft 'snack'), maar wel
// een eigen moment in de keuzelijst en een eigen lijst vaste swaps van de
// coach ('avondsnack'). Herkend aan het slot of aan het label op de kaart.
const isAvondsnack = (slot, meal) =>
  /avond\s*snack|before_bed/i.test(`${slot || ''} ${meal?.display_label || ''} ${meal?.slot || ''} ${meal?.timeSlot || ''}`)
const swapSlotNaarMoment = (s) => (/avondsnack|before_bed/i.test(String(s || '')) ? 'avondsnack' : slotNaarMoment(s))
const basisMoment = (m) => (m === 'avondsnack' ? 'snack' : m)

// Wisselopties dragen hun groep als label ('groep:Op brood'). Binnen een
// moment staan ze in deze volgorde, met de groep als kopje erboven.
const GROEP_VOLGORDE = ['Op brood', 'Bowl', 'Wrap', 'Warm', 'Licht en snel', 'Klassiek', 'Pasta en wok', 'Mexicaans', 'Zoet', 'Hartig']
const groepVan = (m) => {
  const l = (Array.isArray(m?.labels) ? m.labels : []).map(String).find(x => x.startsWith('groep:'))
  return l ? l.slice(6) : null
}
// Icoon per groep, voor de grote kopjes in het blok "zelfde macro's".
const GROEP_ICOON = { 'Op brood': Sandwich, Bowl: Soup, Wrap: Wheat, Warm: Flame, 'Licht en snel': Salad, Klassiek: Utensils, 'Pasta en wok': CookingPot, Mexicaans: Flame, Zoet: Cookie, Hartig: Drumstick }
const GROEP_KLEUR = { 'Op brood': '#d97706', Bowl: '#60a5fa', Wrap: '#eab308', Warm: '#f97316', 'Licht en snel': '#10b981', Klassiek: '#a78bfa', 'Pasta en wok': '#fb7185', Mexicaans: '#ef4444', Zoet: '#ec4899', Hartig: '#fb923c' }
// Wat Nederlanders op dat moment het vaakst eten staat bovenaan (18 nov 2026,
// Kersten): lunch is brood en wraps, diner is warm, ontbijt is brood of een bak
// kwark. Per groep drie echt verschillende gerechten.
// eslint-disable-next-line react-refresh/only-export-components
export const GROEP_PER_MOMENT = {
  breakfast: ['Op brood', 'Bowl', 'Wrap', 'Zoet', 'Klassiek', 'Warm', 'Hartig'],
  lunch: ['Op brood', 'Wrap', 'Bowl', 'Licht en snel', 'Warm', 'Pasta en wok', 'Klassiek', 'Mexicaans'],
  dinner: ['Klassiek', 'Warm', 'Pasta en wok', 'Mexicaans', 'Wrap', 'Bowl', 'Licht en snel', 'Op brood'],
  snack: ['Bowl', 'Zoet', 'Op brood', 'Hartig', 'Licht en snel', 'Wrap', 'Klassiek'],
}
const PER_GROEP = 3
// Groep van een gerecht: het label als het er een heeft, anders afgeleid uit
// de naam en de ingrediënten.
// eslint-disable-next-line react-refresh/only-export-components
export const groepOfAfgeleid = (m) => {
  const g = groepVan(m)
  if (g) return g
  const t = `${m?.name || ''} ${(Array.isArray(m?.ingredients_list) ? m.ingredients_list : []).map(i => i?.name || '').join(' ')}`.toLowerCase()
  if (/wrap|tortilla/.test(t)) return 'Wrap'
  if (/brood|boterham|tosti|cracker|beschuit|bagel|sandwich|pistolet|burger|toast/.test(t)) return 'Op brood'
  if (/salade/.test(t)) return 'Licht en snel'
  if (/pasta|spaghetti|macaroni|noodles|\bmie\b|wok|bami|nasi/.test(t)) return 'Pasta en wok'
  if (/kwark|skyr|yoghurt|havermout|muesli|oats|smoothie|shake/.test(t)) return 'Bowl'
  if (/rijst|aardappel|kip|rund|gehakt|zalm|vis|couscous|quinoa/.test(t)) return 'Warm'
  if (/salade/.test(t)) return 'Licht en snel'
  return 'Klassiek'
}
const wisselNiveauVan = (m) => {
  const l = (Array.isArray(m?.labels) ? m.labels : []).map(String).find(x => x.startsWith('wissel_'))
  return l ? Number(l.slice(7)) : null
}

export default function AIAlternativesModal({
  // Opent het maaltijd-aanmaakscherm (Mijn maaltijden in het log-venster).
  onMaaltijdAanmaken,
  isOpen,
  onClose,
  currentMeal,
  onSelectMeal,
  db,
  service,
  client,
  // Ingebouwd in het log-venster ("Coach maaltijden"): geen eigen overlay,
  // titel of huidige maaltijd; een tik op een kaart kiest hem meteen via
  // onKiesMaaltijd (de portie kies je daarna in het log-venster).
  embedded = false,
  onKiesMaaltijd,
  // Coach-venster: zoekpogingen niet in zoek_log (de coach is geen klant).
  zonderLog = false,
  // Na 'Wissel': de keuze waar het geldt (dagkiezer), in dit venster in
  // plaats van de lijst. Komt van de ouder, die ook het opslaan doet.
  waarInhoud = null,
  // Herhaal dezelfde maaltijd voor de hele week (zet voor alle dagen).
  onHerhaalMaaltijd = null,
}) {
  const isMobile = window.innerWidth <= 768
  const zoekLog = useZoekLog({ db: zonderLog ? null : db, client, modus: 'products', context: 'wissel' })
  const filteredMealsRef = useRef([])
  const [searchTerm, setSearchTerm] = useState('')
  // Drie keuzes in plaats van één rij chips: welk moment, waar zoeken, en de
  // volgorde. De eerste twee snijden de lijst bij, de derde bepaalt alleen de
  // volgorde — daarom is die er één en geen meervoud.
  const [moment, setMoment] = useState('alles')
  const [bron, setBron] = useState('alles')
  const [sortering, setSortering] = useState('smart')
  // Grenzen in plaats van alleen volgorde: "laat me alles zien onder de 400
  // kcal" of "minstens 30 gram eiwit". De volgorde-keuze zegt hoe de lijst
  // gesorteerd is, dit zegt wat er in mag.
  const [maxKcal, setMaxKcal] = useState('')
  const [minEiwit, setMinEiwit] = useState('')
  // Filters achter één knop (27 okt 2026): in beeld alleen het moment, de
  // rest in een blad. Wat afwijkt van de standaard staat als chipje in beeld.
  const [filterOpen, setFilterOpen] = useState(false)
  // Aangetikte maaltijd: verschijnt in de cirkel bovenaan, met een knop
  // onderaan om door te gaan (27 okt 2026).
  const [gekozen, setGekozen] = useState(null)
  // Bovenin: Gerechten, of het hele zoek- en logvenster (15 nov 2026).
  const [logModus, setLogModus] = useState(false)
  // Bewerkstand voor de gekozen maaltijd: grammen per ingrediënt aanpassen
  // terwijl de macro's bovenin meelopen. De aangepaste versie gaat alleen
  // naar het plan van deze klant; de maaltijd in de database blijft gelijk.
  const [bewerk, setBewerk] = useState(false)
  const [bewerkIngr, setBewerkIngr] = useState(null) // uitgeschreven regels
  const [bewerkGram, setBewerkGram] = useState({})
  // Ingeklapte groepen in de lijst (op kopje).
  const [dicht, setDicht] = useState(() => new Set())
  // Groep per maaltijd uit de laatste lijst (0 eigen, 1 aanrader, 2 rest),
  // voor de kopjes in de lijst.
  const laagRef = useRef(new Map())
  // Het caloriedoel bepaalt welk dagmenu-niveau je ziet. Het zit niet altijd
  // op het client-object dat dit venster binnenkrijgt, dus halen we het er zo
  // nodig zelf bij — anders valt het hele niveau weg en blijft er van de
  // suggesties niets over.
  const [doelKcal, setDoelKcal] = useState(client?.target_calories || null)
  const [alternatives, setAlternatives] = useState([])
  const [allMeals, setAllMeals] = useState([])
  const [customMeals, setCustomMeals] = useState([])
  const [coachOptions, setCoachOptions] = useState([]) // door coach gecureerde swaps voor dit slot
  // Alle coach-lijsten, per moment. De coach kiest zijn vervangers per slot,
  // dus "Coach-suggesties + Lunch" hoort zijn lunch-lijst te tonen — niet de
  // lijst van het slot dat je toevallig wisselt, gefilterd op timing.
  const [coachPerMoment, setCoachPerMoment] = useState({})
  // Vaste wisselopties voor het kcal-niveau van de klant, per moment.
  const [wisselPerMoment, setWisselPerMoment] = useState({})
  // Gerechten die naar de macro's van de huidige maaltijd zijn geschaald, in hele porties (18 nov 2026).
  const [zelfdeMacros, setZelfdeMacros] = useState([])
  // Maaltijd die naar "Mijn maaltijden" gaat; het blad vraagt eerst bij welk
  // moment hij hoort.
  const [sterMeal, setSterMeal] = useState(null)
  const [sterBezig, setSterBezig] = useState(false)
  // Maaltijd waarvan het info-blad open staat, met zijn uitgeschreven
  // ingrediënten (die zijn in ai_meals alleen verwijzingen).
  const [infoMeal, setInfoMeal] = useState(null)
  const [infoIngredienten, setInfoIngredienten] = useState(null)
  // Aangepaste hoeveelheden in het info-blad, per regel (index -> gram).
  const [infoGram, setInfoGram] = useState({})
  const [infoBezig, setInfoBezig] = useState(false)
  const [loading, setLoading] = useState(true)
  const [selectedMeal, setSelectedMeal] = useState(null)

  // Slot van de huidige maaltijd → naar de curatie-slots (snack1/2/3 → snack,
  // behalve een avondsnack: die heeft een eigen lijst en een eigen moment).
  // Het label op de kaart wint van het slot: een coach die een lunchplek
  // "Diner" noemt (maaltijden verschoven in het plan), bedoelt een diner, en
  // dan hoort de swaplijst op diner te openen (Mark Behr, 12 okt 2026).
  const slotKey = (() => {
    if (isAvondsnack(currentMeal?.slot || currentMeal?.timeSlot, currentMeal)) return 'avondsnack'
    const herken = (tekst) => {
      const v = String(tekst || '').toLowerCase()
      if (v.includes('breakfast') || v.includes('ontbijt')) return 'breakfast'
      if (v.includes('lunch')) return 'lunch'
      if (v.includes('dinner') || v.includes('diner') || v.includes('avondeten')) return 'dinner'
      if (v.includes('pre')) return 'pre_workout'
      if (v.includes('post')) return 'post_workout'
      if (v.includes('snack')) return 'snack'
      return null
    }
    // Een label zonder herkenbaar moment ("Maaltijd 3") valt terug op het slot.
    return herken(currentMeal?.display_label)
      || herken(currentMeal?.slot || currentMeal?.timeSlot || currentMeal?.timing?.[0])
      || 'snack'
  })()

  const momentOpties = [
    { id: 'alles', label: 'Alle maaltijden' },
    { id: 'breakfast', label: 'Ontbijt' },
    { id: 'lunch', label: 'Lunch' },
    { id: 'dinner', label: 'Diner' },
    { id: 'snack', label: 'Snack' },
    { id: 'avondsnack', label: 'Avondsnack' },
    { id: 'pre_workout', label: 'Pre-workout' },
    { id: 'post_workout', label: 'Post-workout' },
  ]


  // Vier in plaats van zeven: meer kcal, zelfde eiwit en minder eiwit koos
  // bijna niemand (de sorteringen zelf blijven bestaan, zie hieronder).
  const sorteerOpties = [
    { id: 'smart', label: 'Beste match' },
    { id: 'less-cal', label: 'Minder kcal' },
    { id: 'more-protein', label: 'Meer eiwit' },
    { id: 'same-cal', label: 'Zelfde kcal' },
  ]

  // Wat staat er anders dan standaard? Die worden chipjes met een kruisje.
  const afwijkingen = [
    sortering !== 'smart' && { id: 'sort', label: sorteerOpties.find(o => o.id === sortering)?.label || 'Volgorde', terug: () => setSortering('smart') },
    maxKcal && { id: 'kcal', label: `max ${maxKcal} kcal`, terug: () => setMaxKcal('') },
    minEiwit && { id: 'eiwit', label: `min ${minEiwit}g eiwit`, terug: () => setMinEiwit('') },
  ].filter(Boolean)
  const allesTonen = () => { setMoment('alles'); setBron('alles'); setSortering('smart'); setMaxKcal(''); setMinEiwit('') }

  useEffect(() => {
    if ((isOpen || embedded) && currentMeal) {
      loadAlternatives()
    }
    return () => {
      setSelectedMeal(null)
      setGekozen(null)
      setBewerk(false); setBewerkIngr(null); setBewerkGram({})
      setSearchTerm('')
      setMoment('alles')
      setBron('alles')
      setSortering('smart')
    }
  }, [isOpen, currentMeal])

  // Pagina eronder vastzetten zolang het venster open is. Anders pakte iOS
  // de eerste veeg voor de maaltijdpagina en scrolde de lijst pas bij de
  // tweede (Kersten, 27 okt 2026).
  useEffect(() => {
    if (!isOpen || embedded) return
    const html = document.documentElement, body = document.body
    const oud = [html.style.overflow, body.style.overflow]
    html.style.overflow = 'hidden'; body.style.overflow = 'hidden'
    return () => { html.style.overflow = oud[0]; body.style.overflow = oud[1] }
  }, [isOpen, embedded])

  const loadAlternatives = async () => {
    // Al eerder geladen (zelfde sessie)? Dan staat de lijst er direct en
    // verversen we op de achtergrond, zonder laadscherm.
    const sleutel = `${client?.id || currentMeal?.client_id || ''}|${slotKey}|${currentMeal?.meal_id || currentMeal?.id || ''}|${Math.round(currentMeal?.calories || 0)}`
    const vorige = klantCache.get(sleutel)
    if (vorige) zetLijsten(vorige)
    setLoading(!vorige)
    try {
      const uitkomst = await haalAlles()
      klantCache.set(sleutel, uitkomst)
      zetLijsten(uitkomst)
    } catch (error) {
      console.error('Failed to load alternatives:', error)
    } finally {
      setLoading(false)
    }
  }

  const zetLijsten = (u) => {
    setAlternatives(u.smartAlts)
    setAllMeals(u.meals)
    setCustomMeals(u.custom)
    setCoachOptions(u.curated)
    setCoachPerMoment(u.perMoment)
    setWisselPerMoment(u.wissel)
    setZelfdeMacros(u.zelfde || [])
    if (u.doel) setDoelKcal(u.doel)
    // Wissel je een ontbijt, dan wil je bijna altijd een ander ontbijt zien.
    setMoment(slotKey)
    // Eén lijst voor alles (zie getFilteredMeals); geen bron meer kiezen.
    setBron('alles')
  }

  // Alles tegelijk ophalen: vroeger stonden hier acht rondes naar de
  // database ná elkaar, met elke keer ~1,5 MB aan maaltijden. Dat wat voor
  // iedereen gelijk is (alle maaltijden, dagmenu's, wisselopties) komt uit
  // de gedeelde cache bovenaan dit bestand (Kersten, 27 okt 2026: "laadt
  // een beetje sloom").
  const haalAlles = async () => {
    const sb = db.supabase
    const clientId = client?.id || currentMeal?.client_id || null

    // Het caloriedoel bepaalt welk dagmenu- en wisselniveau je ziet. Het zit
    // niet altijd op het client-object, dus zo nodig zelf ophalen.
    const doelBelofte = (async () => {
      const doel = client?.target_calories || doelKcal
      if (doel || !client?.id) return doel || null
      const { data: rij } = await sb.from('clients').select('target_calories').eq('id', client.id).maybeSingle()
      return rij?.target_calories || null
    })().then(r => r, () => null)

    const [smartAlts, meals, swapSlots, dagmenu, opties, customRuw] = await Promise.all([
      service.getSmartAlternatives(currentMeal, slotKey).then(r => r || [], () => []),
      // needs_review eruit: daar loopt de kcal uit de pas met de
      // ingrediënten, en juist deze lijst belooft een kcal-vergelijking.
      haalPool(sb),
      // Door de coach gecureerde swaps; de RPC past zijn standaard-swaps toe
      // als er voor deze klant niets is ingesteld.
      clientId
        ? sb.rpc('get_effective_swap_options', { p_client_id: clientId }).then(r => r.data || {}, () => ({}))
        : Promise.resolve({}),
      // Dagmenu's: elk moment heeft binnen een niveau vijf onderling
      // inwisselbare gerechten. Niveau = dichtst bij het doel van de klant.
      doelBelofte.then(doel => {
        const niveau = niveauVoorDoel(doel)
        return niveau ? haalOpNaam(sb, `dagmenu${niveau}_%`) : []
      }).then(r => r, e => { console.warn('Dagmenu-suggesties:', e?.message); return [] }),
      // Wisselopties: per niveau en moment een vaste set binnen dezelfde
      // kcal-band, in hele porties.
      doelBelofte.then(doel => {
        const wNiveau = wisselNiveauVoorDoel(doel)
        return wNiveau ? haalOpNaam(sb, `wissel${wNiveau}_%`) : []
      }).then(r => r, e => { console.warn('Wisselopties:', e?.message); return [] }),
      // Eigen maaltijden van de klant; getMealById kent custom-meal-IDs al.
      client?.id
        ? sb.from('ai_custom_meals')
            .select('id, name, calories, protein, carbs, fat, image_url, section, meal_type, ingredients_list')
            .eq('client_id', client.id)
            .eq('is_active', true)
            .then(r => r.data || [], () => [])
        : Promise.resolve([]),
    ])
    const doel = await doelBelofte

    // Coach-lijsten: alle id's uit álle slots in één keer, zodat je ook de
    // lijsten van andere momenten kunt kiezen. Meestal staan ze al in de
    // pool; alleen wat daar ontbreekt halen we nog op.
    let curated = []
    const perMoment = {}
    try {
      const alleIds = [...new Set(Object.values(swapSlots).flatMap(v => v?.meal_ids || []))]
      if (alleIds.length > 0) {
        const opId = new Map(meals.filter(m => alleIds.includes(m.id)).map(m => [m.id, m]))
        const mist = alleIds.filter(id => !opId.has(id))
        if (mist.length) {
          const { data: extra } = await sb.from('ai_meals').select('*').in('id', mist)
          ;(extra || []).forEach(m => opId.set(m.id, m))
        }
        // Behoud per slot de volgorde waarin de coach ze koos.
        Object.entries(swapSlots).forEach(([slot, v]) => {
          const lijst = (v?.meal_ids || []).map(id => opId.get(id)).filter(Boolean)
          if (lijst.length === 0) return
          const moment = swapSlotNaarMoment(slot)
          perMoment[moment] = [...(perMoment[moment] || []), ...lijst]
        })
        // Avondsnack zonder eigen lijst valt terug op de snacklijst.
        const eigenIds = swapSlots?.[slotKey]?.meal_ids?.length ? swapSlots[slotKey].meal_ids : (swapSlots?.[basisMoment(slotKey)]?.meal_ids || [])
        curated = eigenIds.map(id => opId.get(id)).filter(Boolean)
      }
    } catch (e) { /* geen curatie → gewoon de normale pool */ }

    // Dagmenu's achter wat de coach zelf koos.
    const alGekozen = new Set(curated.map(m => m.id))
    dagmenu.forEach(m => {
      const moment = slotNaarMoment((Array.isArray(m.timing) ? m.timing[0] : m.timing) || m.meal_type)
      if (!(perMoment[moment] || []).some(x => x.id === m.id)) {
        perMoment[moment] = [...(perMoment[moment] || []), m]
      }
      if (moment === basisMoment(slotKey) && !alGekozen.has(m.id)) {
        curated = [...curated, m]
        alGekozen.add(m.id)
      }
    })

    const wissel = {}
    opties.forEach(m => {
      const mo = slotNaarMoment((Array.isArray(m.timing) ? m.timing[0] : m.timing) || m.meal_type)
      wissel[mo] = [...(wissel[mo] || []), m]
    })
    Object.values(wissel).forEach(lijst => lijst.sort((a, b) => {
      const ga = GROEP_VOLGORDE.indexOf(groepVan(a)), gb = GROEP_VOLGORDE.indexOf(groepVan(b))
      return ga !== gb ? ga - gb : String(a.name).localeCompare(String(b.name))
    }))

    const custom = customRuw.map(m => ({ ...m, _isCustom: true }))
    // Bij welk moment hoort een eigen maaltijd zonder sectie? Afgeleid uit
    // waar de klant hem logde: elk moment met minstens een kwart van zijn
    // logs telt. Geen logs = blijft overal staan (Kersten, 27 okt 2026).
    try {
      const zonder = custom.filter(m => !m.section)
      if (zonder.length && client?.id) {
        const { data: logs } = await sb
          .from('consumed_meals').select('meal_id, meal_name, meal_type')
          .eq('client_id', client.id)
          .gte('consumed_at', new Date(Date.now() - 365 * 864e5).toISOString())
          .then(r => r, () => ({ data: [] }))
        const NAAR = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', snack: 'snack', pre_workout: 'pre_workout', post_workout: 'post_workout', avondsnack: 'avondsnack' }
        zonder.forEach(m => {
          const tel = {}
          let totaal = 0
          ;(logs || []).forEach(l => {
            const zelfde = l.meal_id === m.id || (l.meal_name || '').trim().toLowerCase() === (m.name || '').trim().toLowerCase()
            const mo = NAAR[String(l.meal_type || '').toLowerCase()]
            if (!zelfde || !mo) return
            tel[mo] = (tel[mo] || 0) + 1; totaal++
          })
          const momenten = Object.entries(tel).filter(([, n]) => n / totaal >= 0.25).map(([mo]) => mo)
          if (momenten.length) m._momenten = momenten
        })
      }
    } catch {}

    // Zelfde macro's: gerechten van dit moment, geschaald naar de maaltijd die
    // de klant wisselt, in hele porties. Alleen bij wisselen (niet in het
    // log-venster, daar is geen maaltijd om op te passen).
    let zelfde = []
    try {
      const kcal = Number(currentMeal?.calories) || 0
      if (!embedded && kcal >= 80) {
        const mo = basisMoment(slotKey)
        const huidigId = currentMeal?.meal_id || currentMeal?.id
        // Dezelfde maaltijd (ook als '(aangepast)'-versie) is geen wissel.
        const kaal = (n) => String(n || '').replace(/\(aangepast\)/gi, '').trim().toLowerCase()
        const huidigNaam = kaal(currentMeal?.name)
        const kand = meals.filter(m => {
          if (m.partner || m.id === huidigId || kaal(m.name) === huidigNaam) return false
          const t = (Array.isArray(m.timing) ? m.timing : []).map(x => String(x).toLowerCase())
          if (!t.includes(mo)) return false
          const l = Array.isArray(m.ingredients_list) ? m.ingredients_list : []
          return l.length >= 2 && l.every(i => i?.ingredient_id) && m.calories >= kcal * 0.4 && m.calories <= kcal * 2.5
        })
        const ids = [...new Set(kand.flatMap(m => m.ingredients_list.map(i => i.ingredient_id)))]
        const [ingredienten, vetbron] = await Promise.all([haalIngredienten(sb, ids), haalVetbronnen(sb).then(r => r, () => ({}))])
        const voorkeur = new Set([...curated, ...dagmenu, ...opties, ...meals.filter(m => String(m.internal_name || '').startsWith('wissel'))].map(m => m.id))
        // Alles wat past, beste eerst; ruim genoeg om elke groep te kunnen vullen.
        const alle = maakWisselOpties({ huidig: currentMeal, kandidaten: kand, ingredienten, vetbron, voorkeur, moment: mo, aantal: 200, ruim: true })
          .map(m => ({ ...m, _groep: groepOfAfgeleid(m) }))
        // De kern van de maaltijd die de klant wisselt: bijna hetzelfde gerecht is geen wissel.
        const huidigKcal = (Array.isArray(currentMeal?.ingredients_list) ? currentMeal.ingredients_list : []).map(i => {
          const ing = ingredienten.get(i?.ingredient_id)
          return ing ? { id: ing.id, kcal: (Number(ing.calories_per_100g) || 0) * (Number(i.amount) || 0) / 100 } : null
        }).filter(Boolean)
        const huidigTotaal = huidigKcal.reduce((t, x) => t + x.kcal, 0)
        const huidigAls = { name: currentMeal?.name, _kern: huidigKcal.filter(x => x.kcal >= huidigTotaal * 0.12).map(x => x.id) }
        // Per groep drie echt verschillende gerechten: eerst wat strak past, dan aanvullen met wat iets ruimer past.
        zelfde = kiesPerGroep(alle, huidigAls, GROEP_PER_MOMENT[mo] || GROEP_VOLGORDE, PER_GROEP)
      }
    } catch (e) { console.warn('Zelfde macro\'s:', e?.message) }

    return {
      zelfde,
      smartAlts,
      // Partnergerechten die niet meer leverbaar zijn horen er niet tussen.
      meals: meals.filter(m => !m.partner || m.partner_actief !== false),
      custom, curated, perMoment, wissel, doel,
    }
  }

  // Hoort een maaltijd bij het gekozen moment? ai_meals heeft `timing` als
  // lijst (breakfast/lunch/dinner/snack/pre_workout/…), eigen maaltijden
  // hebben één `section` die soms Nederlands is ("ontbijt", "diner").
  const SECTIE_NAAR_MOMENT = {
    ontbijt: 'breakfast', lunch: 'lunch', diner: 'dinner', avondeten: 'dinner',
    snack: 'snack', snacks: 'snack', tussendoortje: 'snack',
    // Secties van Mijn maaltijden (MyMealsTab) schrijven 'snacks' en
    // 'pre_workout'; post-workout valt daar onder snacks.
    pre_workout: 'pre_workout', post_workout: 'snack',
  }
  // Dagmenu's: elk gerecht draagt het label van zijn niveau (dagmenu_2000,
  // _2500, _3000). Dezelfde gerechten bestaan in drie maten, dus je ziet er
  // maar één — anders kiest een klant van 2000 kcal een bord van 3000.
  //
  // Welk niveau dat is, hangt aan het caloriedoel van de klant en niet aan de
  // maaltijd die hij toevallig wisselt. Dat laatste ging mis: eet hij een dag
  // uit het 2000-menu terwijl zijn doel 3150 is, dan filterde hij juist de
  // suggesties weg die bij hem passen. Is het doel onbekend, dan volgen we
  // alsnog de maaltijd.
  const niveauVan = (m) => {
    const labels = Array.isArray(m?.labels) ? m.labels : []
    const label = labels.map(String).find(l => l.startsWith('dagmenu_'))
    return label ? Number(label.replace('dagmenu_', '')) : null
  }
  const huidigNiveau = niveauVoorDoel(client?.target_calories || doelKcal) || niveauVan(currentMeal)
  const huidigWisselNiveau = wisselNiveauVoorDoel(client?.target_calories || doelKcal) || wisselNiveauVan(currentMeal)

  const momentenVan = (m) => {
    const uit = new Set()
    ;(Array.isArray(m?.timing) ? m.timing : []).forEach(t => uit.add(String(t).toLowerCase()))
    if (m?.section) {
      const s = String(m.section).toLowerCase()
      uit.add(SECTIE_NAAR_MOMENT[s] || s)
    }
    if (m?.slot) uit.add(String(m.slot).toLowerCase())
    // Eigen maaltijden: meal_type (meal prep zet ['snack']) en het afgeleide
    // moment uit de logs. 'custom' zegt niets over het moment.
    ;(Array.isArray(m?.meal_type) ? m.meal_type : []).forEach(t => { if (t && t !== 'custom') uit.add(String(t).toLowerCase()) })
    ;(m?._momenten || []).forEach(t => uit.add(t))
    return uit
  }


  const getFilteredMeals = () => {
    const currentCal = currentMeal?.calories || 0
    const currentProt = currentMeal?.protein || 0
    const nietZelf = (m) => m.id !== currentMeal?.id

    // 1. Eén lijst (27 okt 2026, Kersten): geen keuze meer waar je zoekt.
    //    Eerst je eigen maaltijden, dan de aanraders (vaste wisselopties en
    //    wat je coach zette: voor de klant hetzelfde), dan de rest van de
    //    database (kant-en-klaar zit daartussen). `laag` onthoudt de groep
    //    voor de volgorde en de kopjes. Het moment filtert eigen maaltijden
    //    en de database op timing; aanraders zijn al per moment gekozen.
    const pastMoment = (m) => {
      if (moment === 'alles') return true
      const set = momentenVan(m)
      return set.size === 0 || set.has(moment) || set.has(basisMoment(moment))
    }
    const aanraders = moment !== 'alles'
      ? [...(wisselPerMoment[basisMoment(moment)] || []),
         ...(coachPerMoment[moment]?.length ? coachPerMoment[moment] : (coachPerMoment[basisMoment(moment)] || []))]
      : [...Object.values(wisselPerMoment).flat(), ...coachOptions, ...Object.values(coachPerMoment).flat()]
    const gezienPool = new Set()
    const laag = new Map()
    const neem = (lijst, l) => lijst.filter(m => {
      if (!m || !nietZelf(m) || gezienPool.has(m.id)) return false
      gezienPool.add(m.id); laag.set(m.id, l)
      return true
    })
    laagRef.current = laag
    // Bovenaan: dezelfde macro's als de maaltijd die je wisselt. Alleen op het
    // eigen moment; kies je een ander moment, dan past de vergelijking niet.
    const metZelfde = moment === slotKey ? zelfdeMacros : []
    let pool = [
      ...neem(metZelfde, -1),
      ...neem(customMeals.filter(pastMoment), 0),
      ...neem(aanraders, 1),
      ...neem(allMeals.filter(pastMoment), 2),
    ]

    // 2. Zoekterm gaat vóór het moment-filter én vóór de bron: typ je iets,
    // dan wil je het vinden, ook als het bij een ander moment of in een
    // andere lijst staat. Zocht dit alleen binnen de gekozen bron, dan gaf
    // "prepmymeal" onder Wisselopties niets. Ook de maker telt mee
    // (prepmymeal, kant-en-klaar), en alle woorden moeten erin staan.
    if (searchTerm) {
      const plat = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ')
      const woorden = plat(searchTerm).split(' ').filter(Boolean)
      const alles = bron === 'mine' ? pool : (() => {
        const gezien = new Set()
        return [...pool, ...Object.values(wisselPerMoment).flat(), ...coachOptions, ...customMeals, ...allMeals].filter(m => {
          if (!nietZelf(m) || gezien.has(m.id)) return false
          gezien.add(m.id)
          return true
        })
      })()
      const hooi = (m) => {
        const t = `${plat(m.name)} ${plat(m.name_en)} ${m.partner ? `${plat(m.partner)} prep my meal kant en klaar` : ''}`
        return { t, compact: t.replace(/ /g, ''), losse: t.split(' ').filter(Boolean) }
      }
      // Hoe goed past een zoekwoord? (18 nov 2026, uit het zoek_log: 62% van
      // de zoekopdrachten hier eindigde zonder keuze.)
      //   3 = een woord in de naam begint ermee
      //   2 = het staat ergens in de naam (vanaf 3 letters; "ik" en "ll" gaven
      //       eerst tientallen toevalstreffers midden in een woord)
      //   1 = tikfout: één letter ernaast, twee bij 8+ letters ("stampo",
      //       "biterhammen", "carpacio")
      const afstand = (x, y, max) => {
        if (Math.abs(x.length - y.length) > max) return max + 1
        let vorig = Array.from({ length: y.length + 1 }, (_, i) => i)
        for (let i = 1; i <= x.length; i++) {
          const nu = [i]
          let min = i
          for (let j = 1; j <= y.length; j++) {
            nu[j] = Math.min(vorig[j] + 1, nu[j - 1] + 1, vorig[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))
            if (nu[j] < min) min = nu[j]
          }
          if (min > max) return max + 1
          vorig = nu
        }
        return vorig[y.length]
      }
      const raak = (w, h) => {
        if (h.losse.some(x => x.startsWith(w))) return 3
        if (w.length >= 3 && (h.t.includes(w) || h.compact.includes(w))) return 2
        if (w.length >= 5) {
          const max = w.length >= 8 ? 2 : 1
          // Ook tegen het begin van een langer woord: je bent nog aan het typen.
          if (h.losse.some(x => x.length >= 4 && (afstand(w, x, max) <= max || (x.length > w.length && afstand(w, x.slice(0, w.length), max) <= max)))) return 1
        }
        return 0
      }
      const begin = plat(searchTerm).trim()
      const treffers = []
      alles.forEach((m, i) => {
        const h = hooi(m)
        let som = 0
        for (const w of woorden) {
          const r = raak(w, h)
          if (!r) return
          som += r
        }
        treffers.push({ m, i, som: som / woorden.length, begin: plat(m.name).startsWith(begin) ? 1 : 0 })
      })
      // Naam die met de zoekterm begint eerst, dan de beste woordtreffers.
      return treffers.sort((x, y) => y.begin - x.begin || y.som - x.som || x.i - y.i).map(x => x.m)
    }

    // 3. Welk moment? Maaltijden zonder moment blijven staan — 19 van de 482
    // hebben geen timing, en die wegfilteren maakt ze onvindbaar.
    // Coach-lijsten zijn al per moment gekozen; er nog eens de timing van de
    // maaltijd overheen leggen zou precies de suggesties wegfilteren die de
    // coach bewust op die plek zette.
    let meals = pool

    // Zit je in een dagmenu, dan vallen de andere niveaus weg. Eet je niet uit
    // een dagmenu, dan blijft alles staan zoals het was.
    if (huidigNiveau) {
      meals = meals.filter(m => {
        const n = niveauVan(m)
        // De maaltijd die je nu wisselt blijft altijd staan, ook als hij uit
        // een ander niveau komt: hem verstoppen zou raar zijn.
        if (m.id && currentMeal && (m.id === (currentMeal.meal_id || currentMeal.id))) return true
        return m._zelfdeMacros || !n || n === huidigNiveau
      })
    }
    // Wisselopties van een ander niveau horen nooit in de lijst: die zijn
    // voor een ander caloriedoel gemaakt.
    meals = meals.filter(m => {
      const n = wisselNiveauVan(m)
      return m._zelfdeMacros || !n || !huidigWisselNiveau || n === huidigWisselNiveau
    })

    // 4. Grenzen op kcal en eiwit. Wie een maximum of minimum invult, wil die
    // maaltijden zien en de rest niet — ook niet onderaan.
    const kcalGrens = parseFloat(String(maxKcal).replace(',', '.'))
    const eiwitGrens = parseFloat(String(minEiwit).replace(',', '.'))
    if (Number.isFinite(kcalGrens) && kcalGrens > 0) {
      meals = meals.filter(m => (m.calories || 0) <= kcalGrens)
    }
    if (Number.isFinite(eiwitGrens) && eiwitGrens > 0) {
      meals = meals.filter(m => (m.protein || 0) >= eiwitGrens)
    }

    // 5. Volgorde.
    const opCal = (m) => m.calories || 0
    const opProt = (m) => m.protein || 0
    // Wisselopties staan op groep (Op brood, Wrap, Warm, …); die volgorde is
    // al gezet bij het laden.
    switch (sortering) {
      case 'same-cal':
        return [...meals].sort((a, b) => Math.abs(opCal(a) - currentCal) - Math.abs(opCal(b) - currentCal))
      case 'more-cal':
        return [...meals].filter(m => opCal(m) > currentCal).sort((a, b) => opCal(a) - opCal(b))
      case 'less-cal':
        return [...meals].filter(m => opCal(m) > 0 && opCal(m) < currentCal).sort((a, b) => opCal(b) - opCal(a))
      case 'same-protein':
        return [...meals].sort((a, b) => Math.abs(opProt(a) - currentProt) - Math.abs(opProt(b) - currentProt))
      case 'more-protein':
        return [...meals].filter(m => opProt(m) > currentProt).sort((a, b) => opProt(a) - opProt(b))
      case 'less-protein':
        return [...meals].filter(m => opProt(m) < currentProt).sort((a, b) => opProt(b) - opProt(a))
      default: {
        // Beste match: de volgorde die de service al bedacht (kcal + eiwit
        // tegen elkaar afgewogen), voor zover die maaltijden in de pool
        // zitten; de rest erachter op kcal-verschil.
        // Per groep: eigen maaltijden, aanraders (in hun eigen volgorde,
        // die staat op groep: Op brood, Wrap, …), dan de rest.
        const rang = new Map((alternatives || []).map((m, i) => [m.id, i]))
        const volg = new Map(meals.map((m, i) => [m.id, i]))
        return [...meals].sort((a, b) => {
          const la = laag.get(a.id) ?? 2, lb = laag.get(b.id) ?? 2
          if (la !== lb) return la - lb
          if (la === 1 || la === -1) return volg.get(a.id) - volg.get(b.id)
          const ra = rang.has(a.id) ? rang.get(a.id) : Infinity
          const rb = rang.has(b.id) ? rang.get(b.id) : Infinity
          if (ra !== rb) return ra - rb
          return Math.abs(opCal(a) - currentCal) - Math.abs(opCal(b) - currentCal)
        })
      }
    }
  }

  // Een maaltijd uit de lijst kopiëren naar de eigen maaltijden. Bewust een
  // kopie in ai_custom_meals en geen verwijzing: "Mijn maaltijden" is een
  // eigen lijst die je daarna kunt aanpassen, en de rest van de app leest die
  // tabel al.
  // De ingrediënten van een ai_meal zijn verwijzingen: {ingredient_id, amount,
  // unit}, zonder naam en zonder macro's. Het maaltijd-scherm rekent zijn
  // totalen uít de ingrediënten, dus zo'n lijst kopiëren gaf een maaltijd van
  // 0 kcal met regels als "250gram". Daarom slaan we ze hier uitgeschreven op:
  // naam plus de macro's voor die hoeveelheid.
  const schrijfIngredientenUit = async (lijst) => {
    const rijen = Array.isArray(lijst) ? lijst : []
    const ids = [...new Set(rijen.map(r => r?.ingredient_id).filter(Boolean))]
    if (ids.length === 0) {
      // Al uitgeschreven (eigen maaltijd) of niets bekend: alleen doorgeven
      // wat zelf al macro's heeft, anders liever niets dan nullen.
      return rijen.some(r => r?.calories || r?.protein) ? rijen : null
    }
    try {
      const { data, error } = await db.supabase
        .from('ai_ingredients')
        .select('id, name, calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g')
        .in('id', ids)
      if (error) throw error
      const opId = new Map((data || []).map(i => [i.id, i]))
      const uit = rijen.map(r => {
        const bron = opId.get(r.ingredient_id)
        if (!bron) return null
        const gram = Number(r.amount) || 0
        const deel = gram / 100
        return {
          name: bron.name,
          amount: gram,
          unit: r.unit || 'gram',
          ingredient_id: r.ingredient_id,
          calories: Math.round((bron.calories_per_100g || 0) * deel),
          protein: Math.round((bron.protein_per_100g || 0) * deel * 10) / 10,
          carbs: Math.round((bron.carbs_per_100g || 0) * deel * 10) / 10,
          fat: Math.round((bron.fat_per_100g || 0) * deel * 10) / 10,
        }
      }).filter(Boolean)
      return uit.length ? uit : null
    } catch (e) {
      console.error('Ingrediënten uitschrijven mislukt:', e)
      return null
    }
  }

  const bewaarInMijnMaaltijden = async (meal, sectie) => {
    if (!meal || !client?.id || !db?.supabase) return
    setSterBezig(true)
    try {
      const ingredienten = await schrijfIngredientenUit(meal.ingredients_list)
      const { data, error } = await db.supabase.from('ai_custom_meals').insert({
        client_id: client.id,
        name: meal.name,
        calories: Math.round(meal.calories || 0),
        protein: Math.round(meal.protein || 0),
        carbs: Math.round(meal.carbs || 0),
        fat: Math.round(meal.fat || 0),
        fiber: Math.round(meal.fiber || 0),
        ingredients_list: ingredienten,
        image_url: meal.image_url || null,
        // "Mijn maaltijden" deelt in op sectie-id's ('ontbijt', 'snacks'),
        // niet op log-momenten ('breakfast', 'snack'). Zonder deze vertaling
        // kwam een gesterd ontbijt daar onder "Overige" te staan.
        section: MOMENT_NAAR_SECTIE[sectie] || sectie || null,
        is_active: true,
      }).select().single()
      if (error) throw error
      setCustomMeals(prev => [...prev, { ...data, _isCustom: true }])
      setSterMeal(null)
    } catch (e) {
      console.error('Opslaan in mijn maaltijden mislukt:', e)
      alert('Kon de maaltijd niet aan je eigen maaltijden toevoegen.')
    } finally {
      setSterBezig(false)
    }
  }

  // Kiezen: in het log-venster meteen door naar de portie, anders eerst het
  // vergelijk-blad.
  const kies = (meal) => {
    if (searchTerm.trim().length >= 2) {
      zoekLog.gekozen(meal, filteredMealsRef.current.indexOf(meal))
    }
    if (embedded) { onKiesMaaltijd?.(meal); return }
    // In de cirkel bovenaan; nog een keer tikken haalt hem eruit. Door naar
    // de pop-up oud -> nieuw gaat met de knop onderaan.
    setGekozen(prev => (prev?.id === meal.id ? null : meal))
    setBewerk(false); setBewerkIngr(null); setBewerkGram({})
  }

  const openInfo = async (meal) => {
    setInfoMeal(meal)
    setInfoIngredienten(null)
    setInfoGram({})
    const uit = await schrijfIngredientenUit(meal.ingredients_list)
    setInfoIngredienten(uit || [])
  }

  // Hoeveelheden aanpassen in het info-blad. Elke regel schaalt lineair mee
  // met zijn oorspronkelijke hoeveelheid; de totalen bovenin rekenen live.
  const infoRegels = (infoIngredienten || []).map((ing, i) => {
    const orig = Number(ing.amount) || 0
    const nu = infoGram[i] !== undefined ? Math.max(0, Number(infoGram[i]) || 0) : orig
    const f = orig > 0 ? nu / orig : 0
    const r1 = (x) => Math.round((Number(x) || 0) * f * 10) / 10
    return {
      ...ing, amount: nu,
      calories: Math.round((Number(ing.calories) || 0) * f),
      protein: r1(ing.protein), carbs: r1(ing.carbs), fat: r1(ing.fat),
    }
  })
  const infoAangepast = Object.keys(infoGram).some(i =>
    Number(infoGram[i]) !== Number(infoIngredienten?.[i]?.amount))
  const infoTotaal = infoAangepast
    ? infoRegels.reduce((t, r) => ({
        calories: t.calories + r.calories, protein: t.protein + r.protein,
        carbs: t.carbs + r.carbs, fat: t.fat + r.fat,
      }), { calories: 0, protein: 0, carbs: 0, fat: 0 })
    : infoMeal

  // Eigen maaltijd aangepast: die overschrijven (27 okt 2026). Met `kiezen`
  // daarna ook kiezen, anders alleen opslaan en het blad sluiten.
  const bewaarEigen = async (kiezen) => {
    if (!infoMeal?._isCustom || !db?.supabase) return
    setInfoBezig(true)
    try {
      const wijziging = {
        calories: Math.round(infoTotaal.calories || 0),
        protein: Math.round(infoTotaal.protein || 0),
        carbs: Math.round(infoTotaal.carbs || 0),
        fat: Math.round(infoTotaal.fat || 0),
        ingredients_list: infoRegels.filter(r => r.amount > 0),
        updated_at: new Date().toISOString(),
      }
      const { error } = await db.supabase.from('ai_custom_meals').update(wijziging).eq('id', infoMeal.id)
      if (error) throw error
      const nieuw = { ...infoMeal, ...wijziging }
      setCustomMeals(prev => prev.map(m => m.id === nieuw.id ? nieuw : m))
      setInfoMeal(null); setInfoIngredienten(null); setInfoGram({})
      if (kiezen) kies(nieuw)
    } catch (e) {
      console.error('Eigen maaltijd bijwerken mislukt:', e)
      alert('Kon je maaltijd niet opslaan.')
    } finally {
      setInfoBezig(false)
    }
  }

  // Aangepast? Dan een eigen kopie in Mijn maaltijden van deze klant, en die
  // kiezen (loggen of wisselen). Het origineel van de coach blijft staan.
  const kiesUitInfo = async () => {
    if (!infoMeal) return
    if (!infoAangepast) {
      const m = infoMeal
      setInfoMeal(null); setInfoIngredienten(null)
      kies(m)
      return
    }
    if (infoMeal._isCustom) { await bewaarEigen(true); return }
    if (!client?.id || !db?.supabase) return
    setInfoBezig(true)
    try {
      const naam = /\(aangepast\)$/.test(infoMeal.name || '') ? infoMeal.name : `${infoMeal.name} (aangepast)`
      const sectie = MOMENT_NAAR_SECTIE[basisMoment(moment !== 'alles' ? moment : slotKey)] || null
      const { data, error } = await db.supabase.from('ai_custom_meals').insert({
        client_id: client.id,
        name: naam,
        calories: Math.round(infoTotaal.calories || 0),
        protein: Math.round(infoTotaal.protein || 0),
        carbs: Math.round(infoTotaal.carbs || 0),
        fat: Math.round(infoTotaal.fat || 0),
        fiber: 0,
        ingredients_list: infoRegels.filter(r => r.amount > 0).map(r => ({
          name: r.name, amount: r.amount, unit: r.unit || 'gram',
          calories: r.calories, protein: r.protein, carbs: r.carbs, fat: r.fat,
        })),
        image_url: infoMeal.image_url || null,
        section: sectie,
        is_active: true,
      }).select().single()
      if (error) throw error
      const nieuw = { ...data, _isCustom: true }
      setCustomMeals(prev => [...prev, nieuw])
      setInfoMeal(null); setInfoIngredienten(null); setInfoGram({})
      kies(nieuw)
    } catch (e) {
      console.error('Aangepaste maaltijd opslaan mislukt:', e)
      alert('Kon de aangepaste maaltijd niet opslaan.')
    } finally {
      setInfoBezig(false)
    }
  }

  // Uit "Zoeken en mijn logs" gekozen om mee te wisselen (15 nov 2026). Het plan
  // werkt met maaltijden, dus de keuze wordt (één keer) een eigen maaltijd in
  // Mijn maaltijden en die kiezen we, net als bij een aangepaste maaltijd.
  // `d` = wat het logvenster anders zou loggen: naam, macro's, hoeveelheid.
  const kiesUitLog = async (d) => {
    setLogModus(false)
    if (!d?.name) return
    const naam = String(d.name).trim()
    const bestaand = customMeals.find(m => String(m.name || '').trim().toLowerCase() === naam.toLowerCase()
      && Math.round(m.calories || 0) === Math.round(d.calories || 0))
    if (bestaand) { kies(bestaand); return }
    try {
      const uitLog = Array.isArray(d.ingredients) ? d.ingredients.filter(i => i && (i.calories || i.protein)) : []
      const isGram = d.per_unit === 'gram' || d.per100g === true
      const { data, error } = await db.supabase.from('ai_custom_meals').insert({
        client_id: client.id,
        name: naam,
        calories: Math.round(d.calories || 0), protein: Math.round(d.protein || 0),
        carbs: Math.round(d.carbs || 0), fat: Math.round(d.fat || 0), fiber: 0,
        // Geen losse ingrediënten: dan het product zelf als enige regel.
        ingredients_list: uitLog.length ? uitLog : [{
          name: naam, amount: Number(d.amount) || (isGram ? 100 : 1), unit: isGram ? 'gram' : 'portie',
          calories: Math.round(d.calories || 0), protein: Number(d.protein) || 0, carbs: Number(d.carbs) || 0, fat: Number(d.fat) || 0,
        }],
        image_url: d.image_url || null,
        section: MOMENT_NAAR_SECTIE[basisMoment(moment !== 'alles' ? moment : slotKey)] || null,
        is_active: true,
      }).select().single()
      if (error) throw error
      const nieuw = { ...data, _isCustom: true }
      setCustomMeals(prev => [...prev, nieuw])
      kies(nieuw)
    } catch (e) {
      console.error('Keuze uit de logs overnemen mislukt:', e)
      alert('Kon dit niet als maaltijd kiezen.')
    }
  }

  const staatInMijnMaaltijden = (meal) =>
    customMeals.some(m => String(m.name || '').toLowerCase() === String(meal?.name || '').toLowerCase())

  const getDiff = (newVal, oldVal) => {
    const diff = Math.round((newVal || 0) - (oldVal || 0))
    if (diff > 0) return { text: `+${diff}`, color: '#fff', Icon: ArrowUp }
    if (diff < 0) return { text: `${diff}`, color: '#ef4444', Icon: ArrowDown }
    return { text: '0', color: 'rgba(255,255,255,0.3)', Icon: Minus }
  }

  // Gekozen maaltijd met de aangepaste grammen (zelfde rekensom als het
  // info-blad: elke regel schaalt lineair met zijn eigen hoeveelheid).
  const bewerkRegels = (bewerkIngr || []).map((ing, i) => {
    const orig = Number(ing.amount) || 0
    const nu = bewerkGram[i] !== undefined ? Math.max(0, Number(bewerkGram[i]) || 0) : orig
    const f = orig > 0 ? nu / orig : 0
    const r1 = (x) => Math.round((Number(x) || 0) * f * 10) / 10
    return { ...ing, amount: nu, calories: Math.round((Number(ing.calories) || 0) * f), protein: r1(ing.protein), carbs: r1(ing.carbs), fat: r1(ing.fat) }
  })
  const bewerkAangepast = Object.keys(bewerkGram).some(i => Number(bewerkGram[i]) !== Number(bewerkIngr?.[i]?.amount))
  const gekozenNu = gekozen && bewerkAangepast ? {
    ...gekozen,
    ...bewerkRegels.reduce((t, r) => ({
      calories: t.calories + r.calories, protein: t.protein + r.protein, carbs: t.carbs + r.carbs, fat: t.fat + r.fat,
    }), { calories: 0, protein: 0, carbs: 0, fat: 0 }),
    ingredients_list: bewerkRegels.filter(r => r.amount > 0).map(r => ({
      ...(r.ingredient_id ? { ingredient_id: r.ingredient_id } : {}),
      name: r.name, amount: r.amount, unit: r.unit || 'gram',
      calories: r.calories, protein: r.protein, carbs: r.carbs, fat: r.fat,
    })),
    _aangepast: true,
  } : gekozen
  const openBewerk = async () => {
    if (!gekozen) return
    setBewerk(true)
    if (bewerkIngr === null) setBewerkIngr((await schrijfIngredientenUit(gekozen.ingredients_list)) || [])
  }

  const filteredMeals = getFilteredMeals()
  // Kopje boven een groep in de lijst: eigen maaltijden, de groep van een
  // aanrader (Op brood, Wrap, …), of de rest.
  const kopVan = (m) => {
    if (!m) return null
    const l = laagRef.current.get(m.id)
    if (l === -1) return `zm:${m._groep || 'Klassiek'}`
    if (l === 0) return 'Mijn maaltijden'
    if (l === 1) return groepVan(m) || 'Aanraders'
    return 'Meer maaltijden'
  }
  filteredMealsRef.current = filteredMeals

  // Zoekterm loggen zodra de gebruiker typt (wissel-context).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (searchTerm.trim().length >= 2) zoekLog.noteer(searchTerm, filteredMealsRef.current) }, [searchTerm])

  // Losse producten erbij als er (bijna) geen gerecht gevonden is (18 nov 2026,
  // Kersten: "als mensen daar zoeken moeten wij leveren"). Uit het zoek_log:
  // hier werd gezocht naar friet, kroket, zuurkool en cappuccino, en dat gaf
  // altijd niets omdat dit venster alleen gerechten kende. Zelfde zoeker als
  // bij het loggen (zoek_ingredienten). De uitkomst hangt aan zijn zoekterm,
  // zodat een trage oude zoekopdracht nooit onder een nieuwe terechtkomt.
  const [producten, setProducten] = useState({ q: '', rijen: [] })
  useEffect(() => {
    const q = searchTerm.trim()
    if (embedded || q.length < 3 || !db?.supabase) return
    let weg = false
    const t = setTimeout(() => {
      db.supabase.rpc('zoek_ingredienten', { p_q: q, p_client: client?.id || null, p_limit: 8 })
        .then(r => { if (!weg) setProducten({ q, rijen: r.error ? [] : (r.data || []) }) }, () => { if (!weg) setProducten({ q, rijen: [] }) })
    }, 350)
    return () => { weg = true; clearTimeout(t) }
  }, [searchTerm, embedded, db, client?.id])
  // Zoeklog telt de losse producten mee (30 nov 2026): het log zei "0
  // resultaten" terwijl de klant wel producten zag (Martijn: stamppot, zuurkool).
  useEffect(() => {
    const q = searchTerm.trim()
    if (embedded || q.length < 3 || producten.q !== q || !producten.rijen.length || filteredMealsRef.current.length >= 5) return
    zoekLog.noteer(q, [...filteredMealsRef.current, ...producten.rijen])
  }, [producten]) // eslint-disable-line react-hooks/exhaustive-deps
  // Portie zo dat de calorieën ongeveer gelijk zijn aan de maaltijd die je
  // wisselt, binnen een half tot tweeënhalf keer de gewone portie (anders
  // krijg je 1,7 liter cappuccino tegenover een warme maaltijd).
  const productPortie = (pr) => {
    const per100 = Number(pr.calories_per_100g) || 0
    const gewoon = Number(pr.default_portion_gram) || 100
    const doel = Number(currentMeal?.calories) || 0
    let gram = per100 > 0 && doel > 0 ? (doel / per100) * 100 : gewoon
    gram = Math.max(gewoon * 0.5, Math.min(gewoon * 2.5, gram))
    gram = Math.max(5, Math.round(gram / 5) * 5)
    const f = gram / 100
    const r1 = (x) => Math.round((Number(x) || 0) * f * 10) / 10
    return { gram, calories: Math.round(per100 * f), protein: r1(pr.protein_per_100g), carbs: r1(pr.carbs_per_100g), fat: r1(pr.fat_per_100g) }
  }
  const kiesProduct = (pr, i = 0) => {
    // Eerst loggen met de echte plek (na de gerechten); kies() daarna vindt
    // geen open poging meer en logt niet dubbel op plek 0.
    if (searchTerm.trim().length >= 2) zoekLog.gekozen({ name: pr.name, id: pr.id, source: 'product' }, filteredMealsRef.current.length + i)
    const po = productPortie(pr)
    kiesUitLog({
      name: pr.name, calories: po.calories, protein: po.protein, carbs: po.carbs, fat: po.fat,
      amount: po.gram, per_unit: 'gram', image_url: pr.image_url || null,
      ingredients: [{ ingredient_id: pr.id, name: pr.name, amount: po.gram, unit: 'gram', calories: po.calories, protein: po.protein, carbs: po.carbs, fat: po.fat }],
    })
  }

  // Na producten, productPortie en kiesProduct: eerder stond dit erboven en crashte het
  // wisselvenster bij 3+ letters zoeken (Cannot access before initialization, 19-20 nov 2026).
  const toonProducten = !embedded && searchTerm.trim().length >= 3 && producten.q === searchTerm.trim()
    && producten.rijen.length > 0 && filteredMeals.length < 5
  const productBlok = !toonProducten ? null : (
    <div style={{ padding: filteredMeals.length ? '1rem 0 0.5rem' : '0.25rem 0 0.5rem' }}>
      <div style={{ padding: '0 0.25rem 0.5rem' }}>
        <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.01em' }}>Losse producten</div>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>
          {Number(currentMeal?.calories) > 0 ? 'Portie afgestemd op de maaltijd die je wisselt. Daarna kun je de grammen aanpassen.' : 'Daarna kun je de grammen aanpassen.'}
        </div>
      </div>
      {producten.rijen.map((pr, i) => {
        const po = productPortie(pr)
        return (
          <button key={pr.id} onClick={() => kiesProduct(pr, i)} style={{
            width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '0.5rem 0.25rem', background: 'transparent',
            border: 'none', borderTop: i ? '1px solid rgba(255,255,255,0.08)' : 'none', color: '#fff', fontFamily: 'inherit', textAlign: 'left',
            cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
          }}>
            <img src={resolveFoodImage(pr, { size: 200 })} alt="" style={{ width: 46, height: 46, borderRadius: 10, objectFit: 'cover', flexShrink: 0, background: 'rgba(255,255,255,0.06)' }} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '0.86rem', fontWeight: 900, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pr.name}</span>
              <span style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: 'rgba(255,255,255,0.55)', fontVariantNumeric: 'tabular-nums' }}>
                {po.gram} g · {po.calories} kcal · {Math.round(po.protein)} g eiwit
              </span>
            </span>
            <Plus size={20} strokeWidth={3} color="#fff" style={{ flexShrink: 0 }} />
          </button>
        )
      })}
    </div>
  )

  if (!isOpen && !embedded) return null

  // Los venster via een portal: binnen de maaltijdlaag (z-index 1) zweefden
  // de LOG-knop en de onderbalk eroverheen (27 okt 2026).
  const inhoud = (
    <>
    <div
      onClick={embedded ? undefined : onClose}
      style={embedded ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } : {
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.9)',
        backdropFilter: 'blur(12px)',
        display: 'flex',
        flexDirection: 'column',
        zIndex: 10500,
        animation: 'altFadeIn 0.2s ease'
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          maxWidth: embedded ? '100%' : (isMobile ? '100%' : '600px'),
          width: '100%',
          margin: '0 auto',
          background: '#0a0a0a',
          overflow: 'hidden'
        }}
      >
        {/* ── Header ── */}
        <div style={{
          padding: embedded ? (isMobile ? '0 1rem 0.6rem' : '0 1.25rem 0.75rem') : (isMobile ? '0.75rem 1rem' : '1rem 1.5rem'),
          borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
          flexShrink: 0
        }}>
          {!embedded && (<>
          {/* Titel + sluiten */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 10, marginBottom: '0.7rem',
          }}>
            <div style={{
              fontSize: isMobile ? '1.15rem' : '1.3rem',
              fontWeight: 900, color: '#fff', letterSpacing: '-0.025em',
            }}>
              {currentMeal?._leeg ? 'Maaltijd toevoegen' : 'Wissel maaltijd'}
            </div>
            <button
              onClick={onClose}
              aria-label="Sluit"
              style={{
                width: '36px', height: '36px', flexShrink: 0, padding: 0, marginRight: -6,
                background: 'none', border: 'none', color: '#fff',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', touchAction: 'manipulation',
                WebkitTapHighlightColor: 'transparent',
              }}
            >
              <X size={22} strokeWidth={2.4} />
            </button>
          </div>

          {/* De maaltijd die je wisselt -> lege plek voor de nieuwe. Zelfde
              beeld als de pop-up erna (oud -> nieuw), zodat je ziet wat je doet. */}
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'center', gap: 6, margin: '0.2rem 0 1rem' }}>
            {/* Nu: foto met naam en macro's eronder */}
            <div style={{ flex: '0 1 42%', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
              {currentMeal?._leeg ? (
                // Leeg moment: niets om te wisselen, alleen toevoegen.
                <div style={{
                  width: 60, height: 60, borderRadius: '50%', border: '1.5px dashed rgba(255,255,255,0.25)', boxSizing: 'border-box',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.45)',
                }}>
                  <Plus size={20} strokeWidth={2.4} />
                </div>
              ) : (
                <img src={resolveFoodImage(currentMeal || {}, { size: 200 })} alt=""
                  onError={e => { e.currentTarget.style.visibility = 'hidden' }}
                  style={{ width: 60, height: 60, borderRadius: '50%', objectFit: 'cover', opacity: 0.6, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)' }} />
              )}
              <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#fff', marginTop: '0.5rem' }}>
                {currentMeal?._leeg ? 'Nu leeg' : `${Math.round(currentMeal?.calories || 0)} kcal · ${Math.round(currentMeal?.protein || 0)}g eiwit`}
              </div>
              <div style={{
                fontSize: '0.75rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)', marginTop: 2, lineHeight: 1.25,
                maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              }}>
                {currentMeal?.name || currentMeal?.meal_name}
              </div>
            </div>
            {/* Pijl op de hoogte van de cirkels */}
            <div style={{ height: 60, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
              <ArrowRight size={20} strokeWidth={2.8} color="#fff" />
            </div>
            {/* Nieuw: lege cirkel, of de aangetikte maaltijd die erin popt */}
            <div style={{ flex: '0 1 42%', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
              {gekozen ? (
                <div key={gekozen.id} style={{ width: '100%', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', animation: 'altPopIn 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) both' }}>
                  <div style={{ position: 'relative', width: 60, height: 60 }}>
                    <img src={resolveFoodImage(gekozen, { size: 200 })} alt=""
                      onError={e => { e.currentTarget.style.visibility = 'hidden' }}
                      style={{ width: 60, height: 60, borderRadius: '50%', objectFit: 'cover', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', boxSizing: 'border-box' }} />
                    {/* Potloodje: grammen aanpassen, macro's lopen live mee. */}
                    {!embedded && !gekozen.partner && !waarInhoud && (
                      <button onClick={() => (bewerk ? setBewerk(false) : openBewerk())} aria-label="Bewerk" title="Hoeveelheden aanpassen" style={{
                        position: 'absolute', top: -4, right: -8, width: 26, height: 26, borderRadius: '50%', padding: 0,
                        background: bewerk ? '#0a0a0a' : '#fff', color: bewerk ? '#fff' : '#0a0a0a',
                        border: bewerk ? '1.5px solid #fff' : '2px solid #0a0a0a', boxSizing: 'border-box',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                        touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                      }}>
                        <Pencil size={12} strokeWidth={3} />
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#fff', marginTop: '0.5rem' }}>
                    {Math.round(gekozenNu.calories || 0)} kcal · {Math.round(gekozenNu.protein || 0)}g eiwit
                  </div>
                  <div style={{
                    fontSize: '0.75rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)', marginTop: 2, lineHeight: 1.25,
                    maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }}>{gekozen.name}</div>
                </div>
              ) : (<>
                <div style={{
                  width: 60, height: 60, borderRadius: '50%', border: '1.5px dashed rgba(255,255,255,0.35)', boxSizing: 'border-box',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.6)',
                }}>
                  <Utensils size={20} strokeWidth={2} />
                </div>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'rgba(255,255,255,0.45)', marginTop: '0.5rem', lineHeight: 1.25 }}>
                  Kies hieronder
                </div>
              </>)}
            </div>
          </div>

          {/* Gekozen: het verschil per macro en de knop om door te gaan, bovenin
              waar je toch al kijkt (eerst stond de knop onderaan). */}
          {gekozen && (
            <div key={`v-${gekozen.id}`} style={{ marginBottom: '0.9rem', animation: 'altFadeIn 0.25s ease both' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: isMobile ? 16 : 22 }}>
              <div style={{ display: 'flex', justifyContent: 'center', gap: isMobile ? 16 : 26 }}>
                {[
                  { label: 'kcal', n: (gekozenNu.calories || 0) - (currentMeal?.calories || 0), kleur: '#10b981', g: '' },
                  { label: 'eiwit', n: (gekozenNu.protein || 0) - (currentMeal?.protein || 0), kleur: '#3b82f6', g: 'g' },
                  { label: 'koolh', n: (gekozenNu.carbs || 0) - (currentMeal?.carbs || 0), kleur: '#ec4899', g: 'g' },
                  { label: 'vet', n: (gekozenNu.fat || 0) - (currentMeal?.fat || 0), kleur: '#f59e0b', g: 'g' },
                ].map(m => {
                  const v = Math.round(m.n)
                  return (
                    <div key={m.label} style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: '1.05rem', fontWeight: 900, color: v === 0 ? 'rgba(255,255,255,0.45)' : '#fff', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                        {v > 0 ? '+' : v < 0 ? '−' : ''}{Math.abs(v)}{m.g}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 3, fontSize: '0.58rem', fontWeight: 800, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: m.kleur }} />{m.label}
                      </div>
                    </div>
                  )
                })}
              </div>
              {/* Doorgaan: wit wissel-icoon rechts op de macro-regel. */}
              {!waarInhoud && (
                <button onClick={() => { setBewerk(false); onSelectMeal?.(gekozen.id, gekozenNu?._aangepast ? gekozenNu : null) }} aria-label="Wissel" title="Wissel" style={{
                  // Zo hoog als een macro (getal + label ernaast).
                  flexShrink: 0, width: 40, height: 40, borderRadius: '50%', padding: 0,
                  background: '#fff', border: 'none', color: '#0a0a0a',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                }}>
                  <RefreshCw size={20} strokeWidth={3} />
                </button>
              )}
              </div>
            </div>
          )}
          </>)}

          {/* Herhaal deze maaltijd voor de hele week — alleen voor bestaande planmaaltijden */}
          {!waarInhoud && !bewerk && !currentMeal?._leeg && !embedded && onHerhaalMaaltijd && currentMeal?.meal_id && (
            <button type="button" onClick={onHerhaalMaaltijd} style={{
              width: '100%', minHeight: 44, borderRadius: 12, border: '1px solid rgba(255,255,255,0.15)',
              background: 'rgba(255,255,255,0.06)', color: '#fff', fontFamily: 'inherit',
              fontSize: '0.88rem', fontWeight: 800, cursor: 'pointer', display: 'flex',
              alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 10,
              touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            }}>
              <Repeat2 size={16} strokeWidth={2.6} />
              Zet voor alle dagen
            </button>
          )}

          {!waarInhoud && !bewerk && (<>
          {/* Search */}
          {/* Gerechten of het hele zoek- en logvenster: wie liever via zijn logs kiest
              schakelt hier om (15 nov 2026, Kersten). */}
          {!embedded && client?.id && (
            // Eén schuifknop, zelfde stijl als Zoek / Scan / Snel in het logvenster: het witte blokje schuift mee.
            <div style={{ position: 'relative', display: 'flex', background: 'rgba(255,255,255,0.06)', borderRadius: 999, padding: 3, marginBottom: logModus ? 0 : 10 }}>
              <div style={{
                position: 'absolute', top: 3, bottom: 3, left: logModus ? '50%' : 3, width: 'calc(50% - 3px)',
                background: '#fff', borderRadius: 999, transition: 'left 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
              }} />
              {[[false, 'Gerechten', Utensils], [true, 'Mijn maaltijden', Heart]].map(([stand, label, Icoon]) => (
                <button key={label} type="button" aria-pressed={logModus === stand} onClick={() => setLogModus(stand)} style={{
                  position: 'relative', zIndex: 1, flex: 1, minWidth: 0, minHeight: 34,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  background: 'transparent', border: 'none', borderRadius: 999,
                  color: logModus === stand ? '#0a0a0a' : 'rgba(255,255,255,0.6)',
                  fontSize: isMobile ? '0.8rem' : '0.85rem', fontWeight: logModus === stand ? 900 : 800,
                  fontFamily: 'inherit', cursor: 'pointer', transition: 'color 0.15s ease',
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                }}><Icoon size={15} strokeWidth={2.6} />{label}</button>
              ))}
            </div>
          )}
          {/* Zoekveld en filters horen bij Gerechten; Mijn maaltijden heeft zijn eigen zoekbalk. */}
          {!logModus && (<>
          <div style={{ position: 'relative', marginBottom: '0.625rem' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: '0.75rem',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'rgba(255, 255, 255, 0.4)'
              }}
            />
            <input
              type="text"
              placeholder="Zoek maaltijd"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                padding: '0.6rem 0.75rem 0.6rem 2.25rem',
                background: 'rgba(255, 255, 255, 0.07)',
                border: 'none',
                borderRadius: '12px',
                color: 'white',
                fontSize: isMobile ? '0.85rem' : '0.9rem', fontWeight: 600,
                outline: 'none',
                minHeight: '42px',
                boxSizing: 'border-box', fontFamily: 'inherit',
              }}
            />
          </div>

          {/* Drie keuzes: welk moment, waar zoeken, welke volgorde. Losse
              tekst met een pijltje, gescheiden door een lijntje — geen vakken,
              die maakten van de kop een formulier. */}
          {/* Moment als pilletjes (de gekozen wit) en één filterknop. */}
          <div style={{ display: 'flex', alignItems: 'center', margin: isMobile ? '0 -1rem' : '0 -1.5rem' }}>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', gap: 2, overflowX: 'auto', scrollbarWidth: 'none', padding: isMobile ? '0 0 0 1rem' : '0 0 0 1.5rem' }}>
              {momentOpties.map(o => {
                const aan = moment === o.id
                return (
                  <button key={o.id} onClick={() => setMoment(o.id)} style={{
                    flexShrink: 0, height: 32, padding: '0 0.8rem', borderRadius: 999, border: 'none',
                    background: aan ? '#fff' : 'transparent', color: aan ? '#0a0a0a' : 'rgba(255,255,255,0.55)',
                    fontSize: '0.8rem', fontWeight: 900, fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap',
                    touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                  }}>{o.id === 'alles' ? 'Alles' : o.label}</button>
                )
              })}
            </div>
            <button onClick={() => setFilterOpen(true)} aria-label="Filter" style={{
              position: 'relative', flexShrink: 0, width: 44, height: 36, padding: 0,
              marginRight: isMobile ? '0.5rem' : '1rem', marginLeft: 4,
              background: 'none', border: 'none', color: '#fff', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            }}>
              <SlidersHorizontal size={19} strokeWidth={2.6} />
              {afwijkingen.length > 0 && (
                <span style={{
                  position: 'absolute', top: 2, right: 6, minWidth: 16, height: 16, borderRadius: 8, padding: '0 4px',
                  background: '#fff', color: '#0a0a0a', fontSize: '0.62rem', fontWeight: 900,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box',
                }}>{afwijkingen.length}</span>
              )}
            </button>
          </div>

          {/* Wat er anders staat dan standaard, met een kruisje om terug te zetten. */}
          {afwijkingen.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {afwijkingen.map(a => (
                <button key={a.id} onClick={a.terug} style={{
                  display: 'flex', alignItems: 'center', gap: 5, height: 28, padding: '0 0.55rem 0 0.75rem',
                  borderRadius: 999, background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff',
                  fontSize: '0.74rem', fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer',
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                }}>
                  {a.label} <X size={13} strokeWidth={3} />
                </button>
              ))}
            </div>
          )}
          </>)}
          </>)}
        </div>

        {/* ── Meal List ── */}
        <div style={{
          flex: 1,
          minHeight: 0,
          position: 'relative',
          overflowY: logModus ? 'hidden' : 'auto',
          overscrollBehavior: 'contain',
          WebkitOverflowScrolling: 'touch'
        }}>
          {logModus && !waarInhoud && !bewerk ? (
            // Mijn maaltijden: het zoek- en logvenster, in hetzelfde scherm onder
            // dezelfde kop en schakelaar (18 nov 2026). Geen tweede venster meer.
            <FoodLogModal isOpen inVenster ingebed client={client} db={db} startTab="search"
              defaultMealMoment={basisMoment(moment !== 'alles' ? moment : slotKey)}
              onClose={() => setLogModus(false)} onKies={kiesUitLog} />
          ) : waarInhoud ? (
            <div style={{ padding: isMobile ? '0.9rem 1rem calc(1.2rem + env(safe-area-inset-bottom, 0px))' : '1rem 1.5rem 1.5rem', animation: 'altFadeIn 0.2s ease both' }}>
              {waarInhoud}
            </div>
          ) : bewerk ? (
            <div style={{ padding: isMobile ? '0.6rem 0 calc(1.2rem + env(safe-area-inset-bottom, 0px))' : '0.8rem 0 1.5rem', animation: 'altFadeIn 0.2s ease both' }}>
              <div style={{ fontSize: '0.62rem', fontWeight: 800, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.08em', padding: isMobile ? '0 1rem 0.5rem' : '0 1.5rem 0.6rem' }}>
                Hoeveelheden
              </div>
              {bewerkIngr === null ? (
                <div style={{ padding: '1rem', color: 'rgba(255,255,255,0.35)', fontSize: '0.8rem', textAlign: 'center' }}>Laden…</div>
              ) : bewerkIngr.length === 0 ? (
                <div style={{ padding: '1rem', color: 'rgba(255,255,255,0.45)', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center' }}>
                  Van deze maaltijd staan geen ingrediënten in de database.
                </div>
              ) : bewerkRegels.map((ing, i) => (
                <MealCard
                  key={`${ing.name}-${i}`}
                  meal={{ name: ing.name, image_url: foodImageFallback(ing.name, null, 200), calories: ing.calories, protein: ing.protein, carbs: ing.carbs, fat: ing.fat }}
                  momentLabel=""
                  compact
                  rechts={
                    <GramInvoer
                      waarde={ing.amount}
                      eenheid={ing.unit === 'gram' || ing.unit === 'g' || !ing.unit ? 'g' : ing.unit}
                      stap={ing.unit === 'gram' || ing.unit === 'g' || !ing.unit ? (stukVan(ing.name)?.grams || 10) : 1}
                      stuk={ing.unit === 'gram' || ing.unit === 'g' || !ing.unit ? stukVan(ing.name) : null}
                      zet={(v) => setBewerkGram(prev => ({ ...prev, [i]: v }))}
                    />
                  }
                  isMobile={isMobile}
                  acties={[]}
                />
              ))}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: isMobile ? '0.8rem 1rem 0' : '1rem 1.5rem 0' }}>
                <button onClick={() => setBewerk(false)} style={{
                  width: '100%', minHeight: 46, borderRadius: 12, border: 'none', background: '#fff', color: '#0a0a0a',
                  fontSize: '0.9rem', fontWeight: 900, fontFamily: 'inherit', cursor: 'pointer',
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                }}>Klaar</button>
                {bewerkAangepast && (
                  <button onClick={() => setBewerkGram({})} style={{
                    background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)', fontSize: '0.8rem', fontWeight: 800,
                    fontFamily: 'inherit', cursor: 'pointer', padding: '0.5rem',
                  }}>Terug naar origineel</button>
                )}
                <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'rgba(255,255,255,0.35)', textAlign: 'center', marginTop: 4 }}>
                  Alleen voor jouw plan. De maaltijd zelf blijft gelijk.
                </div>
              </div>
            </div>
          ) : loading ? (
            <div style={{
              display: 'flex',
              justifyContent: 'center',
              padding: '3rem',
              color: 'rgba(255, 255, 255, 0.2)'
            }}>
              <div style={{
                width: '32px', height: '32px',
                border: '2px solid rgba(255, 255, 255, 0.06)',
                borderTopColor: 'rgba(255, 255, 255, 0.3)',
                borderRadius: '50%',
                animation: 'altSpin 0.8s linear infinite'
              }} />
            </div>
          ) : filteredMeals.length > 0 ? (<>
            {searchTerm.trim() && (
              <div style={{ padding: `0.6rem ${isMobile ? '1rem' : '1.5rem'} 0.2rem`, fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.45)' }}>
                Gezocht in alle maaltijden
              </div>
            )}
            {filteredMeals.map((meal, idx) => (
              <React.Fragment key={meal.id || idx}>
              {sortering === 'smart' && !searchTerm && kopVan(meal)
                && kopVan(meal) !== kopVan(filteredMeals[idx - 1]) && (
                String(kopVan(meal)).startsWith('zm:') ? (() => {
                  // Blok "zelfde macro's": groot wit kopje met icoon per groep (18 nov 2026).
                  const groep = String(kopVan(meal)).slice(3)
                  const Icoon = GROEP_ICOON[groep] || Utensils
                  const eerste = !String(kopVan(filteredMeals[idx - 1]) || '').startsWith('zm:')
                  return (
                    <div style={{ padding: `${eerste ? '0.3rem' : '1rem'} ${isMobile ? '0.9rem' : '1.25rem'} 0.4rem` }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: isMobile ? '1.15rem' : '1.25rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em' }}>
                        <Icoon size={isMobile ? 20 : 22} strokeWidth={2.6} color={GROEP_KLEUR[groep] || '#fff'} />
                        {groep}
                      </div>
                    </div>
                  )
                })() : (
                <div onClick={() => setDicht(prev => { const n = new Set(prev); const k = kopVan(meal); if (n.has(k)) n.delete(k); else n.add(k); return n })} style={{
                  display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer',
                  WebkitTapHighlightColor: 'transparent', userSelect: 'none',
                  padding: `${idx === 0 ? '0.2rem' : '0.9rem'} ${isMobile ? '0.9rem' : '1.25rem'} 0.35rem`,
                  fontSize: '0.68rem', fontWeight: 900, letterSpacing: '0.06em',
                  textTransform: 'uppercase', color: 'rgba(255,255,255,0.75)',
                }}>
                  {kopVan(meal)}
                  <ChevronDown size={14} strokeWidth={3} style={{ transition: 'transform 0.15s ease', transform: dicht.has(kopVan(meal)) ? 'rotate(-90deg)' : 'none' }} />
                </div>
                )
              )}
              {!(sortering === 'smart' && !searchTerm && dicht.has(kopVan(meal))) && <SuggestieKaart
                meal={meal}
                currentMeal={currentMeal}
                isSelected={gekozen?.id === meal.id}
                onSelect={() => kies(meal)}
                zonderVerschil={embedded}
                isMobile={isMobile}
                inMijnMaaltijden={meal._isCustom || staatInMijnMaaltijden(meal)}
                onSter={() => setSterMeal(meal)}
                onInfo={() => openInfo(meal)}
              />}
              </React.Fragment>
            ))}
            {productBlok}
            {/* Vangnet: weinig uitkomst door filters? Eén tik en alles staat er. */}
            {!searchTerm.trim() && filteredMeals.length < 6 && (moment !== 'alles' || afwijkingen.length > 0 || bron !== 'alles') && (
              <div style={{ textAlign: 'center', padding: '1rem 1rem 1.25rem' }}>
                <button onClick={allesTonen} style={{
                  background: 'none', border: 'none', color: '#fff', fontSize: '0.8rem', fontWeight: 900,
                  fontFamily: 'inherit', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3,
                }}>Niet gevonden wat je zoekt? Toon alles</button>
              </div>
            )}
          </>) : toonProducten ? productBlok : (
            <div style={{ textAlign: 'center', padding: '3rem 1.25rem' }}>
              <div style={{ fontSize: '0.9rem', fontWeight: 900, color: '#fff', marginBottom: '0.35rem' }}>
                Geen resultaten
              </div>
              <div style={{
                fontSize: '0.76rem', fontWeight: 700, color: 'rgba(255,255,255,0.4)',
                lineHeight: 1.45, maxWidth: 300, margin: '0 auto',
              }}>
                {/* Coach-suggesties horen bij een slot, niet bij een moment: je
                    coach kiest ze voor deze plek in de dag. Een moment-filter
                    erbovenop levert dan al snel niets op, en dat is geen fout
                    maar een lege doorsnede. Zeg dat dan ook. */}
                {bron === 'wissel'
                  ? 'Voor dit moment zijn er geen wisselopties. Zoek overal voor de rest.'
                  : bron === 'coach' && moment !== 'alles'
                  ? `Je coach heeft voor ${(momentOpties.find(o => o.id === moment)?.label || moment).toLowerCase()} geen suggesties gezet.`
                  : bron === 'coach'
                    ? 'Je coach heeft nog geen suggesties gezet.'
                    : bron === 'mine'
                      ? 'Je hebt hier nog geen eigen maaltijden die passen.'
                      : 'Probeer een ander moment, een andere bron of een zoekterm.'}
              </div>
              {(moment !== 'alles' || bron !== 'alles') && (
                <button
                  onClick={allesTonen}
                  style={{
                    marginTop: '1rem', padding: '0.55rem 1rem',
                    background: 'transparent', border: '1.5px solid rgba(255,255,255,0.3)',
                    borderRadius: 10, color: '#fff',
                    fontSize: '0.78rem', fontWeight: 900, fontFamily: 'inherit',
                    cursor: 'pointer', touchAction: 'manipulation',
                    WebkitTapHighlightColor: 'transparent',
                  }}
                >
                  Zoek overal
                </button>
              )}
            </div>
          )}

          {/* Eigen maaltijden: de weg naar het aanmaakscherm hoort onderaan de
              lijst waar je 'm mist. */}
          {/* Eigen maaltijd maken: onderaan de lijst, nu er geen aparte
              'Mijn maaltijden'-lijst meer is. */}
          {onMaaltijdAanmaken && !loading && !searchTerm.trim() && !waarInhoud && !bewerk && (
            <div style={{ padding: isMobile ? '0.75rem 1rem 1.5rem' : '1rem 1.5rem 2rem' }}>
              <button
                onClick={onMaaltijdAanmaken}
                style={{
                  width: '100%', minHeight: 48,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                  background: '#fff', border: 'none', borderRadius: 12,
                  color: '#0a0a0a', fontSize: '0.88rem', fontWeight: 900,
                  fontFamily: 'inherit', cursor: 'pointer',
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                }}
              >
                <Plus size={16} strokeWidth={3} /> Maaltijd aanmaken
              </button>
            </div>
          )}
        </div>


      </div>
    </div>

      {/* Wat zit erin en hoe liggen de verhoudingen — voordat je kiest. */}
      <BladModal
        open={!!infoMeal}
        titel={infoMeal?.name || 'Maaltijd'}
        onClose={() => { setInfoMeal(null); setInfoIngredienten(null) }}
        zIndex={10600}
      >
        {infoMeal && (
          <>
            {/* Macro's: vier getallen met een stipje, geen vakken (zoals loggen). */}
            <div style={{ display: 'flex', justifyContent: 'center', gap: 26, marginBottom: '1.1rem' }}>
              {[
                { label: 'kcal', waarde: Math.round(infoTotaal?.calories || 0), kleur: '#10b981' },
                { label: 'eiwit', waarde: `${Math.round(infoTotaal?.protein || 0)}g`, kleur: '#3b82f6' },
                { label: 'koolh', waarde: `${Math.round(infoTotaal?.carbs || 0)}g`, kleur: '#ec4899' },
                { label: 'vet', waarde: `${Math.round(infoTotaal?.fat || 0)}g`, kleur: '#f59e0b' },
              ].map(m => (
                <div key={m.label} style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#fff', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{m.waarde}</div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 4, fontSize: '0.6rem', fontWeight: 800, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: m.kleur }} />{m.label}
                  </div>
                </div>
              ))}
            </div>

            <div style={{
              fontSize: '0.62rem', fontWeight: 800, color: 'rgba(255,255,255,0.4)',
              textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '0.5rem',
            }}>
              Ingrediënten
            </div>
            {infoIngredienten === null ? (
              <div style={{ padding: '1rem 0', color: 'rgba(255,255,255,0.3)', fontSize: '0.78rem' }}>Laden…</div>
            ) : infoIngredienten.length === 0 ? (
              <div style={{ padding: '0.5rem 0 1rem', color: 'rgba(255,255,255,0.35)', fontSize: '0.78rem', fontWeight: 700 }}>
                {infoMeal.partner
                  ? 'Kant-en-klaar gerecht: de samenstelling staat op de website van de maker.'
                  : 'Van deze maaltijd staan geen ingrediënten in de database.'}
              </div>
            ) : (
              // Zelfde kaart als overal, ook voor de losse ingrediënten: je
              // ziet meteen wat het is en wat het bijdraagt.
              <div style={{ margin: '0 -1.25rem 1rem' }}>
                {infoRegels.map((ing, i) => (
                  <MealCard
                    key={`${ing.name}-${i}`}
                    meal={{
                      name: ing.name,
                      image_url: foodImageFallback(ing.name, null, 200),
                      calories: ing.calories, protein: ing.protein,
                      carbs: ing.carbs, fat: ing.fat,
                    }}
                    momentLabel=""
                    rechts={
                      <GramInvoer
                        waarde={ing.amount}
                        eenheid={ing.unit === 'gram' || !ing.unit ? 'g' : ing.unit}
                        stap={ing.unit === 'gram' || !ing.unit ? (stukVan(ing.name)?.grams || 10) : 1}
                        stuk={ing.unit === 'gram' || !ing.unit ? stukVan(ing.name) : null}
                        zet={(v) => setInfoGram(prev => ({ ...prev, [i]: v }))}
                      />
                    }
                    isMobile={isMobile}
                    acties={[]}
                  />
                ))}
              </div>
            )}

            <PartnerBestellen meal={infoMeal} isMobile={isMobile} style={{ marginBottom: '0.75rem' }} />
            {infoAangepast && !infoMeal._isCustom && (
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'rgba(255,255,255,0.55)', marginBottom: '0.6rem', lineHeight: 1.4 }}>
                Aangepast: wordt opgeslagen als "{/\(aangepast\)$/.test(infoMeal.name || '') ? infoMeal.name : `${infoMeal.name} (aangepast)`}" in Mijn maaltijden.
              </div>
            )}
            <button
              onClick={kiesUitInfo}
              disabled={infoBezig}
              style={{
                width: '100%', minHeight: 48, opacity: infoBezig ? 0.6 : 1,
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                background: '#fff', border: 'none', borderRadius: 12,
                color: '#0a0a0a', fontSize: '0.9rem', fontWeight: 900,
                fontFamily: 'inherit', cursor: 'pointer',
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}
            >
              <Check size={15} strokeWidth={3} />
              {infoBezig ? 'Opslaan…'
                : infoAangepast ? (infoMeal._isCustom ? 'Opslaan en kies' : 'Opslaan in mijn maaltijden en kies')
                : (embedded ? 'Loggen' : 'Kies deze')}
            </button>
            {/* Eigen maaltijd aangepast: ook alleen opslaan, zonder te kiezen. */}
            {infoAangepast && infoMeal._isCustom && (
              <button onClick={() => bewaarEigen(false)} disabled={infoBezig} style={{
                width: '100%', minHeight: 42, marginTop: 6, background: 'none', border: 'none',
                color: '#fff', fontSize: '0.85rem', fontWeight: 900, fontFamily: 'inherit', cursor: 'pointer',
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}>Alleen opslaan</button>
            )}
          </>
        )}
      </BladModal>

      {/* Blad dat vraagt bij welk moment de maaltijd hoort voor je 'm bij je
          eigen maaltijden zet. Zonder die vraag belandt alles op één hoop en
          doet het moment-filter daar niets meer. */}
      <BladModal
        open={!!sterMeal}
        titel="Bij mijn maaltijden zetten"
        onClose={() => setSterMeal(null)}
        zIndex={10600}
      >
        {sterMeal && (
          <>
            <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#fff', marginBottom: 4 }}>
              {sterMeal.name}
            </div>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'rgba(255,255,255,0.45)', marginBottom: 14 }}>
              Bij welk moment hoort deze maaltijd?
            </div>
            {[...momentOpties.filter(o => o.id !== 'alles'), { id: '', label: 'Geen moment' }].map(o => (
              <button
                key={o.id || 'geen'}
                onClick={() => bewaarInMijnMaaltijden(sterMeal, o.id)}
                disabled={sterBezig}
                style={{
                  width: '100%', textAlign: 'left',
                  padding: '0.7rem 0.9rem', marginBottom: 8,
                  background: 'transparent', border: '1px solid rgba(255,255,255,0.18)',
                  borderRadius: 11, color: '#fff',
                  fontSize: '0.85rem', fontWeight: 900, fontFamily: 'inherit',
                  cursor: sterBezig ? 'wait' : 'pointer',
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                }}
              >
                {o.label}
              </button>
            ))}
          </>
        )}
      </BladModal>

      {/* Filterblad: wat je ziet (bron), in welke volgorde, en grenzen. */}
      <BladModal open={filterOpen} titel="Filter" onClose={() => setFilterOpen(false)} zIndex={10600}>
        {[
          { kop: 'Volgorde', opties: sorteerOpties, waarde: sortering, zet: setSortering },
        ].map(blok => (
          <div key={blok.kop} style={{ marginBottom: '1.1rem' }}>
            <div style={{ fontSize: '0.62rem', fontWeight: 800, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{blok.kop}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {blok.opties.map(o => {
                const aan = blok.waarde === o.id
                return (
                  <button key={o.id} onClick={() => blok.zet(o.id)} style={{
                    height: 34, padding: '0 0.85rem', borderRadius: 999,
                    background: aan ? '#fff' : 'rgba(255,255,255,0.06)', border: 'none',
                    color: aan ? '#0a0a0a' : 'rgba(255,255,255,0.75)',
                    fontSize: '0.8rem', fontWeight: 900, fontFamily: 'inherit', cursor: 'pointer',
                    touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                  }}>{o.id === 'alles' ? 'Alles' : o.label}</button>
                )
              })}
            </div>
          </div>
        ))}
        <div style={{ fontSize: '0.62rem', fontWeight: 800, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>Grenzen</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: '1.2rem' }}>
          {[
            { waarde: maxKcal, zet: setMaxKcal, plaats: 'max kcal' },
            { waarde: minEiwit, zet: setMinEiwit, plaats: 'min eiwit (g)' },
          ].map(veld => (
            <input key={veld.plaats} type="number" inputMode="numeric" value={veld.waarde}
              onChange={e => veld.zet(e.target.value)} placeholder={veld.plaats}
              style={{
                flex: 1, minWidth: 0, height: 42, padding: '0 0.8rem', background: 'rgba(255,255,255,0.06)',
                border: 'none', borderRadius: 12, color: '#fff', fontSize: '0.88rem', fontWeight: 700,
                fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
              }} />
          ))}
        </div>
        <button onClick={() => setFilterOpen(false)} style={{
          width: '100%', minHeight: 50, borderRadius: 12, border: 'none', background: '#fff', color: '#0a0a0a',
          fontSize: '0.95rem', fontWeight: 900, fontFamily: 'inherit', cursor: 'pointer',
          touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
        }}>Toon {filteredMeals.length} maaltijden</button>
        {(afwijkingen.length > 0 || moment !== 'alles') && (
          <button onClick={() => { allesTonen(); setFilterOpen(false) }} style={{
            width: '100%', minHeight: 40, marginTop: 6, background: 'none', border: 'none',
            color: 'rgba(255,255,255,0.5)', fontSize: '0.8rem', fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer',
          }}>Alles terugzetten</button>
        )}
      </BladModal>

      {/* Bevestigen in een blad, hetzelfde als de historie in het log-scherm:
          de nieuwe maaltijd als kaart, het verschil met de huidige eronder en
          dan pas de knop. Stond eerder als strook onderaan het venster,
          waardoor de vergelijking half over de lijst viel. */}
      <BladModal
        open={!!selectedMeal}
        titel="Wissel hiermee?"
        onClose={() => setSelectedMeal(null)}
        zIndex={10600}
      >
        {selectedMeal && (
          <>
            <div style={{ margin: '0 -1.25rem 0.9rem' }}>
              <MealCard
                meal={{
                  name: selectedMeal.name,
                  image_url: selectedMeal.image_url,
                  slot: selectedMeal.slot || currentMeal?.slot,
                  calories: selectedMeal.calories, protein: selectedMeal.protein,
                  carbs: selectedMeal.carbs, fat: selectedMeal.fat,
                }}
                momentLabel={selectedMeal._isCustom ? 'Eigen maaltijd' : 'Nieuw'}
                isMobile={isMobile}
                acties={[]}
              />
            </div>

            <div style={{
              fontSize: '0.62rem', fontWeight: 800, color: 'rgba(255,255,255,0.4)',
              textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '0.5rem',
            }}>
              Verschil met {currentMeal?.name || 'je huidige maaltijd'}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.1rem' }}>
              {[
                { label: 'kcal', diff: getDiff(selectedMeal.calories, currentMeal?.calories) },
                { label: 'eiwit', diff: getDiff(selectedMeal.protein, currentMeal?.protein) },
                { label: 'koolh', diff: getDiff(selectedMeal.carbs, currentMeal?.carbs) },
                { label: 'vet', diff: getDiff(selectedMeal.fat, currentMeal?.fat) },
              ].map(item => (
                <div key={item.label} style={{
                  flex: 1, minWidth: 0, textAlign: 'center',
                  padding: '0.5rem 0.25rem',
                  border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10,
                }}>
                  <div style={{
                    fontSize: isMobile ? '0.95rem' : '1.05rem', fontWeight: 900,
                    color: item.diff.color, letterSpacing: '-0.02em', lineHeight: 1.1,
                  }}>
                    {item.diff.text}
                  </div>
                  <div style={{
                    fontSize: '0.55rem', fontWeight: 800, color: 'rgba(255,255,255,0.35)',
                    textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 2,
                  }}>
                    {item.label}
                  </div>
                </div>
              ))}
            </div>

            <button
              onClick={() => onSelectMeal(selectedMeal.id)}
              style={{
                width: '100%', minHeight: 50, marginBottom: '0.5rem',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                background: '#fff', border: 'none', borderRadius: 12,
                color: '#0a0a0a', fontSize: '0.95rem', fontWeight: 900,
                fontFamily: 'inherit', cursor: 'pointer',
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}
            >
              <Check size={16} strokeWidth={3} /> Wissel hiermee
            </button>
            <button
              onClick={() => setSelectedMeal(null)}
              style={{
                width: '100%', minHeight: 40,
                background: 'transparent', border: 'none',
                color: 'rgba(255,255,255,0.45)', fontSize: '0.8rem', fontWeight: 800,
                fontFamily: 'inherit', cursor: 'pointer',
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}
            >
              Annuleren
            </button>
          </>
        )}
      </BladModal>

      <style>{`
        @keyframes altPopIn {
          0% { transform: translateY(26px) scale(0.4); opacity: 0; }
          60% { opacity: 1; }
          100% { transform: translateY(0) scale(1); opacity: 1; }
        }
        @keyframes altFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes altSpin {
          to { transform: rotate(360deg); }
        }
        div::-webkit-scrollbar { display: none; }
      `}</style>
    </>
  )
  if (embedded) return inhoud
  return (<>
    {createPortal(inhoud, document.body)}
  </>)
}

// ── Single meal row in the list ──
// Een suggestie in het wisselvenster: dezelfde kaart als in de dagplanning,
// zodat je niet naar twee soorten maaltijdregels zit te kijken. Op de foto
// staat het verschil met de huidige maaltijd: kcal op de eerste regel, eiwit
// eronder. Dat zijn de twee waarop je een maaltijd inruilt. Geen "Eigen"-label
// meer voor eigen maaltijden: dat duwde het kcal-verschil van de foto af, en
// die staan al onder hun eigen filter.
//
// 27 okt 2026: compacter. Geen knoppenrij meer (tik op de kaart = kiezen,
// daarna de pop-up oud -> nieuw); info en hartje klein rechtsboven; het
// verschil met de huidige maaltijd als regel onder de naam in plaats van klein
// op de foto — dat is waar je op kiest.
function SuggestieKaart({ meal, currentMeal, isSelected, onSelect, isMobile, inMijnMaaltijden, onSter, onInfo, zonderVerschil = false }) {
  const teken = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`
  const kcalOp = Math.round((meal.calories || 0) - (currentMeal?.calories || 0))
  const eiwitOp = Math.round((meal.protein || 0) - (currentMeal?.protein || 0))
  const verschil = zonderVerschil ? null : (
    <span>
      <span style={{ color: '#fff' }}>{kcalOp === 0 ? 'zelfde kcal' : `${teken(kcalOp)} kcal`}</span>
      {' · '}{eiwitOp === 0 ? 'zelfde eiwit' : `${teken(eiwitOp)}g eiwit`}
    </span>
  )
  const hoek = {
    width: 30, height: 30, padding: 0, background: 'transparent', border: 'none',
    color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
    touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
  }

  return (
    <MealCard
      meal={{
        name: meal.name,
        image_url: meal.image_url,
        slot: meal.slot || currentMeal?.slot,
        calories: meal.calories, protein: meal.protein,
        carbs: meal.carbs, fat: meal.fat,
      }}
      // Bij loggen is er geen maaltijd om mee te vergelijken: dan het moment
      // op de foto in plaats van "+520 kcal".
      label={meal.partner ? <PartnerLabel meal={meal} /> : null}
      momentLabel={zonderVerschil ? null : ''}
      ondertitel={verschil}
      compact
      isMobile={isMobile}
      geselecteerd={isSelected}
      onCheck={onSelect}
      onTik={onSelect}
      // Hartje en info onder elkaar in een eigen kolom rechts: zelfde maat,
      // zelfde afstand. Eerst stond het hartje in de hoek en info half
      // eronder, en dat zag er scheef uit.
      rechts={
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, marginRight: -6 }}>
          <button
            onClick={(e) => { e.stopPropagation(); if (!inMijnMaaltijden) onSter?.() }}
            aria-label={inMijnMaaltijden ? 'Staat in jouw maaltijden' : 'Zet bij mijn maaltijden'}
            title={inMijnMaaltijden ? 'Staat al in jouw maaltijden' : 'Zet bij mijn maaltijden'}
            style={{ ...hoek, opacity: inMijnMaaltijden ? 1 : 0.55, cursor: inMijnMaaltijden ? 'default' : 'pointer' }}
          >
            <Heart size={16} strokeWidth={2.6} fill={inMijnMaaltijden ? '#fff' : 'none'} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); onInfo?.() }} aria-label="Info" style={{ ...hoek, opacity: 0.55, cursor: 'pointer' }}>
            <Info size={16} strokeWidth={2.6} />
          </button>
        </div>
      }
      acties={[]}
    />
  )
}

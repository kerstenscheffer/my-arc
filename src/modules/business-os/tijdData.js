// src/modules/business-os/tijdData.js
//
// Gemeten tijd (Gino's tijdmeter) + timersessies: categorieën, kleuren en laden.
// Gedeeld door GinoTijd (overzicht en dag) en GinoWeek (week, 4 dec 2026).

import { supabase } from '../../lib/supabase'

// Volgorde per kleur: paars, oranje, grijs, geel, overig.
export const TIJD_SOORTEN = [
  ['sales', 'Sales', true],
  ['content', 'Content', true],
  ['coaching', 'Coaching', true],
  ['calls', 'Calls', true],
  ['bouwen', 'Bouwen', false],
  ['admin', 'Admin', false],
  ['social', 'Social', false],
  ['afleiding', 'Afleiding', false],
  ['overig', 'Overig', false],
]
export const GELD = new Set(TIJD_SOORTEN.filter(s => s[2]).map(s => s[0]))
export const LABEL = Object.fromEntries(TIJD_SOORTEN.map(([k, l]) => [k, l]))
// Kleuren van Kerstens Google Agenda (10 nov 2026): gepland en gemeten zelfde tint.
const PAARS = '#8e24aa', ORANJE = '#f4511e', GRIJS = '#616161', GRIJS_LICHT = '#8a8a8a', GEEL = '#f6bf26'
export const KLEUR = {
  sales: PAARS, content: PAARS, coaching: ORANJE, calls: ORANJE,
  bouwen: GRIJS, admin: GRIJS_LICHT, social: GEEL, afleiding: GEEL, overig: '#27272a',
}
// Tekst op een blok: donker op geel, wit op de rest.
export const INKT = { social: '#1a1300', afleiding: '#1a1300' }
// Legenda: één stip per kleur met weektotaal.
export const LEGENDA = [
  { id: 'paars', kleur: PAARS, label: 'Sales/Content', soorten: ['sales', 'content'], geld: true },
  { id: 'oranje', kleur: ORANJE, label: 'Coaching/Calls', soorten: ['coaching', 'calls'], geld: true },
  { id: 'bouwen', kleur: GRIJS, label: 'Bouwen', soorten: ['bouwen'] },
  { id: 'admin', kleur: GRIJS_LICHT, label: 'Admin', soorten: ['admin'] },
  { id: 'geel', kleur: GEEL, label: 'Social/Afleiding', soorten: ['social', 'afleiding'] },
  { id: 'overig', kleur: KLEUR.overig, label: 'Overig', soorten: ['overig'] },
]

export const nlDag = (ts) => new Date(ts).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' })
export const nlTijd = (ts) => new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })
export const nlMin = (ts) => { const [h, m] = nlTijd(ts).split(':').map(Number); return h * 60 + m }
// Het UTC-moment van 00:00 in NL: de RPC knipt de dag ook op Europe/Amsterdam.
export const nlMiddernacht = (dag) => {
  const u = new Date(`${dag}T00:00:00Z`)
  return new Date(u.getTime() - (nlMin(u) / 60) * 3600000)
}
export const volgendeDag = (dag) => new Date(new Date(`${dag}T12:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10)
// Timersessies (4 dec 2026): wat je met de Gino-timer deed, naast de gemeten tijd.
export const laadSessies = (start, eind) => supabase.from('business_os_timer_sessies')
  .select('id, taak_titel, start_at, eind_at, gepland_min, gewerkt_min, afgevinkt')
  .lt('start_at', eind).gt('eind_at', start).order('start_at').limit(500)
  .then(r => r, e => ({ error: e }))

// Gemeten tijd in de week van Business OS (4 dec 2026): de tijd-agenda en de
// gewone agenda zijn samengevoegd in GinoWeek. Per dag staat rechts in de kolom
// een strook met wat Gino mat (per uur de hoofdcategorie), de timersessies en de
// lopende timer; links de afspraken in de Google-kleuren.
const MIN_UUR = 5 // minder gemeten in een uur = leeg
const ALLE_UREN = Array.from({ length: 24 }, (_, i) => i)
const AG_VOLGORDE = [...TIJD_SOORTEN.filter(s => s[2]), ...TIJD_SOORTEN.filter(s => !s[2])].map(s => s[0])
export const uurKort = (min) => `${(min / 60).toLocaleString('nl-NL', { maximumFractionDigits: 1 })}u`
export const duurKort = (min) => (min >= 60 ? `${Math.floor(min / 60)}u${min % 60 ? String(min % 60).padStart(2, '0') : ''}` : `${min}m`)

// Gemeten uren → blokken: opvolgende uren met dezelfde hoofdcategorie = één blok,
// per uur de stukken naast elkaar (hoofdcategorie eerst). Kruimels < 5 min tellen
// bij de hoofdcategorie.
export function maakBlokken(rijen) {
  const perUur = {}
  for (const r of rijen || []) (perUur[r.uur] ||= {})[r.categorie] = r.minuten
  const blokken = []
  for (const u of ALLE_UREN) {
    const soorten = perUur[u] || {}
    const tot = Object.values(soorten).reduce((a, b) => a + b, 0)
    if (tot < MIN_UUR) continue
    const hoofd = AG_VOLGORDE.reduce((best, s) => ((soorten[s] || 0) > (soorten[best] || 0) ? s : best), AG_VOLGORDE[0])
    let rest = 0
    const stukken = []
    for (const s of AG_VOLGORDE) {
      if (!soorten[s] || s === hoofd) continue
      if (soorten[s] < MIN_UUR) rest += soorten[s]
      else stukken.push([s, soorten[s]])
    }
    stukken.unshift([hoofd, soorten[hoofd] + rest])
    const vorige = blokken[blokken.length - 1]
    if (vorige && vorige.soort === hoofd && vorige.tot === u) {
      vorige.tot = u + 1
      vorige.minuten += soorten[hoofd]
      vorige.rijen.push({ u, tot, stukken })
    } else {
      blokken.push({ soort: hoofd, van: u, tot: u + 1, minuten: soorten[hoofd], rijen: [{ u, tot, stukken }] })
    }
  }
  return blokken
}

// Week laden: per dag de gemeten uren (zelfde RPC met van = tot) + timersessies.
// → { perDag: { 'YYYY-MM-DD': { blokken, geld, rest } }, week: { categorie: min }, sessies, fout }
export async function laadTijdWeek(keys) {
  const start = nlMiddernacht(keys[0]).toISOString()
  const eind = nlMiddernacht(volgendeDag(keys[keys.length - 1])).toISOString()
  const res = await Promise.all([
    ...keys.map(k => supabase.rpc('business_os_tijd_overzicht', { van: k, tot: k }).then(r => r, e => ({ error: e }))),
    laadSessies(start, eind),
  ])
  const sessies = res.pop()
  const week = {}
  const perDag = {}
  keys.forEach((k, i) => {
    const rijen = res[i].data?.uren || []
    let geld = 0, rest = 0
    for (const r of rijen) {
      week[r.categorie] = (week[r.categorie] || 0) + r.minuten
      if (GELD.has(r.categorie)) geld += r.minuten
      else rest += r.minuten
    }
    perDag[k] = { blokken: maakBlokken(rijen), geld, rest }
  })
  return { perDag, week, sessies: sessies.data || [], fout: res.some(r => r.error) || !!sessies.error }
}


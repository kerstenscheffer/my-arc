// src/modules/business-os/contentStand.js
//
// Wat er per dag aan content gedaan is, voor Gino's contentkalender. Zelfde
// bronnen en regel als de content-checklist in de leadbalk
// (lead-management/components/ContentChecklist.jsx): per vakje het hoogste van
// zelf ingevuld (content_checklist) en Metricool (content_metricool +
// _posts), outreach uit het leadbord (content_lead_stats). Wijzigt daar de
// telling, pas het hier ook aan.

import { NIET_GEPOST } from './contentStatusData'

export const CONTENT_SOORTEN = [
  { id: 'reel', label: 'Reels', doel: 1 },
  { id: 'foto', label: "Foto's", doel: 1 },
  { id: 'story', label: 'Stories', doel: 3 },
  { id: 'magnet', label: 'Magnets', doel: 8 },
  { id: 'klantresultaat', label: 'Klantresultaat', doel: 2, week: true },
  { id: 'youtube', label: 'YouTube', doel: 2, week: true },
  { id: 'outreach', label: 'Outreach', doel: 100, auto: true },
]

const MC_KOLOM = { reel: 'reels', foto: 'fotos', story: 'stories' }
export const sleutel = (dag, soort) => `${dag}|${soort}`
const leeg = () => ({ data: null })

// Geplande content (content_items.type + autopilot_woord) → rij in de kalender.
// Een reel met comment-woord is een magnet; in de database blijft type 'reel',
// want daar leunen Metricool-sync en publiceren op.
export const soortVanType = (t, woord) => {
  if (t === 'story') return 'story'
  if (t === 'post' || t === 'carousel') return 'foto'
  return t === 'reel' && String(woord ?? '').trim() ? 'magnet' : 'reel'
}

// Label bij een los item: 'magnet' voor een reel met woord, anders het type zelf.
export const typeLabel = (t, woord) => (soortVanType(t, woord) === 'magnet' ? 'magnet' : t)

// Wat één vakje (rij + dag) telt, zodat het getal en de klik-lijst altijd gelijk
// zijn. Vandaag en later: alle geplande items. Verleden: alleen wat geplaatst,
// mislukt of niet gepost is (goedgekeurd in Metricool, niet live gegaan); een
// blijven liggen draft zie je daar via de dagkop.
// los = geplaatst zonder gepland item (n uit Metricool/zelf ingevuld, geen rij
// in content_items, dus ook niets om te openen).
export function vakTelling(items, dag, vandaag, n = 0) {
  const verleden = dag < vandaag
  const telt = (items || []).filter(it => !verleden || it.stand === 'gepost' || it.stand === 'mislukt' || it.stand === NIET_GEPOST)
  const gepost = telt.filter(it => it.stand === 'gepost').length
  const los = dag > vandaag ? 0 : Math.max(0, n - gepost)
  return { telt, los, getal: telt.length + los }
}

export async function laadContentStand(supabase, van, tot) {
  const [c, d, m, p, l] = await Promise.all([
    supabase.from('content_checklist').select('dag, soort, aantal').gte('dag', van).lte('dag', tot).then(r => r, leeg),
    supabase.from('content_doelen').select('soort, doel').then(r => r, leeg),
    supabase.from('content_metricool').select('dag, reels, fotos, stories, bereik, nieuwe_volgers').gte('dag', van).lte('dag', tot).then(r => r, leeg),
    supabase.from('content_metricool_posts').select('dag, soort').gte('dag', van).lte('dag', tot).then(r => r, leeg),
    supabase.rpc('content_lead_stats', { van, tot }).then(r => r, leeg),
  ])
  const zelf = {}
  for (const r of c.data || []) zelf[sleutel(r.dag, r.soort)] = r.aantal
  for (const r of l.data || []) if (r.outreach) zelf[sleutel(r.dag, 'outreach')] = r.outreach
  const mc = {}
  const mcTelling = {}
  for (const r of m.data || []) {
    mc[r.dag] = { bereik: r.bereik, volgers: r.nieuwe_volgers }
    for (const [soort, kol] of Object.entries(MC_KOLOM)) if (r[kol]) mcTelling[sleutel(r.dag, soort)] = r[kol]
  }
  const posts = {}
  for (const r of p.data || []) (posts[r.dag] ||= []).push(r.soort)
  for (const [dag, lijst] of Object.entries(posts)) {
    mcTelling[sleutel(dag, 'reel')] = lijst.filter(x => x === 'reel').length
    mcTelling[sleutel(dag, 'magnet')] = lijst.filter(x => x === 'magnet').length
  }
  const samen = { ...mcTelling }
  for (const [k, v] of Object.entries(zelf)) samen[k] = Math.max(v, samen[k] || 0)
  const doelen = {}
  for (const r of d.data || []) doelen[r.soort] = r.doel
  return { samen, doelen, mc }
}

// Hoeveel van de dagdoelen gehaald is (teveel telt niet mee; weekdoelen niet).
export function dagScore(dag, samen, doelen) {
  let klaar = 0, totaal = 0
  for (const s of CONTENT_SOORTEN) {
    const doel = doelen[s.id] ?? s.doel
    if (!doel || s.week) continue
    totaal += doel
    klaar += Math.min(samen[sleutel(dag, s.id)] || 0, doel)
  }
  return totaal ? klaar / totaal : 0
}

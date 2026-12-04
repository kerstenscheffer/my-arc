// src/modules/business-os/GinoWeek.jsx
//
// De agenda als HUD in de stijl van Gino's bol (31 okt 2026): een urenliniaal
// met streepjes zoals de rand van de bol, per dag een ringwijzer als kop
// (loopt vol naar hoe vol de dag is), afspraken als gloeiende capsules en een
// nu-lijn die door vandaag scant. Puur tekenwerk: data komt van GinoKalender.
//
// items: [{ id, soort, dag:'YYYY-MM-DD', startMin?, eindMin?, tijd?, titel, sub? }]
// soort: call | agenda | content | concept | taak | herinnering
//
// Content met stand niet_gepost (26 nov 2026: goedgekeurd in Metricool, niet live
// gegaan) krijgt een rood label in de dagkop en in de lijst; een klik opent de
// post in Metricool. Het label blijft fel, ook op een voorbije dag.
//
// Tijd erbij (4 dec 2026, tijd-agenda en agenda samengevoegd): tijd = laadTijdWeek
// (tijdData.js). Eén baan per dag, niets dubbel (Kersten 4 dec): een afspraak
// slokt de gemeten tijd in de uren die hij raakt op (wo 12:00 'Calls 31m' +
// 'Juliette' = één blok 'Call Juliette', met links een randje in de kleur van wat
// er gemeten is). Timersessies (wit omlijnd) en de lopende timer (groen) idem.
// Alleen gemeten uren zonder afspraak of timer krijgen een eigen blok.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Bell, ChevronDown, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { GOOGLE_KLEUREN } from './googleKleur'
import { NIET_GEPOST, NIET_GEPOST_LABEL, NIET_GEPOST_KLEUR, openItem } from './contentStatusData'
// Met extensie: ginoTimer.js en GinoTimer.jsx botsen anders op macOS.
import { useLopendeTimer } from './ginoTimer.js'
import { KLEUR as TIJD_KLEUR, INKT as TIJD_INKT, LABEL as TIJD_LABEL, duurKort, nlMiddernacht, volgendeDag, nlTijd } from './tijdData'
// Dik wit, geen groen als accent (10 nov 2026); kleur zit alleen nog in de blokken (Google-tinten).
const G = '#ffffff'
const DAGLETTER = ['ZO', 'MA', 'DI', 'WO', 'DO', 'VR', 'ZA']
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
// Call met naam: 'Call Juliette'; titels met al 'call' of 'check' erin blijven zo.
const blokNaam = (b) => (b.soort === 'call' && !/call|check/i.test(b.titel || '') ? `Call ${b.titel}` : b.titel)
// Lege plek vullen (4 dec 2026): voorbij = wat je deed (timersessie, afgevinkt),
// nog te gaan = plannen (productivity_task met tijd en kleur).
const VUL_DUUR = [30, 60, 90, 120, 180]
const VUL_KLEUREN = [3, 6, 9, 7, 10, 2, 11, 8]
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
async function vulPlek({ k, start, duur, titel, kleur, voorbij }) {
  const { data } = await supabase.auth.getUser().then(r => r, () => ({ data: null }))
  if (!data?.user?.id) return { error: 'Niet ingelogd' }
  const eind = Math.min(24 * 60, start + duur)
  if (voorbij) {
    const d0 = nlMiddernacht(k).getTime()
    return supabase.from('business_os_timer_sessies').insert({
      taak_titel: titel, taak_soort: 'eigen', start_at: new Date(d0 + start * 60000).toISOString(), eind_at: new Date(d0 + eind * 60000).toISOString(),
      gepland_min: eind - start, gewerkt_min: eind - start, afgevinkt: true,
    }).then(r => r, e => ({ error: e }))
  }
  return supabase.from('productivity_tasks').insert({
    coach_id: data.user.id, title: titel, status: 'active', scheduled_date: k,
    scheduled_start_time: hhmm(start), scheduled_end_time: eind >= 24 * 60 ? '23:59' : hhmm(eind),
    estimated_minutes: eind - start, color: GOOGLE_KLEUREN[kleur] || null,
  }).then(r => r, e => ({ error: e }))
}

const uur = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

// Moment(en) → minuten binnen de dag k (NL-tijd), afgekapt op de dag.
function binnenDag(k, start, eind) {
  const d0 = nlMiddernacht(k).getTime(), d1 = nlMiddernacht(volgendeDag(k)).getTime()
  if (eind <= d0 || start >= d1) return null
  const a = (Math.max(start, d0) - d0) / 60000, b = (Math.min(eind, d1) - d0) / 60000
  return b > a ? { a, b } : null
}

// Overlappende afspraken naast elkaar: per blok een baan en het aantal banen.
function banen(lijst) {
  const uit = lijst.map(b => ({ ...b }))
  uit.sort((a, b) => a.startMin - b.startMin || b.eindMin - a.eindMin)
  let groep = [], eind = -1
  const sluit = () => { const n = Math.max(...groep.map(g => g.baan)) + 1; groep.forEach(g => { g.banen = n }); groep = [] }
  uit.forEach(b => {
    if (groep.length && b.startMin >= eind) { sluit(); eind = -1 }
    const bezet = groep.filter(g => g.eindMin > b.startMin).map(g => g.baan)
    let baan = 0
    while (bezet.includes(baan)) baan++
    b.baan = baan
    groep.push(b)
    eind = Math.max(eind, b.eindMin)
  })
  if (groep.length) sluit()
  return uit
}

// uitlicht: 'YYYY-MM-DD' die Gino aanwijst; die kolom gloeit, de rest dimt.
export default function GinoWeek({ dagen, items, tijd = null, onKies, onGewijzigd, hoogte = 380, nu: nuProp = null, uitlicht = null, isMobile = false }) {
  const lopend = useLopendeTimer()
  const [nu, setNu] = useState(() => nuProp || new Date())
  useEffect(() => {
    if (nuProp) return
    const t = setInterval(() => setNu(new Date()), 60000)
    return () => clearInterval(t)
  }, [nuProp])

  const scrollRef = useRef(null)
  // Muis op een afspraak: vergrote kaart met de volledige titel.
  const [lens, setLens] = useState(null)
  // Welke dag zijn lijst open heeft. Klik ergens anders sluit hem.
  const [openDag, setOpenDag] = useState(null)
  // Lege plek die je aan het vullen bent: { k, start, voorbij }.
  const [vul, setVul] = useState(null)
  const [vulTitel, setVulTitel] = useState('')
  const [vulDuur, setVulDuur] = useState(60)
  const [vulKleur, setVulKleur] = useState(3)
  const [vulBezig, setVulBezig] = useState(false)
  useEffect(() => {
    if (!vul) return undefined
    const dicht = () => setVul(null)
    const esc = (e) => { if (e.key === 'Escape') setVul(null) }
    document.addEventListener('click', dicht)
    window.addEventListener('keydown', esc)
    return () => { document.removeEventListener('click', dicht); window.removeEventListener('keydown', esc) }
  }, [vul])
  const openVul = (k, start, voorbij) => { setVul({ k, start, voorbij }); setVulTitel(''); setVulDuur(60) }
  const bewaarVul = async () => {
    if (!vul || !vulTitel.trim() || vulBezig) return
    setVulBezig(true)
    const { error } = await vulPlek({ ...vul, duur: vulDuur, titel: vulTitel.trim().slice(0, 200), kleur: vulKleur })
    setVulBezig(false)
    if (error) { console.error('Plek vullen mislukt:', error); return }
    setVul(null)
    onGewijzigd?.()
  }
  useEffect(() => {
    if (!openDag) return undefined
    const dicht = () => setOpenDag(null)
    document.addEventListener('click', dicht)
    return () => document.removeEventListener('click', dicht)
  }, [openDag])
  const vandaag = iso(nu)
  const nuMin = nu.getHours() * 60 + nu.getMinutes()

  const perDag = useMemo(() => Object.fromEntries(dagen.map(d => {
    const k = iso(d)
    const lijst = items.filter(it => it.dag === k)
    const getimed = lijst.filter(it => it.startMin != null && (it.soort === 'call' || it.soort === 'agenda' || it.soort === 'taak'))
    // Herinneringen zijn een moment: dunne lijn, geen blok (10 nov 2026).
    const momenten = lijst.filter(it => it.startMin != null && it.soort === 'herinnering')
    const los = lijst.filter(it => !getimed.some(g => g.id === it.id) && !momenten.some(g => g.id === it.id))
    // Timersessies en de lopende timer als blok in dezelfde baan.
    const timers = (tijd?.sessies || []).map(ts => {
      const m = binnenDag(k, new Date(ts.start_at).getTime(), new Date(ts.eind_at).getTime())
      return m && { id: `ts${ts.id}`, soort: 'timer', startMin: m.a, eindMin: m.b, titel: `${ts.afgevinkt ? '✓ ' : ''}${ts.taak_titel}`, sub: duurKort(ts.gewerkt_min || 0) }
    }).filter(Boolean)
    const lv = lopend ? binnenDag(k, lopend.start, lopend.nu) : null
    if (lv) timers.push({ id: 'live', soort: 'live', startMin: lv.a, eindMin: Math.max(lv.b, lv.a + 15), titel: `${lopend.gepauzeerd ? '⏸ ' : '● '}${lopend.titel}`, sub: `sinds ${nlTijd(lopend.start)}` })
    // Gemeten uren: een uur dat een afspraak/timer minstens 15 min raakt, hoort bij dat blok.
    const urenGemeten = (tijd?.perDag?.[k]?.blokken || []).flatMap(bl => bl.rijen.map(r => ({ u: r.u, tot: r.tot, stukken: r.stukken, hoofd: r.stukken[0][0] })))
    const bezet = [...getimed, ...timers]
    const raak = (b, u) => Math.min(b.eindMin, u * 60 + 60) - Math.max(b.startMin, u * 60)
    const vrij = []
    for (const r of urenGemeten) {
      if (bezet.some(b => raak(b, r.u) >= 15)) continue
      const vorige = vrij[vrij.length - 1]
      if (vorige && vorige.hoofd === r.hoofd && vorige.eindMin === r.u * 60) { vorige.eindMin += 60; vorige.minuten += r.stukken[0][1]; vorige.rijen.push(r) } else vrij.push({ id: `g${k}${r.u}`, soort: 'gemeten', hoofd: r.hoofd, startMin: r.u * 60, eindMin: r.u * 60 + 60, minuten: r.stukken[0][1], rijen: [r] })
    }
    vrij.forEach(v => { v.titel = `${TIJD_LABEL[v.hoofd]} ${duurKort(v.minuten)}` })
    // Randje op een afspraak/timer: per geraakt uur de hoofdkleur van wat er gemeten is.
    const plan = getimed.map(b => ({ ...b, rand: urenGemeten.filter(r => raak(b, r.u) >= 15) }))
    const tijdBlokken = timers.map(b => ({ ...b, rand: urenGemeten.filter(r => raak(b, r.u) >= 15) }))
    return [k, { getimed: [...plan, ...tijdBlokken, ...vrij], momenten, los, totaal: lijst.length }]
  })), [dagen, items, tijd, lopend])

  // Venster: van het eerste tot het laatste blok van de week, minstens 08–21.
  const { van, tot } = useMemo(() => {
    const alle = Object.values(perDag).flatMap(d => [...d.getimed, ...d.momenten])
    const a = Math.min(8 * 60, ...alle.map(b => b.startMin))
    const b = Math.max(21 * 60, ...alle.map(b => b.eindMin))
    return { van: Math.floor(a / 60) * 60, tot: Math.min(24 * 60, Math.ceil(b / 60) * 60) }
  }, [perDag])
  const KOP = 40 // dag + nummer en de teller op één regel
  const ruimteH = Math.max(160, hoogte - KOP)
  // Lens: uren met korte afspraken (calls, losse blokken) krijgen de ruimte,
  // lege uren en lange blokken (een hele dag Paviljoen) worden smal.
  const schaal = useMemo(() => {
    const kort = Object.values(perDag).flatMap(d => d.getimed).filter(b => b.eindMin - b.startMin <= 180)
    const raakt = (b, h) => b.startMin < h + 60 && Math.max(b.eindMin, b.startMin + 30) > h
    const gewicht = []
    for (let h = van; h < tot; h += 60) {
      gewicht.push(kort.some(b => b.soort === 'call' && raakt(b, h)) ? 1 : kort.some(b => raakt(b, h)) ? 0.6 : 0.3)
    }
    // Een call-uur minstens 44 px (een call van 30 min = 22 px); past het niet, dan scrollt het.
    const som = gewicht.reduce((t, w) => t + w, 0)
    const perEenheid = Math.max(44, ruimteH / som)
    const px = gewicht.map(w => w * perEenheid)
    const begin = px.reduce((l, p, i) => { l.push((l[i - 1] ?? 0) + (i ? px[i - 1] : 0)); return l }, [])
    return { px, begin, totaal: px.reduce((t, p) => t + p, 0) }
  }, [perDag, van, tot, ruimteH])
  const lijnH = schaal.totaal
  const y = (m) => {
    const i = Math.min(schaal.px.length - 1, Math.max(0, Math.floor((m - van) / 60)))
    return schaal.begin[i] + ((m - van - i * 60) / 60) * schaal.px[i]
  }
  // Omgekeerd: welke minuut hoort bij px (voor de minimale capsulehoogte).
  const minuutBij = (py) => {
    let i = schaal.begin.findIndex((b, j) => py < b + schaal.px[j])
    if (i < 0) i = schaal.px.length - 1
    return van + i * 60 + ((py - schaal.begin[i]) / schaal.px[i]) * 60
  }
  // Een call van 30 min is op dit formaat maar ~12 px: zichtbaar minstens 22 px,
  // en wat dan overlapt komt naast elkaar.
  const lanen = (lijst) => banen(lijst.map(b => ({ ...b, echtEind: b.eindMin, eindMin: Math.max(b.eindMin, minuutBij(y(b.startMin) + 20)) })))
  // Past de dag niet, open dan rond nu (of het eerste blok).
  const telBlokken = Object.values(perDag).reduce((t, d) => t + d.getimed.length, 0)
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !telBlokken || lijnH <= ruimteH) return
    const eerste = Math.min(...Object.values(perDag).flatMap(d => d.getimed).map(b => b.startMin), tot)
    const doel = dagen.some(d => iso(d) === vandaag) ? nuMin - 90 : eerste
    el.scrollTop = Math.max(0, y(Math.max(van, Math.min(tot, doel))))
    // Alleen bij nieuwe data of een andere week, niet bij elke render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telBlokken, dagen[0]?.getTime(), lijnH > ruimteH])
  const uren = []
  for (let m = van; m <= tot; m += 30) uren.push(m)

  return (
    <div ref={scrollRef} className="gw-scroll" style={{ position: 'relative', width: '100%', height: '100%', overflowY: 'auto', overflowX: 'hidden' }}>
    <div style={{ position: 'relative', display: 'flex', width: '100%', height: KOP + lijnH }}>
      <style>{`
        @keyframes gw-ring { from { stroke-dashoffset: 107 } to { stroke-dashoffset: var(--gw-tot) } }
        @keyframes gw-draai { to { transform: rotate(360deg) } }
        @keyframes gw-liniaal { from { transform: scaleY(0) } to { transform: scaleY(1) } }
        @keyframes gw-capsule { from { opacity: 0; transform: translateY(14px) scaleY(.6) } to { opacity: 1; transform: none } }
        @keyframes gw-nu { 0%,100% { opacity: .75 } 50% { opacity: 1 } }
        @keyframes gw-stip { 0%,100% { box-shadow: 0 0 6px ${G}, 0 0 0 0 ${G}66 } 50% { box-shadow: 0 0 10px ${G}, 0 0 0 6px ${G}00 } }
        @keyframes gw-scan { from { transform: translateY(-40%) } to { transform: translateY(260%) } }
        @keyframes gw-aanwijs { 0%,100% { box-shadow: 0 0 0 1.5px ${G}, 0 0 28px ${G}55 } 50% { box-shadow: 0 0 0 2px ${G}, 0 0 44px ${G}99 } }
        @keyframes gw-lens { from { opacity: 0; transform-origin: top; scale: .9 } to { opacity: 1; scale: 1 } }
        @keyframes gw-in { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
        .gw-cap { transition: transform .15s, box-shadow .15s, background .15s }
        .gw-cap:hover { transform: scale(1.03); z-index: 3 }
        .gw-dag:hover .gw-kolomlijn { opacity: 1 }
        .gw-leeg { transition: background .15s, border-color .15s }
        .gw-leeg .gw-leeg-tekst { opacity: 0; transition: opacity .15s }
        .gw-leeg:hover { background: rgba(255,255,255,0.06) !important; border-color: rgba(255,255,255,0.4) !important }
        .gw-leeg:hover .gw-leeg-tekst { opacity: 1 }
        .gw-scroll { scrollbar-width: none } .gw-scroll::-webkit-scrollbar { display: none }
      `}</style>

      {/* Urenliniaal: streepjes per half uur, label per 2 uur */}
      <div style={{ width: 46, flexShrink: 0, position: 'relative' }}>
        <div style={{ position: 'sticky', top: 0, height: KOP, background: '#000', zIndex: 6 }} />
        <div style={{ position: 'relative' }}>
        <div style={{ position: 'absolute', right: 0, top: 0, width: 1, height: lijnH, background: `linear-gradient(to bottom, ${G}00, ${G}88, ${G}00)`, transformOrigin: 'top', animation: 'gw-liniaal .7s ease-out both' }} />
        {uren.map(m => {
          const heel = m % 60 === 0, label = m % 120 === 0
          return (
            <div key={m} style={{ position: 'absolute', right: 0, top: y(m), display: 'flex', alignItems: 'center', gap: 5, transform: 'translateY(-50%)', animation: `gw-in .3s ease-out ${((m - van) / 60) * 40}ms both` }}>
              {label && <span style={{ fontSize: 9.5, fontWeight: 800, color: 'rgba(255,255,255,0.6)', fontVariantNumeric: 'tabular-nums', letterSpacing: '.05em' }}>{uur(m)}</span>}
              <span style={{ width: heel ? 8 : 4, height: 1, background: heel ? `${G}aa` : `${G}55` }} />
            </div>
          )
        })}
        </div>
      </div>

      {/* Dagen */}
      <div style={{ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: `repeat(${dagen.length}, minmax(0, 1fr))`, position: 'relative' }}>
        {/* Uurlijnen over de hele week, heel zacht */}
        <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, top: KOP, height: lijnH, pointerEvents: 'none' }}>
          {uren.filter(m => m % 60 === 0).map(m => (
            <div key={m} style={{ position: 'absolute', left: 0, right: 0, top: y(m), height: 1, background: 'rgba(255,255,255,0.035)' }} />
          ))}
        </div>

        {dagen.map((d, di) => {
          const k = iso(d)
          const { los, momenten } = perDag[k]
          const getimed = lanen(perDag[k].getimed)
          const isVandaag = k === vandaag
          const verleden = k < vandaag
          const open = openDag === k
          const nietGepost = los.filter(it => it.stand === NIET_GEPOST)
          // Voorbije dag met iets dat niet gepost is: de kolom zelf blijft fel en de
          // rest (wijzer, teller, tijdlijn) dimt los, zodat het rode label opvalt.
          const felLabel = nietGepost.length > 0 && verleden && !open && !uitlicht
          const rest = felLabel ? { opacity: 0.5 } : null
          return (
            <div key={k} className="gw-dag" onClick={() => onKies?.(k)} style={{
              position: 'relative', cursor: 'pointer', padding: '0 4px', transition: 'opacity .4s',
              // Lijn tussen de dagen (4 dec 2026): duidelijk waar een dag begint.
              borderLeft: di > 0 ? '1px solid rgba(255,255,255,0.12)' : 'none',
              // Open: boven de andere kolommen en niet gedimd, anders valt de lijst eronder.
              // Voorbije dagen niet meer gedimd: daar staat wat je deed.
              opacity: open || felLabel ? 1 : uitlicht ? (k === uitlicht ? 1 : 0.28) : 1,
              ...(open ? { zIndex: 30 } : {}),
              ...(k === uitlicht ? { boxShadow: `0 0 0 1.5px ${G}, 0 0 28px ${G}55`, background: `${G}10`, animation: 'gw-aanwijs 1.6s ease-in-out 3' } : {}),
            }}>
              {/* kop: dag + nummer en de teller op één regel, vast bovenin */}
              <div style={{ height: KOP, position: 'sticky', top: 0, zIndex: 5, background: '#000', margin: '0 -4px', padding: '0 4px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, minWidth: 0, borderBottom: '1px solid rgba(255,255,255,0.12)' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, flexShrink: 0, ...(rest || {}) }}>
                  <span style={{ fontSize: 11, fontWeight: 900, letterSpacing: '.06em', color: isVandaag ? '#fff' : 'rgba(255,255,255,0.55)' }}>{DAGLETTER[d.getDay()]}</span>
                  <span style={{
                    fontSize: 17, fontWeight: 900, lineHeight: '22px', fontVariantNumeric: 'tabular-nums',
                    ...(isVandaag ? { color: '#000', background: '#fff', borderRadius: 6, padding: '0 6px' } : { color: verleden ? 'rgba(255,255,255,0.5)' : '#fff' }),
                  }}>{d.getDate()}</span>
                </div>
                {los.length > 0 && (
                  <div style={{ position: 'relative', maxWidth: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    {/* Smal scherm: geen plek voor het label, dan kleurt de teller zelf rood. */}
                    <button type="button" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpenDag(open ? null : k) }} style={{
                      display: 'flex', alignItems: 'center', gap: 3, height: 20, padding: '0 7px', borderRadius: 999, cursor: 'pointer', flexShrink: 0,
                      background: open ? `${G}22` : 'transparent', border: `1px solid ${isMobile && nietGepost.length ? NIET_GEPOST_KLEUR : `${G}55`}`,
                      color: isMobile && nietGepost.length ? NIET_GEPOST_KLEUR : '#fff',
                      fontFamily: 'inherit', fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap',
                      ...(isMobile && nietGepost.length ? null : rest),
                    }}>
                      {los.length}{isMobile || nietGepost.length ? '' : ' gepland'}
                      <ChevronDown size={11} strokeWidth={3} color={isMobile && nietGepost.length ? NIET_GEPOST_KLEUR : G} style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none' }} />
                    </button>
                    {/* Eén niet gepost: klik opent hem in Metricool. Meer: de lijst van die dag. */}
                    {!isMobile && nietGepost.length > 0 && (
                      <button type="button" title={nietGepost.length === 1 ? 'Open in Metricool' : undefined}
                        onClick={(e) => { e.stopPropagation(); if (nietGepost.length === 1) openItem(nietGepost[0]); else setOpenDag(open ? null : k) }} style={{
                          minWidth: 0, height: 20, padding: 0, border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit',
                          fontSize: 12, fontWeight: 900, color: NIET_GEPOST_KLEUR, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                        }}>
                        {nietGepost.length === 1 ? NIET_GEPOST_LABEL : `${nietGepost.length} ${NIET_GEPOST_LABEL.toLowerCase()}`}
                      </button>
                    )}
                    {open && (
                      <div onClick={(e) => e.stopPropagation()} style={{
                        ...(isMobile ? { position: 'fixed', left: 12, right: 12, top: 170 } : { position: 'absolute', top: 24, [di >= dagen.length - 2 ? 'right' : 'left']: 0, width: 240 }), maxHeight: 260, overflowY: 'auto',
                        background: '#0a0a0a', border: `1px solid ${G}55`, borderRadius: 12, padding: 4, boxShadow: '0 14px 40px rgba(0,0,0,0.7)',
                      }}>
                        {los.map(it => {
                          // Niet gepost: klik opent de post in Metricool; de lijst blijft open voor de volgende.
                          const ng = it.stand === NIET_GEPOST
                          return (
                            <button key={it.id} type="button" title={ng ? 'Open in Metricool' : undefined}
                              onClick={() => { if (ng) openItem(it); else { setOpenDag(null); onKies?.(k) } }} style={{
                                display: 'block', width: '100%', padding: '7px 9px', background: 'transparent', border: 'none', borderRadius: 8,
                                color: '#fff', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, textAlign: 'left', lineHeight: 1.3, cursor: 'pointer',
                              }}>
                              {it.soort === 'concept' ? '+ ' : ''}{it.titel}
                              {ng && <span style={{ display: 'block', marginTop: 2, fontSize: 12, fontWeight: 900, color: NIET_GEPOST_KLEUR }}>{NIET_GEPOST_LABEL}</span>}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* tijdlijn van de dag */}
              <div style={{ position: 'relative', height: lijnH, ...rest }}>
                {/* Geweest: gearceerd tot nu; te gaan: zwart */}
                {(verleden || (isVandaag && nuMin > van)) && (
                  <div aria-hidden style={{
                    position: 'absolute', left: -4, right: -4, top: 0, height: verleden ? '100%' : y(Math.min(tot, nuMin)), pointerEvents: 'none', zIndex: 0,
                    background: 'repeating-linear-gradient(135deg, rgba(255,255,255,0.045) 0 2px, transparent 2px 9px)',
                  }} />
                )}
                {/* Lege uren: opvolgende lege uren = één klikbaar veld (geweest en te gaan apart);
                    de klikplek bepaalt het uur. Hover toont de tijden. */}
                {(() => {
                  const velden = []
                  for (let h = van; h < tot; h += 60) {
                    const bezet = getimed.some(b => Math.min(b.echtEind ?? b.eindMin, h + 60) - Math.max(b.startMin, h) > 20)
                    if (bezet) continue
                    const voorbij = verleden || (isVandaag && h + 60 <= nuMin)
                    const vorige = velden[velden.length - 1]
                    if (vorige && vorige.tot === h && vorige.voorbij === voorbij) vorige.tot = h + 60
                    else velden.push({ van: h, tot: h + 60, voorbij })
                  }
                  return velden.map(v => {
                    const top = y(v.van) + 1, hh = Math.max(8, y(v.tot) - y(v.van) - 2)
                    const tekst = v.voorbij ? 'Wat deed je?' : 'Plannen'
                    return (
                      <button key={`v${v.van}`} type="button" className="gw-leeg" title={`${uur(v.van)}–${uur(v.tot)} leeg · klik: ${tekst.toLowerCase()}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          const r = e.currentTarget.getBoundingClientRect()
                          const m = minuutBij(top + (e.clientY - r.top))
                          openVul(k, Math.max(v.van, Math.min(v.tot - 60, Math.floor(m / 60) * 60)), v.voorbij)
                        }} style={{
                          position: 'absolute', top, height: hh, left: 0, right: 0, zIndex: 0, padding: '0 6px', margin: 0, boxSizing: 'border-box',
                          display: 'flex', alignItems: hh >= 40 ? 'flex-start' : 'center', paddingTop: hh >= 40 ? 5 : 0, gap: 4, cursor: 'pointer', fontFamily: 'inherit', borderRadius: 6,
                          background: 'transparent', border: `1px dashed ${v.voorbij ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.18)'}`,
                          color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: 800, overflow: 'hidden', whiteSpace: 'nowrap',
                        }}>
                        {hh >= 14 && <><Plus size={10} strokeWidth={3} style={{ flexShrink: 0 }} /><span className="gw-leeg-tekst">{tekst} · {uur(v.van)}–{uur(v.tot)}</span></>}
                      </button>
                    )
                  })
                })()}
                {getimed.map((b, bi) => {
                  const top = y(Math.max(van, b.startMin))
                  const h = Math.max(18, y(Math.min(tot, b.eindMin)) - top - 2)
                  const breed = 100 / b.banen
                  const hoog = h > 34
                  const gemeten = b.soort === 'gemeten'
                  const timer = b.soort === 'timer' || b.soort === 'live'
                  // Afspraak: effen Google-kleur; timer: omlijnd; alleen gemeten: per uur de stukken.
                  // Geweest: afspraak die al voorbij is, gedempt; wat nog komt in volle kleur.
                  const voorbij = !timer && !gemeten && (verleden || (isVandaag && b.echtEind <= nuMin))
                  const label = blokNaam(b)
                  return (
                    <div key={b.id} className="gw-cap"
                      onMouseEnter={() => setLens(b.id)} onMouseLeave={() => setLens(l => (l === b.id ? null : l))}
                      style={{
                        position: 'absolute', top, height: h, left: `calc(${b.baan * breed}% + 1px)`, width: `calc(${breed}% - 2px)`, boxSizing: 'border-box',
                        borderRadius: 6, overflow: 'hidden', padding: hoog ? `4px 6px 4px ${b.rand?.length ? 10 : 6}px` : `0 6px 0 ${b.rand?.length ? 10 : 6}px`, display: 'flex', flexDirection: 'column',
                        justifyContent: hoog ? 'flex-start' : 'center', gap: 1,
                        background: gemeten ? 'transparent' : timer ? (b.soort === 'live' ? 'rgba(16,185,129,0.22)' : 'rgba(255,255,255,0.08)') : (b.kleur || 'rgba(255,255,255,0.14)'),
                        border: timer ? `1.5px solid ${b.soort === 'live' ? '#10b981' : '#fff'}` : 'none',
                        opacity: voorbij ? 0.6 : 1, filter: voorbij ? 'saturate(.55)' : 'none', zIndex: timer ? 2 : 1,
                        transformOrigin: 'top', animation: `gw-capsule .45s cubic-bezier(.2,.8,.2,1) ${300 + di * 60 + bi * 30}ms both`,
                      }}>
                      {gemeten && (
                        <div aria-hidden style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
                          {b.rijen.map(r => (
                            <div key={r.u} style={{ flex: 1, display: 'flex', minHeight: 0 }}>
                              {r.stukken.map(([c, m]) => <span key={c} style={{ width: `${(m / r.tot) * 100}%`, background: TIJD_KLEUR[c] }} />)}
                            </div>
                          ))}
                        </div>
                      )}
                      {/* Randje links: wat er in die uren gemeten is */}
                      {b.rand?.length > 0 && b.rand.map(r => {
                        const a1 = y(Math.max(b.startMin, r.u * 60)) - top, b1 = y(Math.min(b.echtEind ?? b.eindMin, r.u * 60 + 60)) - top
                        return <span key={r.u} aria-hidden style={{ position: 'absolute', left: 0, top: Math.max(0, a1), height: Math.max(3, b1 - a1), width: 4, background: TIJD_KLEUR[r.hoofd], boxShadow: '1px 0 0 rgba(0,0,0,0.5)' }} />
                      })}
                      <span style={{ position: 'relative', fontSize: 11, fontWeight: 800, color: gemeten ? (TIJD_INKT[b.hoofd] || '#fff') : '#fff', lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{label}</span>
                      {hoog && !gemeten && <span style={{ position: 'relative', fontSize: 9.5, fontWeight: 700, color: '#fff', opacity: 0.85, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>{timer ? b.sub : uur(Math.round(b.startMin))}</span>}
                    </div>
                  )
                })}
                {/* Venster om een lege plek te vullen */}
                {vul?.k === k && (
                  <div onClick={(e) => e.stopPropagation()} style={{
                    position: 'absolute', top: Math.max(0, Math.min(lijnH - 200, y(vul.start))), zIndex: 20, width: 230, padding: 10, boxSizing: 'border-box', cursor: 'default',
                    ...(di >= dagen.length - 2 ? { right: 0 } : { left: 0 }),
                    background: '#0a0a0a', border: '1px solid rgba(255,255,255,0.25)', borderRadius: 12, boxShadow: '0 14px 40px rgba(0,0,0,0.75)',
                  }}>
                    <div style={{ fontSize: 12, fontWeight: 900, color: '#fff', marginBottom: 6 }}>
                      {uur(vul.start)} · {vul.voorbij ? 'Wat deed je?' : 'Plannen'}
                    </div>
                    <input autoFocus value={vulTitel} onChange={(e) => setVulTitel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') bewaarVul() }}
                      placeholder={vul.voorbij ? 'Bijv. Calls, sporten, admin' : 'Bijv. Content filmen'} style={{
                        width: '100%', boxSizing: 'border-box', height: 34, padding: '0 9px', borderRadius: 8, background: 'rgba(255,255,255,0.06)',
                        border: '1px solid rgba(255,255,255,0.18)', color: '#fff', fontFamily: 'inherit', fontSize: 13, fontWeight: 800, outline: 'none',
                      }} />
                    <div style={{ display: 'flex', gap: 4, marginTop: 8, flexWrap: 'wrap' }}>
                      {VUL_DUUR.map(m => (
                        <button key={m} type="button" onClick={() => setVulDuur(m)} style={{
                          height: 26, padding: '0 8px', borderRadius: 7, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5, fontWeight: 900,
                          border: 'none', background: vulDuur === m ? '#fff' : 'rgba(255,255,255,0.08)', color: vulDuur === m ? '#000' : '#fff',
                        }}>{duurKort(m)}</button>
                      ))}
                    </div>
                    {!vul.voorbij && (
                      <div style={{ display: 'flex', gap: 5, marginTop: 8 }}>
                        {VUL_KLEUREN.map(c => (
                          <button key={c} type="button" aria-label={`Kleur ${c}`} onClick={() => setVulKleur(c)} style={{
                            width: 20, height: 20, borderRadius: '50%', cursor: 'pointer', background: GOOGLE_KLEUREN[c], padding: 0,
                            border: vulKleur === c ? '2px solid #fff' : '2px solid transparent',
                          }} />
                        ))}
                      </div>
                    )}
                    <button type="button" disabled={!vulTitel.trim() || vulBezig} onClick={bewaarVul} style={{
                      marginTop: 10, width: '100%', height: 34, borderRadius: 8, border: 'none', background: '#fff', color: '#000', cursor: 'pointer',
                      fontFamily: 'inherit', fontSize: 13, fontWeight: 900, opacity: !vulTitel.trim() || vulBezig ? 0.5 : 1,
                    }}>{vulBezig ? 'Bezig…' : vul.voorbij ? 'Opslaan' : 'Inplannen'}</button>
                  </div>
                )}
                {/* Herinneringen: dunne lijn op het moment, belletje + korte tekst; dekt niets af en vangt geen klik */}
                {momenten.map(m => (
                  <div key={m.id} aria-label={`Herinnering ${uur(m.startMin)} ${m.titel}`} style={{
                    position: 'absolute', left: 0, right: 0, top: y(Math.max(van, m.startMin)), height: 0, zIndex: 3, pointerEvents: 'none',
                    opacity: isVandaag && m.startMin <= nuMin ? 0.45 : verleden ? 0.6 : 1,
                  }}>
                    <div style={{ height: 1, background: 'rgba(255,255,255,0.6)' }} />
                    <div style={{ position: 'absolute', left: 2, right: 2, bottom: 1, display: 'flex', alignItems: 'center', gap: 3, minWidth: 0 }}>
                      <Bell size={9} strokeWidth={2.6} color="#fff" style={{ flexShrink: 0 }} />
                      <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', lineHeight: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, textShadow: '0 0 3px #000, 0 0 3px #000' }}>{m.titel}</span>
                    </div>
                  </div>
                ))}
                {/* Lens: de afspraak waar je muis op staat, groot en volledig */}
                {getimed.filter(b => b.id === lens).map(b => {
                  const rand = di === 0 ? { left: 0 } : di === dagen.length - 1 ? { right: 0 } : { left: '50%', transform: 'translateX(-50%)' }
                  return (
                    <div key={`lens-${b.id}`} style={{
                      position: 'absolute', top: Math.max(0, y(Math.max(van, b.startMin)) - 6), zIndex: 12, pointerEvents: 'none',
                      width: 'max-content', minWidth: '100%', maxWidth: 260, ...rand,
                      padding: '8px 11px', borderRadius: 10, background: '#0a0a0a',
                      border: 'none', borderLeft: `4px solid ${b.soort === 'gemeten' ? TIJD_KLEUR[b.hoofd] : b.kleur || '#fff'}`,
                      boxShadow: '0 10px 30px rgba(0,0,0,0.7)',
                      animation: 'gw-lens .16s ease-out both',
                    }}>
                      <div style={{ fontSize: 11, fontWeight: 800, color: '#fff', opacity: 0.8, fontVariantNumeric: 'tabular-nums' }}>
                        {uur(Math.round(b.startMin))}{b.echtEind > b.startMin + 15 ? ` – ${uur(Math.round(Math.min(b.echtEind, 24 * 60 - 1)))}` : ''}
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 900, color: '#fff', lineHeight: 1.3, marginTop: 2, whiteSpace: 'normal' }}>{blokNaam(b)}</div>
                      {b.rand?.length > 0 && (
                        <div style={{ fontSize: 11, fontWeight: 800, color: 'rgba(255,255,255,0.7)', marginTop: 4 }}>
                          Gemeten: {[...new Set(b.rand.map(r => TIJD_LABEL[r.hoofd]))].join(', ')}
                        </div>
                      )}
                    </div>
                  )
                })}
                {/* nu-lijn */}
                {isVandaag && nuMin >= van && nuMin <= tot && (
                  <div style={{ position: 'absolute', left: -3, right: -3, top: y(nuMin), height: 0, zIndex: 4, pointerEvents: 'none', animation: 'gw-nu 2s ease-in-out infinite' }}>
                    <div style={{ height: 1.5, background: G, boxShadow: `0 0 8px ${G}, 0 0 16px ${G}` }} />
                    <div style={{ position: 'absolute', left: -3, top: -4, width: 8, height: 8, borderRadius: '50%', background: G, animation: 'gw-stip 1.6s ease-in-out infinite' }} />
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
    </div>
  )
}

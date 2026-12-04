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
// (tijdData.js). Per dag links de afspraken in de Google-kleuren (gepland), rechts
// een strook met wat er echt gebeurde: gemeten tijd per uur, timersessies (wit
// omlijnd) en de lopende timer (groen omlijnd).

import { useEffect, useMemo, useRef, useState } from 'react'
import { Bell, ChevronDown } from 'lucide-react'
import { NIET_GEPOST, NIET_GEPOST_LABEL, NIET_GEPOST_KLEUR, openItem } from './contentStatusData'
// Met extensie: ginoTimer.js en GinoTimer.jsx botsen anders op macOS.
import { useLopendeTimer } from './ginoTimer.js'
import { KLEUR as TIJD_KLEUR, INKT as TIJD_INKT, LABEL as TIJD_LABEL, duurKort, nlMiddernacht, volgendeDag, nlTijd } from './tijdData'
// Dik wit, geen groen als accent (10 nov 2026); kleur zit alleen nog in de blokken (Google-tinten).
const G = '#ffffff'
const DAGLETTER = ['ZO', 'MA', 'DI', 'WO', 'DO', 'VR', 'ZA']
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const uur = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const PLAN = 68 // % van de kolom voor de afspraken; de rest is de gedaan-strook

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

function Wijzer({ deel, dag, nr, vandaag, vertraging }) {
  const r = 17, omtrek = 2 * Math.PI * r
  const vol = Math.min(1, deel)
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" style={{ display: 'block', overflow: 'visible' }}>
      {/* streepjes rond, zoals de bol */}
      {Array.from({ length: 24 }, (_, i) => {
        const h = (i / 24) * Math.PI * 2
        const lang = i % 6 === 0
        return (
          <line key={i} x1={23 + Math.sin(h) * 21} y1={23 - Math.cos(h) * 21} x2={23 + Math.sin(h) * (lang ? 18.5 : 19.5)} y2={23 - Math.cos(h) * (lang ? 18.5 : 19.5)}
            stroke={vandaag ? G : 'rgba(255,255,255,0.25)'} strokeWidth={lang ? 1.4 : 0.8} opacity={vandaag ? 0.8 : 1} />
        )
      })}
      <circle cx="23" cy="23" r={r} fill={vandaag ? `${G}26` : 'rgba(255,255,255,0.02)'} stroke="rgba(255,255,255,0.08)" strokeWidth="2" />
      {vol > 0 && (
        <circle cx="23" cy="23" r={r} fill="none" stroke={G} strokeWidth="2" strokeLinecap="round" transform="rotate(-90 23 23)"
          strokeDasharray={omtrek} style={{ '--gw-tot': omtrek * (1 - vol), strokeDashoffset: omtrek * (1 - vol), animation: `gw-ring 1s ease-out ${vertraging}ms both`, filter: `drop-shadow(0 0 3px ${G})` }} />
      )}
      {vandaag && <circle cx="23" cy="23" r="22.5" fill="none" stroke={`${G}77`} strokeWidth="1" strokeDasharray="2 4" style={{ transformOrigin: '23px 23px', animation: 'gw-draai 8s linear infinite' }} />}
      <text x="23" y="20" textAnchor="middle" fill={vandaag ? G : 'rgba(255,255,255,0.7)'} fontSize="7.5" fontWeight="900" letterSpacing="1">{dag}</text>
      <text x="23" y="31.5" textAnchor="middle" fill="#fff" fontSize="12.5" fontWeight="900" style={vandaag ? { filter: `drop-shadow(0 0 4px ${G})` } : null}>{nr}</text>
    </svg>
  )
}

// uitlicht: 'YYYY-MM-DD' die Gino aanwijst; die kolom gloeit, de rest dimt.
export default function GinoWeek({ dagen, items, tijd = null, onKies, hoogte = 380, nu: nuProp = null, uitlicht = null, isMobile = false }) {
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
    // Gedaan: gemeten blokken, timersessies en de lopende timer van deze dag.
    const gemeten = (tijd?.perDag?.[k]?.blokken || []).map(bl => ({ ...bl, a: bl.van * 60, b: bl.tot * 60 }))
    const timers = (tijd?.sessies || []).map(ts => {
      const m = binnenDag(k, new Date(ts.start_at).getTime(), new Date(ts.eind_at).getTime())
      return m && { ts, ...m }
    }).filter(Boolean)
    const live = lopend ? binnenDag(k, lopend.start, lopend.nu) : null
    return [k, { getimed, momenten, los, totaal: lijst.length, gemeten, timers, live }]
  })), [dagen, items, tijd, lopend])

  // Venster: van het eerste tot het laatste blok van de week, minstens 08–21.
  const { van, tot } = useMemo(() => {
    const alle = Object.values(perDag).flatMap(d => [...d.getimed, ...d.momenten])
    const gedaan = Object.values(perDag).flatMap(d => [...d.gemeten, ...d.timers, ...(d.live ? [d.live] : [])])
    const a = Math.min(8 * 60, ...alle.map(b => b.startMin), ...gedaan.map(g => g.a))
    const b = Math.max(21 * 60, ...alle.map(b => b.eindMin), ...gedaan.map(g => g.b))
    return { van: Math.floor(a / 60) * 60, tot: Math.min(24 * 60, Math.ceil(b / 60) * 60) }
  }, [perDag])
  const maxDag = Math.max(4, ...Object.values(perDag).map(d => d.totaal))

  const KOP = 68 // wijzer + dropdown met wat er gepland staat
  const ruimteH = Math.max(160, hoogte - KOP)
  // Lens: uren met korte afspraken (calls, losse blokken) krijgen de ruimte,
  // lege uren en lange blokken (een hele dag Paviljoen) worden smal.
  const schaal = useMemo(() => {
    const kort = Object.values(perDag).flatMap(d => d.getimed).filter(b => b.eindMin - b.startMin <= 180)
    const raakt = (b, h) => b.startMin < h + 60 && Math.max(b.eindMin, b.startMin + 30) > h
    // Uren waarin iets gemeten of getimed is, krijgen ook ruimte.
    const gedaan = Object.values(perDag).flatMap(d => [...d.gemeten, ...d.timers, ...(d.live ? [d.live] : [])])
    const gewicht = []
    for (let h = van; h < tot; h += 60) {
      const w = kort.some(b => b.soort === 'call' && raakt(b, h)) ? 1 : kort.some(b => raakt(b, h)) ? 0.6 : 0.3
      gewicht.push(gedaan.some(g => g.a < h + 60 && g.b > h) ? Math.max(w, 0.6) : w)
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
          const { los, momenten, totaal } = perDag[k]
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
              position: 'relative', cursor: 'pointer', padding: '0 3px', borderRadius: 12, transition: 'opacity .4s',
              // Open: boven de andere kolommen en niet gedimd, anders valt de lijst eronder.
              opacity: open || felLabel ? 1 : uitlicht ? (k === uitlicht ? 1 : 0.28) : verleden ? 0.5 : 1,
              ...(open ? { zIndex: 30 } : {}),
              ...(k === uitlicht ? { boxShadow: `0 0 0 1.5px ${G}, 0 0 28px ${G}55`, background: `${G}10`, animation: 'gw-aanwijs 1.6s ease-in-out 3' } : {}),
            }}>
              {/* kop: wijzer + losse dingen van die dag (content, taken) */}
              <div style={{ height: KOP, position: 'sticky', top: 0, zIndex: 5, background: '#000', margin: '0 -4px', padding: '0 4px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, animation: `gw-in .4s ease-out ${di * 60}ms both` }}>
                <div style={rest || undefined}>
                  <Wijzer deel={totaal / maxDag} dag={DAGLETTER[d.getDay()]} nr={d.getDate()} vandaag={isVandaag} vertraging={200 + di * 80} />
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
                <div className="gw-kolomlijn" style={{
                  position: 'absolute', left: '50%', top: 0, width: 1, height: '100%', opacity: isVandaag ? 1 : 0.5,
                  background: isVandaag ? `linear-gradient(to bottom, ${G}00, ${G}55 15%, ${G}55 85%, ${G}00)` : 'rgba(255,255,255,0.06)',
                  transformOrigin: 'top', animation: `gw-liniaal .7s ease-out ${di * 60}ms both`, transition: 'opacity .2s',
                }} />
                {isVandaag && (
                  <div aria-hidden style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', borderRadius: 10 }}>
                    <div style={{ height: '30%', background: `linear-gradient(to bottom, ${G}00, ${G}14, ${G}00)`, animation: 'gw-scan 4s ease-in-out infinite' }} />
                  </div>
                )}
                {/* Gepland: afspraken links; met een gedaan-strook ernaast smaller */}
                {(() => {
                  const strook = (tijd || perDag[k].live) && (k <= vandaag || perDag[k].timers.length > 0)
                  return (
                <div style={{ position: 'absolute', top: 0, left: 0, height: '100%', width: strook ? `${PLAN}%` : '100%' }}>
                {getimed.map((b, bi) => {
                  // Effen blok in de Google-kleur (afspraak, call of Gino-taak); taak zonder kleur = zacht wit.
                  const kleur = b.kleur || 'rgba(255,255,255,0.14)'
                  const top = y(Math.max(van, b.startMin))
                  const h = Math.max(18, y(Math.min(tot, b.eindMin)) - top - 2)
                  const breed = 100 / b.banen
                  const voorbij = isVandaag && b.echtEind <= nuMin
                  const hoog = h > 34
                  return (
                    <div key={b.id} className="gw-cap"
                      onMouseEnter={() => setLens(b.id)} onMouseLeave={() => setLens(l => (l === b.id ? null : l))}
                      style={{
                        position: 'absolute', top, height: h, left: `calc(${b.baan * breed}% + 1px)`, width: `calc(${breed}% - 2px)`,
                        borderRadius: 6, overflow: 'hidden', padding: hoog ? '4px 7px' : '0 7px', display: 'flex', flexDirection: 'column',
                        justifyContent: hoog ? 'flex-start' : 'center', gap: 1, background: kleur, border: 'none',
                        opacity: voorbij ? 0.45 : 1,
                        transformOrigin: 'top', animation: `gw-capsule .45s cubic-bezier(.2,.8,.2,1) ${300 + di * 60 + bi * 50}ms both`,
                      }}>
                      <span style={{ fontSize: 11, fontWeight: 800, color: '#fff', lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{b.titel}</span>
                      {hoog && <span style={{ fontSize: 9.5, fontWeight: 700, color: '#fff', opacity: 0.85, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>{uur(b.startMin)}</span>}
                    </div>
                  )
                })}
                </div>
                  )
                })()}
                {/* Gedaan: gemeten tijd, timersessies en lopende timer in de strook rechts */}
                {(tijd || perDag[k].live) && (k <= vandaag || perDag[k].timers.length > 0) && (
                  <div aria-label="Gedaan" style={{ position: 'absolute', top: 0, right: 0, height: '100%', width: `calc(${100 - PLAN}% - 3px)`, pointerEvents: 'none' }}>
                    {perDag[k].gemeten.map(bl => {
                      const top = y(Math.max(van, bl.a)) + 1
                      const h = Math.max(4, y(Math.min(tot, bl.b)) - top - 1)
                      return (
                        <div key={`g${bl.van}`} title={`${TIJD_LABEL[bl.soort]} ${duurKort(bl.minuten)}`} style={{
                          position: 'absolute', top, height: h, left: 0, right: 0, borderRadius: 5, overflow: 'hidden', display: 'flex', flexDirection: 'column', pointerEvents: 'auto',
                        }}>
                          {bl.rijen.map(r => (
                            <div key={r.u} style={{ flex: 1, display: 'flex', minHeight: 0 }}>
                              {r.stukken.map(([c, m]) => <span key={c} style={{ width: `${(m / r.tot) * 100}%`, background: TIJD_KLEUR[c] }} />)}
                            </div>
                          ))}
                          {h >= 16 && (
                            <span style={{ position: 'absolute', left: 4, right: 3, top: 2, fontSize: 9.5, fontWeight: 900, lineHeight: 1.2, color: TIJD_INKT[bl.soort] || '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {TIJD_LABEL[bl.soort]} {duurKort(bl.minuten)}
                            </span>
                          )}
                        </div>
                      )
                    })}
                    {perDag[k].timers.map(({ ts, a, b }) => {
                      const top = y(Math.max(van, a)), h = Math.max(8, y(Math.min(tot, b)) - top)
                      return (
                        <div key={ts.id} title={`${ts.afgevinkt ? '✓ ' : ''}${ts.taak_titel} · ${duurKort(ts.gewerkt_min || 0)}`} style={{
                          position: 'absolute', top, height: h, left: 0, right: 0, zIndex: 2, boxSizing: 'border-box', pointerEvents: 'auto',
                          border: '1.5px solid #fff', borderRadius: 5, background: 'rgba(0,0,0,0.6)', overflow: 'hidden',
                        }}>
                          {h >= 14 && (
                            <span style={{ display: 'block', padding: '1px 4px', fontSize: 9.5, fontWeight: 900, lineHeight: 1.2, color: '#fff', whiteSpace: h >= 28 ? 'normal' : 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {ts.afgevinkt ? '✓ ' : ''}{ts.taak_titel}
                            </span>
                          )}
                        </div>
                      )
                    })}
                    {perDag[k].live && (() => {
                      const { a, b } = perDag[k].live
                      const top = y(Math.max(van, a)), h = Math.max(14, y(Math.min(tot, b)) - top)
                      return (
                        <div title={`Nu bezig: ${lopend.titel} (sinds ${nlTijd(lopend.start)})`} style={{
                          position: 'absolute', top, height: h, left: 0, right: 0, zIndex: 3, boxSizing: 'border-box', pointerEvents: 'auto',
                          border: '1.5px solid #10b981', borderRadius: 5, background: 'rgba(16,185,129,0.22)', overflow: 'hidden',
                        }}>
                          <span style={{ display: 'block', padding: '1px 4px', fontSize: 9.5, fontWeight: 900, lineHeight: 1.2, color: '#fff', whiteSpace: h >= 28 ? 'normal' : 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {lopend.gepauzeerd ? '⏸ ' : '● '}{lopend.titel}
                          </span>
                        </div>
                      )
                    })()}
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
                      border: 'none', borderLeft: `4px solid ${b.kleur || '#fff'}`,
                      boxShadow: '0 10px 30px rgba(0,0,0,0.7)',
                      animation: 'gw-lens .16s ease-out both',
                    }}>
                      <div style={{ fontSize: 11, fontWeight: 800, color: '#fff', opacity: 0.8, fontVariantNumeric: 'tabular-nums' }}>
                        {uur(b.startMin)}{b.echtEind > b.startMin + 15 ? ` – ${uur(Math.min(b.echtEind, 24 * 60 - 1))}` : ''}
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 900, color: '#fff', lineHeight: 1.3, marginTop: 2, whiteSpace: 'normal' }}>{b.titel}</div>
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

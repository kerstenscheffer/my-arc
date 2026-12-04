// src/modules/business-os/TimerOverlay.jsx
//
// De grote taaktimer (4 dec 2026, Kersten): een vierkant vak met grote vette
// witte cijfers die aftellen en daaronder de taak. Staat boven alles, op elke
// pagina, in coach- én klantmodus (gemonteerd in App.jsx via TimerPoort).
// Versleepbaar; dubbelklik = terug naar de standaardplek rechtsboven.
// Ook de kiezer zit hier: het puntjesmenu van Gino roept openTimerKiezer() aan,
// zodat je vanaf elke pagina een timer start.
// Stand en logica: ginoTimer.js. Afvinken en tijdlog: timerActies.js.

import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Pause, Play, Square, X, Check } from 'lucide-react'
import { colors } from '../../ui/tokens'
// Met extensie: ginoTimer.js en GinoTimer.jsx botsen anders op macOS (hoofdletterongevoelig).
import { useGinoTimer, speelGeluid, klok, KIES_EVENT, openTimerKiezer } from './ginoTimer.js'
import { TimerKiezer } from './GinoTimer.jsx'
import { rondAf, vinkTaakAf, laadTakenVandaag } from './timerActies'

const WIT = colors.textPrimary
const ZACHT = colors.textSecondary
const GROEN = colors.success
const BOVENAAN = 2147483000
const PLEK_SLEUTEL = 'gino_timer_vak_plek'
// Breedte (rechterrand slepen, 4 dec 2026): vanaf BREED staat alles naast elkaar.
const BREEDTE_SLEUTEL = 'gino_timer_vak_breedte'
const BREED = 340
const TAAK_MIN = 110
// Grootte (hoek linksonder slepen, 4 dec 2026): alles schaalt mee in dezelfde verhouding.
const GROOT_SLEUTEL = 'gino_timer_vak_groot'
const GROOT_MIN = 0.6, GROOT_MAX = 2.5
const leesGroot = () => { try { const g = Number(localStorage.getItem(GROOT_SLEUTEL)); return g >= GROOT_MIN && g <= GROOT_MAX ? g : 1 } catch { return 1 } }
const leesBreedte = () => { try { const b = Number(localStorage.getItem(BREEDTE_SLEUTEL)); return b > 0 ? b : null } catch { return null } }
const RAND = 8
const TIK = { minWidth: 44, minHeight: 44, border: 'none', background: 'transparent', color: WIT, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, fontFamily: 'inherit', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent', flexShrink: 0 }

const leesPlek = () => {
  try {
    const p = JSON.parse(localStorage.getItem(PLEK_SLEUTEL) || 'null')
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null
  } catch { return null }
}
const binnenScherm = (p, maat) => ({
  x: Math.max(RAND, Math.min(p.x, window.innerWidth - maat.w - RAND)),
  y: Math.max(RAND, Math.min(p.y, window.innerHeight - maat.h - RAND)),
})

function TimerVak({ timer }) {
  const { stand, rest, af, gepauzeerd } = timer
  const klein = typeof window !== 'undefined' && window.innerWidth <= 768
  const maat = klein ? 168 : 208
  const [plek, setPlek] = useState(leesPlek)
  const [eigenBreedte, setEigenBreedte] = useState(leesBreedte)
  const [groot, setGroot] = useState(leesGroot)
  const [bezig, setBezig] = useState(false)
  const [mislukt, setMislukt] = useState(false)
  const [bevestig, setBevestig] = useState(false)
  const [, herteken] = useState(0)
  const vakRef = useRef(null)
  const rijRef = useRef(null)
  const maatRef = useRef({ w: maat, h: maat })

  // Alles moet altijd zichtbaar blijven (4 dec 2026, Kersten): past de inhoud
  // niet, dan krimpt alles naar verhouding (zoom) in plaats van weg te vallen.
  // Eerst op ware grootte meten, dan schalen. Imperatief, zodat React het niet
  // elke seconde terugzet.
  useLayoutEffect(() => {
    const rij = rijRef.current
    const vak = vakRef.current
    if (rij && vak) {
      rij.style.zoom = '1'
      rij.style.width = ''
      const cs = getComputedStyle(vak)
      const ruimte = vak.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      const kids = [...rij.children]
      let nodig
      if (breed) {
        // Naast elkaar: vaste onderdelen op ware breedte + de taak op zijn minimum.
        const gat = parseFloat(getComputedStyle(rij).columnGap) || 0
        nodig = kids.reduce((som, k) => som + (k.dataset.taak ? TAAK_MIN : k.scrollWidth), 0) + gat * Math.max(0, kids.length - 1)
      } else {
        nodig = Math.max(0, ...kids.map(k => (k.dataset.taak ? 0 : k.scrollWidth)))
      }
      // groot = gekozen grootte; past het dan niet, dan krimpt het verder.
      const schaal = nodig * groot > ruimte + 1 ? Math.max(0.3, ruimte / nodig) : groot
      if (schaal !== 1) {
        // px in plaats van %: px schaalt in elke browser netjes mee met zoom.
        rij.style.zoom = String(schaal)
        rij.style.width = `${ruimte / schaal}px`
      }
    }
    const el = vakRef.current
    if (el) maatRef.current = { w: el.offsetWidth, h: el.offsetHeight }
  })
  useEffect(() => {
    const opnieuw = () => herteken(n => n + 1)
    window.addEventListener('resize', opnieuw)
    window.addEventListener('orientationchange', opnieuw)
    return () => {
      window.removeEventListener('resize', opnieuw)
      window.removeEventListener('orientationchange', opnieuw)
    }
  }, [])

  const startSleep = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.target.closest('button')) return
    const el = vakRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const sx = e.clientX, sy = e.clientY
    let sleept = false, laatste = null
    const beweeg = (ev) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy
      if (!sleept && Math.hypot(dx, dy) < 5) return
      sleept = true
      ev.preventDefault()
      laatste = binnenScherm({ x: r.left + dx, y: r.top + dy }, { w: r.width, h: r.height })
      setPlek(laatste)
    }
    const klaar = () => {
      window.removeEventListener('pointermove', beweeg)
      window.removeEventListener('pointerup', klaar)
      window.removeEventListener('pointercancel', klaar)
      if (sleept && laatste) {
        try { localStorage.setItem(PLEK_SLEUTEL, JSON.stringify(laatste)) } catch { /* privémodus */ }
      }
    }
    window.addEventListener('pointermove', beweeg, { passive: false })
    window.addEventListener('pointerup', klaar)
    window.addEventListener('pointercancel', klaar)
  }
  // Rechterrand slepen: breder of smaller. Linkerkant blijft staan (vak wordt
  // eerst op zijn huidige plek vastgezet als hij nog rechts verankerd stond).
  const startRek = (e) => {
    e.stopPropagation()
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const el = vakRef.current
    if (!el) return
    e.preventDefault()
    const r = el.getBoundingClientRect()
    const vastePlek = { x: r.left, y: r.top }
    setPlek(vastePlek)
    try { localStorage.setItem(PLEK_SLEUTEL, JSON.stringify(vastePlek)) } catch { /* privémodus */ }
    const sx = e.clientX
    let laatste = null
    const beweeg = (ev) => {
      ev.preventDefault()
      laatste = Math.round(Math.max(maat * groot, Math.min(r.width + ev.clientX - sx, window.innerWidth - r.left - RAND)) / groot)
      setEigenBreedte(laatste)
    }
    const klaar = () => {
      window.removeEventListener('pointermove', beweeg)
      window.removeEventListener('pointerup', klaar)
      window.removeEventListener('pointercancel', klaar)
      if (laatste) { try { localStorage.setItem(BREEDTE_SLEUTEL, String(laatste)) } catch { /* privémodus */ } }
    }
    window.addEventListener('pointermove', beweeg, { passive: false })
    window.addEventListener('pointerup', klaar)
    window.addEventListener('pointercancel', klaar)
  }
  // Hoek linksonder slepen: groter (naar links/omlaag) of kleiner, beide
  // richtingen tegelijk. De rechterbovenhoek blijft staan.
  const startGroot = (e) => {
    e.stopPropagation()
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const el = vakRef.current
    if (!el) return
    e.preventDefault()
    const r = el.getBoundingClientRect()
    const g0 = groot
    const sx = e.clientX, sy = e.clientY
    let laatste = null
    const beweeg = (ev) => {
      ev.preventDefault()
      const d = ((sx - ev.clientX) + (ev.clientY - sy)) / 2
      let g = g0 * (r.width + d) / r.width
      g = Math.max(GROOT_MIN, Math.min(GROOT_MAX, g))
      // Niet breder dan er links van de rechterkant ruimte is.
      g = Math.min(g, g0 * (r.right - RAND) / r.width)
      laatste = Math.round(g * 100) / 100
      const nieuwePlek = { x: r.right - r.width * (laatste / g0), y: r.top }
      setGroot(laatste)
      setPlek(nieuwePlek)
    }
    const klaar = () => {
      window.removeEventListener('pointermove', beweeg)
      window.removeEventListener('pointerup', klaar)
      window.removeEventListener('pointercancel', klaar)
      if (laatste) {
        try { localStorage.setItem(GROOT_SLEUTEL, String(laatste)) } catch { /* privémodus */ }
        const el2 = vakRef.current
        if (el2) {
          const r2 = el2.getBoundingClientRect()
          try { localStorage.setItem(PLEK_SLEUTEL, JSON.stringify({ x: r2.left, y: r2.top })) } catch { /* privémodus */ }
        }
      }
    }
    window.addEventListener('pointermove', beweeg, { passive: false })
    window.addEventListener('pointerup', klaar)
    window.addEventListener('pointercancel', klaar)
  }
  // Dubbelklik: terug naar standaardplek en -maat.
  const terug = (e) => {
    if (e.target.closest('button')) return
    setPlek(null)
    setEigenBreedte(null)
    setGroot(1)
    try { localStorage.removeItem(PLEK_SLEUTEL); localStorage.removeItem(BREEDTE_SLEUTEL); localStorage.removeItem(GROOT_SLEUTEL) } catch { /* privémodus */ }
  }

  const stop = () => { const s = timer.stand; timer.sluit(); rondAf(s) }
  const sluit = () => { const s = timer.stand; timer.sluit(); rondAf(s) }
  const afvinken = async () => {
    const s = timer.stand
    if (!s) return
    setBezig(true); setMislukt(false)
    const ok = await vinkTaakAf(s.taak).then(r => r, () => false)
    setBezig(false)
    if (!ok) { setMislukt(true); return }
    timer.sluit()
    rondAf(s, true)
    // Klaar: meteen de kiezer voor de volgende taak (4 dec 2026, Kersten).
    openTimerKiezer()
  }

  const pct = stand.totaal ? Math.max(0, Math.min(1, rest / stand.totaal)) : 0
  const vast = plek ? binnenScherm(plek, maatRef.current) : null
  const tijd = klok(rest)
  const basis = Math.max(maat, eigenBreedte || maat)
  const breedte = Math.min(basis * groot, window.innerWidth - 2 * RAND)
  const breed = basis >= BREED
  const cijfer = klein
    ? (tijd.length > 5 ? '2rem' : '2.9rem')
    : (tijd.length > 5 ? '2.5rem' : '3.6rem')

  return (
    <div ref={vakRef} role="timer" aria-label={`${stand.taak.titel}, nog ${tijd}`}
      onPointerDown={startSleep} onDoubleClick={terug}
      style={{
        position: 'fixed', zIndex: BOVENAAN,
        ...(vast ? { left: vast.x, top: vast.y } : { right: 16, top: 'calc(env(safe-area-inset-top, 0px) + 84px)' }),
        width: breedte, boxSizing: 'border-box',
        padding: (breed ? [8, 18, 8, 20] : [12, 12, 6, 12]).map(p => `${Math.round(p * groot)}px`).join(' '),
        background: 'rgba(8,8,8,0.96)', border: `1.5px solid ${af ? GROEN : 'rgba(255,255,255,0.16)'}`, borderRadius: Math.round(22 * groot),
        boxShadow: '0 18px 48px rgba(0,0,0,0.7)', color: WIT, overflow: 'hidden',
        cursor: 'grab', userSelect: 'none', WebkitUserSelect: 'none', touchAction: 'none', fontFamily: 'inherit',
      }}>
      <div ref={rijRef} style={{
        display: 'flex', alignItems: 'center', minWidth: 0, boxSizing: 'border-box',
        ...(breed ? { flexDirection: 'row', gap: 14 } : { flexDirection: 'column', justifyContent: 'flex-start', gap: 2 }),
      }}>
      {af ? (
        <>
          <div style={{ flexShrink: 0, whiteSpace: 'nowrap', fontSize: klein ? '1.7rem' : '2rem', fontWeight: 900, letterSpacing: '-0.02em', lineHeight: 1, color: mislukt ? colors.danger : WIT }}>
            {mislukt ? 'MISLUKT' : 'KLAAR?'}
          </div>
          <Titel tekst={stand.taak.titel} breed={breed} />
          <button type="button" disabled={bezig} onClick={afvinken} style={{
            ...TIK, ...(breed ? { padding: '0 20px' } : { width: '100%' }), minHeight: 40, borderRadius: 999, background: GROEN, color: '#000',
            fontSize: '0.9rem', fontWeight: 900, opacity: bezig ? 0.5 : 1,
          }}><span style={{ whiteSpace: 'nowrap' }}>Afvinken → volgende</span></button>
          <div style={{ display: 'flex', flexShrink: 0, ...(breed ? {} : { width: '100%', justifyContent: 'space-between' }) }}>
            <button type="button" onClick={() => timer.verleng(10)} style={{ ...TIK, minHeight: 36, padding: '0 8px', fontSize: '0.85rem', fontWeight: 900 }}><span style={{ whiteSpace: 'nowrap' }}>+10 MIN</span></button>
            <button type="button" onClick={sluit} aria-label="Sluiten" title="Sluiten" style={{ ...TIK, minHeight: 36 }}><X size={20} strokeWidth={2.8} /></button>
          </div>
        </>
      ) : (
        <>
          <div style={{
            flexShrink: 0, whiteSpace: 'nowrap', fontSize: cijfer, fontWeight: 900, letterSpacing: '-0.04em', lineHeight: 1,
            fontVariantNumeric: 'tabular-nums', color: gepauzeerd ? ZACHT : WIT,
          }}>{tijd}</div>
          <Titel tekst={stand.taak.titel} breed={breed} />
          {bevestig ? (
            <div style={{ display: 'flex', flexShrink: 0, alignItems: 'center', gap: 6, marginTop: breed ? 0 : 2 }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 900, whiteSpace: 'nowrap' }}>STOPPEN?</span>
              <button type="button" onClick={() => { setBevestig(false); stop() }} style={{ ...TIK, minHeight: 34, padding: '0 14px', borderRadius: 999, background: WIT, color: '#000', fontSize: '0.85rem', fontWeight: 900 }}>JA</button>
              <button type="button" onClick={() => setBevestig(false)} style={{ ...TIK, minHeight: 34, padding: '0 10px', fontSize: '0.85rem', fontWeight: 900 }}>NEE</button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexShrink: 0, alignItems: 'center', gap: 0, marginTop: breed ? 0 : 2 }}>
              <button type="button" onClick={() => timer.verleng(-10)} aria-label="10 minuten eraf" title="10 minuten eraf" style={{ ...TIK, minHeight: 36, minWidth: 40, fontSize: '0.85rem', fontWeight: 900 }}>−10</button>
              <button type="button" onClick={gepauzeerd ? timer.hervat : timer.pauze} aria-label={gepauzeerd ? 'Hervatten' : 'Pauzeren'} title={gepauzeerd ? 'Hervatten' : 'Pauzeren'} style={{ ...TIK, minHeight: 36, minWidth: 40 }}>
                {gepauzeerd ? <Play size={22} strokeWidth={2.8} /> : <Pause size={22} strokeWidth={2.8} />}
              </button>
              <button type="button" onClick={() => timer.verleng(10)} aria-label="10 minuten erbij" title="10 minuten erbij" style={{ ...TIK, minHeight: 36, minWidth: 40, fontSize: '0.85rem', fontWeight: 900 }}>+10</button>
              {/* Klaar vóór de tijd op is: afvinken en meteen de volgende kiezen (4 dec 2026) */}
              <button type="button" disabled={bezig} onClick={afvinken} aria-label="Afvinken en volgende taak" title={mislukt ? 'Afvinken mislukt, probeer opnieuw' : 'Afvinken → volgende'} style={{ ...TIK, minHeight: 36, minWidth: 40, color: mislukt ? colors.danger : GROEN, opacity: bezig ? 0.5 : 1 }}><Check size={22} strokeWidth={3.2} /></button>
              <button type="button" onClick={() => setBevestig(true)} aria-label="Stoppen" title="Stoppen" style={{ ...TIK, minHeight: 36, minWidth: 40 }}><Square size={19} strokeWidth={3} /></button>
            </div>
          )}
        </>
      )}
      </div>
      {!af && (
        <>
          <span aria-hidden style={{ position: 'absolute', left: 0, bottom: 0, height: 4, width: `${pct * 100}%`, background: WIT, opacity: gepauzeerd ? 0.4 : 1, transition: 'width 1s linear' }} />
        </>
      )}
      {/* Greep hoek linksonder: groter of kleiner in dezelfde verhouding */}
      <span aria-hidden onPointerDown={startGroot} onDoubleClick={e => e.stopPropagation()} title="Slepen: groter of kleiner" style={{
        position: 'absolute', left: 0, bottom: 0, width: 22, height: 22, cursor: 'nesw-resize', touchAction: 'none', zIndex: 2,
      }}>
        <span style={{ position: 'absolute', left: 5, bottom: 5, width: 9, height: 9, borderLeft: '2.5px solid rgba(255,255,255,0.35)', borderBottom: '2.5px solid rgba(255,255,255,0.35)', borderBottomLeftRadius: 3 }} />
      </span>
      {/* Greep rechterrand: horizontaal uitrekken */}
      <span aria-hidden onPointerDown={startRek} onDoubleClick={e => e.stopPropagation()} style={{
        position: 'absolute', top: 0, right: 0, bottom: 0, width: 14, cursor: 'ew-resize', touchAction: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ width: 3, height: 26, borderRadius: 2, background: 'rgba(255,255,255,0.22)' }} />
      </span>
    </div>
  )
}

function Titel({ tekst, breed = false }) {
  return (
    <div data-taak="1" style={{
      ...(breed ? { flex: 1, minWidth: TAAK_MIN, textAlign: 'left' } : { width: '100%', textAlign: 'center' }), fontSize: breed ? '1rem' : '0.92rem', fontWeight: 800, lineHeight: 1.25, color: WIT,
      display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-word',
    }}>{tekst}</div>
  )
}

function KiezerVenster({ timer, onSluit }) {
  const [taken, setTaken] = useState([])
  useEffect(() => {
    let weg = false
    laadTakenVandaag().then(t => { if (!weg) setTaken(t) }, () => {})
    const esc = (e) => { if (e.key === 'Escape') onSluit() }
    window.addEventListener('keydown', esc)
    return () => { weg = true; window.removeEventListener('keydown', esc) }
  }, [onSluit])

  const start = (taak, minuten) => {
    if (timer.stand) rondAf(timer.stand)
    timer.start(taak, minuten)
    onSluit()
  }

  return (
    <div onClick={onSluit} style={{
      position: 'fixed', inset: 0, zIndex: BOVENAAN + 1, background: 'rgba(0,0,0,0.6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, boxSizing: 'border-box',
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        width: '100%', maxWidth: 460, maxHeight: 'calc(100vh - 48px)', overflowY: 'auto', boxSizing: 'border-box',
        background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 20, padding: '8px 20px 20px',
        boxShadow: '0 24px 60px rgba(0,0,0,0.7)', color: WIT,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <div style={{ fontSize: '1.15rem', fontWeight: 900 }}>TIMER</div>
          <button type="button" onClick={onSluit} aria-label="Sluiten" style={{ ...TIK, marginRight: -12 }}><X size={22} strokeWidth={2.6} /></button>
        </div>
        <TimerKiezer taken={taken} lopend={timer.stand?.taak?.titel || null} onStart={start} />
      </div>
    </div>
  )
}

export default function TimerOverlay({ openBijStart = false }) {
  const timer = useGinoTimer()
  const [kiezer, setKiezer] = useState(openBijStart)

  useEffect(() => {
    const open = () => setKiezer(true)
    window.addEventListener(KIES_EVENT, open)
    return () => window.removeEventListener(KIES_EVENT, open)
  }, [])

  // Tijd op: één keer het signaal (de bol in Business OS licht zelf op).
  useEffect(() => { if (timer.af) speelGeluid() }, [timer.af])

  const sluitKiezer = useRef(() => setKiezer(false)).current
  if (typeof document === 'undefined') return null
  return createPortal(
    <>
      {timer.stand && <TimerVak key={timer.stand.taak?.titel || ''} timer={timer} />}
      {kiezer && <KiezerVenster timer={timer} onSluit={sluitKiezer} />}
    </>,
    document.body,
  )
}

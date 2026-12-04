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
import { Pause, Play, Square, X } from 'lucide-react'
import { colors } from '../../ui/tokens'
// Met extensie: ginoTimer.js en GinoTimer.jsx botsen anders op macOS (hoofdletterongevoelig).
import { useGinoTimer, speelGeluid, klok, KIES_EVENT } from './ginoTimer.js'
import { TimerKiezer } from './GinoTimer.jsx'
import { logTimerTijd, vinkTaakAf, laadTakenVandaag } from './timerActies'

const WIT = colors.textPrimary
const ZACHT = colors.textSecondary
const GROEN = colors.success
const BOVENAAN = 2147483000
const PLEK_SLEUTEL = 'gino_timer_vak_plek'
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
  const [bezig, setBezig] = useState(false)
  const [mislukt, setMislukt] = useState(false)
  const [, herteken] = useState(0)
  const vakRef = useRef(null)
  const maatRef = useRef({ w: maat, h: maat })

  useLayoutEffect(() => {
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
  const terug = (e) => {
    if (e.target.closest('button')) return
    setPlek(null)
    try { localStorage.removeItem(PLEK_SLEUTEL) } catch { /* privémodus */ }
  }

  const stop = () => { const s = timer.stand; timer.sluit(); logTimerTijd(s) }
  const afvinken = async () => {
    const s = timer.stand
    if (!s) return
    setBezig(true); setMislukt(false)
    const ok = await vinkTaakAf(s.taak).then(r => r, () => false)
    setBezig(false)
    if (!ok) { setMislukt(true); return }
    timer.sluit()
    logTimerTijd(s)
  }

  const pct = stand.totaal ? Math.max(0, Math.min(1, rest / stand.totaal)) : 0
  const vast = plek ? binnenScherm(plek, maatRef.current) : null
  const tijd = klok(rest)
  const cijfer = klein
    ? (tijd.length > 5 ? '2rem' : '2.9rem')
    : (tijd.length > 5 ? '2.5rem' : '3.6rem')

  return (
    <div ref={vakRef} role="timer" aria-label={`${stand.taak.titel}, nog ${tijd}`}
      onPointerDown={startSleep} onDoubleClick={terug}
      style={{
        position: 'fixed', zIndex: BOVENAAN,
        ...(vast ? { left: vast.x, top: vast.y } : { right: 16, top: 'calc(env(safe-area-inset-top, 0px) + 84px)' }),
        width: maat, boxSizing: 'border-box', padding: '12px 12px 6px',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', gap: 2,
        background: 'rgba(8,8,8,0.96)', border: `1.5px solid ${af ? GROEN : 'rgba(255,255,255,0.16)'}`, borderRadius: 22,
        boxShadow: '0 18px 48px rgba(0,0,0,0.7)', color: WIT, overflow: 'hidden',
        cursor: 'grab', userSelect: 'none', WebkitUserSelect: 'none', touchAction: 'none', fontFamily: 'inherit',
      }}>
      {af ? (
        <>
          <div style={{ fontSize: klein ? '1.7rem' : '2rem', fontWeight: 900, letterSpacing: '-0.02em', lineHeight: 1, color: mislukt ? colors.danger : WIT }}>
            {mislukt ? 'MISLUKT' : 'KLAAR?'}
          </div>
          <Titel tekst={stand.taak.titel} />
          <button type="button" disabled={bezig} onClick={afvinken} style={{
            ...TIK, width: '100%', minHeight: 40, borderRadius: 999, background: GROEN, color: '#000',
            fontSize: '0.9rem', fontWeight: 900, opacity: bezig ? 0.5 : 1,
          }}>Afvinken</button>
          <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between' }}>
            <button type="button" onClick={() => timer.verleng(10)} style={{ ...TIK, minHeight: 36, padding: '0 8px', fontSize: '0.85rem', fontWeight: 900 }}>+10 MIN</button>
            <button type="button" onClick={timer.sluit} aria-label="Sluiten" title="Sluiten" style={{ ...TIK, minHeight: 36 }}><X size={20} strokeWidth={2.8} /></button>
          </div>
        </>
      ) : (
        <>
          <div style={{
            fontSize: cijfer, fontWeight: 900, letterSpacing: '-0.04em', lineHeight: 1,
            fontVariantNumeric: 'tabular-nums', color: gepauzeerd ? ZACHT : WIT,
          }}>{tijd}</div>
          <Titel tekst={stand.taak.titel} />
          <div style={{ display: 'flex', gap: 0, marginTop: 2 }}>
            <button type="button" onClick={gepauzeerd ? timer.hervat : timer.pauze} aria-label={gepauzeerd ? 'Hervatten' : 'Pauzeren'} title={gepauzeerd ? 'Hervatten' : 'Pauzeren'} style={{ ...TIK, minHeight: 36 }}>
              {gepauzeerd ? <Play size={22} strokeWidth={2.8} /> : <Pause size={22} strokeWidth={2.8} />}
            </button>
            <button type="button" onClick={stop} aria-label="Stoppen" title="Stoppen" style={{ ...TIK, minHeight: 36 }}><Square size={19} strokeWidth={3} /></button>
          </div>
          <span aria-hidden style={{ position: 'absolute', left: 0, bottom: 0, height: 4, width: `${pct * 100}%`, background: GROEN, opacity: gepauzeerd ? 0.4 : 1, transition: 'width 1s linear' }} />
        </>
      )}
    </div>
  )
}

function Titel({ tekst }) {
  return (
    <div style={{
      width: '100%', textAlign: 'center', fontSize: '0.92rem', fontWeight: 800, lineHeight: 1.25, color: WIT,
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
    if (timer.stand) logTimerTijd(timer.stand)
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

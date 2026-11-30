// src/modules/workout/components/CardioLogBlad.jsx
//
// Geplande cardio loggen als een setje, midden in het scherm, één vraag per
// stap: hoe lang, hoe zwaar, klopt dit. Intensiteit bepaalt de kcal
// (MET × factor × 3,5 × kg / 200 per minuut); zei je horloge iets anders,
// dan wint het horloge en bewaren we dat als bron.

import { Component, useEffect, useRef, useState } from 'react'
import { metVan, INTENSITEIT } from '../cardioKcal'
import { createPortal } from '../../../client/paginaPortal'
import { X, Check, ChevronLeft, Watch } from 'lucide-react'
import { meldFout, foutContext } from '../../../ui/PaginaVangnet'
import TypGetal from './TypGetal'

// Toetsenbord dicht en de pagina terug waar hij stond. iOS schuift de pagina
// op als je in het horloge-veld tikt; verdwijnt dat veld (volgende stap,
// sluiten) terwijl het toetsenbord open is, dan bleef de pagina verschoven en
// stond het blad buiten beeld: alleen de zwarte achtergrond bleef over
// (Martijn van Doesburg, crossfit, nov 2026).
const toetsenbordDicht = (scrollY) => {
  try {
    const el = document.activeElement
    if (el && typeof el.blur === 'function' && el !== document.body) el.blur()
    if (Number.isFinite(scrollY)) requestAnimationFrame(() => window.scrollTo(0, scrollY))
  } catch { /* geen document */ }
}

// Vangnet om het blad: een fout tijdens het tekenen gaat naar app_fouten en
// sluit het blad, in plaats van een zwart vlak over de hele app te laten.
class BladVangnet extends Component {
  constructor(props) { super(props); this.state = { fout: null } }
  static getDerivedStateFromError(fout) { return { fout } }
  componentDidCatch(fout, info) {
    meldFout(fout, info, 'workout:cardio-log', foutContext.clientId)
    toetsenbordDicht(this.props.scrollRef?.current)
    try { this.props.onClose?.() } catch { /* sluiten mag nooit zelf crashen */ }
  }
  render() { return this.state.fout ? null : this.props.children }
}

const METAFSTAND = /wandel|hardl|fiets|roei|zwem|run|cycl|walk/i
// 'Hoe lang heb je …?' — per sport de juiste vorm, anders neutraal.
const VERVOEGING = [['wandel','gewandeld'],['hardl','hardgelopen'],['run','hardgelopen'],['fiets','gefietst'],['cycl','gefietst'],['zwem','gezwommen'],['roei','geroeid'],['padel','gepadeld'],['stap','gelopen']]
const werkwoord = (soort) => { const n = String(soort || '').toLowerCase(); const t = VERVOEGING.find(([k]) => n.includes(k)); return t ? t[1] : 'getraind' }
const nl = (n) => new Intl.NumberFormat('nl-NL').format(Math.round(n || 0))

export default function CardioLogBlad(props) {
  const scrollBijOpen = useRef(null)
  useEffect(() => {
    if (!props.open) return
    scrollBijOpen.current = window.scrollY
    // Dicht (gelogd, kruisje, buiten tikken): toetsenbord weg, pagina terug.
    return () => toetsenbordDicht(scrollBijOpen.current)
  }, [props.open])
  if (!props.open) return null
  return (
    <BladVangnet onClose={props.onClose} scrollRef={scrollBijOpen}>
      <CardioLogBladInhoud {...props} naarStap={() => toetsenbordDicht(scrollBijOpen.current)} />
    </BladVangnet>
  )
}

function CardioLogBladInhoud({ open, soort, minutenGepland, afstandGepland = null, gewicht = 80, onLog, onClose, isMobile, naarStap }) {
  const [stap, setStapRuw] = useState(1)
  // Elke stapwissel eerst het toetsenbord dicht, anders verdwijnt het
  // horloge-veld met open toetsenbord en blijft de pagina verschoven.
  const setStap = (s) => { naarStap(); setStapRuw(s) }
  const [minuten, setMinuten] = useState(30)
  const [intensiteit, setIntensiteit] = useState('gemiddeld')
  const [km, setKm] = useState(0) // 0 = niet opgegeven
  const [horloge, setHorloge] = useState('')
  const [bezig, setBezig] = useState(false)
  useEffect(() => {
    if (!open) return
    setStapRuw(1); setMinuten(Number(minutenGepland) || 30); setIntensiteit('gemiddeld'); setKm(Number(afstandGepland) > 0 ? Number(afstandGepland) : 0); setHorloge(''); setBezig(false)
  }, [open, minutenGepland, afstandGepland, soort])
  if (!open) return null

  const f = INTENSITEIT.find(i => i.id === intensiteit) || INTENSITEIT[1]
  const schatting = Math.round(metVan(soort) * f.factor * 3.5 * gewicht / 200 * minuten)
  const horlogeKcal = parseInt(String(horloge).replace(/\D/g, ''), 10)
  const kcal = Number.isFinite(horlogeKcal) && horlogeKcal > 0 ? horlogeKcal : schatting
  const bron = Number.isFinite(horlogeKcal) && horlogeKcal > 0 ? 'horloge' : 'schatting'

  // Tempo per km uit duur en afstand: "6:00" (zelfde som als bij inplannen).
  const tempo = km > 0 ? (() => { const sec = Math.round((minuten * 60) / km); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` })() : null
  const metAfstand = METAFSTAND.test(soort || '')
  const groot = { fontSize: isMobile ? '2.6rem' : '3rem', fontWeight: 900, color: '#fff', lineHeight: 1, letterSpacing: '-0.04em', fontVariantNumeric: 'tabular-nums' }
  const knop = {
    width: 56, height: 56, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff',
    fontFamily: 'inherit', fontSize: '1.5rem', fontWeight: 900, lineHeight: 1, cursor: 'pointer',
    touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
  }
  const primair = {
    width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
    background: '#fff', border: '1px solid #fff', borderRadius: 14, color: '#0a0a0a',
    fontSize: '0.95rem', fontWeight: 900, letterSpacing: '-0.01em', fontFamily: 'inherit', cursor: 'pointer',
    touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
  }
  const veld = {
    width: '100%', boxSizing: 'border-box', minHeight: 48, padding: '0 0.9rem', borderRadius: 12,
    background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff',
    fontSize: '1rem', fontWeight: 800, fontFamily: 'inherit', outline: 'none',
  }

  const loggen = async () => {
    if (bezig) return
    setBezig(true)
    try {
      await onLog({
        cardio_type: soort, duration_minutes: minuten,
        distance_km: km > 0 ? km : null,
        intensity: intensiteit, calories: kcal, calories_source: bron,
      })
    } catch (err) {
      meldFout(err, null, 'workout:cardio-log', foutContext.clientId)
    } finally { setBezig(false) }
  }

  return createPortal(
    // Scrollbaar met margin: auto op het blad: past het niet (toetsenbord,
    // klein scherm), dan kun je erheen scrollen in plaats van dat het buiten
    // beeld valt.
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 2147483600, background: 'rgba(0,0,0,0.92)', display: 'flex', padding: '1rem', overflowY: 'auto', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}>
      <div onClick={e => e.stopPropagation()} style={{ margin: 'auto', width: '100%', maxWidth: 420,background: '#0a0a0a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 20, padding: isMobile ? '1.1rem 1rem 1.2rem' : '1.3rem 1.3rem 1.4rem', boxShadow: '0 24px 64px rgba(0,0,0,0.7)' }}>
        {/* Kop: stap terug, sport, sluiten */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          {stap > 1 ? (
            <button onClick={() => setStap(s => s - 1)} aria-label="Vorige stap" style={{ ...knop, width: 40, height: 40, borderRadius: 12, fontSize: '1rem' }}><ChevronLeft size={18} strokeWidth={2.8} /></button>
          ) : <div style={{ width: 40 }} />}
          <div style={{ flex: 1, textAlign: 'center' }}>
            <div style={{ fontSize: '0.62rem', fontWeight: 900, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Cardio loggen · stap {stap} van 3</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em' }}>{soort}</div>
          </div>
          <button onClick={onClose} aria-label="Sluit" style={{ ...knop, width: 40, height: 40, borderRadius: 12, fontSize: '1rem' }}><X size={18} strokeWidth={2.6} /></button>
        </div>

        {stap === 1 && (
          <>
            <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#fff', textAlign: 'center', marginBottom: 14 }}>{metAfstand ? `Hoe lang en hoe ver heb je ${werkwoord(soort)}?` : `Hoe lang heb je ${werkwoord(soort)}?`}</div>
            {metAfstand ? (() => {
              // Zelfde vorm als run inplannen (TrainingToevoegen): minuten, km en
              // tempo naast elkaar, getallen aantikken om te typen (30 nov 2026).
              const kaal = { width: 34, height: 44, padding: 0, background: 'transparent', border: 'none', color: '#fff', fontFamily: 'inherit', fontSize: '1.5rem', fontWeight: 900, lineHeight: 1, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }
              const getal = { fontSize: '1.9rem', fontWeight: 900, color: '#fff', lineHeight: 1, letterSpacing: '-0.04em', fontVariantNumeric: 'tabular-nums', minWidth: 44, textAlign: 'center' }
              const onder = { fontSize: '0.62rem', fontWeight: 900, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.08em', textAlign: 'center', marginTop: 2 }
              const kol = { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }
              return (
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 4, marginBottom: 18 }}>
                  <div style={kol}>
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                      <button onClick={() => setMinuten(m => Math.max(5, m - 5))} aria-label="5 minuten minder" style={kaal}>−</button>
                      <TypGetal waarde={minuten} onZet={n => setMinuten(Math.max(1, Math.min(600, Math.round(n))))} stijl={getal} label="Minuten" />
                      <button onClick={() => setMinuten(m => m + 5)} aria-label="5 minuten meer" style={kaal}>+</button>
                    </div>
                    <div style={onder}>minuten</div>
                  </div>
                  <div style={kol}>
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                      <button onClick={() => setKm(k => Math.max(0, Math.round((k - 0.5) * 2) / 2))} aria-label="Halve kilometer minder" style={kaal}>−</button>
                      <TypGetal waarde={km} onZet={n => setKm(Math.max(0, Math.min(300, Math.round(n * 100) / 100)))} decimaal leeg="–" stijl={{ ...getal, color: km > 0 ? '#fff' : 'rgba(255,255,255,0.35)' }} label="Kilometers" />
                      <button onClick={() => setKm(k => Math.round((k + 0.5) * 2) / 2)} aria-label="Halve kilometer meer" style={kaal}>+</button>
                    </div>
                    <div style={onder}>km</div>
                  </div>
                  <div style={kol}>
                    <span style={{ ...getal, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', color: tempo ? '#fff' : 'rgba(255,255,255,0.35)' }}>{tempo || '–'}</span>
                    <div style={onder}>tempo /km</div>
                  </div>
                </div>
              )
            })() : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18, marginBottom: 18 }}>
                <button onClick={() => setMinuten(m => Math.max(5, m - 5))} aria-label="5 minuten minder" style={knop}>−</button>
                <div style={{ textAlign: 'center', minWidth: 110 }}>
                  <div style={groot}>{minuten}</div>
                  <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.45)', marginTop: 4 }}>minuten{minutenGepland ? ` · gepland ${minutenGepland}` : ''}</div>
                </div>
                <button onClick={() => setMinuten(m => m + 5)} aria-label="5 minuten meer" style={knop}>+</button>
              </div>
            )}
            <button onClick={() => setStap(2)} style={primair}>Volgende</button>
          </>
        )}

        {stap === 2 && (
          <>
            <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#fff', textAlign: 'center', marginBottom: 12 }}>Hoe zwaar was het?</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
              {INTENSITEIT.map(i => {
                const aan = i.id === intensiteit
                return (
                  <button key={i.id} onClick={() => { setIntensiteit(i.id); if (navigator.vibrate) navigator.vibrate(10) }} style={{
                    minHeight: 56, padding: '0 0.8rem', borderRadius: 12, textAlign: 'left',
                    background: aan ? '#fff' : 'rgba(255,255,255,0.04)', border: `1px solid ${aan ? '#fff' : 'rgba(255,255,255,0.12)'}`,
                    color: aan ? '#0a0a0a' : '#fff', fontFamily: 'inherit', cursor: 'pointer',
                    touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                  }}>
                    <div style={{ fontSize: '0.88rem', fontWeight: 900, letterSpacing: '-0.015em' }}>{i.label}</div>
                    <div style={{ fontSize: '0.64rem', fontWeight: 700, opacity: 0.6 }}>{i.uitleg}</div>
                  </button>
                )
              })}
            </div>
            <div style={{ textAlign: 'center', marginBottom: 14 }}>
              <div style={{ fontSize: '0.66rem', fontWeight: 800, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Schatting</div>
              <div style={{ ...groot, fontSize: isMobile ? '2rem' : '2.3rem' }}>{nl(schatting)}<span style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.45)', letterSpacing: 0 }}> kcal</span></div>
              <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'rgba(255,255,255,0.4)', marginTop: 4 }}>{minuten} min · {f.label.toLowerCase()} · bij {Math.round(gewicht)} kg</div>
            </div>
            <div style={{ position: 'relative', marginBottom: 16 }}>
              <Watch size={16} color="rgba(255,255,255,0.45)" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
              <input inputMode="numeric" value={horloge} onChange={e => setHorloge(e.target.value)} placeholder="Kcal volgens je horloge (mag leeg)" enterKeyHint="done"
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} style={{ ...veld, paddingLeft: 38 }} />
            </div>
            <button onClick={() => setStap(3)} style={primair}>Volgende</button>
          </>
        )}

        {stap === 3 && (
          <>
            <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#fff', textAlign: 'center', marginBottom: 14 }}>Klopt dit?</div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              {[
                { label: 'minuten', waarde: minuten },
                { label: f.label.toLowerCase(), waarde: `×${f.factor}` },
                { label: bron === 'horloge' ? 'kcal · horloge' : 'kcal · schatting', waarde: nl(kcal) },
              ].map(x => (
                <div key={x.label} style={{ flex: 1, minWidth: 0, textAlign: 'center', padding: '0.6rem 0.25rem', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12 }}>
                  <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#fff', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{x.waarde}</div>
                  <div style={{ fontSize: '0.58rem', fontWeight: 800, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.label}</div>
                </div>
              ))}
            </div>
            {km > 0 && <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'rgba(255,255,255,0.5)', textAlign: 'center', marginBottom: 10 }}>{String(km).replace('.', ',')} km{tempo ? ` · ${tempo} /km` : ''}</div>}
            <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'rgba(255,255,255,0.4)', textAlign: 'center', marginBottom: 16, lineHeight: 1.4 }}>
              {bron === 'horloge' ? 'Het getal van je horloge wordt bewaard; de schatting was ' + nl(schatting) + '.' : 'Een schatting op basis van sport, zwaarte en gewicht. Heb je een horloge, vul die kcal in bij de vorige stap.'}
            </div>
            <button onClick={loggen} disabled={bezig} style={primair}><Check size={16} strokeWidth={3} /> {bezig ? 'Bezig…' : 'Loggen'}</button>
          </>
        )}
      </div>
    </div>,
    document.body
  )
}

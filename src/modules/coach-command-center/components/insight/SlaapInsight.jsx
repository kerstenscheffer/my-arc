// src/modules/coach-command-center/components/insight/SlaapInsight.jsx
//
// Hoe slaapt deze klant? In de gewicht-kolom, want die twee horen bij elkaar:
// een week slecht slapen laat de weegschaal stijgen zonder dat er iets aan het
// eten veranderd is, en dan zoek je in de verkeerde hoek.
//
// Wat hier staat: de laatste veertien nachten als staafjes (hoogte = uren,
// kleur = hoe het voelde), het gemiddelde ernaast, en wat de klant zelf over
// die nachten schreef. Dat laatste is meestal het nuttigste — "kind wakker" of
// "te laat doorgewerkt" vertelt je waar het gesprek over moet gaan.
//
// log_date is de ochtend waarop de klant wakker werd; de nacht ervoor hoort
// erbij. Daarom staat elke nacht als "zo 18 → ma 19 okt". Tik een staafje
// voor die nacht; de lijst eronder toont alle gelogde nachten met bedtijd.
//
// Horloge (10 nov 2026): heeft de klant een Garmin, Apple Watch e.d. die naar
// Apple Health / Health Connect schrijft, dan vult de app de uren zelf
// (sleep_logs.bron 'telefoon') en staan slaapfases, rusthartslag en HRV in
// client_gezondheid_dagen. Die tonen we erbij.

import { useCallback, useEffect, useState } from 'react'
import { Moon, ChevronDown, Lightbulb } from 'lucide-react'
import { slaapAdvies } from './slaapAdvies.js'

const NACHTEN = 14

// paars: de slaapkleur van de trainingsweek (het slaapvenster). Goed = vol paars,
// matig = gedimd paars; alleen een slechte nacht blijft rood.
const kleurVoorCijfer = (q, paars = false) => {
  if (q == null) return 'rgba(255,255,255,0.35)'
  if (q >= 7) return paars ? '#a855f7' : '#10b981'
  if (q >= 5) return paars ? 'rgba(168,85,247,0.55)' : '#f59e0b'
  return '#ef4444'
}

const dagLetter = (iso) => {
  try {
    return new Date(`${iso}T00:00:00`).toLocaleDateString('nl-NL', { weekday: 'short' }).slice(0, 1).toUpperCase()
  } catch { return '' }
}

// Lokale datum, niet toISOString (dat is UTC en schuift na middernacht een dag).
const lokaalIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const dagKort = (iso) => {
  try { return new Date(`${iso}T00:00:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric' }) } catch { return iso }
}
const maandKort = (iso) => {
  try { return new Date(`${iso}T00:00:00`).toLocaleDateString('nl-NL', { month: 'short' }) } catch { return '' }
}
// "zo 18 → ma 19 okt": de avond ervoor tot de ochtend van log_date.
const nachtLabel = (iso) => {
  const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() - 1)
  return `${dagKort(lokaalIso(d))} → ${dagKort(iso)} ${maandKort(iso)}`
}
const hhmm = (t) => (t ? String(t).slice(0, 5) : null)
// Gemiddelde klokijd; bedtijden na middernacht tellen als laat, niet als vroeg.
const gemTijd = (tijden, naMiddernachtIsLaat) => {
  const min = tijden.filter(Boolean).map(t => {
    const [h, m] = String(t).split(':').map(Number)
    let v = h * 60 + m
    if (naMiddernachtIsLaat && v < 12 * 60) v += 24 * 60
    return v
  })
  if (!min.length) return null
  const g = Math.round(min.reduce((a, b) => a + b, 0) / min.length) % (24 * 60)
  return `${String(Math.floor(g / 60)).padStart(2, '0')}:${String(g % 60).padStart(2, '0')}`
}
const uurTekst = (u) => `${String(u).replace('.', ',')} uur`

// startNacht: de nacht die meteen gekozen is (iso van de ochtend); lijstOpenStart: de lijst met
// alle nachten en wat de klant erbij schreef staat al open (het slaapvenster in Training).
export default function SlaapInsight({ db, client, isMobile, startNacht = null, lijstOpenStart = false, paars = false }) {
  const [nachten, setNachten] = useState([])
  const [laden, setLaden] = useState(true)
  const [gekozen, setGekozen] = useState(startNacht) // iso van de aangetikte nacht
  const [lijstOpen, setLijstOpen] = useState(lijstOpenStart)

  const laad = useCallback(async () => {
    if (!client?.id || !db?.supabase) { setLaden(false); return }
    const vanaf = new Date()
    vanaf.setDate(vanaf.getDate() - (NACHTEN - 1))
    const vanafIso = lokaalIso(vanaf)
    const [{ data, error }, { data: horloge }] = await Promise.all([
      db.supabase
        .from('sleep_logs')
        .select('log_date, hours_slept, quality, struggles, notes, bedtime, wake_time, bron')
        .eq('client_id', client.id)
        .gte('log_date', vanafIso)
        .order('log_date', { ascending: true }),
      db.supabase
        .from('client_gezondheid_dagen')
        .select('datum, slaap_diep, slaap_rem, rust_hartslag, hrv')
        .eq('client_id', client.id)
        .gte('datum', vanafIso)
        .then(r => r, () => ({ data: [] })),
    ])
    const horlogePerDag = new Map((horloge || []).map(r => [String(r.datum).slice(0, 10), r]))
    if (error) { console.error('Slaap laden mislukt:', error); setLaden(false); return }

    // Elke dag een plek, ook de nachten zonder log — een gat is hier
    // informatie: niet loggen is meestal ook niet goed slapen.
    const perDag = new Map((data || []).map(r => [String(r.log_date).slice(0, 10), r]))
    const lijst = []
    for (let i = NACHTEN - 1; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const iso = lokaalIso(d)
      const rij = perDag.get(iso)
      const h = horlogePerDag.get(iso)
      lijst.push({
        horloge: rij?.bron === 'telefoon',
        diep: h?.slaap_diep || null,
        rem: h?.slaap_rem || null,
        rust: h?.rust_hartslag != null ? Number(h.rust_hartslag) : null,
        hrv: h?.hrv != null ? Number(h.hrv) : null,
        iso,
        uren: rij?.hours_slept != null ? Number(rij.hours_slept) : null,
        cijfer: rij?.quality != null ? Number(rij.quality) : null,
        tekst: [rij?.struggles, rij?.notes].filter(Boolean).join(' · ') || null,
        bed: hhmm(rij?.bedtime),
        op: hhmm(rij?.wake_time),
      })
    }
    setNachten(lijst)
    setLaden(false)
  }, [db, client?.id])

  useEffect(() => { laad() }, [laad])

  if (laden) return null

  const gelogd = nachten.filter(n => n.uren != null)
  // In het slaapvenster (lijstOpenStart) zeggen we het als er niets is; in een kolom blijft het blok weg.
  if (gelogd.length === 0) return lijstOpenStart ? <div style={{ padding: '1.5rem 1rem', fontSize: '0.8rem', fontWeight: 700, color: 'rgba(255,255,255,0.5)' }}>Geen slaap gelogd in de laatste {NACHTEN} nachten.</div> : null

  const gemUren = Math.round((gelogd.reduce((s, n) => s + n.uren, 0) / gelogd.length) * 10) / 10
  const metCijfer = gelogd.filter(n => n.cijfer != null)
  const gemCijfer = metCijfer.length
    ? Math.round((metCijfer.reduce((s, n) => s + n.cijfer, 0) / metCijfer.length) * 10) / 10
    : null
  const maxUren = Math.max(9, ...gelogd.map(n => n.uren))
  const gemBed = gemTijd(gelogd.map(n => n.bed), true)
  const gemOp = gemTijd(gelogd.map(n => n.op), false)
  const kortste = gelogd.reduce((a, n) => (n.uren < a.uren ? n : a), gelogd[0])
  const onder7 = gelogd.filter(n => n.uren < 7).length
  // Standaard de laatst gelogde nacht in beeld.
  const actief = nachten.find(n => n.iso === gekozen) || [...gelogd].pop()
  const gem = (lijst) => (lijst.length ? Math.round(lijst.reduce((a, b) => a + b, 0) / lijst.length) : null)
  const gemRust = gem(nachten.map(n => n.rust).filter(v => v != null))
  const gemHrv = gem(nachten.map(n => n.hrv).filter(v => v != null))
  const viaHorloge = gelogd.filter(n => n.horloge).length
  const zwak = 'rgba(255,255,255,0.4)'
  const advies = slaapAdvies(nachten, { gemRust, gemHrv })

  return (
    <div style={{
      padding: isMobile ? '0.5rem 0.75rem' : '0.6rem 1rem',
      borderBottom: '1px solid rgba(255,255,255,0.04)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
        <Moon size={13} color={paars ? '#a855f7' : 'rgba(255,255,255,0.5)'} strokeWidth={2.6} style={{ flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'rgba(255,255,255,0.55)' }}>
            Slaap · laatste {NACHTEN} nachten ({nachtLabel(nachten[0].iso).split(' → ')[0]} t/m {dagKort(nachten[nachten.length - 1].iso)} {maandKort(nachten[nachten.length - 1].iso)})
          </div>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#fff', marginTop: 1 }}>
            Gemiddeld {gemUren} uur
            <span style={{ color: 'rgba(255,255,255,0.35)', fontWeight: 600 }}>
              {gemCijfer != null ? ` · cijfer ${gemCijfer}` : ''}
              {' · '}{gelogd.length} van {NACHTEN} gelogd
            </span>
          </div>
          <div style={{ fontSize: '0.64rem', fontWeight: 700, color: zwak, marginTop: 1 }}>
            {gemBed ? `Naar bed ±${gemBed}` : ''}{gemBed && gemOp ? ' · ' : ''}{gemOp ? `op ±${gemOp}` : ''}
            {(gemBed || gemOp) ? ' · ' : ''}{onder7} {onder7 === 1 ? 'nacht' : 'nachten'} onder 7 uur
            {kortste ? ` · kortst ${uurTekst(kortste.uren)} (${nachtLabel(kortste.iso)})` : ''}
          </div>
          {(viaHorloge > 0 || gemRust != null || gemHrv != null) && (
            <div style={{ fontSize: '0.64rem', fontWeight: 700, color: zwak, marginTop: 1 }}>
              Horloge{viaHorloge > 0 ? `: ${viaHorloge} ${viaHorloge === 1 ? 'nacht' : 'nachten'} automatisch` : ''}
              {gemRust != null ? ` · rusthartslag ±${gemRust}` : ''}
              {gemHrv != null ? ` · HRV ±${gemHrv} ms` : ''}
            </div>
          )}
          {/* De norm, zodat de kleuren in de nachten iets zeggen. */}
          {nachten.some(n => n.diep || n.rem || n.rust != null || n.hrv != null) && (
            <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'rgba(255,255,255,0.6)', marginTop: 4, lineHeight: 1.45 }}>
              <b style={{ color: '#fff', fontWeight: 900 }}>Goed:</b> diep {NORM.diep[0]}–{NORM.diep[1]}% van de nacht · REM {NORM.rem[0]}–{NORM.rem[1]}%
              {gemRust != null ? ` · rust-HR rond of onder ${gemRust}` : ''}
              {gemHrv != null ? ` · HRV rond of boven ${gemHrv} ms` : ''}
              <span style={{ color: 'rgba(255,255,255,0.4)' }}>{(gemRust != null || gemHrv != null) ? ' (eigen gemiddelde; rust-HR 5+ hoger of HRV 15%+ lager = minder hersteld)' : ''}</span>
            </div>
          )}
        </div>
      </div>

      {/* Wat ik zou doen: vaste regels op deze 14 nachten (slaapAdvies.js). */}
      {advies.length > 0 && (
        <div style={{ marginTop: '0.6rem', padding: '0.6rem 0.75rem', borderRadius: 10, background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.25)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', fontWeight: 900, color: '#fff' }}>
            <Lightbulb size={15} color="#10b981" strokeWidth={2.6} /> Wat ik zou doen
          </div>
          {advies.map((a, i) => (
            <div key={i} style={{ marginTop: 6 }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 900, color: '#fff', lineHeight: 1.35 }}>
                <span style={{ color: '#10b981' }}>{i + 1}.</span> {a.wat}
              </div>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'rgba(255,255,255,0.6)', lineHeight: 1.4, marginTop: 1 }}>{a.waarom}</div>
            </div>
          ))}
        </div>
      )}

      {/* Hoogte is hoeveel uur, kleur is hoe het voelde. Acht uur slecht slapen
          is een hoge rode balk — precies wat je wilt zien. */}
      <div style={{ display: 'flex', gap: 3, marginTop: '0.5rem', alignItems: 'flex-end' }}>
        {nachten.map((n, i) => {
          const pct = n.uren != null ? Math.min(100, (n.uren / maxUren) * 100) : 0
          return (
            <div key={n.iso} style={{ flex: 1, textAlign: 'center', cursor: n.uren != null ? 'pointer' : 'default' }}
              onClick={() => n.uren != null && setGekozen(n.iso)}>
              <div
                title={n.uren != null
                  ? `${nachtLabel(n.iso)}: ${n.uren} uur${n.cijfer != null ? ` · ${n.cijfer}/10` : ''}${n.tekst ? ` — ${n.tekst}` : ''}`
                  : `${nachtLabel(n.iso)}: niets gelogd`}
                style={{
                  height: 30, borderRadius: 4, overflow: 'hidden',
                  background: 'rgba(255,255,255,0.05)',
                  outline: actief?.iso === n.iso ? '1.5px solid #fff' : 'none', outlineOffset: 1,
                  display: 'flex', alignItems: 'flex-end',
                }}
              >
                <div style={{
                  width: '100%', height: `${pct}%`,
                  background: kleurVoorCijfer(n.cijfer, paars),
                  opacity: n.cijfer == null ? 0.5 : 1,
                }} />
              </div>
              <div style={{
                marginTop: 2, fontSize: '0.5rem', fontWeight: 800,
                color: actief?.iso === n.iso ? '#fff' : i === nachten.length - 1 ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.25)',
              }}>
                {dagLetter(n.iso)}
              </div>
            </div>
          )
        })}
      </div>

      <div style={{ fontSize: '0.5rem', fontWeight: 700, color: 'rgba(255,255,255,0.25)', marginTop: 2 }}>
        Letter = ochtend van wakker worden · tik een staafje
      </div>

      {/* De aangetikte nacht, voluit. */}
      {actief && <NachtRegel n={actief} vet paars={paars} gemRust={gemRust} gemHrv={gemHrv} />}

      {/* Alle gelogde nachten, nieuwste boven. Wat de klant schreef staat
          erbij: vaak de enige regel die zegt waar het gesprek over moet gaan. */}
      {gelogd.length > 1 && (
        <button onClick={() => setLijstOpen(o => !o)} style={{
          display: 'flex', alignItems: 'center', gap: 4, marginTop: 6, padding: 0, background: 'none', border: 'none',
          color: 'rgba(255,255,255,0.55)', fontSize: '0.66rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit',
        }}>
          <ChevronDown size={12} strokeWidth={3} style={{ transform: lijstOpen ? 'none' : 'rotate(-90deg)', transition: 'transform 0.2s' }} />
          Alle {gelogd.length} nachten
        </button>
      )}
      {lijstOpen && [...gelogd].reverse().map(n => <NachtRegel key={n.iso} n={n} paars={paars} gemRust={gemRust} gemHrv={gemHrv} />)}
    </div>
  )
}

// Wat "goed" is (30 nov 2026, Kersten): diep en REM als deel van de nacht
// (gangbare normen volwassenen: diep 13-23%, REM 20-25%). Rusthartslag en HRV
// verschillen sterk per persoon, dus die meten we aan het eigen gemiddelde:
// rust-HR 5+ slagen boven je gemiddelde of HRV 15%+ eronder = minder hersteld.
const GROEN = '#10b981', ORANJE = '#f59e0b', ROOD = '#ef4444'
const NORM = { diep: [13, 23], rem: [20, 25] }
const kleurFase = (pct, [laag]) => (pct >= laag ? GROEN : pct >= laag - 4 ? ORANJE : ROOD)
const kleurRust = (v, gem) => (gem == null ? '#fff' : v >= gem + 8 ? ROOD : v >= gem + 5 ? ORANJE : v <= gem - 2 ? GROEN : '#fff')
const kleurHrv = (v, gem) => (gem == null ? '#fff' : v <= gem * 0.75 ? ROOD : v <= gem * 0.85 ? ORANJE : v >= gem * 1.05 ? GROEN : '#fff')

// Eén nacht: "zo 18 → ma 19 okt  23:30 → 06:45  7,3 uur  6/10" + notitie.
function NachtRegel({ n, vet = false, paars = false, gemRust = null, gemHrv = null }) {
  const pct = (min) => (n.uren ? Math.round((min / 60 / n.uren) * 100) : null)
  const waarde = (tekst, kleur) => <span style={{ color: kleur, fontWeight: 900 }}>{tekst}</span>
  const delen = [
    n.horloge ? 'horloge' : null,
    n.diep ? <>diep {waarde(`${uurTekst(Math.round((n.diep / 60) * 10) / 10)}${pct(n.diep) != null ? ` (${pct(n.diep)}%)` : ''}`, pct(n.diep) != null ? kleurFase(pct(n.diep), NORM.diep) : '#fff')}</> : null,
    n.rem ? <>REM {waarde(`${uurTekst(Math.round((n.rem / 60) * 10) / 10)}${pct(n.rem) != null ? ` (${pct(n.rem)}%)` : ''}`, pct(n.rem) != null ? kleurFase(pct(n.rem), NORM.rem) : '#fff')}</> : null,
    n.rust != null ? <>rust-HR {waarde(Math.round(n.rust), kleurRust(n.rust, gemRust))}</> : null,
    n.hrv != null ? <>HRV {waarde(`${Math.round(n.hrv)} ms`, kleurHrv(n.hrv, gemHrv))}</> : null,
  ].filter(Boolean)
  return (
    <div style={{ marginTop: vet ? 6 : 3, padding: vet ? '6px 8px' : '3px 0', borderRadius: 6, background: vet ? 'rgba(255,255,255,0.05)' : 'none' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0 8px', fontSize: vet ? '0.72rem' : '0.66rem', fontWeight: 800 }}>
        <span style={{ color: '#fff' }}>{nachtLabel(n.iso)}</span>
        {(n.bed || n.op) && <span style={{ color: 'rgba(255,255,255,0.55)' }}>{n.bed || '?'} → {n.op || '?'}</span>}
        <span style={{ color: '#fff' }}>{uurTekst(n.uren)}</span>
        {n.cijfer != null && <span style={{ color: kleurVoorCijfer(n.cijfer, paars) }}>{n.cijfer}/10</span>}
      </div>
      {(n.diep || n.rem || n.rust != null || n.hrv != null || n.horloge) && (
        <div style={{ fontSize: '0.62rem', fontWeight: 700, color: 'rgba(255,255,255,0.45)', marginTop: 1 }}>
          {delen.map((d, i) => <span key={i}>{i > 0 && ' · '}{d}</span>)}
        </div>
      )}
      {n.tekst && (
        <div style={{ fontSize: '0.64rem', fontWeight: 700, color: 'rgba(255,255,255,0.45)', lineHeight: 1.4, marginTop: 1 }}>{n.tekst}</div>
      )}
    </div>
  )
}

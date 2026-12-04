// src/modules/business-os/GinoTijd.jsx
//
// Waar Kerstens tijd achter de Mac heen gaat (2 nov 2026), in de stijl van
// Gino's bol. Gino meet elke minuut welke app/site voorop staat
// (scripts/gino-tijd.mjs → business_os_tijd); business_os_tijd_overzicht deelt
// in, met Gino's eigen regels voorrang.
//
//   ┌ geldtijd-ring ┐ ┌ per categorie ┐ ┌ grootste tijdvreters ┐
//   └──────────── per dag van de week, gestapeld ─────────────┘
//
// Geldtijd = sales + calls + coaching + content: tijd die omzet oplevert.
// focus (van Gino): een categorie en/of een datum licht op, de rest dimt.
//
// Dag openen (5 nov 2026): klik op een staaf, of Gino's focus op een datum. Dan
// toont het hele scherm die dag: dezelfde RPC met van = tot, plus een tijdlijn
// per uur (veld uren) met de afspraken uit agenda_events ernaast.
//
// 4 dec 2026: het weekrooster (Agenda) is samengevoegd met de gewone agenda in
// Week (GinoWeek + tijdData.js). Hier blijft het overzicht met de staven.

import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { colors } from '../../ui/tokens'
// Met extensie: ginoTimer.js en GinoTimer.jsx botsen anders op macOS.
import { useLopendeTimer } from './ginoTimer.js'
import { googleKleur } from './googleKleur'
import {
  TIJD_SOORTEN, GELD, LABEL, KLEUR, LEGENDA, nlDag, nlTijd, nlMin, nlMiddernacht, volgendeDag, laadSessies, uurKort,
} from './tijdData'

const G = colors.success
const WEEKDAG = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const uren = (min) => (min >= 60 ? `${Math.floor(min / 60)}u${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}` : `${min}m`)

const STIJL = `
  @keyframes gt-draai { to { transform: rotate(360deg) } }
  @keyframes gt-groei { from { transform: scaleY(0) } to { transform: scaleY(1) } }
  @keyframes gt-breed { from { transform: scaleX(0) } to { transform: scaleX(1) } }
  .gt-dag { transition: background .15s, opacity .3s }
  .gt-dag:hover { background: rgba(255,255,255,0.07) }
`

function maakSom(data) {
  const perSoort = {}, perDag = {}
  for (const r of data?.dagen || []) {
    perSoort[r.categorie] = (perSoort[r.categorie] || 0) + r.minuten
    ;(perDag[r.dag] ||= {})[r.categorie] = r.minuten
  }
  const totaal = data?.totaal || 0
  const geld = Object.entries(perSoort).filter(([k]) => GELD.has(k)).reduce((a, [, v]) => a + v, 0)
  const maxDag = Math.max(60, ...Object.values(perDag).map(d => Object.values(d).reduce((a, b) => a + b, 0)))
  const vreters = (data?.bronnen || []).filter(b => !GELD.has(b.categorie)).slice(0, 6)
  return { perSoort, perDag, totaal, geld, maxDag, vreters }
}

function GeldRing({ geld, totaal }) {
  const deel = totaal ? geld / totaal : 0
  const R = 58, C = 72, omtrek = 2 * Math.PI * R
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
      <svg width="144" height="144" viewBox="0 0 144 144" style={{ flexShrink: 0, overflow: 'visible' }}>
        <circle cx={C} cy={C} r={R} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="6" />
        <circle cx={C} cy={C} r={R} fill="none" stroke={G} strokeWidth="6" strokeLinecap="round" transform={`rotate(-90 ${C} ${C})`}
          strokeDasharray={omtrek} style={{ strokeDashoffset: omtrek * (1 - deel), transition: 'stroke-dashoffset 1.2s cubic-bezier(.2,.8,.2,1)', filter: `drop-shadow(0 0 6px ${G})` }} />
        <circle cx={C} cy={C} r="50" fill="none" stroke={`${G}55`} strokeWidth="1" strokeDasharray="3 6" style={{ transformOrigin: `${C}px ${C}px`, animation: 'gt-draai 14s linear infinite' }} />
        <text x={C} y={C + 8} textAnchor="middle" fill="#fff" fontSize="24" fontWeight="900">{Math.round(deel * 100)}%</text>
      </svg>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 34, fontWeight: 900, color: '#fff', lineHeight: 1, textShadow: `0 0 24px ${G}44` }}>{uren(geld)}</div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: 'rgba(255,255,255,0.55)', marginTop: 8, lineHeight: 1.5 }}>
          geldtijd van {uren(totaal)}<br />achter de Mac
        </div>
      </div>
    </div>
  )
}

// Geldtijd-ring, categorieën en tijdvreters: zelfde blok voor week en dag.
function TijdStats({ som, focusSoort, isMobile }) {
  const soorten = TIJD_SOORTEN.filter(([k]) => som.perSoort[k])
  const maxSoort = Math.max(...soorten.map(([k]) => som.perSoort[k]))
  const dim = (soort) => (focusSoort && soort !== focusSoort ? 0.22 : 1)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'auto 1fr 1fr', gap: isMobile ? 20 : 36, alignItems: 'start' }}>
      <GeldRing geld={som.geld} totaal={som.totaal} />

      {/* Per categorie */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9, minWidth: 0 }}>
        {soorten.map(([k, l], i) => (
          <div key={k} style={{ display: 'grid', gridTemplateColumns: '78px 1fr 52px', alignItems: 'center', gap: 10, opacity: dim(k), transition: 'opacity .3s' }}>
            <span style={{ fontSize: 13, fontWeight: 800, color: GELD.has(k) ? '#fff' : 'rgba(255,255,255,0.6)' }}>{l}</span>
            <span style={{ height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
              <span style={{
                display: 'block', height: '100%', width: `${(som.perSoort[k] / maxSoort) * 100}%`, borderRadius: 3, background: KLEUR[k],
                boxShadow: GELD.has(k) ? `0 0 8px ${KLEUR[k]}88` : 'none', transformOrigin: 'left', animation: `gt-breed .7s cubic-bezier(.2,.8,.2,1) ${i * 60}ms both`,
              }} />
            </span>
            <span style={{ fontSize: 13, fontWeight: 800, color: '#fff', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{uren(som.perSoort[k])}</span>
          </div>
        ))}
      </div>

      {/* Grootste tijdvreters: waar de winst zit */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: '#fff' }}>Grootste tijdvreters</div>
        {som.vreters.length === 0 && <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)' }}>Alles was geldtijd.</div>}
        {som.vreters.map(b => (
          <div key={`${b.bron}|${b.categorie}`} style={{ display: 'flex', alignItems: 'center', gap: 10, opacity: dim(b.categorie), transition: 'opacity .3s' }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: KLEUR[b.categorie], flexShrink: 0 }} />
            <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.8)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.bron}</span>
            <span style={{ fontSize: 13, fontWeight: 800, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{uren(b.minuten)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// Eén afspraak: tijd en titel, call met stip in de agenda-kleur.
function Afspraak({ e }) {
  const tijd = e.hele_dag ? 'Hele dag' : `${nlTijd(e.start_at)}${e.end_at ? `–${nlTijd(e.end_at)}` : ''}`
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, alignSelf: 'center', background: googleKleur(e) }} />
      <span style={{ fontSize: 12.5, fontWeight: 800, color: '#fff', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{tijd}</span>
      <span style={{ fontSize: 12.5, fontWeight: 600, color: 'rgba(255,255,255,0.75)', minWidth: 0, overflowWrap: 'anywhere' }}>{e.titel || 'Afspraak'}</span>
    </div>
  )
}

// Tijdlijn: één rij per uur, gestapeld per categorie, afspraken op hun startuur.
function Tijdlijn({ dag, urenData, agenda, totaal, focusSoort }) {
  const { rijen, heleDag, schaal } = useMemo(() => {
    const perUur = {}
    for (const r of urenData) (perUur[r.uur] ||= {})[r.categorie] = r.minuten
    const heleDag = agenda.filter(e => e.hele_dag)
    const blokken = agenda.filter(e => !e.hele_dag).map(e => {
      const startMin = nlDag(e.start_at) === dag ? nlMin(e.start_at) : 0
      const eindMin = !e.end_at ? startMin + 30 : nlDag(e.end_at) === dag ? nlMin(e.end_at) : 24 * 60
      return { e, startUur: Math.floor(startMin / 60), eindUur: Math.max(Math.ceil(eindMin / 60), Math.floor(startMin / 60) + 1) }
    })
    const gemeten = Object.keys(perUur).map(Number)
    const eerste = Math.min(...gemeten, ...blokken.map(b => b.startUur))
    const laatste = Math.min(23, Math.max(...gemeten, ...blokken.map(b => b.eindUur - 1)))
    const rijen = []
    for (let u = eerste; u <= laatste; u++) {
      const soorten = perUur[u] || {}
      rijen.push({
        uur: u, soorten,
        tot: Object.values(soorten).reduce((a, b) => a + b, 0),
        starten: blokken.filter(b => b.startUur === u).map(b => b.e),
        // Leeg uur: welke afspraak verklaart het gat?
        loopt: blokken.find(b => b.startUur <= u && u < b.eindUur)?.e || null,
      })
    }
    return { rijen, heleDag, schaal: Math.max(60, ...rijen.map(r => r.tot)) }
  }, [dag, urenData, agenda])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 4 }}>
        <span style={{ fontSize: 14, fontWeight: 900, color: '#fff' }}>Tijdlijn per uur</span>
        <span style={{ fontSize: 13, fontWeight: 800, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{uren(totaal)}</span>
      </div>
      {heleDag.map(e => <Afspraak key={e.id} e={e} />)}
      {rijen.map(r => (
        <div key={r.uur} style={{ display: 'grid', gridTemplateColumns: '24px 1fr 46px', columnGap: 10, rowGap: 5, alignItems: 'center' }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: r.tot ? '#fff' : 'rgba(255,255,255,0.4)', fontVariantNumeric: 'tabular-nums' }}>{String(r.uur).padStart(2, '0')}</span>
          <div style={{ position: 'relative', height: 16, display: 'flex', borderRadius: 4, overflow: 'hidden', background: 'rgba(255,255,255,0.06)' }}>
            {TIJD_SOORTEN.filter(([c]) => r.soorten[c]).map(([c, l]) => (
              <span key={c} title={`${l} ${uren(r.soorten[c])}`} style={{ width: `${(r.soorten[c] / schaal) * 100}%`, background: KLEUR[c], opacity: focusSoort && c !== focusSoort ? 0.25 : 1 }} />
            ))}
            {!r.tot && r.loopt && (
              <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', padding: '0 8px', fontSize: 11.5, fontWeight: 700, color: 'rgba(255,255,255,0.6)', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{r.loopt.titel || 'Afspraak'}</span>
            )}
          </div>
          <span style={{ fontSize: 12, fontWeight: 800, color: r.tot ? '#fff' : 'rgba(255,255,255,0.3)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{r.tot ? uren(r.tot) : '–'}</span>
          {r.starten.length > 0 && (
            <div style={{ gridColumn: '2 / 4', display: 'flex', flexDirection: 'column', gap: 4, paddingBottom: 3 }}>
              {r.starten.map(e => <Afspraak key={e.id} e={e} />)}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// Timer-sessies van één dag: tijd, taak, gewerkt van gepland, afgevinkt.
function TimerLijst({ sessies, dag }) {
  const lopend = useLopendeTimer()
  const nuHier = lopend && nlDag(lopend.start) <= dag && dag <= nlDag(lopend.nu) ? lopend : null
  if (!sessies?.length && !nuHier) return null
  const gewerkt = sessies.reduce((a, x) => a + (x.gewerkt_min || 0), 0)
  const af = sessies.filter(x => x.afgevinkt).length
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 2 }}>
        <span style={{ fontSize: 14, fontWeight: 900, color: '#fff' }}>Met de timer</span>
        <span style={{ fontSize: 13, fontWeight: 800, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{uren(gewerkt)} · {af}/{sessies.length} af</span>
      </div>
      {nuHier && (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 12.5, fontWeight: 800, color: G, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{nlTijd(nuHier.start)}–nu</span>
          <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 800, color: '#fff', overflowWrap: 'anywhere' }}>{nuHier.gepauzeerd ? '⏸ ' : '● '}{nuHier.titel}</span>
          <span style={{ fontSize: 12, fontWeight: 800, color: G, whiteSpace: 'nowrap' }}>{nuHier.gepauzeerd ? 'gepauzeerd' : 'bezig'}</span>
        </div>
      )}
      {sessies.map(x => (
        <div key={x.id} style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 12.5, fontWeight: 800, color: '#fff', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{nlTijd(x.start_at)}–{nlTijd(x.eind_at)}</span>
          <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 700, color: 'rgba(255,255,255,0.85)', overflowWrap: 'anywhere' }}>{x.afgevinkt ? '✓ ' : ''}{x.taak_titel}</span>
          <span style={{ fontSize: 12, fontWeight: 800, color: 'rgba(255,255,255,0.6)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{uren(x.gewerkt_min || 0)}{x.gepland_min ? ` / ${uren(x.gepland_min)}` : ''}</span>
        </div>
      ))}
    </div>
  )
}

// Eén dag op het hele scherm. Remount per dag (key), dus geen oude cijfers.
function TijdDag({ dag, focusSoort, isMobile, onTerug }) {
  const [stand, setStand] = useState(null)
  useEffect(() => {
    let weg = false
    const start = nlMiddernacht(dag).toISOString()
    const eind = nlMiddernacht(volgendeDag(dag)).toISOString()
    Promise.all([
      supabase.rpc('business_os_tijd_overzicht', { van: dag, tot: dag }).then(r => r, e => ({ error: e })),
      // Ook wat vóór deze dag begon en er nog doorheen loopt.
      supabase.from('agenda_events').select('id, titel, start_at, end_at, hele_dag, soort, kleur')
        .lt('start_at', eind).or(`end_at.gt.${start},and(end_at.is.null,start_at.gte.${start})`)
        .order('start_at').limit(100).then(r => r, e => ({ error: e })),
      laadSessies(start, eind),
    ]).then(([tijd, agenda, sessies]) => {
      if (weg) return
      setStand({ tijd: tijd.data || null, tijdFout: !!tijd.error, agenda: agenda.data || [], agendaFout: !!agenda.error, sessies: sessies.data || [] })
    })
    return () => { weg = true }
  }, [dag])

  const som = useMemo(() => maakSom(stand?.tijd), [stand])
  const titel = new Date(`${dag}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })
  const rustig = { fontSize: 14, fontWeight: 700, color: 'rgba(255,255,255,0.65)', lineHeight: 1.5 }

  return (
    <div className="gk-scroll" style={{ position: 'absolute', inset: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 22, padding: '6px 4px 4px' }}>
      <style>{STIJL}</style>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: isMobile ? 10 : 16, flexShrink: 0 }}>
        <button type="button" onClick={onTerug} style={{
          display: 'flex', alignItems: 'center', gap: 7, minHeight: 40, padding: '0 14px', cursor: 'pointer', borderRadius: 10,
          background: `${G}1f`, border: `1.5px solid ${G}`, color: '#fff', fontFamily: 'inherit', fontSize: 13.5, fontWeight: 800, whiteSpace: 'nowrap',
        }}>
          <ArrowLeft size={15} strokeWidth={2.8} color={G} /> Terug naar de week
        </button>
        <span style={{ fontSize: isMobile ? 17 : 19, fontWeight: 900, color: '#fff' }}>{titel.charAt(0).toUpperCase() + titel.slice(1)}</span>
      </div>

      {!stand ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
          <span style={{ width: 28, height: 28, borderRadius: '50%', border: `1.5px dashed ${G}`, animation: 'gt-draai 1.2s linear infinite' }} />
        </div>
      ) : som.totaal > 0 ? (
        <>
          <TijdStats som={som} focusSoort={focusSoort} isMobile={isMobile} />
          <TimerLijst sessies={stand.sessies} dag={dag} />
          <Tijdlijn dag={dag} urenData={stand.tijd.uren || []} agenda={stand.agenda} totaal={som.totaal} focusSoort={focusSoort} />
          {stand.agendaFout && <div style={rustig}>De agenda kon niet laden.</div>}
          {!stand.agendaFout && stand.agenda.length === 0 && <div style={rustig}>Geen afspraken in de agenda.</div>}
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <div style={rustig}>{stand.tijdFout ? 'De gemeten tijd van deze dag kon niet laden.' : 'Geen gemeten tijd op deze dag.'}</div>
          <TimerLijst sessies={stand.sessies} dag={dag} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <span style={{ fontSize: 14, fontWeight: 900, color: '#fff' }}>Agenda</span>
            {stand.agenda.map(e => <Afspraak key={e.id} e={e} />)}
            {stand.agendaFout && <div style={rustig}>De agenda kon niet laden.</div>}
            {!stand.agendaFout && stand.agenda.length === 0 && <div style={rustig}>Geen afspraken in de agenda.</div>}
          </div>
        </div>
      )}
    </div>
  )
}

// Legenda onder de week: één stip per kleur met weektotaal, plus de timer.
export function TijdLegenda({ tijd }) {
  if (!tijd) return null
  const lijst = LEGENDA.map(l => ({ ...l, min: l.soorten.reduce((a, s) => a + (tijd.week[s] || 0), 0) })).filter(l => l.min >= 1)
  const timer = tijd.sessies.reduce((t, x) => ({ min: t.min + (x.gewerkt_min || 0), af: t.af + (x.afgevinkt ? 1 : 0), n: t.n + 1 }), { min: 0, af: 0, n: 0 })
  if (!lijst.length && !timer.n) return null
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12, flexShrink: 0, whiteSpace: 'nowrap' }}>
      <span style={{ fontSize: 12, fontWeight: 900, color: '#fff' }}>Gemeten</span>
      {lijst.map(l => (
        <span key={l.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: l.kleur, boxShadow: l.id === 'overig' ? 'inset 0 0 0 1px rgba(255,255,255,0.25)' : 'none' }} />
          <span style={{ fontSize: 12, fontWeight: 800, color: l.geld ? '#fff' : 'rgba(255,255,255,0.6)' }}>{l.label}</span>
          <span style={{ fontSize: 12, fontWeight: 900, color: l.geld ? '#fff' : 'rgba(255,255,255,0.6)', fontVariantNumeric: 'tabular-nums' }}>{uurKort(l.min)}</span>
        </span>
      ))}
      {timer.n > 0 && (
        <span title="Met de Gino-timer gewerkt" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, border: '1.5px solid #fff' }} />
          <span style={{ fontSize: 12, fontWeight: 800, color: '#fff' }}>Timer</span>
          <span style={{ fontSize: 12, fontWeight: 900, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{uurKort(timer.min)} · {timer.af}/{timer.n} af</span>
        </span>
      )}
    </span>
  )
}

export default function GinoTijd({ dagen, focus, isMobile = false }) {
  const [data, setData] = useState(null)
  const van = iso(dagen[0]), tot = iso(dagen[dagen.length - 1])
  useEffect(() => {
    let weg = false
    setData(null)
    supabase.rpc('business_os_tijd_overzicht', { van, tot })
      .then(({ data: d }) => { if (!weg) setData(d || { dagen: [], bronnen: [], totaal: 0 }) }, () => { if (!weg) setData({ dagen: [], bronnen: [], totaal: 0 }) })
    return () => { weg = true }
  }, [van, tot])

  const f = useMemo(() => {
    const fs = focus ? [...focus] : []
    return { soort: fs.find(x => LABEL[x]) || null, dag: fs.find(x => /^\d{4}-\d{2}-\d{2}$/.test(x)) || null }
  }, [focus])

  // Geopende dag hoort bij de week van dat moment: bladeren gaat terug naar de week.
  const [keuze, setKeuze] = useState(null)
  const gekozen = keuze?.week === van ? keuze.dag : null
  // Elke nieuwe focus van Gino op een datum opent die dag, ook na Terug.
  useEffect(() => {
    if (f.dag) setKeuze({ dag: f.dag, week: van })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen bij een nieuwe focus, niet bij bladeren
  }, [f])

  const som = useMemo(() => maakSom(data), [data])

  const dim = (soort, dag) => (f.soort && soort && soort !== f.soort) || (f.dag && dag && dag !== f.dag) ? 0.22 : 1
  const vandaag = iso(new Date())

  if (gekozen) return <TijdDag key={gekozen} dag={gekozen} focusSoort={f.soort} isMobile={isMobile} onTerug={() => setKeuze(null)} />

  const stavenInhoud = !data ? (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <span style={{ width: 28, height: 28, borderRadius: '50%', border: `1.5px dashed ${G}`, animation: 'gt-draai 1.2s linear infinite' }} />
    </div>
  ) : !som.totaal ? (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 24 }}>
      <div style={{ fontSize: 15, fontWeight: 700, color: 'rgba(255,255,255,0.6)', lineHeight: 1.6 }}>
        Gino meet vanaf nu elke minuut waar je tijd achter de Mac heen gaat.<br />
        <span style={{ color: '#fff' }}>Zodra er een paar uur in staat, zie je hier waar de winst zit.</span>
      </div>
    </div>
  ) : (
    <div className="gk-scroll" style={{ position: 'absolute', inset: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 22, padding: '2px 0 0' }}>
      <TijdStats som={som} focusSoort={f.soort} isMobile={isMobile} />

      {/* Per dag, gestapeld: geld onderin */}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${dagen.length}, 1fr)`, gap: isMobile ? 6 : 14, alignItems: 'end', minHeight: 150, flex: 1 }}>
        {dagen.map((d, i) => {
          const k = iso(d)
          const dag = som.perDag[k] || {}
          const tot = Object.values(dag).reduce((a, b) => a + b, 0)
          const geld = Object.entries(dag).filter(([c]) => GELD.has(c)).reduce((a, [, v]) => a + v, 0)
          return (
            <button key={k} type="button" className="gt-dag" onClick={() => setKeuze({ dag: k, week: van })} aria-label={`${WEEKDAG[i]} ${d.getDate()}: ${tot ? uren(tot) : 'geen data'}`} style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%', width: '100%', justifyContent: 'flex-end', opacity: dim(null, k),
              padding: '4px 0', margin: 0, background: 'transparent', border: 'none', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', minWidth: 0,
            }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: tot ? '#fff' : 'rgba(255,255,255,0.3)' }}>{tot ? uren(tot) : '–'}</span>
              <div title={tot ? `${uren(geld)} geldtijd` : ''} style={{
                width: '100%', maxWidth: 46, height: `${(tot / som.maxDag) * 120}px`, minHeight: tot ? 3 : 0, display: 'flex', flexDirection: 'column-reverse',
                borderRadius: 6, overflow: 'hidden', transformOrigin: 'bottom', animation: `gt-groei .7s cubic-bezier(.2,.8,.2,1) ${i * 50}ms both`,
              }}>
                {TIJD_SOORTEN.filter(([c]) => dag[c]).map(([c]) => (
                  <span key={c} style={{ flex: dag[c], background: KLEUR[c], opacity: f.soort && c !== f.soort ? 0.25 : 1 }} />
                ))}
              </div>
              <span style={{ fontSize: 12, fontWeight: 800, color: k === vandaag ? G : 'rgba(255,255,255,0.55)' }}>{WEEKDAG[i]} {d.getDate()}</span>
            </button>
          )
        })}
      </div>
    </div>
  )

  // De weekagenda zit sinds 4 dec 2026 in Week (GinoWeek); hier het overzicht.
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', gap: 12, padding: '6px 4px 4px' }}>
      <style>{STIJL}</style>
      <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>{stavenInhoud}</div>
    </div>
  )
}

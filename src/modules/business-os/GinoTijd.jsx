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
// Schakelaar Agenda | Staven (10 nov 2026): Agenda (standaard) = weekrooster
// 06-23 uur, per dag de RPC met van = tot (veld uren); klik op een dagkop opent
// de dag. Staven = het oude overzicht.

import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { colors } from '../../ui/tokens'
// Met extensie: ginoTimer.js en GinoTimer.jsx botsen anders op macOS.
import { useLopendeTimer } from './ginoTimer.js'

const G = colors.success
// Volgorde per kleur: paars, oranje, grijs, geel, overig.
const TIJD_SOORTEN = [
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
const GELD = new Set(TIJD_SOORTEN.filter(s => s[2]).map(s => s[0]))
const LABEL = Object.fromEntries(TIJD_SOORTEN.map(([k, l]) => [k, l]))
// Kleuren van Kerstens Google Agenda (10 nov 2026): gepland en gemeten zelfde tint.
const PAARS = '#8e24aa', ORANJE = '#f4511e', GRIJS = '#616161', GRIJS_LICHT = '#8a8a8a', GEEL = '#f6bf26'
const BLAUW = '#039be5', GROEN_AGENDA = '#0b8043'
const KLEUR = {
  sales: PAARS, content: PAARS, coaching: ORANJE, calls: ORANJE,
  bouwen: GRIJS, admin: GRIJS_LICHT, social: GEEL, afleiding: GEEL, overig: '#27272a',
}
// Tekst op een blok: donker op geel, wit op de rest.
const INKT = { social: '#1a1300', afleiding: '#1a1300' }
// Legenda: één stip per kleur met weektotaal.
const LEGENDA = [
  { id: 'paars', kleur: PAARS, label: 'Sales/Content', soorten: ['sales', 'content'], geld: true },
  { id: 'oranje', kleur: ORANJE, label: 'Coaching/Calls', soorten: ['coaching', 'calls'], geld: true },
  { id: 'bouwen', kleur: GRIJS, label: 'Bouwen', soorten: ['bouwen'] },
  { id: 'admin', kleur: GRIJS_LICHT, label: 'Admin', soorten: ['admin'] },
  { id: 'geel', kleur: GEEL, label: 'Social/Afleiding', soorten: ['social', 'afleiding'] },
  { id: 'overig', kleur: KLEUR.overig, label: 'Overig', soorten: ['overig'] },
]
// Hex + doorzichtigheid → rgba.
const zacht = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`
// Call-kleur in de agenda: salescall paars, klant-/opstartcall oranje, rest grijs.
const callKleur = (e) => (e.soort === 'salescall' ? PAARS : e.soort === 'klantcall' || e.soort === 'opstartcall' ? ORANJE : GRIJS_LICHT)
const WEEKDAG = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const uren = (min) => (min >= 60 ? `${Math.floor(min / 60)}u${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}` : `${min}m`)

const nlDag = (ts) => new Date(ts).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' })
const nlTijd = (ts) => new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })
const nlMin = (ts) => { const [h, m] = nlTijd(ts).split(':').map(Number); return h * 60 + m }
// Het UTC-moment van 00:00 in NL: de RPC knipt de dag ook op Europe/Amsterdam.
const nlMiddernacht = (dag) => {
  const u = new Date(`${dag}T00:00:00Z`)
  return new Date(u.getTime() - (nlMin(u) / 60) * 3600000)
}
const volgendeDag = (dag) => new Date(new Date(`${dag}T12:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10)
const IS_CALL = new Set(['salescall', 'klantcall', 'opstartcall'])
// Timersessies (4 dec 2026): wat je met de Gino-timer deed, naast de gemeten tijd.
const laadSessies = (start, eind) => supabase.from('business_os_timer_sessies')
  .select('id, taak_titel, start_at, eind_at, gepland_min, gewerkt_min, afgevinkt')
  .lt('start_at', eind).gt('eind_at', start).order('start_at').limit(500)
  .then(r => r, e => ({ error: e }))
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
      <span style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, alignSelf: 'center', background: IS_CALL.has(e.soort) ? callKleur(e) : 'rgba(255,255,255,0.35)' }} />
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
      supabase.from('agenda_events').select('id, titel, start_at, end_at, hele_dag, soort')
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

// Weekagenda (10 nov 2026, rustiger): rooster 06:00-23:00 als een agenda-app.
// Gemeten tijd = blokken: per uur de hoofdcategorie (meeste minuten), opvolgende
// uren met dezelfde hoofdcategorie één blok met label. Gemengd uur = binnen het
// uur naast elkaar verdeeld naar minuten. Uren < 5 min blijven leeg.
// Agenda: calls/afspraken als streepje links met voornaam; lange blokken (dw,
// Gym, Paviljoen, Vrij, eten, >= 2u zonder contact) als zachte band. Slaap weg.
const AG_VAN = 6, AG_TOT = 23
const UUR_H = 34
const AG_UREN = Array.from({ length: AG_TOT - AG_VAN }, (_, i) => AG_VAN + i)
const AG_VOLGORDE = [...TIJD_SOORTEN.filter(s => s[2]), ...TIJD_SOORTEN.filter(s => !s[2])].map(s => s[0])
const MIN_UUR = 5 // minder gemeten in een uur = leeg
const GOOT = 7 // ruimte links voor de call-streepjes
const IS_BAND = /^(dw|gym|paviljoen|vrij|eten)\b/i
const IS_SLAAP = /^slaap/i
const isPaviljoen = (e) => e.soort === 'paviljoen' || /paviljoen/i.test(e.titel || '')
// Band-kleur als in Google Agenda: dw paars, Paviljoen groen, persoonlijk blauw.
const bandKleur = (e) => (/^dw\b/i.test((e.titel || '').trim()) ? zacht(PAARS, 0.12)
  : isPaviljoen(e) ? zacht(GROEN_AGENDA, 0.16) : zacht(BLAUW, 0.12))
const uurKort = (min) => `${(min / 60).toLocaleString('nl-NL', { maximumFractionDigits: 1 })}u`
const duurKort = (min) => (min >= 60 ? `${Math.floor(min / 60)}u${min % 60 ? String(min % 60).padStart(2, '0') : ''}` : `${min}m`)
const naamVan = (e) => (e.contact_naam || '').trim().split(/\s+/)[0]
  || (e.titel || 'Afspraak').replace(/\s+(en|and)\s+Kersten Scheffer\s*$/i, '').trim()

// Gemeten uren → blokken met per uur de stukken (hoofdcategorie eerst).
function maakBlokken(perUur) {
  const blokken = []
  for (const u of AG_UREN) {
    const soorten = perUur[u] || {}
    const tot = Object.values(soorten).reduce((a, b) => a + b, 0)
    if (tot < MIN_UUR) continue
    const hoofd = AG_VOLGORDE.reduce((best, s) => ((soorten[s] || 0) > (soorten[best] || 0) ? s : best), AG_VOLGORDE[0])
    // Kruimels (< 5 min) tellen bij de hoofdcategorie: geen streepjes-ruis.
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

function WeekAgenda({ dagen, focusSoort, focusDag, isMobile, onKiesDag }) {
  const keys = useMemo(() => dagen.map(iso), [dagen])
  const [stand, setStand] = useState(null)
  const lopend = useLopendeTimer()
  useEffect(() => {
    let weg = false
    const start = nlMiddernacht(keys[0]).toISOString()
    const eind = nlMiddernacht(volgendeDag(keys[keys.length - 1])).toISOString()
    Promise.all([
      ...keys.map(k => supabase.rpc('business_os_tijd_overzicht', { van: k, tot: k }).then(r => r, e => ({ error: e }))),
      supabase.from('agenda_events').select('id, titel, start_at, end_at, hele_dag, soort, contact_naam')
        .lt('start_at', eind).or(`end_at.gt.${start},and(end_at.is.null,start_at.gte.${start})`)
        .order('start_at').limit(300).then(r => r, e => ({ error: e })),
      laadSessies(start, eind),
    ]).then((res) => {
      if (weg) return
      const sessies = res.pop()
      const agenda = res.pop()
      setStand({ dagen: res.map(r => r.data?.uren || []), agenda: agenda.data || [], sessies: sessies.data || [], fout: res.some(r => r.error) || !!agenda.error })
    })
    return () => { weg = true }
  }, [keys])

  const { kolommen, week } = useMemo(() => {
    if (!stand) return { kolommen: [], week: {} }
    const week = {}
    const kolommen = keys.map((k, i) => {
      const perUur = {}
      let geld = 0, rest = 0
      for (const r of stand.dagen[i]) {
        ;(perUur[r.uur] ||= {})[r.categorie] = r.minuten
        week[r.categorie] = (week[r.categorie] || 0) + r.minuten
        if (GELD.has(r.categorie)) geld += r.minuten
        else rest += r.minuten
      }
      const d0 = nlMiddernacht(k).getTime(), d1 = nlMiddernacht(volgendeDag(k)).getTime()
      const heleDag = [], banden = [], streepjes = []
      for (const e of stand.agenda) {
        if (IS_SLAAP.test((e.titel || '').trim())) continue
        const s = new Date(e.start_at).getTime()
        const t = e.end_at ? new Date(e.end_at).getTime() : s + 30 * 60000
        if (t <= d0 || s >= d1) continue
        if (e.hele_dag) { heleDag.push(e); continue }
        const a = Math.max(AG_VAN * 60, (Math.max(s, d0) - d0) / 60000)
        const b = Math.min(AG_TOT * 60, (Math.min(t, d1) - d0) / 60000)
        if (b <= a) continue
        const band = IS_BAND.test((e.titel || '').trim()) || isPaviljoen(e) || (!e.contact_naam && (t - s) >= 120 * 60000)
        ;(band ? banden : streepjes).push({ e, a, b })
      }
      // Overlappende streepjes: elk een eigen baan naar rechts.
      const banen = []
      for (const st of streepjes) {
        let baan = banen.findIndex(eind => eind <= st.a)
        if (baan < 0) { baan = banen.length; banen.push(0) }
        banen[baan] = st.b
        st.baan = baan
      }
      const timers = []
      for (const ts of stand.sessies || []) {
        const s = new Date(ts.start_at).getTime(), t = new Date(ts.eind_at).getTime()
        if (t <= d0 || s >= d1) continue
        const a = Math.max(AG_VAN * 60, (Math.max(s, d0) - d0) / 60000)
        const b = Math.min(AG_TOT * 60, (Math.min(t, d1) - d0) / 60000)
        if (b > a) timers.push({ ts, a, b })
      }
      return { k, geld, rest, heleDag, banden, streepjes, timers, blokken: maakBlokken(perUur) }
    })
    return { kolommen, week }
  }, [stand, keys])

  const vandaag = iso(new Date())
  const minKol = isMobile ? 92 : 100
  const raster = { display: 'grid', gridTemplateColumns: `44px repeat(${keys.length}, minmax(${minKol}px, 1fr))`, columnGap: 6, minWidth: 44 + keys.length * (minKol + 6) }
  const links = { position: 'sticky', left: 0, zIndex: 5, background: '#000' }
  const y = (min) => ((min - AG_VAN * 60) / 60) * UUR_H
  const timerWeek = (stand?.sessies || []).reduce((t, x) => ({ min: t.min + (x.gewerkt_min || 0), af: t.af + (x.afgevinkt ? 1 : 0), n: t.n + 1 }), { min: 0, af: 0, n: 0 })
  const legenda = LEGENDA.map(l => ({ ...l, min: l.soorten.reduce((a, s) => a + (week[s] || 0), 0) })).filter(l => l.min >= 1)

  if (!stand) return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
      <span style={{ width: 28, height: 28, borderRadius: '50%', border: `1.5px dashed ${G}`, animation: 'gt-draai 1.2s linear infinite' }} />
    </div>
  )

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Legenda: één stip per kleur, geldtijd (paars, oranje) eerst */}
      <div className="gk-scroll" style={{ display: 'flex', alignItems: 'center', gap: 14, overflowX: 'auto', whiteSpace: 'nowrap', flexShrink: 0, paddingBottom: 2 }}>
        {legenda.map(l => (
          <span key={l.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0, opacity: focusSoort && !l.soorten.includes(focusSoort) ? 0.3 : 1 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: l.kleur, boxShadow: l.id === 'overig' ? 'inset 0 0 0 1px rgba(255,255,255,0.25)' : 'none' }} />
            <span style={{ fontSize: 12.5, fontWeight: 800, color: l.geld ? '#fff' : 'rgba(255,255,255,0.6)' }}>{l.label}</span>
            <span style={{ fontSize: 12.5, fontWeight: l.geld ? 900 : 800, color: l.geld ? '#fff' : 'rgba(255,255,255,0.6)', fontVariantNumeric: 'tabular-nums' }}>{uurKort(l.min)}</span>
          </span>
        ))}
        {timerWeek.n > 0 && (
          <span title="Met de Gino-timer gewerkt" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0, paddingLeft: 10, borderLeft: '1px solid rgba(255,255,255,0.15)' }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, border: '1.5px solid #fff' }} />
            <span style={{ fontSize: 12.5, fontWeight: 800, color: '#fff' }}>Timer</span>
            <span style={{ fontSize: 12.5, fontWeight: 900, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{uurKort(timerWeek.min)} · {timerWeek.af}/{timerWeek.n} af</span>
          </span>
        )}
      </div>

      <div className="gk-scroll" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <div style={raster}>
          {/* Kop: dag + geldtijd wit/vet · rest grijs, vast bovenin */}
          <div style={{ ...links, top: 0, zIndex: 7 }} />
          {kolommen.map((c, i) => {
            const d = dagen[i]
            const isVandaag = c.k === vandaag
            const dim = (focusDag && focusDag !== c.k) || (!focusDag && c.k > vandaag) ? 0.35 : 1
            return (
              <button key={c.k} type="button" className="gt-dag" onClick={() => onKiesDag(c.k)} aria-label={`${WEEKDAG[i]} ${d.getDate()}: ${uurKort(c.geld)} geldtijd, ${uurKort(c.rest)} rest`} style={{
                position: 'sticky', top: 0, zIndex: 6, background: '#000', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
                padding: '4px 0 8px', margin: 0, border: 'none', borderRadius: 0, cursor: 'pointer', fontFamily: 'inherit', minWidth: 0,
              }}>
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, maxWidth: '100%', opacity: dim, transition: 'opacity .3s' }}>
                  <span style={{ fontSize: 13, fontWeight: 900, color: isVandaag ? G : '#fff' }}>{WEEKDAG[i]} {d.getDate()}</span>
                  <span style={{ fontSize: 12, fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {c.geld || c.rest ? (
                      <>
                        <span style={{ color: '#fff', fontWeight: 900 }}>{uurKort(c.geld)}</span>
                        <span style={{ color: 'rgba(255,255,255,0.45)' }}> · {uurKort(c.rest)}</span>
                      </>
                    ) : <span style={{ color: 'rgba(255,255,255,0.3)' }}>–</span>}
                  </span>
                  {c.heleDag.map(e => (
                    <span key={e.id} style={{ maxWidth: '100%', fontSize: 10.5, fontWeight: 700, color: 'rgba(255,255,255,0.55)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.titel || 'Afspraak'}</span>
                  ))}
                </span>
              </button>
            )
          })}

          {/* Uurlabels vast links */}
          <div style={{ ...links, height: AG_UREN.length * UUR_H }}>
            {AG_UREN.map(u => (
              <div key={u} style={{ height: UUR_H, fontSize: 11, fontWeight: 800, color: 'rgba(255,255,255,0.4)', fontVariantNumeric: 'tabular-nums', lineHeight: 1, transform: 'translateY(-5px)' }}>
                {String(u).padStart(2, '0')}:00
              </div>
            ))}
          </div>

          {/* Per dag een kolom: banden, gemeten blokken, call-streepjes */}
          {kolommen.map(c => {
            const isVandaag = c.k === vandaag
            const dim = (focusDag && focusDag !== c.k) || (!focusDag && c.k > vandaag) ? 0.35 : 1
            // Waar een streepje-label bovenin een blok valt, gaat het bloklabel onderin.
            const labelTops = c.streepjes.map(st => y(st.a))
            return (
              <div key={c.k} style={{
                position: 'relative', height: AG_UREN.length * UUR_H, opacity: dim, transition: 'opacity .3s', borderRadius: 8,
                backgroundColor: isVandaag ? `${G}0f` : 'transparent',
                backgroundImage: `repeating-linear-gradient(to bottom, rgba(255,255,255,0.04) 0 1px, transparent 1px ${UUR_H}px)`,
              }}>
                {c.banden.map(({ e, a, b }) => (
                  <div key={e.id} style={{
                    position: 'absolute', top: y(a), height: y(b) - y(a), left: 0, right: 0, zIndex: 0,
                    background: bandKleur(e), borderRadius: 6, pointerEvents: 'none', overflow: 'hidden',
                  }}>
                    {y(b) - y(a) >= 14 && (
                      <span style={{ display: 'block', padding: '2px 6px', fontSize: 10, fontWeight: 700, color: 'rgba(255,255,255,0.85)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.titel || 'Afspraak'}</span>
                    )}
                  </div>
                ))}

                {c.blokken.map(bl => {
                  const top = y(bl.van * 60) + 1, hoog = (bl.tot - bl.van) * UUR_H - 2
                  const onder = hoog >= 30 && labelTops.some(t => t >= top - 4 && t < top + 14)
                  return (
                    <div key={bl.van} style={{
                      position: 'absolute', top, height: hoog, left: GOOT, right: 0, zIndex: 1, borderRadius: 6, overflow: 'hidden',
                      display: 'flex', flexDirection: 'column', pointerEvents: 'none',
                      opacity: focusSoort && bl.soort !== focusSoort ? 0.22 : 1, transition: 'opacity .3s',
                    }}>
                      {bl.rijen.map(r => (
                        <div key={r.u} style={{ flex: 1, display: 'flex', minHeight: 0 }}>
                          {r.stukken.map(([s, m]) => (
                            <span key={s} style={{ width: `${(m / r.tot) * 100}%`, background: KLEUR[s] }} />
                          ))}
                        </div>
                      ))}
                      {hoog >= 14 && (
                        <span style={{
                          position: 'absolute', left: 6, right: 4, [onder ? 'bottom' : 'top']: 3, fontSize: 10.5, fontWeight: 900, lineHeight: 1.2,
                          color: INKT[bl.soort] || '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                        }}>{LABEL[bl.soort]} {duurKort(bl.minuten)}</span>
                      )}
                    </div>
                  )
                })}

                {c.streepjes.map(({ e, a, b, baan }) => {
                  const call = IS_CALL.has(e.soort) || !!e.contact_naam
                  const top = y(a), hoog = Math.max(y(b) - top, 6)
                  return (
                    <div key={e.id} style={{ position: 'absolute', top, height: hoog, left: baan * 5, zIndex: 2 + baan, pointerEvents: 'none' }}>
                      <span style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 3, borderRadius: 2, background: call ? callKleur(e) : 'rgba(255,255,255,0.55)' }} />
                      <span style={{
                        position: 'absolute', top: 1 + baan * 15, left: GOOT - baan * 5 + 3, maxWidth: minKol - GOOT - 10, padding: '0 4px', borderRadius: 4,
                        background: 'rgba(0,0,0,0.72)', fontSize: 10.5, fontWeight: 800, lineHeight: '14px', color: '#fff',
                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                      }}>{naamVan(e)}</span>
                    </div>
                  )
                })}

                {/* Timer die nu loopt: groen omlijnd, groeit mee tot nu */}
                {lopend && (() => {
                  const d0 = nlMiddernacht(c.k).getTime(), d1 = nlMiddernacht(volgendeDag(c.k)).getTime()
                  if (lopend.nu <= d0 || lopend.start >= d1) return null
                  const a = Math.max(AG_VAN * 60, (Math.max(lopend.start, d0) - d0) / 60000)
                  const b = Math.min(AG_TOT * 60, (Math.min(lopend.nu, d1) - d0) / 60000)
                  if (b <= a) return null
                  const top = y(a), hoog = Math.max(y(b) - top, 14)
                  return (
                    <div title={`Nu bezig: ${lopend.titel} (sinds ${nlTijd(lopend.start)})`} style={{
                      position: 'absolute', top, height: hoog, right: 2, width: '46%', zIndex: 5, boxSizing: 'border-box',
                      border: `1.5px solid ${G}`, borderRadius: 6, background: `${G}26`, overflow: 'hidden',
                    }}>
                      <span style={{ display: 'block', padding: '1px 4px', fontSize: 10, fontWeight: 900, lineHeight: 1.2, color: '#fff', whiteSpace: hoog >= 28 ? 'normal' : 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {lopend.gepauzeerd ? '⏸ ' : '● '}{lopend.titel}
                      </span>
                    </div>
                  )
                })()}

                {/* Timersessies: wit omlijnd blok rechts in de kolom met de taak */}
                {c.timers.map(({ ts, a, b }) => {
                  const top = y(a), hoog = Math.max(y(b) - top, 8)
                  return (
                    <div key={ts.id} title={`${ts.taak_titel} · ${duurKort(ts.gewerkt_min || 0)}${ts.afgevinkt ? ' · afgevinkt' : ''}`} style={{
                      position: 'absolute', top, height: hoog, right: 2, width: '46%', zIndex: 4, boxSizing: 'border-box',
                      border: '1.5px solid #fff', borderRadius: 6, background: 'rgba(0,0,0,0.6)', overflow: 'hidden', pointerEvents: 'auto',
                    }}>
                      {hoog >= 14 && (
                        <span style={{ display: 'block', padding: '1px 4px', fontSize: 10, fontWeight: 900, lineHeight: 1.2, color: '#fff', whiteSpace: hoog >= 28 ? 'normal' : 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {ts.afgevinkt ? '✓ ' : ''}{ts.taak_titel}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
        {stand.fout && <div style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.6)', padding: '12px 4px' }}>Niet alles kon laden.</div>}
      </div>
    </div>
  )
}

function Schakelaar({ vorm, onVorm }) {
  return (
    <div role="group" aria-label="Weergave" style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
      {[['agenda', 'Agenda'], ['staven', 'Staven']].map(([id, l]) => {
        const aan = vorm === id
        return (
          <button key={id} type="button" onClick={() => onVorm(id)} aria-pressed={aan} style={{
            minHeight: 34, padding: '0 14px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 800,
            border: 'none', background: aan ? colors.surface : 'transparent', color: aan ? G : 'rgba(255,255,255,0.6)',
            boxShadow: aan ? `inset 0 0 0 1.5px ${G}` : `inset 0 0 0 1px ${colors.borderSubtle}`,
          }}>{l}</button>
        )
      })}
    </div>
  )
}

export default function GinoTijd({ dagen, focus, isMobile = false }) {
  const [vorm, setVorm] = useState('agenda')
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

  // Schakelaar bovenin; daaronder agenda of staven.
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', gap: 12, padding: '6px 4px 4px' }}>
      <style>{STIJL}</style>
      <Schakelaar vorm={vorm} onVorm={setVorm} />
      {vorm === 'agenda' ? (
        <WeekAgenda key={van} dagen={dagen} focusSoort={f.soort} focusDag={f.dag} isMobile={isMobile} onKiesDag={(k) => setKeuze({ dag: k, week: van })} />
      ) : (
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>{stavenInhoud}</div>
      )}
    </div>
  )
}

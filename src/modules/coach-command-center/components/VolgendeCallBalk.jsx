// src/modules/coach-command-center/components/VolgendeCallBalk.jsx
//
// Volgende call van de klant, als regeltje boven de trajectlijn in Coach
// Inzicht (4 dec 2026, Kersten). Iedereen moet een vervolgcall hebben; zonder
// call zakt de motivatie en het resultaat.
//   groen  = staat in de agenda (Google Agenda-sync)
//   oranje = afgesproken (door een AI of jou), nog niet in de agenda
//   rood   = geen volgende call; extra fel als het traject binnen 3 weken afloopt
// Klik = zelf een afspraak noteren (client_volgende_call, bron 'coach').
// Data: RPC volgende_call_v1 (volgende-call.sql).

import { useState, useEffect, useCallback } from 'react'
import { Phone, Plus } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { computePeriod } from './trajectPeriode'

const GROEN = '#10b981', ORANJE = '#f59e0b', ROOD = '#ef4444'

const dagTijd = (iso, metTijd = true) => {
  const d = new Date(iso)
  const dag = d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' }).replace('.', '')
  return metTijd ? `${dag} ${d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}` : dag
}
const dagenTot = (iso) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000)

export default function VolgendeCallBalk({ client, isMobile = false }) {
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(false)
  const [waarde, setWaarde] = useState('')
  const [bezig, setBezig] = useState(false)

  const laad = useCallback(() => {
    if (!client?.id) return
    supabase.rpc('volgende_call_v1', { p_client_id: client.id })
      .then(({ data: d }) => setData(d || {}), () => setData({}))
  }, [client?.id])
  useEffect(() => { setData(null); laad() }, [laad])

  const bewaar = async () => {
    if (!waarde) return
    setBezig(true)
    const { error } = await supabase.from('client_volgende_call').insert({
      client_id: client.id, gepland_op: new Date(waarde).toISOString(), precies: true, bron: 'coach',
    }).then(r => r, e => ({ error: e }))
    setBezig(false)
    if (error) { console.error('Volgende call opslaan mislukt:', error); return }
    setOpen(false); setWaarde('')
    laad()
  }

  if (!data) return <div style={{ height: 22 }} />

  const period = computePeriod(client)
  const loopt = (client.coaching_status || 'active') === 'active'
  const bijnaKlaar = loopt && period && !period.isOver && period.weeksRemaining <= 3

  let kleur, tekst, sub = null
  if (data.volgende) {
    const d = dagenTot(data.volgende.start_at)
    kleur = GROEN
    tekst = dagTijd(data.volgende.start_at) // alleen icoon + datum (Kersten, 4 dec)
    sub = d <= 0 ? 'vandaag' : d === 1 ? 'morgen' : `over ${d}d`
  } else if (data.afspraak) {
    kleur = ORANJE
    tekst = data.afspraak.precies ? dagTijd(data.afspraak.gepland_op) : `± ${dagTijd(data.afspraak.gepland_op, false)}`
    sub = 'nog niet in agenda'
  } else {
    kleur = ROOD
    tekst = bijnaKlaar ? 'Geen volgende call · traject loopt af' : 'Geen volgende call'
    sub = data.vorige ? `laatste ${dagTijd(data.vorige.start_at, false)}` : null
  }
  const notitie = data.afspraak?.notitie && !data.volgende ? data.afspraak.notitie : null

  return (
    <div style={{ position: 'relative', minWidth: 0 }}>
      <button type="button" onClick={() => setOpen(v => !v)}
        title={[notitie, data.afspraak && !data.volgende ? `Bron: ${data.afspraak.bron}` : null, 'Klik om zelf een call te noteren'].filter(Boolean).join(' · ')}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%', minWidth: 0,
          height: 22, padding: '0 0.55rem', borderRadius: 8, border: 'none',
          background: kleur === ROOD ? (bijnaKlaar ? 'rgba(239,68,68,0.18)' : 'rgba(239,68,68,0.08)') : 'transparent',
          color: '#fff', fontFamily: 'inherit', cursor: 'pointer',
          touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
        }}>
        <Phone size={12} strokeWidth={2.8} color={kleur} style={{ flexShrink: 0 }} />
        <span style={{ fontSize: '0.74rem', fontWeight: 900, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: kleur === ROOD ? ROOD : '#fff' }}>{tekst}</span>
        {sub && !isMobile && <span style={{ fontSize: '0.7rem', fontWeight: 800, color: kleur === ORANJE ? ORANJE : 'rgba(255,255,255,0.45)', whiteSpace: 'nowrap' }}>· {sub}</span>}
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
          <div style={{
            position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 41, width: 280, padding: 12, boxSizing: 'border-box',
            background: '#111', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, boxShadow: '0 16px 40px rgba(0,0,0,0.6)', color: '#fff',
          }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 900, marginBottom: 4 }}>Volgende call noteren</div>
            {notitie && <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'rgba(255,255,255,0.6)', marginBottom: 6 }}>{notitie}</div>}
            {data.vorige && <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'rgba(255,255,255,0.6)', marginBottom: 8 }}>Laatste call: {dagTijd(data.vorige.start_at)}</div>}
            <input type="datetime-local" value={waarde} onChange={e => setWaarde(e.target.value)} style={{
              width: '100%', boxSizing: 'border-box', height: 38, padding: '0 10px', borderRadius: 8,
              background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff',
              fontFamily: 'inherit', fontSize: '0.85rem', fontWeight: 800, colorScheme: 'dark',
            }} />
            <button type="button" disabled={!waarde || bezig} onClick={bewaar} style={{
              marginTop: 8, width: '100%', height: 38, borderRadius: 8, border: 'none', background: '#fff', color: '#000',
              fontFamily: 'inherit', fontSize: '0.85rem', fontWeight: 900, cursor: 'pointer', opacity: !waarde || bezig ? 0.5 : 1,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            }}><Plus size={15} strokeWidth={3} /> Opslaan</button>
            <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'rgba(255,255,255,0.45)', marginTop: 8, lineHeight: 1.4 }}>
              Staat de call in je Google Agenda, dan verschijnt hij vanzelf.
            </div>
          </div>
        </>
      )}
    </div>
  )
}

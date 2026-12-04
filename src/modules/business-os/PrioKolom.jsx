// src/modules/business-os/PrioKolom.jsx
//
// Prio's als vaste kolom rechts naast de week (4 dec 2026), zoals de SOP naast
// het leadbord. Iets schiet je binnen → bovenin typen, Enter = Nu doen. Later
// sleep je de kaart naar een tijd in de week: GinoWeek vraagt hoe lang en zet hem
// in de agenda (zelfde TAAK_SLEEP_EVENT als de zwevende Prioriteiten-matrix).
// Data en regels: productivity_tasks via prioData.js, zelfde filter als de matrix.

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Zap, CalendarDays, Bot, ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { TAAK_SLEEP_EVENT, TAKEN_GEWIJZIGD } from './takenEvents'
import { VELDEN, dagdeelNu, datumVan, kwadrantVan, ROLLEN, rolVan, plusDagen, isIngepland, ingeplandLabel, hoortInPrios } from './prioData'

const VAKKEN = [
  { id: 'doen', titel: 'Nu doen', rand: '#a855f7', icoon: Zap },
  { id: 'plannen', titel: 'Inplannen', rand: '#3b82f6', icoon: CalendarDays },
  { id: 'gino', titel: 'Gino laten doen', rand: '#22c55e', icoon: Bot },
]
const OPEN_KEY = 'gino_prio_kolom_open'
const ROL_KEY = 'gino_prio_kolom_rol'
const lees = (k, std) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : std } catch { return std } }
const zet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* privé-venster */ } }
const kortDatum = (iso) => (iso === plusDagen(0) ? 'vandaag' : iso === plusDagen(1) ? 'morgen'
  : new Date(`${iso}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }))

export default function PrioKolom({ onSluit }) {
  const [taken, setTaken] = useState(null)
  const [secties, setSecties] = useState({})
  const [rol, setRol] = useState(() => lees(ROL_KEY, 'business'))
  const [open, setOpen] = useState(() => lees(OPEN_KEY, { doen: true, plannen: false, gino: false }))
  const [nieuw, setNieuw] = useState('')
  const [sleep, setSleep] = useState(null) // { taak, x, y, w }
  const [fout, setFout] = useState(null)
  const uid = useRef(null)

  const laad = useCallback(async () => {
    const { data } = await supabase.auth.getUser().then(r => r, () => ({ data: null }))
    uid.current = data?.user?.id || null
    if (!uid.current) return
    const [t, s] = await Promise.all([
      supabase.from('productivity_tasks').select(VELDEN).eq('coach_id', uid.current).eq('status', 'active')
        .order('created_at', { ascending: true }).then(r => r, e => ({ error: e })),
      supabase.from('productivity_sections').select('id, title').eq('coach_id', uid.current).then(r => r, e => ({ error: e })),
    ])
    if (t.error) { setFout('Laden mislukt'); return }
    setFout(null)
    setTaken((t.data || []).filter(hoortInPrios))
    setSecties(Object.fromEntries((s.data || []).map(x => [x.id, x.title])))
  }, [])
  useEffect(() => { laad() }, [laad])
  useEffect(() => {
    window.addEventListener(TAKEN_GEWIJZIGD, laad)
    return () => window.removeEventListener(TAKEN_GEWIJZIGD, laad)
  }, [laad])

  const wissel = (id) => setOpen(o => { const n = { ...o, [id]: !o[id] }; zet(OPEN_KEY, n); return n })
  const kiesRol = (r) => { setRol(r); zet(ROL_KEY, r) }

  // Iets schiet je binnen: Enter = in Nu doen (dagdeel van nu).
  const maak = async () => {
    const titel = nieuw.trim()
    if (!titel || !uid.current) return
    setNieuw('')
    const { data, error } = await supabase.from('productivity_tasks').insert({
      coach_id: uid.current, title: titel.slice(0, 200), status: 'active', kwadrant: 'doen', dagdeel: dagdeelNu(), prio_rol: rol,
    }).select(VELDEN).single().then(r => r, e => ({ error: e }))
    if (error) { console.error('Prio maken:', error); setNieuw(titel); setFout('Taak maken mislukt'); return }
    setFout(null)
    setTaken(o => [...(o || []), data])
    if (!open.doen) wissel('doen')
    try { window.dispatchEvent(new Event(TAKEN_GEWIJZIGD)) } catch { /* geen window */ }
  }

  const vinkAf = async (t) => {
    setTaken(o => (o || []).filter(x => x.id !== t.id))
    const { error } = await supabase.from('productivity_tasks')
      .update({ status: 'completed', completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', t.id)
      .then(r => r, e => ({ error: e }))
    if (error) { console.error('Prio afvinken:', error); setFout('Afvinken mislukt'); laad() }
  }

  // Slepen naar de week: pas na 6 px beweging; de week ziet waar je bent via het event.
  const startSleep = (e, t) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.target.closest('button')) return
    e.preventDefault()
    const r = e.currentTarget.getBoundingClientRect()
    const sx = e.clientX, sy = e.clientY
    let actief = false
    const stuur = (fase, ev) => window.dispatchEvent(new CustomEvent(TAAK_SLEEP_EVENT, { detail: { fase, x: ev.clientX, y: ev.clientY, taak: t } }))
    const beweeg = (ev) => {
      if (!actief && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return
      ev.preventDefault()
      actief = true
      setSleep({ taak: t, x: ev.clientX - (sx - r.left), y: ev.clientY - (sy - r.top), w: r.width })
      stuur('beweeg', ev)
    }
    const klaar = (ev) => {
      window.removeEventListener('pointermove', beweeg)
      window.removeEventListener('pointerup', klaar)
      window.removeEventListener('pointercancel', klaar)
      if (!actief) return
      setSleep(null)
      stuur(ev.type === 'pointerup' ? 'los' : 'weg', ev)
    }
    window.addEventListener('pointermove', beweeg, { passive: false })
    window.addEventListener('pointerup', klaar)
    window.addEventListener('pointercancel', klaar)
  }

  const mijn = (taken || []).filter(t => rolVan(t, secties) === rol)
  // Ingepland (dag + tijd) bovenaan op moment, daarna op datum en aanmaak.
  const sleutel = (t) => (isIngepland(t) ? `0 ${t.scheduled_date} ${t.scheduled_start_time}` : `1 ${datumVan(t) || '9'} ${t.created_at}`)
  const perVak = (id) => mijn.filter(t => kwadrantVan(t) === id).sort((a, b) => sleutel(a).localeCompare(sleutel(b)))
  const vandaag = plusDagen(0)

  const kaart = (t) => {
    const d = datumVan(t)
    return (
      <div key={t.id} onPointerDown={(e) => startSleep(e, t)} title="Sleep naar een tijd in de week" style={{
        display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 8px 8px 9px', marginBottom: 5, borderRadius: 10,
        background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', cursor: 'grab', touchAction: 'none',
        opacity: sleep?.taak.id === t.id ? 0.3 : 1,
      }}>
        <button type="button" onClick={() => vinkAf(t)} aria-label="Afvinken" title="Afvinken" style={{
          width: 17, height: 17, flexShrink: 0, marginTop: 1, borderRadius: '50%', border: '1.8px solid rgba(255,255,255,0.55)',
          background: 'transparent', padding: 0, cursor: 'pointer', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center',
        }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 800, color: '#fff', lineHeight: 1.3, overflowWrap: 'anywhere' }}>{t.title}</span>
        {isIngepland(t)
          ? <span title="Ingepland in de agenda" style={{ flexShrink: 0, fontSize: 11, fontWeight: 900, color: '#000', background: '#fff', borderRadius: 999, padding: '1px 7px' }}>{ingeplandLabel(t)}</span>
          : d && <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 900, color: d < vandaag ? '#ef4444' : d === vandaag ? '#22c55e' : 'rgba(255,255,255,0.55)' }}>{kortDatum(d)}</span>}
      </div>
    )
  }

  return (
    <div style={{
      width: 300, flexShrink: 0, height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column',
      borderLeft: '1px solid rgba(255,255,255,0.12)', paddingLeft: 12, boxSizing: 'border-box', userSelect: 'none', WebkitUserSelect: 'none',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 40, flexShrink: 0, borderBottom: '1px solid rgba(255,255,255,0.12)' }}>
        <span style={{ fontSize: 15, fontWeight: 900, color: '#fff' }}>Prio's</span>
        <div style={{ display: 'flex', gap: 2, padding: 2, borderRadius: 999, background: 'rgba(255,255,255,0.06)' }}>
          {ROLLEN.map(r => (
            <button key={r.id} type="button" onClick={() => kiesRol(r.id)} style={{
              height: 24, padding: '0 10px', borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5, fontWeight: 900,
              background: rol === r.id ? '#fff' : 'transparent', color: rol === r.id ? '#000' : 'rgba(255,255,255,0.65)',
            }}>{r.titel}</button>
          ))}
        </div>
        <span style={{ flex: 1 }} />
        <button type="button" onClick={onSluit} aria-label="Prio's sluiten" title="Prio's sluiten" style={{
          width: 28, height: 28, borderRadius: '50%', border: 'none', background: 'transparent', color: '#fff', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}><X size={15} strokeWidth={2.6} /></button>
      </div>

      {/* Iets schiet je binnen */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, flexShrink: 0 }}>
        <input value={nieuw} onChange={(e) => setNieuw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') maak() }}
          placeholder="Schiet je iets binnen? Enter" style={{
            flex: 1, minWidth: 0, height: 36, padding: '0 10px', borderRadius: 9, boxSizing: 'border-box',
            background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff',
            fontFamily: 'inherit', fontSize: 13, fontWeight: 800, outline: 'none', userSelect: 'text', WebkitUserSelect: 'text',
          }} />
        <button type="button" onClick={maak} disabled={!nieuw.trim()} aria-label="Toevoegen aan Nu doen" style={{
          width: 36, height: 36, borderRadius: 9, border: 'none', background: nieuw.trim() ? '#fff' : 'rgba(255,255,255,0.1)',
          color: nieuw.trim() ? '#000' : 'rgba(255,255,255,0.5)', cursor: nieuw.trim() ? 'pointer' : 'default',
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        }}><Plus size={17} strokeWidth={3} /></button>
      </div>
      {fout && <div style={{ fontSize: 12, fontWeight: 800, color: '#ef4444', marginTop: 6 }}>{fout}</div>}

      <div className="gk-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', marginTop: 10, paddingRight: 2 }}>
        {taken === null && <div style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.5)', padding: '8px 0' }}>Laden…</div>}
        {taken !== null && VAKKEN.map(v => {
          const lijst = perVak(v.id)
          const isOpen = !!open[v.id]
          const Icoon = v.icoon
          return (
            <div key={v.id} style={{ marginBottom: 8 }}>
              <button type="button" onClick={() => wissel(v.id)} aria-expanded={isOpen} style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 7, height: 34, padding: '0 4px', border: 'none', background: 'none',
                cursor: 'pointer', fontFamily: 'inherit', color: '#fff',
              }}>
                {isOpen ? <ChevronDown size={14} strokeWidth={3} /> : <ChevronRight size={14} strokeWidth={3} />}
                <Icoon size={15} strokeWidth={2.6} color={v.rand} />
                <span style={{ fontSize: 14, fontWeight: 900 }}>{v.titel}</span>
                <span style={{ flex: 1 }} />
                <span style={{ fontSize: 13, fontWeight: 900, color: lijst.length ? '#fff' : 'rgba(255,255,255,0.4)' }}>{lijst.length}</span>
              </button>
              {isOpen && (
                <div style={{ paddingTop: 2 }}>
                  {lijst.map(kaart)}
                  {!lijst.length && <div style={{ fontSize: 12.5, fontWeight: 700, color: 'rgba(255,255,255,0.45)', padding: '4px 6px 6px' }}>Leeg</div>}
                </div>
              )}
            </div>
          )
        })}
        {taken !== null && (
          <div style={{ fontSize: 12, fontWeight: 700, color: 'rgba(255,255,255,0.45)', lineHeight: 1.45, padding: '6px 4px 12px' }}>
            Sleep een kaart naar een tijd in de week om hem in te plannen.
          </div>
        )}
      </div>

      {/* Kaart onder de muis tijdens het slepen */}
      {sleep && createPortal(
        <div style={{
          position: 'fixed', left: sleep.x, top: sleep.y, width: sleep.w, zIndex: 2147483300, pointerEvents: 'none', boxSizing: 'border-box',
          display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 10, background: '#111', border: '1.5px solid #fff',
          boxShadow: '0 16px 40px rgba(0,0,0,0.7)', transform: 'rotate(-1.5deg)',
        }}>
          <span style={{ fontSize: 13, fontWeight: 900, color: '#fff' }}>{sleep.taak.title}</span>
        </div>,
        document.body,
      )}
    </div>
  )
}

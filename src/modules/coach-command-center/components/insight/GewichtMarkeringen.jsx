// src/modules/coach-command-center/components/insight/GewichtMarkeringen.jsx
//
// Markeringen in de gewichtsgrafiek (30 nov 2026, Kersten): zag het gewicht er
// raar uit omdat iemand ziek was, op vakantie, of omdat de macro's veranderden,
// dan wil je dat later terugzien op de lijn.
//   - Gebeurtenissen: client_gebeurtenissen (coach zet ze, hier).
//   - Macro-aanpassingen: client_macro_historie (trigger op clients).
// MarkeringenBalk = de regel onder de grafiek om ze toe te voegen en weg te halen;
// de lijst voor de grafiek komt uit useGewichtMarkeringen (gewichtMarkeringen.js).

import { useState } from 'react'
import { SOORTEN, soortVan, lokaalIso, kortDatum } from './gewichtMarkeringen.js'
import { Plus, X } from 'lucide-react'

const veld = {
  height: 34, padding: '0 0.55rem', borderRadius: 9, boxSizing: 'border-box',
  background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)',
  color: '#fff', fontSize: '0.8rem', fontWeight: 800, fontFamily: 'inherit', outline: 'none', colorScheme: 'dark',
}

export function MarkeringenBalk({ db, clientId, gebeurtenissen, onGewijzigd, isMobile }) {
  const [open, setOpen] = useState(false)
  const [soort, setSoort] = useState('ziek')
  const [van, setVan] = useState(() => lokaalIso(new Date()))
  const [tot, setTot] = useState('')
  const [notitie, setNotitie] = useState('')
  const [bezig, setBezig] = useState(false)

  const bewaar = async () => {
    if (bezig || !van) return
    setBezig(true)
    const { error } = await db.supabase.from('client_gebeurtenissen').insert({
      client_id: clientId, van, tot: tot && tot >= van ? tot : null, soort, notitie: notitie.trim() || null,
    }).then(r => r, e => ({ error: e }))
    setBezig(false)
    if (error) { alert(`Opslaan mislukt: ${error.message || error}`); return }
    setOpen(false); setNotitie(''); setTot('')
    onGewijzigd?.()
  }
  const weg = async (id) => {
    if (!window.confirm('Deze markering weghalen?')) return
    await db.supabase.from('client_gebeurtenissen').delete().eq('id', id).then(r => r, () => null)
    onGewijzigd?.()
  }

  return (
    <div style={{ padding: isMobile ? '0 0.75rem 0.6rem' : '0 1rem 0.7rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {[...gebeurtenissen].reverse().slice(0, 8).map(g => {
          const s = soortVan(g.soort)
          return (
            <span key={g.id} title={g.notitie || s.label} style={{
              display: 'inline-flex', alignItems: 'center', gap: 5, maxWidth: '100%', height: 28, padding: '0 4px 0 9px', borderRadius: 999,
              background: 'rgba(255,255,255,0.05)', border: `1px solid ${s.kleur}55`, fontSize: '0.74rem', fontWeight: 800, color: '#fff',
            }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: s.kleur, flexShrink: 0 }} />
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {kortDatum(String(g.van).slice(0, 10))}{g.tot ? `–${kortDatum(String(g.tot).slice(0, 10))}` : ''} · {s.label.split(' / ')[0]}{g.notitie ? ` · ${g.notitie}` : ''}
              </span>
              <button onClick={() => weg(g.id)} aria-label="Weghalen" style={{ width: 20, height: 20, padding: 0, border: 'none', background: 'transparent', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <X size={12} strokeWidth={3} />
              </button>
            </span>
          )
        })}
        {!open && (
          <button onClick={() => setOpen(true)} style={{
            display: 'inline-flex', alignItems: 'center', gap: 4, height: 28, padding: '0 10px', borderRadius: 999,
            background: 'transparent', border: '1px solid rgba(255,255,255,0.2)', color: '#fff',
            fontSize: '0.74rem', fontWeight: 900, fontFamily: 'inherit', cursor: 'pointer',
          }}><Plus size={12} strokeWidth={3} /> Markering</button>
        )}
      </div>
      {open && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 8 }}>
          <select value={soort} onChange={e => setSoort(e.target.value)} style={veld}>
            {SOORTEN.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <input type="date" value={van} onChange={e => setVan(e.target.value)} style={veld} aria-label="Van" />
          <span style={{ fontSize: '0.74rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)' }}>t/m</span>
          <input type="date" value={tot} min={van} onChange={e => setTot(e.target.value)} style={veld} aria-label="Tot en met (leeg = één dag)" />
          <input value={notitie} onChange={e => setNotitie(e.target.value)} placeholder="Notitie (optioneel)" style={{ ...veld, flex: '1 1 160px', minWidth: 0 }}
            onKeyDown={e => { if (e.key === 'Enter') bewaar() }} />
          <button onClick={bewaar} disabled={bezig} style={{ ...veld, background: '#fff', color: '#0a0a0a', border: '1px solid #fff', fontWeight: 900, cursor: 'pointer', opacity: bezig ? 0.6 : 1 }}>Opslaan</button>
          <button onClick={() => setOpen(false)} aria-label="Annuleren" style={{ ...veld, width: 34, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><X size={14} /></button>
        </div>
      )}
    </div>
  )
}

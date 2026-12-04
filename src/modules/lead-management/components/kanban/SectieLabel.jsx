// src/modules/lead-management/components/kanban/SectieLabel.jsx
// Label bovenaan een kanban-kolom (4 dec 2026): Gino zet het erbij als hij
// een lijst klaarzet (tabel lead_sectie_label, zie sectie-label.sql). Kop
// groot en wit, daaronder wat hij heeft nagekeken. Wegklikken onthoudt dit
// apparaat per label; een nieuw label van Gino verschijnt gewoon weer.
import { useState } from 'react'
import { Sparkles, X, ChevronDown, ChevronUp } from 'lucide-react'

const WEG_SLEUTEL = 'leadSectieLabelWeg'
const leesWeg = () => { try { return new Set(JSON.parse(localStorage.getItem(WEG_SLEUTEL) || '[]')) } catch { return new Set() } }

const wanneer = (l) => {
  const tijd = new Date(l.gemaakt_op)
  const gemaakt = tijd.toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  if (!l.voor_datum) return `Gino · ${gemaakt}`
  const voor = new Date(`${l.voor_datum}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })
  return `Voor ${voor} · Gino · ${gemaakt}`
}

export default function SectieLabel({ label, kleur = '#0ea5e9' }) {
  const [weg, setWeg] = useState(leesWeg)
  const [open, setOpen] = useState(false)
  if (!label || weg.has(label.id)) return null
  const regels = (Array.isArray(label.regels) ? label.regels : []).map(String).filter(r => r.trim())
  const zichtbaar = open ? regels : regels.slice(0, 3)
  const verberg = () => {
    const nieuw = new Set(weg).add(label.id)
    setWeg(nieuw)
    try { localStorage.setItem(WEG_SLEUTEL, JSON.stringify([...nieuw].slice(-50))) } catch { /* privémodus */ }
  }
  return (
    <div style={{
      margin: '0.5rem 0.5rem 0', padding: '0.7rem 0.75rem', borderRadius: 12,
      background: `linear-gradient(180deg, ${kleur}2e, ${kleur}12)`, border: `1.5px solid ${kleur}`,
      boxShadow: `0 0 14px ${kleur}33`, flexShrink: 0,
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <Sparkles size={16} strokeWidth={2.6} color={kleur} style={{ flexShrink: 0, marginTop: 2 }} />
        <div style={{ flex: 1, minWidth: 0, fontSize: '0.95rem', fontWeight: 900, color: '#fff', lineHeight: 1.3, overflowWrap: 'anywhere' }}>{label.kop}</div>
        <button type="button" onClick={verberg} aria-label="Label wegklikken" title="Wegklikken" style={{
          width: 24, height: 24, flexShrink: 0, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.25)', border: 'none', borderRadius: 6, color: '#fff', cursor: 'pointer', touchAction: 'manipulation',
        }}><X size={13} strokeWidth={3} /></button>
      </div>
      {zichtbaar.length > 0 && (
        <ul style={{ margin: '0.45rem 0 0', padding: '0 0 0 1.5rem', display: 'flex', flexDirection: 'column', gap: 3 }}>
          {zichtbaar.map((r, i) => (
            <li key={i} style={{ fontSize: '0.8rem', fontWeight: 800, color: '#fff', lineHeight: 1.4, overflowWrap: 'anywhere' }}>{r}</li>
          ))}
        </ul>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: '0.45rem' }}>
        <span style={{ flex: 1, minWidth: 0, fontSize: '0.68rem', fontWeight: 800, color: 'rgba(255,255,255,0.65)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{wanneer(label)}</span>
        {regels.length > 3 && (
          <button type="button" onClick={() => setOpen(o => !o)} style={{
            display: 'inline-flex', alignItems: 'center', gap: 3, padding: 0, background: 'none', border: 'none',
            color: '#fff', fontSize: '0.72rem', fontWeight: 900, cursor: 'pointer', fontFamily: 'inherit',
          }}>{open ? <>Minder <ChevronUp size={12} /></> : <>+{regels.length - 3} meer <ChevronDown size={12} /></>}</button>
        )}
      </div>
    </div>
  )
}

// src/modules/lead-management/components/kanban/SectieLabel.jsx
// Label bovenaan een kanban-kolom (4 dec 2026): Gino zet het erbij als hij
// een lijst klaarzet (tabel lead_sectie_label, zie sectie-label.sql). Kop
// groot en wit, daaronder wat hij heeft nagekeken. Wegklikken onthoudt dit
// apparaat per label; een nieuw label van Gino verschijnt gewoon weer.
// `anker`: hetzelfde bericht klein uitgeklapt onder de knop ✨ in de kolomkop
// (ook na wegklikken). Geen scherm eroverheen: je kunt gewoon doorwerken;
// klik ernaast, Esc of scrollen sluit hem.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from '../../../../client/paginaPortal'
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

export default function SectieLabel({ label, kleur = '#0ea5e9', anker = null, onClose = null }) {
  const inVenster = !!anker
  const [weg, setWeg] = useState(leesWeg)
  const [open, setOpen] = useState(false)
  const pop = useRef(null)
  useEffect(() => {
    if (!anker) return
    const buiten = (e) => { if (pop.current && !pop.current.contains(e.target) && !e.target.closest?.('[data-gino-knop]')) onClose?.() }
    const esc = (e) => { if (e.key === 'Escape') onClose?.() }
    const scroll = (e) => { if (!pop.current?.contains(e.target)) onClose?.() }
    document.addEventListener('mousedown', buiten)
    document.addEventListener('keydown', esc)
    window.addEventListener('scroll', scroll, true)
    return () => {
      document.removeEventListener('mousedown', buiten)
      document.removeEventListener('keydown', esc)
      window.removeEventListener('scroll', scroll, true)
    }
  }, [anker, onClose])
  if (!label || (!inVenster && weg.has(label.id))) return null
  const regels = (Array.isArray(label.regels) ? label.regels : []).map(String).filter(r => r.trim())
  const zichtbaar = open || inVenster ? regels : regels.slice(0, 3)
  const verberg = () => {
    const nieuw = new Set(weg).add(label.id)
    setWeg(nieuw)
    try { localStorage.setItem(WEG_SLEUTEL, JSON.stringify([...nieuw].slice(-50))) } catch { /* privémodus */ }
  }
  const blok = (
    <div style={{
      margin: inVenster ? 0 : '0.5rem 0.5rem 0', padding: '0.7rem 0.75rem', borderRadius: 12,
      background: `linear-gradient(180deg, ${kleur}2e, ${kleur}12)`, border: `1.5px solid ${kleur}`,
      boxShadow: `0 0 14px ${kleur}33`, flexShrink: 0,
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <Sparkles size={16} strokeWidth={2.6} color={kleur} style={{ flexShrink: 0, marginTop: 2 }} />
        <div style={{ flex: 1, minWidth: 0, fontSize: '0.95rem', fontWeight: 900, color: '#fff', lineHeight: 1.3, overflowWrap: 'anywhere' }}>{label.kop}</div>
        <button type="button" onClick={inVenster ? onClose : verberg} aria-label={inVenster ? 'Sluiten' : 'Label wegklikken'} title={inVenster ? 'Sluiten' : 'Wegklikken'} style={{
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
        {!inVenster && regels.length > 3 && (
          <button type="button" onClick={() => setOpen(o => !o)} style={{
            display: 'inline-flex', alignItems: 'center', gap: 3, padding: 0, background: 'none', border: 'none',
            color: '#fff', fontSize: '0.72rem', fontWeight: 900, cursor: 'pointer', fontFamily: 'inherit',
          }}>{open ? <>Minder <ChevronUp size={12} /></> : <>+{regels.length - 3} meer <ChevronDown size={12} /></>}</button>
        )}
      </div>
    </div>
  )
  if (!inVenster) return blok
  // Onder de knop, rechts uitgelijnd met de knop, binnen het scherm gehouden.
  const breedte = Math.min(360, window.innerWidth - 16)
  const links = Math.max(8, Math.min(anker.right - breedte, window.innerWidth - breedte - 8))
  return createPortal(
    <div ref={pop} style={{
      position: 'fixed', top: anker.bottom + 6, left: links, width: breedte, zIndex: 2147483000,
      maxHeight: `calc(100vh - ${Math.round(anker.bottom + 20)}px)`, overflowY: 'auto',
      background: '#0a0a0a', borderRadius: 12, boxShadow: '0 12px 32px rgba(0,0,0,0.65)',
      animation: 'ginoPopIn 0.12s ease-out',
    }}>
      {blok}
      <style>{'@keyframes ginoPopIn { from { opacity: 0; transform: translateY(-4px) } to { opacity: 1; transform: none } }'}</style>
    </div>,
    document.body
  )
}

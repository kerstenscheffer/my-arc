// src/modules/workout/components/TypGetal.jsx
//
// Gedeeld door TrainingToevoegen (run inplannen) en CardioLogBlad (loggen).

import { useState } from 'react'

// Een getal dat je kunt aantikken en typen (18 nov 2026); de plus en min ernaast
// blijven werken. Tijdens het typen houdt het veld zijn eigen tekst vast, zodat
// je een komma of een leeg veld kunt hebben; bij verlaten wordt het een getal.
export default function TypGetal({ waarde, onZet, decimaal = false, leeg = '', stijl, label }) {
  const [tekst, setTekst] = useState(null) // null = niet aan het typen
  const toon = tekst !== null ? tekst : (Number(waarde) > 0 ? String(waarde).replace('.', ',') : leeg)
  const klaar = () => {
    if (tekst === null) return
    const n = parseFloat(String(tekst).replace(',', '.'))
    if (Number.isFinite(n)) onZet(n); else if (decimaal) onZet(0)
    setTekst(null)
  }
  return (
    <input
      value={toon} aria-label={label}
      inputMode={decimaal ? 'decimal' : 'numeric'}
      onFocus={e => { setTekst(Number(waarde) > 0 ? String(waarde).replace('.', ',') : ''); const el = e.currentTarget; setTimeout(() => { try { el.select() } catch { /* niet erg */ } }, 0) }}
      onChange={e => setTekst(e.target.value.replace(decimaal ? /[^0-9.,]/g : /[^0-9]/g, '').slice(0, 5))}
      onBlur={klaar}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      style={{ ...stijl, width: 64, minWidth: 0, padding: 0, background: 'transparent', border: 'none', outline: 'none', fontFamily: 'inherit', borderBottom: tekst !== null ? '2px solid #fff' : '2px solid transparent' }}
    />
  )
}

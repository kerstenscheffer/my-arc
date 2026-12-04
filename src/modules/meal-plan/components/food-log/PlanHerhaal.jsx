// src/modules/meal-plan/components/food-log/PlanHerhaal.jsx
//
// Inplannen op meer dan één dag (4 dec 2026, Kersten: "zelfde als met
// wisselen: meerdere dagen, wekelijks"). Staat bovenin het logvenster als het
// in de planstand open is; wat je daarna inplant, landt op alle gekozen dagen
// (SmartLoggingService.planDatums). Telt pas mee als je op Gegeten tikt.
import { Repeat } from 'lucide-react'
import { herhaalDatums, plus, dagKort } from './herhaalDatums'

export default function PlanHerhaal({ planDatum, waarde, onChange, isMobile }) {
  const zij = isMobile ? '1rem' : '1.25rem'
  const dagNaam = new Date(`${planDatum}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })
  const pil = (aan) => ({
    flexShrink: 0, height: 36, padding: '0 0.8rem', borderRadius: 999, fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 900,
    cursor: 'pointer', touchAction: 'manipulation', whiteSpace: 'nowrap',
    background: aan ? '#fff' : 'transparent', color: aan ? '#0a0a0a' : '#fff', border: aan ? 'none' : '1px solid rgba(255,255,255,0.25)',
  })
  const keuzes = [
    ['een', `Alleen ${dagKort(planDatum)}`],
    ['dagen7', '7 dagen'],
    ['wekelijks', `Elke ${dagKort(planDatum)}`],
    ['kies', 'Kies dagen'],
  ]
  const komende = Array.from({ length: 13 }, (_, i) => plus(planDatum, i + 1))
  const aantal = herhaalDatums(planDatum, waarde).length

  return (
    <div style={{ margin: `0 ${zij} 0.6rem` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.88rem', fontWeight: 900, color: '#fff', marginBottom: 6 }}>
        <Repeat size={15} strokeWidth={2.8} />
        Inplannen vanaf {dagNaam}
      </div>
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none' }}>
        {keuzes.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={waarde.soort === id} onClick={() => onChange({ ...waarde, soort: id })} style={pil(waarde.soort === id)}>{label}</button>
        ))}
      </div>
      {waarde.soort === 'wekelijks' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8 }}>
          {[2, 4, 8, 12].map(w => (
            <button key={w} type="button" aria-pressed={waarde.weken === w} onClick={() => onChange({ ...waarde, weken: w })} style={{ ...pil(waarde.weken === w), height: 32 }}>{w} weken</button>
          ))}
        </div>
      )}
      {waarde.soort === 'kies' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {komende.map(d => {
            const aan = (waarde.dagen || []).includes(d)
            return (
              <button key={d} type="button" aria-pressed={aan}
                onClick={() => onChange({ ...waarde, dagen: aan ? waarde.dagen.filter(x => x !== d) : [...(waarde.dagen || []), d] })}
                style={{ ...pil(aan), height: 32, padding: '0 0.65rem' }}>
                {new Date(`${d}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric' }).replace('.', '')}
              </button>
            )
          })}
        </div>
      )}
      <div style={{ marginTop: 6, fontSize: '0.78rem', fontWeight: 800, color: '#f59e0b' }}>
        {aantal > 1 ? `Komt op ${aantal} dagen` : 'Komt op 1 dag'} · telt pas mee als je hem eet
      </div>
    </div>
  )
}

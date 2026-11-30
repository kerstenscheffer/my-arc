// src/modules/coach-command-center/components/insight/gewichtMarkeringen.js
// Data voor de markeringen in de gewichtsgrafiek (zie GewichtMarkeringen.jsx).
import { useCallback, useEffect, useState } from 'react'

export const SOORTEN = [
  { id: 'ziek', label: 'Ziek', kleur: '#ef4444' },
  { id: 'vakantie', label: 'Vakantie', kleur: '#38bdf8' },
  { id: 'feest', label: 'Feest / uit eten', kleur: '#a855f7' },
  { id: 'blessure', label: 'Blessure', kleur: '#f59e0b' },
  { id: 'stress', label: 'Stress / slecht geslapen', kleur: '#f59e0b' },
  { id: 'anders', label: 'Anders', kleur: '#ffffff' },
]
export const soortVan = (id) => SOORTEN.find(x => x.id === id) || SOORTEN[SOORTEN.length - 1]
export const lokaalIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const kortDatum = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('nl-NL')

export function useGewichtMarkeringen(db, clientId) {
  const [gebeurtenissen, setGebeurtenissen] = useState([])
  const [macros, setMacros] = useState([])
  const laad = useCallback(() => {
    if (!db?.supabase || !clientId) return
    db.supabase.from('client_gebeurtenissen').select('id, van, tot, soort, notitie')
      .eq('client_id', clientId).order('van', { ascending: true })
      .then(({ data }) => setGebeurtenissen(data || []), () => setGebeurtenissen([]))
    db.supabase.from('client_macro_historie').select('geldig_vanaf, target_calories, target_protein, target_carbs, target_fat')
      .eq('client_id', clientId).order('geldig_vanaf', { ascending: true })
      .then(({ data }) => setMacros(data || []), () => setMacros([]))
  }, [db, clientId])
  useEffect(() => {
    laad()
    const bijgewerkt = (e) => { if (!e?.detail?.clientId || e.detail.clientId === clientId) laad() }
    window.addEventListener('myarc:macros-gewijzigd', bijgewerkt)
    return () => window.removeEventListener('myarc:macros-gewijzigd', bijgewerkt)
  }, [laad, clientId])

  // Macro-wijziging: alleen als de kcal echt anders is dan de rij ervoor.
  const macroMarks = []
  macros.forEach((r, i) => {
    const vorige = macros[i - 1]
    const kcal = Math.round(Number(r.target_calories) || 0)
    // De beginrij (2000-01-01) is geen wijziging, alleen het vergelijkpunt.
    if (String(r.geldig_vanaf) < '2001' || !kcal || (vorige && Math.round(Number(vorige.target_calories) || 0) === kcal)) return
    const datum = lokaalIso(new Date(r.geldig_vanaf))
    const verschil = vorige ? kcal - Math.round(Number(vorige.target_calories) || 0) : null
    macroMarks.push({
      datum, soort: 'macro', kleur: '#ffffff',
      kort: `${fmt(kcal)} kcal`,
      tekst: `Macro's: ${fmt(kcal)} kcal${verschil ? ` (${verschil > 0 ? '+' : ''}${fmt(verschil)})` : ''} · E${fmt(r.target_protein)} K${fmt(r.target_carbs)} V${fmt(r.target_fat)}`,
    })
  })
  const eventMarks = gebeurtenissen.map(g => {
    const s = soortVan(g.soort)
    return {
      id: g.id, datum: String(g.van).slice(0, 10), tot: g.tot ? String(g.tot).slice(0, 10) : null,
      soort: g.soort, kleur: s.kleur, kort: s.label.split(' / ')[0],
      tekst: `${s.label}${g.notitie ? `: ${g.notitie}` : ''}`,
    }
  })
  return { markeringen: [...macroMarks, ...eventMarks], gebeurtenissen, laad }
}


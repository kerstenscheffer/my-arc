// src/modules/meal-plan/utils/macroHistorie.js
//
// Macro-doelen per datum (30 nov 2026, Kersten). Past de coach de macro's aan,
// dan moet een eerdere dag nog gemeten worden tegen het doel van toen, anders
// lijkt het alsof de klant de rest van de week te veel at.
// Bron: client_macro_historie, gevuld door een trigger op clients
// (supabase/macro-historie.sql). Elke rij geldt vanaf `geldig_vanaf`.
//
//   const doelOp = useMacroHistorie(db, clientId)
//   doelOp('2026-11-25', targets) → { calories, protein, carbs, fat }
//
// Vandaag en later, of zonder historie: gewoon de huidige targets.

import { useCallback, useEffect, useState } from 'react'

const lokaalIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function useMacroHistorie(db, clientId) {
  const [rijen, setRijen] = useState(null)
  useEffect(() => {
    setRijen(null)
    if (!db?.supabase || !clientId) return
    let weg = false
    const lees = () => db.supabase.from('client_macro_historie')
      .select('geldig_vanaf, target_calories, target_protein, target_carbs, target_fat')
      .eq('client_id', clientId).order('geldig_vanaf', { ascending: true })
      .then(({ data }) => { if (!weg) setRijen(data || []) }, () => { if (!weg) setRijen([]) })
    lees()
    const bijgewerkt = (e) => { if (!e?.detail?.clientId || e.detail.clientId === clientId) lees() }
    window.addEventListener('myarc:macros-gewijzigd', bijgewerkt)
    return () => { weg = true; window.removeEventListener('myarc:macros-gewijzigd', bijgewerkt) }
  }, [db, clientId])

  return useCallback((iso, huidig = {}) => {
    const k = String(iso || '').slice(0, 10)
    if (!rijen?.length || !k || k >= lokaalIso(new Date())) return huidig
    // Laatste rij die vóór het einde van die dag (lokale tijd) inging.
    const eind = new Date(`${k}T23:59:59`).getTime()
    let rij = null
    for (const r of rijen) { if (new Date(r.geldig_vanaf).getTime() <= eind) rij = r; else break }
    if (!rij || !(Number(rij.target_calories) > 0)) return huidig
    return {
      ...huidig,
      calories: Number(rij.target_calories),
      protein: rij.target_protein != null ? Number(rij.target_protein) : huidig.protein,
      carbs: rij.target_carbs != null ? Number(rij.target_carbs) : huidig.carbs,
      fat: rij.target_fat != null ? Number(rij.target_fat) : huidig.fat,
    }
  }, [rijen])
}

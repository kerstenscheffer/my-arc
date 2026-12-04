// src/modules/lead-management/components/kanban/useSectieLabels.js
// Labels van Gino per kolom (tabel lead_sectie_label), zie SectieLabel.jsx.
import { useEffect, useState } from 'react'
import zichtbaarPollen from '../../../../utils/zichtbaarPollen'

// Nieuwste label per kolom, elke 5 minuten bijgewerkt zolang het bord in beeld is.
export function useSectieLabels(supabase) {
  const [labels, setLabels] = useState({})
  useEffect(() => {
    if (!supabase) return
    let weg = false
    const haal = () => supabase.from('lead_sectie_label')
      .select('id, sectie_id, voor_datum, kop, regels, gemaakt_op')
      .gte('gemaakt_op', new Date(Date.now() - 14 * 864e5).toISOString())
      .order('gemaakt_op', { ascending: false }).limit(50)
      .then(({ data, error }) => {
        if (weg || error || !Array.isArray(data)) return
        const per = {}
        for (const l of data) if (!per[l.sectie_id]) per[l.sectie_id] = l
        setLabels(per)
      }, () => null)
    haal()
    const stop = zichtbaarPollen(haal, 5 * 60 * 1000)
    return () => { weg = true; stop() }
  }, [supabase])
  return labels
}

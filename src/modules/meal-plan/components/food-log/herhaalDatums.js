// src/modules/meal-plan/components/food-log/herhaalDatums.js
// Datums voor inplannen op meerdere dagen (zie PlanHerhaal.jsx).
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const plus = (dag, n) => { const d = new Date(`${dag}T12:00:00`); d.setDate(d.getDate() + n); return iso(d) }
export const dagKort = (dag) => new Date(`${dag}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'short' }).replace('.', '')

// Alle datums waarop de maaltijd moet komen, de startdag inbegrepen.
export function herhaalDatums(start, h) {
  if (!start || !h) return [start]
  if (h.soort === 'dagen7') return Array.from({ length: 7 }, (_, i) => plus(start, i))
  if (h.soort === 'wekelijks') return Array.from({ length: Math.max(1, h.weken || 4) }, (_, i) => plus(start, i * 7))
  if (h.soort === 'kies') return [...new Set([start, ...(h.dagen || [])])].sort()
  return [start]
}


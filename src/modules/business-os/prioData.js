// src/modules/business-os/prioData.js
//
// Gedeelde regels van Prioriteiten (4 dec 2026): de matrix (PrioriteitenMatrix)
// en de Prio's-kolom naast de week (PrioKolom) delen vakken, dagdelen en rollen.

// Nu doen verdeeld over de dag (12 nov 2026), kolom productivity_tasks.dagdeel.
export const DAGDELEN = [
  { id: 'ochtend', titel: 'Ochtend', tijd: '06–12', van: 6, tot: 12 },
  { id: 'middag', titel: 'Middag', tijd: '12–18', van: 12, tot: 18 },
  { id: 'avond', titel: 'Avond', tijd: '18–24', van: 18, tot: 24 },
]
export const dagdeelNu = () => { const u = new Date().getHours(); return DAGDELEN.find(d => u >= d.van && u < d.tot)?.id || null }
export const VELDEN = 'id, title, description, priority, deadline, scheduled_date, scheduled_start_time, recurrence_active, section_id, kwadrant, dagdeel, gino_opdracht, gino_status, gino_resultaat, gino_klaar_at, gino_gesprek, prio_rol, created_at'

export const dagIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const plusDagen = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return dagIso(d) }
export const isBelofte = (t) => /^belofte/i.test(t.title || '')

// Vroegste van deadline en scheduled_date.
export const datumVan = (t) => [t.deadline, t.scheduled_date].filter(Boolean).sort()[0] || null

export function voorlopig(t) {
  const prio = t.priority || 'medium'
  const d = datumVan(t)
  const spoed = !!d && d <= plusDagen(2)
  if (prio === 'high') return spoed ? 'doen' : 'plannen'
  if (prio === 'medium') return 'plannen'
  return spoed ? 'gino' : 'weg'
}
// Met een tijd in de agenda (4 dec 2026) = ingepland: staat in Inplannen, tenzij
// hij bewust ergens anders heen is gezet (Nu doen, Gino, Weg, Uitgepland).
export const isIngepland = (t) => !!t.scheduled_start_time && !!t.scheduled_date && !isBelofte(t)
export const kwadrantVan = (t) => (isIngepland(t) && (!t.kwadrant || t.kwadrant === 'plannen') ? 'plannen' : t.kwadrant || voorlopig(t))
// Bijv. 'vr 5 dec 13:00'
// Welke taken horen in Prioriteiten: geen herhaalblokken, en een taak met een tijd
// in de agenda alleen als hij uit Prioriteiten komt (heeft een kwadrant). Losse
// agendablokken (leeg vak gevuld, Gino) blijven erbuiten, anders wordt het te vol.
export const hoortInPrios = (t) => !t.recurrence_active && (!t.scheduled_start_time || isBelofte(t) || !!t.kwadrant)
export const ingeplandLabel = (t) => {
  const d = new Date(`${t.scheduled_date}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '')
  return `${d} ${String(t.scheduled_start_time).slice(0, 5)}`
}

// Business / Manager (24 nov 2026), kolom productivity_tasks.prio_rol.
// Business = trekt de business vooruit, Manager = klanten goed helpen.
// Leeg: beloftes en coaching-secties zijn Manager, de rest Business.
export const ROLLEN = [{ id: 'business', titel: 'Business' }, { id: 'manager', titel: 'Manager' }]
export const rolVan = (t, secties) => t.prio_rol
  || (isBelofte(t) || /coach|belofte|klant/i.test((t.section_id && secties[t.section_id]) || '') ? 'manager' : 'business')


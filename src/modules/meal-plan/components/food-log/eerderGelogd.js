// src/modules/meal-plan/components/food-log/eerderGelogd.js
//
// Zoekt iemand "pasta bolognese" en logde hij eerder "Spaghetti bolognese",
// dan is dat het waarschijnlijkst wat hij zoekt (Kersten, 1 dec 2026). Deze
// helpers halen de eigen logs op die op de zoekwoorden lijken en zetten de
// beste bovenaan, met de portie van toen.

const STOPWOORDEN = new Set(['met', 'en', 'van', 'de', 'het', 'een', 'op', 'in', 'zonder', 'and', 'with', 'the'])

export const normaliseer = (t) => String(t || '')
  .toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()

export const zoekwoorden = (query) => [...new Set(
  normaliseer(query).split(' ').filter(w => w.length >= 3 && !STOPWOORDEN.has(w)),
)]

// Hoeveel van de zoekwoorden komen terug in de naam? 0..1.
// Voorvoegsel telt mee: "bolo" vindt "bolognese", "aardbei" vindt "aardbeien".
export function score(naam, woorden) {
  if (!woorden.length) return 0
  const n = normaliseer(naam)
  const naamWoorden = n.split(' ')
  const raak = woorden.filter(w =>
    n.includes(w) || naamWoorden.some(nw => nw.length >= 4 && w.startsWith(nw)),
  ).length
  return raak / woorden.length
}

// Logs groeperen per naam (vaakst + laatst), scoren en de beste paar terug.
// Eén zoekwoord moet raak zijn; bij meer woorden minstens de helft.
export function rangschik(logs, query, max = 3) {
  const woorden = zoekwoorden(query)
  if (!woorden.length) return []
  const perNaam = new Map()
  ;(logs || []).forEach(l => {
    const key = normaliseer(l.meal_name)
    if (!key) return
    const bestaand = perNaam.get(key)
    if (!bestaand) { perNaam.set(key, { ...l, count: 1 }); return }
    bestaand.count++
    if (new Date(l.consumed_at) > new Date(bestaand.consumed_at)) Object.assign(bestaand, l, { count: bestaand.count })
  })
  const drempel = woorden.length === 1 ? 1 : 0.5
  return [...perNaam.values()]
    .map(l => ({ ...l, _score: score(l.meal_name, woorden) }))
    .filter(l => l._score >= drempel)
    .sort((a, b) => (b._score - a._score) || (b.count - a.count) || (new Date(b.consumed_at) - new Date(a.consumed_at)))
    .slice(0, max)
}

// Eigen logs van het afgelopen jaar waarin minstens één zoekwoord staat.
export async function haalEerderGelogd(supabase, clientId, query) {
  const woorden = zoekwoorden(query)
  if (!supabase || !clientId || !woorden.length) return []
  const sinds = new Date(Date.now() - 365 * 86400000).toISOString()
  const { data, error } = await supabase
    .from('consumed_meals')
    .select('*')
    .eq('client_id', clientId)
    .gte('consumed_at', sinds)
    .or(woorden.map(w => `meal_name.ilike.%${w}%`).join(','))
    .order('consumed_at', { ascending: false })
    .limit(300)
  if (error) { console.warn('Eerder gelogd zoeken mislukt:', error.message); return [] }
  return rangschik(data, query)
}

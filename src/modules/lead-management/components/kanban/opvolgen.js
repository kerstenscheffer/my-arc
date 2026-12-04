// src/modules/lead-management/components/kanban/opvolgen.js
//
// Wie moet vandaag opgevolgd worden? (4 dec 2026, Kersten)
// Leads blijven in hun eigen sectie, maar krijgen een gouden bolletje zodra
// ze in een lopende sectie te lang niets van je gehoord hebben. De Insta-knop
// zet dan het opvolgbericht op het klembord in plaats van de groet.
//
// "Laatste activiteit" = last_touched: die stempelt elke wijziging aan de lead
// (reactie +1, opvolging, verplaatsen). Zonder stempel telt de aanmaakdatum.

const DAG = 86400000

// Per soort sectie: na hoeveel dagen stilte opvolgen, en met welk bericht.
// {naam} wordt de voornaam (of weggelaten als die er niet is).
const REGELS = [
  { id: 'menu',     test: t => t.includes('mijn menu'),          dagen: 2, bericht: 'Hey {naam}! Hoe bevalt het menu tot nu toe? Al iets uitgeprobeerd?' },
  { id: 'split',    test: t => t.includes('mijn split'),         dagen: 2, bericht: 'Hey {naam}! Hoe gaat het met de split? Al een paar trainingen gedaan?' },
  { id: 'gidsen',   test: t => t.includes('gids'),               dagen: 2, bericht: 'Hey {naam}! Heb je de gids al kunnen lezen? Wat vond je ervan?' },
  { id: 'ad',       test: t => t.includes('ad lead'),            dagen: 1, bericht: 'Hey {naam}! Je liet je gegevens achter via mijn advertentie. Waar ben je nu het meest mee bezig?' },
  { id: 'gesprek',  test: t => t.includes('gesprek insta'),      dagen: 2, bericht: 'Hey {naam}, nog even terugkomend op ons gesprek. Hoe staat het ervoor?' },
  { id: 'call',     test: t => t.includes('call voorgesteld'),   dagen: 1, bericht: 'Hey {naam}! Heb je al even kunnen kijken naar een moment voor de call? Ik heb deze week nog een paar plekken.' },
  { id: 'noshow',   test: t => t.includes('no show'),            dagen: 2, bericht: 'Hey {naam}, we hadden een call staan maar het is er niet van gekomen. Zullen we een nieuw moment prikken?' },
  { id: 'later',    test: t => t.includes('latr') || t.includes('later'), dagen: 7, bericht: 'Hey {naam}! Lang niet gesproken. Hoe gaat het nu met je doelen?' },
]

const regelVoor = (sectieTitel) => {
  const t = String(sectieTitel || '').toLowerCase()
  return REGELS.find(r => r.test(t)) || null
}

// Voornaam: eerste woord, bij een gebruikersnaam alleen de letters vooraan.
export const voornaam = (lead) => {
  const eerste = String(lead?.first_name || '').trim().split(/\s+/)[0] || ''
  const letters = (eerste.match(/^\p{L}+/u) || [''])[0]
  return letters ? letters.charAt(0).toUpperCase() + letters.slice(1).toLowerCase() : ''
}

// Geeft { bericht, dagenStil } als de lead vandaag opgevolgd moet worden, anders null.
export function opvolgStatus(lead, sectieTitel) {
  const regel = regelVoor(sectieTitel)
  if (!regel || !lead) return null
  const laatst = new Date(lead.last_touched || lead.created_at || 0).getTime()
  if (!laatst) return null
  const dagenStil = Math.floor((Date.now() - laatst) / DAG)
  if (dagenStil < regel.dagen) return null
  const naam = voornaam(lead)
  const bericht = regel.bericht.replace(' {naam}', naam ? ` ${naam}` : '')
  return { bericht, dagenStil, soort: regel.id }
}

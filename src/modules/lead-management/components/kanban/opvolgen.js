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
// {naam} wordt de voornaam (of weggelaten als die er niet is), {dagdeel}
// morgen/middag/avond.
const REGELS = [
  { id: 'menu',     test: t => t.includes('mijn menu'),          dagen: 2, bericht: 'Een hele goede {dagdeel} {naam}, ik zag dat het gelukt was om het week menu te ontvangen. Top man.\nGaat dat je helpen richting je doel denk je?' },
  { id: 'split',    test: t => t.includes('mijn split'),         dagen: 2, bericht: 'Hey {naam}! Hoe gaat het met de split? Al een paar trainingen gedaan?' },
  { id: 'gidsen',   test: t => t.includes('gids'),               dagen: 2, bericht: 'Hey {naam}! Heb je de gids al kunnen lezen? Wat vond je ervan?' },
  { id: 'ad',       test: t => t.includes('ad lead'),            dagen: 1, bericht: 'Hey {naam}! Je liet je gegevens achter via mijn advertentie. Waar ben je nu het meest mee bezig?' },
  { id: 'gesprek',  test: t => t.includes('gesprek insta'),      dagen: 2, bericht: 'Hey {naam}, nog even terugkomend op ons gesprek. Hoe staat het ervoor?' },
  { id: 'call',     test: t => t.includes('call voorgesteld'),   dagen: 1, bericht: 'Hey {naam}! Heb je al even kunnen kijken naar een moment voor de call? Ik heb deze week nog een paar plekken.' },
  { id: 'noshow',   test: t => t.includes('no show'),            dagen: 2, bericht: 'Hey {naam}, we hadden een call staan maar het is er niet van gekomen. Zullen we een nieuw moment prikken?' },
  { id: 'later',    test: t => t.includes('latr') || t.includes('later'), dagen: 182 /* 6 maanden (Kersten, 4 dec) */, bericht: 'Hey {naam}! Lang niet gesproken. Hoe gaat het nu met je doelen?' },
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

// Welke tool vulde een gekoppelde Insta-lead in? Map insta-lead-id →
// { soort: 'menu' | 'split' | 'gidsen' | null, naam }, opgebouwd uit de tool-rijen op het bord (die hebben
// gekoppelde_lead_id = de Insta-rij en lead_source mijn_menu / mijn_split).
export function toolSoortMap(sections) {
  const map = {}
  for (const sec of sections || []) {
    for (const l of sec.leads || []) {
      if (!l.gekoppelde_lead_id) continue
      const bron = String(l.lead_source || '').toLowerCase()
      const soort = bron.includes('split') ? 'split' : bron.includes('menu') ? 'menu' : bron.includes('gids') ? 'gidsen' : null
      // Ook de voornaam die hij in de tool invulde: "nobbyjanssen" → "Nobby".
      map[l.gekoppelde_lead_id] = { soort, naam: l.first_name || '' }
    }
  }
  return map
}

// Geeft { bericht, dagenStil } als de lead vandaag opgevolgd moet worden, anders null.
// tool: vulde deze Insta-lead de menu- of split-tool in (toolSoortMap), dan
// krijgt hij in Gesprek insta het tool-bericht ("Hoe bevalt het menu?").
export function opvolgStatus(lead, sectieTitel, tool = null) {
  let regel = regelVoor(sectieTitel)
  if (tool?.soort && (!regel || regel.id === 'gesprek')) regel = REGELS.find(r => r.id === tool.soort) || regel
  if (!regel || !lead) return null
  // Alleen opvolgen wie je via Insta of WhatsApp bereikt; alleen-mail telt
  // (voor nu) niet mee (4 dec 2026, Kersten).
  const k = kanaal(lead)
  if (!k || k.soort === 'mail') return null
  // Tool-rij die aan zijn Insta-lead gekoppeld is: die Insta-lead krijgt het
  // bolletje al (zijn reacties lopen daar), anders tel je hem dubbel.
  if (lead.gekoppelde_lead_id) return null
  const laatst = new Date(lead.last_touched || lead.created_at || 0).getTime()
  if (!laatst) return null
  const dagenStil = Math.floor((Date.now() - laatst) / DAG)
  if (dagenStil < regel.dagen) return null
  const naam = voornaam(tool?.naam ? { first_name: tool.naam } : lead)
  const uur = new Date().getHours()
  const dagdeel = uur < 12 ? 'morgen' : uur < 18 ? 'middag' : 'avond'
  const bericht = regel.bericht
    .replace(' {naam}', naam ? ` ${naam}` : '')
    .replace('{dagdeel}', dagdeel)
  return { bericht, dagenStil, soort: regel.id }
}

// ── Kanaal: waar bereik je deze lead? ───────────────────────────────────
// Insta-leads hebben als naam hun gebruikersnaam. Magnet-, challenge- en
// advertentieleads hebben een echte naam ("Bas") — daar zou instagram.com/bas
// een vreemde openen. Die gaan via WhatsApp (telefoon) of mail.
const geldigeHandle = (h) => {
  const x = String(h || '').trim().replace(/^@/, '').toLowerCase()
  return /^[a-z0-9._]{1,30}$/.test(x) ? x : ''
}

const isInstaLead = (lead) => {
  const bron = String(lead?.lead_source || '').toLowerCase()
  if (bron.includes('insta')) return true
  // Geen bron en geen contactgegevens: dan kwam hij van Instagram.
  return !bron && !String(lead?.email || '').trim() && !String(lead?.phone || '').trim()
}

// NL-nummer naar wa.me-vorm: 06… → 316…, 0031… → 31…
const waNummer = (tel) => {
  let d = String(tel || '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  else if (d.startsWith('0')) d = '31' + d.slice(1)
  return d.length >= 10 ? d : ''
}

const ONDERWERP = { menu: 'Je menu', split: 'Je trainingssplit', gidsen: 'De gids' }

// Geeft { soort: 'insta' | 'whatsapp' | 'mail', label, … } of null.
export function kanaal(lead) {
  if (!lead) return null
  const gekoppeld = geldigeHandle(lead.gekoppelde_lead_naam)
  const handle = gekoppeld || (isInstaLead(lead) ? geldigeHandle(lead.first_name) : '')
  if (handle) return { soort: 'insta', label: `@${handle}`, handle }
  const wa = waNummer(lead.phone)
  if (wa) return { soort: 'whatsapp', label: 'WhatsApp', nummer: wa }
  const mail = String(lead.email || '').trim()
  if (mail.includes('@')) return { soort: 'mail', label: mail, mail }
  return null
}

export function openKanaal(k, tekst, soortBericht) {
  if (!k) return
  if (k.soort === 'insta') {
    const web = `https://www.instagram.com/${k.handle}`
    const timer = setTimeout(() => { window.open(web, '_blank') }, 800)
    const cancel = () => { clearTimeout(timer); document.removeEventListener('visibilitychange', cancel) }
    document.addEventListener('visibilitychange', cancel)
    window.location.href = `instagram://user?username=${k.handle}`
  } else if (k.soort === 'whatsapp') {
    window.open(`https://wa.me/${k.nummer}?text=${encodeURIComponent(tekst)}`, '_blank')
  } else if (k.soort === 'mail') {
    const onderwerp = ONDERWERP[soortBericht] || 'Even checken'
    window.location.href = `mailto:${k.mail}?subject=${encodeURIComponent(onderwerp)}&body=${encodeURIComponent(tekst)}`
  }
}

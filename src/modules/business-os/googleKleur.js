// src/modules/business-os/googleKleur.js
//
// Kleuren van Kerstens Google Agenda (4 dec 2026). Eén regel voor de week in
// Business OS en de tijdaudit.
// 1. agenda_events.kleur = het echte Google colorId (1-11), uitgelezen via de
//    Google Calendar-koppeling. De iCal-feed kent geen kleuren; agenda-sync laat
//    de kolom staan.
// 2. Geen kleur bekend (nieuwe afspraak, of in Google zelf op standaard): de
//    vaste gewoontes van Kersten, afgeleid uit nov-dec 2026.

// Google's eigen palet voor afspraken (colorId → hex).
export const GOOGLE_KLEUREN = {
  1: '#7986cb', // lavendel
  2: '#33b679', // salie
  3: '#8e24aa', // druif
  4: '#e67c73', // flamingo
  5: '#f6bf26', // banaan
  6: '#f4511e', // mandarijn
  7: '#039be5', // pauw
  8: '#616161', // grafiet
  9: '#3f51b5', // bosbes
  10: '#0b8043', // basilicum
  11: '#d50000', // tomaat
}

// Titel → colorId zoals Kersten ze zelf kleurt.
const REGELS = [
  [/^(open dm|dm'?s\b|business check-?in)/i, 11],
  [/paviljoen|eten \+ lopen/i, 10],
  [/^(afronden|reels?|story|stories|youtube)/i, 9],
  [/^(youri|yorui|meeting)/i, 2],
  [/^(dw|deep ?work|dm outreach|app building|vrij|payday|plannen|de hele)|\bappen\b/i, 3],
  [/^(gym|slaap|hardlopen|run|eten|o ?(en|&) ?o|kapper|huis|sport|training|ontbijt|lunch|diner|wandelen)\b/i, 7],
]

export function googleKleurId(e) {
  const k = Number(e?.kleur)
  if (GOOGLE_KLEUREN[k]) return k
  const t = String(e?.titel || '').trim()
  if (/^geannuleerd/i.test(t)) return 8
  if (e?.soort === 'paviljoen') return 10
  if (e?.soort === 'salescall') return 2
  if (e?.soort === 'klantcall' || e?.soort === 'opstartcall' || /^plan check|^check-(ins|ups)/i.test(t)) return 6
  for (const [re, id] of REGELS) if (re.test(t)) return id
  return 7 // standaardkleur van de agenda
}

export const googleKleur = (e) => GOOGLE_KLEUREN[googleKleurId(e)]

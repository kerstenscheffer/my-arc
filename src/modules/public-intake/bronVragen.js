// src/modules/public-intake/bronVragen.js
// Hoe kwam de klant bij MY ARC? Drie korte vragen aan het eind van de intake
// (IntakePhase3), zodat de coach ziet welke content echt klanten oplevert.
// Eén bron voor de keuzes: de intake toont ze, de coach-weergave
// (IntakeSummaryModal) zet de opgeslagen sleutel weer om naar de tekst.
//
// Opslag: clients.bron_kanaal, clients.bron_content, clients.bron_volgduur.
// Een nieuwe keuze? Zet hem hier erbij; haal een oude sleutel nooit weg,
// anders toont de coach-weergave bij eerdere klanten de kale sleutel.

export const BRON_KANAAL_OPTIES = [
  { value: 'instagram_video', label: 'Instagram-video' },
  { value: 'instagram_post', label: 'Instagram-post of carrousel' },
  { value: 'story', label: 'Story' },
  { value: 'dm', label: 'DM van Kersten' },
  { value: 'tool_gids', label: 'Gratis tool of gids' },
  { value: 'via_via', label: 'Via iemand die ik ken' },
  { value: 'anders', label: 'Anders' },
]

export const BRON_VOLGDUUR_OPTIES = [
  { value: 'minder_week', label: 'Minder dan een week' },
  { value: '1_4_weken', label: '1 tot 4 weken' },
  { value: '1_6_maanden', label: '1 tot 6 maanden' },
  { value: 'langer', label: 'Langer' },
]

const alsMap = (opties) => Object.fromEntries(opties.map(o => [o.value, o.label]))

export const BRON_KANAAL_LABELS = alsMap(BRON_KANAAL_OPTIES)
export const BRON_VOLGDUUR_LABELS = alsMap(BRON_VOLGDUUR_OPTIES)

// src/modules/lead-management/components/sopDag.js
// Hulpjes voor de SOP per dag: datums, de naam van een dag en welk cijfer van
// die dag achter een stap hoort (op tekst herkend, de stappen zijn vrij).
import { UserPlus, MessageCircle, Send, CheckCircle2 } from 'lucide-react'

export const dagSleutel = (d = new Date()) => d.toLocaleDateString('sv-SE')
export const verschuif = (sleutel, n) => {
  const d = new Date(`${sleutel}T12:00:00`); d.setDate(d.getDate() + n); return dagSleutel(d)
}
export function dagNaam(sleutel) {
  const nu = dagSleutel()
  if (sleutel === nu) return 'Vandaag'
  if (sleutel === verschuif(nu, -1)) return 'Gisteren'
  if (sleutel === verschuif(nu, -2)) return 'Eergisteren'
  return new Date(`${sleutel}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })
}

// Volgorde telt: "Open dm's beantwoorden" is reacties, niet de DM-lijst.
const REGELS = [
  { re: /morgen/, sleutel: 'lijst_morgen', Icon: CheckCircle2, ja: 'Klaar', nee: 'Nog niet', titel: 'Label van Gino voor de lijst van morgen' },
  { re: /beantwoord|reactie/, sleutel: 'reacties', Icon: MessageCircle, titel: 'Reacties die dag' },
  { re: /opvolg|follow/, sleutel: 'opvolgingen', Icon: Send, titel: 'Opvolgberichten die dag' },
  { re: /dm.{0,3}(vandaag|lijst)|lijst.{0,3}dm/, sleutel: 'dm_lijst', Icon: Send, titel: "DM's uit de lijst die dag" },
  { re: /volger|nieuwe lead/, sleutel: 'nieuw', Icon: UserPlus, titel: 'Nieuwe leads die dag' },
]

// { Icon, tekst, titel, goed } of null als er geen cijfer bij deze stap hoort.
export function stapCijfer(regel, stats) {
  if (!stats) return null
  const r = REGELS.find(x => x.re.test(String(regel).toLowerCase()))
  if (!r) return null
  const w = stats[r.sleutel]
  if (typeof w === 'boolean') return { Icon: r.Icon, tekst: w ? r.ja : r.nee, titel: r.titel, goed: w }
  return { Icon: r.Icon, tekst: String(Number(w) || 0), titel: r.titel, goed: Number(w) > 0 }
}

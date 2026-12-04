// src/modules/lead-management/components/kanban/sectieIcoon.js
// Icoon per kanban-sectie (4 dec 2026), op titel herkend: secties zijn vrij te
// maken, dus er is geen vaste id. Waar een sectie bij een stat hoort, krijgt
// hij hetzelfde icoon als die stat in de stats-balk, en krijgt de stat de
// kleur van de sectie. Geen match = gewone stip (zoals voorheen).
import {
  UserPlus, Send, MessageCircle, MessageSquare, Phone, PhoneOff, CalendarCheck, Trophy, XCircle,
  Target, Magnet, Clock, Hourglass, BellOff, Ban, Smartphone,
} from 'lucide-react'

// Volgorde telt: specifiek vóór algemeen ("sale verloren" vóór "sale").
const REGELS = [
  { re: /nieuwe volgers/, Icon: UserPlus, stat: 'nieuw' },
  { re: /dm vandaag/, Icon: Send, stat: 'follow' },
  { re: /gesprek insta/, Icon: MessageCircle, stat: 'reacties' },
  { re: /gesprek whatsapp/, Icon: MessageSquare },
  { re: /call afgewezen/, Icon: PhoneOff },
  { re: /no show/, Icon: PhoneOff },
  { re: /call voorgesteld/, Icon: Phone, stat: 'voorgesteld' },
  { re: /sales call/, Icon: CalendarCheck, stat: 'ingepland' },
  { re: /sale verloren/, Icon: XCircle, stat: 'saleVerloren' },
  { re: /\bsale\b/, Icon: Trophy, stat: 'sales' },
  { re: /follow up stil/, Icon: BellOff },
  { re: /dag(en)? stil/, Icon: Hourglass },
  { re: /latr|later/, Icon: Clock },
  { re: /ad lead/, Icon: Target },
  { re: /mijn menu|mijn split|gidsen|magnet/, Icon: Magnet },
  { re: /niet geschikt/, Icon: Ban },
  { re: /app/, Icon: Smartphone },
]

// Emoji voorin de titel ("📨 DM vandaag") is dubbel naast een icoon.
const EMOJI = /^[\p{Extended_Pictographic}️‍\s]+|[\s️]*[\p{Extended_Pictographic}️‍]+\s*$/gu

export function sectieIcoon(titel) {
  const t = String(titel || '').toLowerCase()
  const regel = REGELS.find(r => r.re.test(t))
  if (!regel) return { Icon: null, stat: null, titel }
  return { Icon: regel.Icon, stat: regel.stat || null, titel: String(titel).replace(EMOJI, '').trim() || titel }
}

// { statKey: kleur } uit de secties van het bord.
export function statKleuren(secties = []) {
  const uit = {}
  for (const s of secties) {
    const { stat } = sectieIcoon(s.title)
    if (stat && s.color && !uit[stat]) uit[stat] = s.color
  }
  if (uit.ingepland && !uit.callGevoerd) uit.callGevoerd = uit.ingepland
  return uit
}

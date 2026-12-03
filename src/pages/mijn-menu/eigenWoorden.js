// src/pages/mijn-menu/eigenWoorden.js
// "Iets anders?" bij /mijn-menu: wat iemand zelf typt ("geen melk", "champignons")
// omzetten naar een filter op gerechten. Kijkt naar de ingrediënten, de naam van
// het gerecht én de bereiding ("voeg een scheut melk toe").
// Melk = melk zelf. Kwark, kaas, whey en plantaardige melk mogen dan wel
// (Kersten, 3 dec 2026); "zuivel" of "lactose" haalt alles weg.

const plat = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const tokens = (t) => plat(t).split(/[^a-z0-9]+/).filter(Boolean)

// Woorden die niets over het eten zeggen.
const VULLING = new Set(('geen niet nooit ik ben mag lust eet wil hou houd van voor tegen met zonder een de het die dat dit er in is kan hebben eten drinken liever ook '
  + 'allergie allergisch allergische intolerantie intolerant producten product alle alles soorten heel erg echt '
  + 'volle halfvolle magere verse rauwe gewone').split(' '))

// Hele groepen: dezelfde regel als de knop bij de dieetvraag.
const GROEP = {
  vlees: 'vlees', vis: 'vis', schaaldieren: 'vis', zuivel: 'zuivel', lactose: 'zuivel', gluten: 'gluten', tarwe: 'gluten',
  ei: 'ei', eieren: 'ei', noten: 'noten', noot: 'noten', pinda: 'noten', pindas: 'noten',
}
const ANDERS_GESCHREVEN = {
  koemelk: ['melk'], ei: ['ei', 'eier'], eieren: ['ei', 'eier'], yoghurt: ['yoghurt', 'skyr'], yogurt: ['yoghurt', 'skyr'],
  huttenkase: ['huttenkase', 'huttenkaas', 'cottage'], huttenkaas: ['huttenkase', 'huttenkaas', 'cottage'],
  eiwitpoeder: ['whey', 'eiwitpoeder'], eiwitshake: ['whey', 'eiwitshake'], tomaat: ['tomaat', 'tomaten', 'passata'], tomaten: ['tomaat', 'tomaten', 'passata'],
  mais: ['mais'], kaas: ['kaas', 'feta', 'mozzarella', 'ricotta', 'paneer', 'cheese', 'huttenkase'],
}
// Lijkt erop, maar is iets anders.
const IETS_ANDERS = {
  melk: /^(kokos|amandel|haver|soja|rijst|noten|cashew)melk/, kaas: /^pindakaas/, appel: /aardappel/, boter: /^boterham/,
  olijf: /^olijfolie/, olijv: /^olijfolie/, sla: /^slavink/, pap: /^paprika/,
}

// Enkelvoud en meervoud: champignons/champignon, noten/noot, olijven/olijf.
function vormen(w) {
  const uit = new Set([w, ...(ANDERS_GESCHREVEN[w] || [])])
  if (w.length > 4 && w.endsWith('s')) uit.add(w.slice(0, -1))
  if (w.length > 4 && w.endsWith('en')) {
    const s = w.slice(0, -2)
    uit.add(s.replace(/v$/, 'f').replace(/z$/, 's'))
    if (/[^aeiou][aeou][^aeiou]$/.test(s)) uit.add(s.slice(0, -1) + s.at(-2) + s.at(-1))
    if (/([^aeiou])\1$/.test(s)) uit.add(s.slice(0, -1))
  }
  const dubbel = w.match(/^(.*[^aeiou])(aa|ee|oo|uu)([^aeiou])$/)
  if (dubbel) uit.add(`${dubbel[1]}${dubbel[2][0]}${dubbel[3]}en`)
  return [...uit]
}
const zelfde = (token, vorm) => {
  if (token === vorm) return true
  if (vorm.length < 3 || IETS_ANDERS[vorm]?.test(token)) return false
  return token.startsWith(vorm) || (vorm.length >= 4 && token.endsWith(vorm))
}
const raakt = (toks, vs) => toks.some(t => vs.some(v => zelfde(t, v)))

// De losse dingen in één regel: "geen melk en ui" = [[melk], [ui]].
const delen = (tekst) => plat(tekst).split(/\s+(?:en|of|and)\s+|[,;/+&\n]/)
  .map(d => tokens(d).filter(w => !VULLING.has(w))).filter(d => d.length)

const stappenTekst = (g) => (typeof g.stappen === 'string' ? g.stappen : JSON.stringify(g.stappen ?? ''))
// Eén keer per gerecht in woorden knippen.
const cache = new WeakMap()
function woordenVan(g) {
  if (!cache.has(g)) cache.set(g, { ingr: g.ingredienten.map(i => tokens(i.naam)), alles: tokens(`${g.naam} ${g.ingredienten.map(i => i.naam).join(' ')} ${stappenTekst(g)}`) })
  return cache.get(g)
}

function woordRegel(w, dieet) {
  const vs = vormen(w)
  const groep = dieet.find(d => d.key === GROEP[w])
  return (g) => raakt(woordenVan(g).alles, vs)
    || (!!groep && g.ingredienten.some(i => groep.past(i)))
    || (GROEP[w] === 'ei' && g.ingredienten.some(i => plat(i.naam) === 'eiwit'))
}

// Getypte regels -> lijst functies (gerecht) => true als het eruit moet.
export function eigenRegels(teksten, gerechten, dieet) {
  return (teksten || []).flatMap(tekst => delen(tekst).flatMap(deel => {
    // "zoete aardappel" als geheel; kent geen ingrediënt dat, dan elk woord los.
    if (deel.length > 1) {
      const vs = deel.map(vormen)
      const geheel = (g) => woordenVan(g).ingr.some(t => t.some((_, n) => vs.every((v, k) => t[n + k] && v.some(x => zelfde(t[n + k], x)))))
      if (gerechten.some(geheel)) return [geheel]
    }
    return deel.map(w => woordRegel(w, dieet))
  }))
}

// Staat dit in minstens één gerecht? Zo niet: tikfout, of het zit er toch al niet in.
export const kentWoord = (tekst, gerechten, dieet) => {
  const regels = eigenRegels([tekst], gerechten, dieet)
  return regels.length > 0 && regels.every(r => gerechten.some(r))
}

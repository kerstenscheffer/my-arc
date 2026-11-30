// src/modules/coach-command-center/components/insight/slaapAdvies.js
//
// "Wat zou ik doen?" bij het slaapvenster (30 nov 2026, Kersten). Vaste regels
// op de laatste 14 nachten, geen AI: elke suggestie zegt wat je de klant
// voorstelt en welk getal daarom vraagt. Hoogstens drie, belangrijkste eerst.
//
// nachten: de lijst uit SlaapInsight (iso, uren, cijfer, bed, op, diep, rem,
// rust, hrv, tekst). gemRust/gemHrv: het eigen gemiddelde van de klant.

const naarMin = (t, naMiddernachtIsLaat) => {
  if (!t) return null
  const [h, m] = String(t).split(':').map(Number)
  let v = h * 60 + m
  if (naMiddernachtIsLaat && v < 12 * 60) v += 24 * 60
  return v
}
const klok = (min) => {
  const g = ((Math.round(min) % 1440) + 1440) % 1440
  return `${String(Math.floor(g / 60)).padStart(2, '0')}:${String(g % 60).padStart(2, '0')}`
}
const gem = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null)
const spreiding = (l) => {
  const g = gem(l)
  return l.length > 1 ? Math.sqrt(gem(l.map(v => (v - g) ** 2))) : 0
}
const komma = (v) => String(Math.round(v * 10) / 10).replace('.', ',')
const isWeekend = (iso) => [0, 6].includes(new Date(`${iso}T00:00:00`).getDay()) // ochtend za/zo

export function slaapAdvies(nachten, { gemRust = null, gemHrv = null } = {}) {
  const gelogd = nachten.filter(n => n.uren != null)
  const uit = []
  const zet = (prio, wat, waarom) => uit.push({ prio, wat, waarom })

  if (gelogd.length < 7) {
    zet(1, 'Vraag om elke ochtend slaap te loggen (of horloge koppelen)',
      `Maar ${gelogd.length} van de ${nachten.length} nachten gelogd. Te weinig om iets te zeggen.`)
  }
  if (!gelogd.length) return uit

  const gemUren = gem(gelogd.map(n => n.uren))
  const bedMin = gelogd.map(n => naarMin(n.bed, true)).filter(v => v != null)
  const gemBed = gem(bedMin)

  // 1. Herstel loopt achter: horloge zegt het eerder dan het gevoel.
  const laatste3 = nachten.slice(-3)
  const rust3 = gem(laatste3.map(n => n.rust).filter(v => v != null))
  const hrv3 = gem(laatste3.map(n => n.hrv).filter(v => v != null))
  const rustHoog = gemRust != null && rust3 != null && rust3 >= gemRust + 5
  const hrvLaag = gemHrv != null && hrv3 != null && hrv3 <= gemHrv * 0.85
  if (rustHoog || hrvLaag) {
    zet(1, 'Deze week lichter trainen: geen sets tot falen, eventueel een rustdag extra',
      [rustHoog && `rust-HR laatste 3 nachten ${Math.round(rust3)} (normaal ${gemRust})`,
        hrvLaag && `HRV ${Math.round(hrv3)} ms (normaal ${gemHrv})`].filter(Boolean).join(' · ') + '. Lichaam is nog niet hersteld.')
  }

  // 2. Te kort.
  if (gemUren < 7) {
    const doel = gemBed != null ? klok(Math.round((gemBed - 30) / 15) * 15) : null
    zet(gemUren < 6.5 ? 1 : 2,
      doel ? `30 minuten eerder naar bed: rond ${doel}` : '30 minuten eerder naar bed',
      `Gemiddeld ${komma(gemUren)} uur. Onder 7 uur stijgt honger en daalt herstel; de weegschaal liegt dan ook.`)
  } else if (gemBed != null && gemBed > 24 * 60 + 30) {
    zet(3, `Naar bed vóór 00:00 (nu ±${klok(gemBed)})`, 'Uren zijn oké, maar zo laat schuift alles op: eten, cafeïne, schermen.')
  }

  // 3. Onregelmatig.
  if (bedMin.length >= 5 && spreiding(bedMin) > 60) {
    zet(2, `Vaste bedtijd, ook in het weekend (binnen een half uur van ${gemBed != null ? klok(Math.round(gemBed / 15) * 15) : 'dezelfde tijd'})`,
      `Bedtijd schommelt ±${Math.round(spreiding(bedMin))} minuten per nacht.`)
  } else {
    const opWeek = gelogd.filter(n => !isWeekend(n.iso)).map(n => naarMin(n.op, false)).filter(v => v != null)
    const opWeekend = gelogd.filter(n => isWeekend(n.iso)).map(n => naarMin(n.op, false)).filter(v => v != null)
    if (opWeek.length >= 3 && opWeekend.length >= 1 && gem(opWeekend) - gem(opWeek) >= 90) {
      zet(3, `Weekend niet later dan ${klok(gem(opWeek) + 60)} opstaan`,
        `Doordeweeks op ±${klok(gem(opWeek))}, weekend ±${klok(gem(opWeekend))}. Maandag voelt dan als een jetlag.`)
    }
  }

  // 4. Genoeg uren, maar slecht geslapen of weinig diepe slaap.
  const cijfers = gelogd.map(n => n.cijfer).filter(v => v != null)
  const gemCijfer = gem(cijfers)
  const diepPct = gem(gelogd.filter(n => n.diep).map(n => (n.diep / 60 / n.uren) * 100))
  const tekst = gelogd.map(n => n.tekst || '').join(' ').toLowerCase()
  const kwaliteitSlecht = (cijfers.length >= 3 && gemCijfer < 6 && gemUren >= 6.5) || (diepPct != null && diepPct < 13)
  if (kwaliteitSlecht) {
    const waarom = [
      gemCijfer != null && gemCijfer < 6 ? `cijfer gemiddeld ${komma(gemCijfer)}` : null,
      diepPct != null && diepPct < 13 ? `diepe slaap ${Math.round(diepPct)}% (goed is 13–23%)` : null,
    ].filter(Boolean).join(' · ')
    zet(2, 'Na 14:00 geen cafeïne, geen alcohol doordeweeks, laatste maaltijd 2–3 uur voor bed, koele donkere kamer',
      `${waarom}. Uren zijn er, de kwaliteit niet.`)
  }

  // 5. Wat de klant zelf schreef.
  if (/stress|werk|druk|pieker|hoofd|deadline/.test(tekst)) {
    zet(2, 'Avondroutine: werk en telefoon een uur voor bed weg, dingen voor morgen op papier',
      'Schrijft zelf over stress/werk/piekeren bij de nachten.')
  } else if (/kind|baby|dochter|zoon/.test(tekst) && gemUren < 7) {
    zet(3, 'Niet sturen op bedtijd maar op vroeg slapen als het kan en een powernap (20 min)',
      'Kinderen houden de nacht kort; dat is niet hun keuze. Verwacht dan ook trager herstel.')
  }

  if (!uit.length) {
    zet(9, 'Niets aan doen: slaap staat goed', `Gemiddeld ${komma(gemUren)} uur${gemCijfer != null ? `, cijfer ${komma(gemCijfer)}` : ''}, regelmatig. Even benoemen in de check-in.`)
  }

  return uit.sort((a, b) => a.prio - b.prio).slice(0, 3)
}

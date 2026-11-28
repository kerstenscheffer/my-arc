// src/modules/results/trajectPdfGenerator.js
// Bouwt de eind-van-traject-PDF (HTML → print → PDF) in de standaard MA COACHING
// PDF-opmaak: #0a0a0a, vooral vet wit, goudgeel #FFD700 spaarzaam (±10%), koppen in Anton, tekst in
// Source Sans 3. Elke pagina heeft bovenaan een foto met label + titel erin,
// geen kaders. Goud alleen: laatste woord van de titel, cover-streep, eindpunt grafiek.
// Rood alleen voor "slecht" (kracht gelijk of minder).
// Geen CTA-pagina: dit rapport is voor bestaande klanten.

import { tekenTransformatie, OVERLAY_SRC } from '../progress/components/transformatieKaart'

const GOLD = '#FFD700'
const RED = '#E31837'
const ORIGIN = typeof window !== 'undefined' ? window.location.origin : ''
const LOGO = `${ORIGIN}/ma-coaching-wit.png`
const BEELD = {
  workout: `${ORIGIN}/intro-workout.jpg`,
  meal: `${ORIGIN}/intro-meal.jpg`,
  coach: `${ORIGIN}/intro-coach.jpg`,
}
// Kopfoto's: stockfoto per onderwerp (Unsplash), nooit foto's van de klant of coach.
const U = (id) => `https://images.unsplash.com/${id}?w=1600&h=520&fit=crop&q=75`
const STOCK = {
  inleiding: U('photo-1558611848-73f7eb4001a1'), // gym met halterrek
  intake: U('photo-1508873699372-7aeab60b44ab'), // notitieboek en pen
  trots: U('photo-1519311965067-36d3e5f33d39'), // fist bump na de training
  gewicht: U('photo-1522844990619-4951c40f7eda'), // weegschaal
  fotos: U('photo-1651340048650-9bb75627f3de'), // gym met spiegels
  kracht: U('photo-1517836357463-d25dfeac3438'), // deadlift
  voeding: U('photo-1543352632-5a4b24e4d2a6'), // meal prep bakjes
  coach: U('photo-1571019614242-c5c5dee9f50b'), // trainer met klant
}
// Zelfde avatar als het coach-bericht op de client-home.
const COACH_PHOTO = 'https://i.ibb.co/mCQzTZrZ/ea169061-c9f1-4b4d-ab88-fc746cbde003.jpg'

// Beschikbare hoogte onder de kopfoto tot de voetregel, in px bij 794 px breed.
const RUIMTE = 800
const RIJ_PX = 111 // krachtrij 29,4 mm
const RIJEN_PER_PAGINA = 7

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const txt = (s) => esc(s).replace(/\n/g, '<br>')
const num = (n, dec = 1) => (n == null || isNaN(n)) ? '' : Number(n).toLocaleString('nl-NL', { maximumFractionDigits: dec })
const fmtDate = (d) => {
  if (!d) return ''
  try { return new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }) } catch { return '' }
}
const fmtKort = (d) => {
  if (!d) return ''
  try { return new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) } catch { return '' }
}
const kort = (s, n) => { const t = String(s ?? '').trim(); return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '...' : t }
const weken = (a, b) => Math.max(1, Math.round((new Date(b) - new Date(a)) / (7 * 86400000)))
const tekenGetal = (n) => (n > 0 ? '+' : '') + num(n)
const regelsVan = (s, perRegel = 76) => String(s).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perRegel)), 0)
// Titel met het laatste deel in goud: titel('Jouw traject in', 'cijfers').
const titel = (wit, goud) => `${esc(wit)}${goud ? ` <em>${esc(goud)}</em>` : ''}`

// Lijngrafiek gewicht: witte lijn, wit startpunt, gouden eindpunt, grijze min/max.
function gewichtGrafiek(series) {
  if (!series || series.length < 2) return ''
  const W = 690, H = 210, px = 54, py = 20
  const ws = series.map(s => Number(s.weight))
  const min = Math.min(...ws), max = Math.max(...ws)
  const range = max - min || 1
  const x = (i) => px + (i / (series.length - 1)) * (W - px * 2)
  const y = (v) => py + (1 - (v - min) / range) * (H - py * 2)
  const pts = series.map((s, i) => `${x(i).toFixed(1)},${y(Number(s.weight)).toFixed(1)}`).join(' ')
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" width="100%">
    <line x1="${px}" y1="${y(max)}" x2="${W - px}" y2="${y(max)}" stroke="#1e1e1e" stroke-width="1"/>
    <line x1="${px}" y1="${y(min)}" x2="${W - px}" y2="${y(min)}" stroke="#1e1e1e" stroke-width="1"/>
    <text x="${px - 10}" y="${y(max) + 5}" text-anchor="end" fill="#b0b0b0" font-size="14" font-weight="800" font-family="Source Sans 3">${num(max)}</text>
    <text x="${px - 10}" y="${y(min) + 5}" text-anchor="end" fill="#b0b0b0" font-size="14" font-weight="800" font-family="Source Sans 3">${num(min)}</text>
    <polyline points="${pts}" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${x(0)}" cy="${y(ws[0])}" r="7" fill="#fff"/>
    <circle cx="${x(series.length - 1)}" cy="${y(ws[ws.length - 1])}" r="7" fill="${GOLD}"/>
  </svg>`
}

// Bericht van Kersten: ronde foto, wit label, tekst. Geen kader.
const bericht = (html, label = 'Bericht van Kersten') => `<div class="msg">
    <img src="${COACH_PHOTO}" alt="">
    <div class="msg-b"><div class="lab">${esc(label)}</div><div class="msg-t">${html}</div></div>
  </div>`
const berichtPx = (tekst) => tekst ? 70 + regelsVan(tekst, 68) * 28.5 : 0

// Krachtkleur: wit = 10% of meer, grijs = tot 10%, rood = gelijk of minder.
const krachtKlasse = (pct) => pct == null ? 'rood' : pct >= 10 ? '' : pct > 0 ? 'midden' : 'rood'

export function generateTrajectHTML(data, meta = {}) {
  const { weight, photoPair, angles = {}, strength = [], period } = data || {}
  const naam = (meta.clientName || 'Klant').trim()
  const voornaam = naam.split(/\s+/)[0] || 'daar'
  const t = (k) => (meta[k] || '').trim()

  const aantalWeken = period ? weken(period.start, period.end) : null
  const periodeStr = period ? `${fmtDate(period.start)} tot ${fmtDate(period.end)}` : ''

  // ── Kracht: platte lijst, gesorteerd op procent sterker ──
  const oefeningen = strength.flatMap(g => g.exercises.map(ex => {
    const heeftWinst = ex.start != null && ex.end != null && Number(ex.start) > 0
    const pct = heeftWinst ? Math.round(((ex.end - ex.start) / ex.start) * 100) : null
    return { ...ex, spier: g.label, pct, kgErbij: heeftWinst ? Math.round((ex.end - ex.start) * 10) / 10 : null }
  })).sort((a, b) => (b.pct ?? -Infinity) - (a.pct ?? -Infinity))
  const metWinst = oefeningen.filter(o => o.pct != null)
  const gemPct = metWinst.length ? Math.round(metWinst.reduce((s, o) => s + o.pct, 0) / metWinst.length) : null
  const sterker = metWinst.filter(o => o.pct > 0).length

  // ── Foto's ──
  const HOEKEN = [['front', 'Front'], ['side', 'Side'], ['back', 'Back']].filter(([k]) => angles[k]?.before)
  const coverPaar = angles.front?.before
    ? { voor: angles.front.before, na: angles.front.after || angles.front.before }
    : photoPair ? { voor: photoPair.first, na: photoPair.last } : null

  const pages = []
  // Elke inhoudspagina: { label, titel, foto, pos, html }
  const pagina = (label, kop, foto, html, pos = 'center 30%') => pages.push({ label, kop, foto, pos, html })

  // ── 1. Cover: de transformatiekaart van de tracking-pagina (4:5, overlay,
  // Maand-labels), los van de randen, datums eronder, titel daaronder.
  // Precies zoals in de app, zodat een screenshot ervan direct deelbaar is.
  const coverKaart = (meta.kaarten || {}).front || (meta.kaarten || {}).cover
  pages.push({ cover: true, html: `
    ${coverPaar ? `<div class="cv-kaart">
      ${coverKaart
        ? `<img class="bk-img" src="${coverKaart}" alt="">`
        : `<div class="bk-half l"><img src="${esc(coverPaar.voor.photo_url)}" alt=""></div>
           <div class="bk-half r"><img src="${esc(coverPaar.na.photo_url)}" alt=""></div>
           <img class="bk-ov" src="${ORIGIN}${OVERLAY_SRC}" alt="">`}
    </div>
    <div class="cv-dat"><span>${fmtKort(coverPaar.voor.photo_date)}</span><span class="nu">${fmtKort(coverPaar.na.photo_date)}</span></div>` : ''}
    <div class="txt${coverPaar ? '' : ' leeg'}">
      <div class="eyebrow">${aantalWeken ? `${aantalWeken} weken` : 'Transformatie'} <span>met ${esc(voornaam)}</span></div>
      <h1>Jouw <em>traject</em></h1>
      <p>${t('coverText') ? txt(t('coverText')) : `<b>${esc(naam)}.</b> Van ${esc(periodeStr || 'je start tot nu')}.`}</p>
      <div class="bar"></div>
    </div>` })

  // ── 2. Inleiding: jouw traject in cijfers ──
  const binnen = meta.binnen || {}
  const inhoud = [
    ...((binnen.rijen || []).length || (binnen.vragen || []).length ? ['Binnen tegenover nu'] : []),
    'Gewicht',
    ...(HOEKEN.length ? ["Foto's"] : []),
    'Kracht',
    ...(t('journeyText') ? ['Voeding'] : []),
    ...((t('coachText') || t('planText')) ? ['Van je coach'] : []),
  ]
  pagina('Inleiding', titel('Jouw traject in', 'cijfers'), STOCK.inleiding, `
    <p class="intro"><b>${esc(voornaam)}, dit is wat je hebt neergezet.</b> Alles komt uit je eigen logs in de app.</p>
    <div class="tiles">
      <div class="tile"><div class="lab">Gewicht</div><div class="n">${weight ? `${tekenGetal(weight.diff)} <small>kg</small>` : '-'}</div><p>${weight ? `Van <b>${num(weight.first.weight)}</b> naar <b>${num(weight.last.weight)} kg</b>.` : 'Geen gewicht gelogd.'}</p></div>
      <div class="tile"><div class="lab">Weken</div><div class="n">${aantalWeken ?? '-'}</div><p>${period ? `Sinds <b>${fmtKort(period.start)}</b>.` : 'Geen data.'}</p></div>
      <div class="tile"><div class="lab">Kracht</div><div class="n">${gemPct != null ? `${tekenGetal(gemPct)}<small>%</small>` : '-'}</div><p>${metWinst.length ? `Gemiddeld over <b>${metWinst.length} oefeningen</b>.` : 'Geen kracht gelogd.'}</p></div>
    </div>
    <div class="lab sec">In dit rapport</div>
    <div class="toc">${inhoud.map((k, i) => `<div class="toc-r"><span class="no">${String(i + 1).padStart(2, '0')}</span><span class="toc-t">${k}</span></div>`).join('')}</div>
    ${t('introText') ? bericht(txt(t('introText'))) : ''}`)

  // ── 3. Binnen tegenover nu (intake + check-ins) ──
  // Blokken: tabel, intake-citaten, trots, lastig. Ze worden op volgorde in
  // pagina's gepakt; wat niet meer past onder de kopfoto gaat naar een
  // vervolgpagina "Jouw verhaal".
  const bRijen = binnen.rijen || []
  const bVragen = (binnen.vragen || []).map(v => ({ ...v, tekst: kort(v.tekst, 320) }))
  const bTrots = (binnen.trots || []).map(x => ({ ...x, tekst: kort(x.tekst, 220) }))
  const bLastig = (binnen.lastig || []).map(x => ({ ...x, tekst: kort(x.tekst, 220) }))
  if (bRijen.length || bVragen.length || bTrots.length || bLastig.length) {
    const lijstPx = (items) => 60 + items.reduce((h, it) => h + 34 + regelsVan(it.tekst) * 27, 0)
    const lijst = (lab, items, sleutel) => `<div class="lijst"><div class="lab sec">${lab}</div>${items.map(it => `<div class="li"><div class="li-k">${sleutel(it)}</div><div class="li-t">${txt(it.tekst)}</div></div>`).join('')}</div>`
    const blokken = [
      ...(bVragen.length ? [{ px: lijstPx(bVragen), html: lijst('Je kwam binnen met', bVragen, v => esc(v.label)) }] : []),
      ...(bTrots.length ? [{ px: lijstPx(bTrots), html: lijst('Waar je trots op was', bTrots, x => fmtKort(x.datum)) }] : []),
      ...(bLastig.length ? [{ px: lijstPx(bLastig), html: lijst('Wat je lastig vond', bLastig, x => fmtKort(x.datum)) }] : []),
    ]
    const introPx = 50
    const tabel = bRijen.length ? `<div class="bn">
      <div class="bn-h"><span></span><span class="lab grijs">Binnen</span><span class="lab">Nu</span></div>
      ${bRijen.map(r => `<div class="bn-r"><div class="bn-l">${esc(r.label)}</div><div class="bn-v oud">${esc(r.binnen || '-')}</div><div class="bn-v">${esc(r.nu)}</div></div>`).join('')}
    </div>` : ''
    // Pagina's vullen: eerste pagina = intro + tabel, daarna blokken zolang ze passen.
    const vellen = [{ px: introPx + (bRijen.length ? 40 + bRijen.length * 76 : 0), html: '' }]
    for (const blok of blokken) {
      const laatste = vellen[vellen.length - 1]
      if (laatste.px + blok.px <= RUIMTE) { laatste.px += blok.px; laatste.html += blok.html }
      else vellen.push({ px: introPx + blok.px, html: blok.html })
    }
    vellen.forEach((v, i) => {
      if (i === 0) {
        pagina('Intake', titel('Binnen tegenover', 'nu'), STOCK.intake,
          `<p class="intro">Zo kwam je binnen${binnen.datum ? ` op <b>${fmtDate(binnen.datum)}</b>` : ''}. <b>En zo ga je weg.</b></p>${tabel}${v.html}`)
      } else {
        pagina('Check-ins', titel('Jouw', 'verhaal'), STOCK.trots,
          `<p class="intro">Uit je intake en je <b>wekelijkse check-ins</b>.</p>${v.html}`)
      }
    })
  }

  // ── 4. Gewicht ──
  pagina('Gewicht', titel('Jouw', 'gewicht'), STOCK.gewicht, `
    <p class="intro">${weight ? `Je startte op <b>${num(weight.first.weight)} kg</b> en staat nu op <b>${num(weight.last.weight)} kg</b>.` : 'Er is nog geen gewicht gelogd.'}</p>
    ${weight ? `<div class="tiles">
      <div class="tile"><div class="lab grijs">Start</div><div class="n m">${num(weight.first.weight)} <small>kg</small></div><p>${fmtKort(weight.first.date)}</p></div>
      <div class="tile"><div class="lab grijs">Nu</div><div class="n m">${num(weight.last.weight)} <small>kg</small></div><p>${fmtKort(weight.last.date)}</p></div>
      <div class="tile"><div class="lab">Verschil</div><div class="n m goud">${tekenGetal(weight.diff)} <small>kg</small></div><p>in <b>${weken(weight.first.date, weight.last.date)} weken</b></p></div>
    </div>
    ${gewichtGrafiek(weight.series)}
    <p class="noot"><b>${weight.series.length} weegmomenten</b> uit je logs in de app, van ${fmtKort(weight.first.date)} tot ${fmtKort(weight.last.date)}.</p>` : ''}
    ${t('photoText') ? bericht(txt(t('photoText'))) : ''}`)

  // ── 5. Foto's: dezelfde before/after-kaart als de tracking-pagina (4:5,
  // MA-COACHING-overlay, Maand-labels). meta.kaarten = { front: dataUrl, ... }
  // uit tekenTransformatie; lukt dat niet, dan bouwen we de kaart in HTML na.
  if (HOEKEN.length) {
    const kaarten = meta.kaarten || {}
    const kaart = (k, lbl) => {
      const voor = angles[k].before, na = angles[k].after || angles[k].before
      const binnenKaart = kaarten[k]
        ? `<img class="bk-img" src="${kaarten[k]}" alt="">`
        : `<div class="bk-half l"><img src="${esc(voor.photo_url)}" alt=""></div>
           <div class="bk-half r"><img src="${esc(na.photo_url)}" alt=""></div>
           <img class="bk-ov" src="${ORIGIN}${OVERLAY_SRC}" alt="">`
      return `<div class="bk">${binnenKaart}<div class="bk-lab">${lbl}</div></div>`
    }
    const [eerste, ...rest] = HOEKEN
    pagina("Foto's", titel('Start naast', 'nu'), STOCK.fotos, `
    <p class="intro"><b>Links je start, rechts nu.</b> Zelfde hoek, zelfde houding.</p>
    <div class="bks n${HOEKEN.length}">
      <div class="bk-groot">${kaart(...eerste)}</div>
      ${rest.length ? `<div class="bk-rest">${rest.map(h => kaart(...h)).join('')}</div>` : ''}
    </div>`, 'center 55%')
  }

  // ── 6. Kracht: ranglijst ──
  const krachtRij = (o, i) => `<div class="rk">
      <div class="th">${o.foto ? `<img src="${esc(o.foto)}" alt="" onerror="this.remove()">` : ''}</div>
      <div class="no">${String(i + 1).padStart(2, '0')}</div>
      <div class="mid"><div class="nm">${esc(o.name)}</div><div class="ds"><b>${esc(o.spier)}</b>. ${o.count}x gedaan${o.start != null && o.end != null ? `. Van ${num(o.start)} kg` : ''}</div></div>
      <div class="c"><div class="big">${o.end != null ? `${num(o.end)} kg` : '-'}</div><div class="sm">nu</div></div>
      <div class="c ${krachtKlasse(o.pct)}"><div class="big">${o.pct != null ? `${tekenGetal(o.pct)}%` : '-'}</div><div class="sm">${o.kgErbij != null ? `${tekenGetal(o.kgErbij)} kg` : 'geen start'}</div></div>
    </div>`
  const legenda = `<div class="leg"><span><b>Wit</b> 10% of meer</span><span class="m"><b>Grijs</b> tot 10%</span><span class="r"><b>Rood</b> gelijk of minder</span></div>`
  const krachtKop = titel('Sterker', 'geworden')
  if (!oefeningen.length) {
    pagina('Kracht', krachtKop, STOCK.kracht, `<p class="intro">Er zijn nog geen trainingen gelogd.</p>${t('workoutText') ? bericht(txt(t('workoutText'))) : ''}`)
  } else {
    // Eerste pagina: intro + legenda (±95 px) en eventueel het bericht.
    const eerste = Math.min(RIJEN_PER_PAGINA - 1, Math.max(1, Math.floor((RUIMTE - 95 - berichtPx(t('workoutText'))) / RIJ_PX)))
    const delen = [oefeningen.slice(0, eerste)]
    for (let i = eerste; i < oefeningen.length; i += RIJEN_PER_PAGINA) delen.push(oefeningen.slice(i, i + RIJEN_PER_PAGINA))
    delen.forEach((deel, d) => {
      const start = d === 0 ? 0 : eerste + (d - 1) * RIJEN_PER_PAGINA
      pagina('Kracht', krachtKop, STOCK.kracht, `
    ${d === 0 ? `<p class="intro"><b>${sterker} van de ${metWinst.length} oefeningen</b> ben je sterker geworden. Gesorteerd op procent sterker.</p>
    ${legenda}
    ${t('workoutText') ? bericht(txt(t('workoutText'))) : ''}` : `<p class="intro">Plek <b>${start + 1} tot ${start + deel.length}</b> van ${oefeningen.length}.</p>`}
    <div class="rks">${deel.map((o, i) => krachtRij(o, start + i)).join('')}</div>`, 'center 40%')
    })
  }

  // ── 7. Voeding ──
  if (t('journeyText')) {
    pagina('Voeding', titel('Jouw', 'voeding'), STOCK.voeding, `
    <p class="intro"><b>Hoe je binnenkwam</b> en wat we samen hebben bereikt.</p>
    ${bericht(txt(t('journeyText')))}`, 'center 50%')
  }

  // ── 8. Van je coach ──
  if (t('coachText') || t('planText')) {
    pagina('Afsluiting', titel('Van je', 'coach'), STOCK.coach, `
    ${t('coachText') ? bericht(txt(t('coachText'))) : ''}
    ${t('planText') ? `<div class="plan"><div class="lab sec">Jouw plan voor hierna</div><div class="msg-t">${txt(t('planText'))}</div></div>` : ''}`, 'center 25%')
  }

  const totaal = pages.length
  const nr = (i) => `${String(i + 1).padStart(2, '0')} / ${String(totaal).padStart(2, '0')}`
  const body = pages.map((p, i) => p.cover
    ? `<div class="page cover">
      <div class="top"><div class="brand"></div><div class="toplab">Traject ${esc(voornaam)}</div></div>
      ${p.html}
      <div class="ft"><div class="flogo"></div><span>${nr(i)}</span></div>
    </div>`
    : `<div class="page">
      <div class="kop"><img src="${esc(p.foto)}" alt="" style="object-position:${p.pos}"><div class="fade"></div>
        <div class="kop-t"><div class="lab">${esc(p.label)}</div><h2>${p.kop}</h2></div></div>
      <div class="top"><div class="brand"></div><div class="toplab">Traject ${esc(voornaam)}</div></div>
      <div class="pg">${p.html}</div>
      <div class="ft"><div class="flogo"></div><span>${nr(i)}</span></div>
    </div>`).join('\n')

  return `<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><title>Traject ${esc(naam)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Anton&family=Source+Sans+3:wght@400;700;800&display=swap" rel="stylesheet">
<style>
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{background:#161616;color:#fff;font-family:'Source Sans 3',system-ui,sans-serif;padding:6mm 0}
.page{position:relative;width:210mm;height:297mm;background:#0a0a0a;overflow:hidden;margin:0 auto 6mm;page-break-after:always}
.page:last-child{page-break-after:auto}
.dl-btn{position:fixed;top:14px;right:14px;z-index:99;background:${GOLD};color:#0a0a0a;border:none;border-radius:8px;padding:12px 18px;font:800 13px 'Source Sans 3',sans-serif;letter-spacing:.6px;text-transform:uppercase;cursor:pointer}
@media print{body{background:#0a0a0a;padding:0}.page{margin:0}.dl-btn{display:none}}
h1,h2,h3{font-weight:400}
em{font-style:normal;color:${GOLD}}
b{font-weight:700;color:#fff}
.top{position:absolute;top:6.4mm;left:12mm;right:12mm;display:flex;justify-content:space-between;align-items:flex-start;z-index:3}
.brand{width:13.4mm;height:12mm;background:url(${LOGO}) left top/contain no-repeat}
.toplab{margin-top:2.6mm;font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:#d0d0d0;text-shadow:0 1px 8px rgba(0,0,0,.7)}
.ft{position:absolute;bottom:4.6mm;left:12mm;right:12mm;display:flex;justify-content:space-between;align-items:flex-end;font-size:10.5px;font-weight:800;letter-spacing:2.2px;text-transform:uppercase;color:#666}
.flogo{width:5.6mm;height:5mm;background:url(${LOGO}) left bottom/contain no-repeat;opacity:.5}
.lab{font-size:13px;font-weight:800;letter-spacing:1.8px;text-transform:uppercase;color:#fff}
.lab.grijs{color:#b0b0b0}
.lab.sec{margin-top:7mm}
/* Cover */
.cv-kaart{position:absolute;top:24mm;left:50%;transform:translateX(-50%);width:118mm;aspect-ratio:4/5;border-radius:14px;overflow:hidden;background:#000}
.cv-dat{position:absolute;top:175.5mm;left:50%;transform:translateX(-50%);width:118mm;display:flex;font-size:16px;font-weight:800;letter-spacing:1.6px;text-transform:uppercase;color:#d0d0d0}
.cv-dat span{flex:1;text-align:center}
.cv-dat .nu{color:#fff}
.cover .txt{position:absolute;left:0;right:0;top:190mm;text-align:center;padding:0 12mm}
.cover .txt.leeg{top:110mm}
.cover .eyebrow{font-size:15px;font-weight:800;letter-spacing:3px;color:#fff;text-transform:uppercase}
.cover .eyebrow span{color:#b0b0b0;font-weight:400}
.cover h1{font-family:'Anton',sans-serif;font-size:96px;line-height:1.02;text-transform:uppercase;margin-top:3mm}
.cover p{font-size:20px;line-height:1.5;color:#d6d6d6;margin:4mm auto 0;max-width:150mm}
.cover .bar{width:16mm;height:2px;background:${GOLD};margin:6mm auto 0}
.kop .fade{position:absolute;inset:0}
/* Kopfoto op elke inhoudspagina */
.kop{position:absolute;top:0;left:0;right:0;height:66mm;overflow:hidden;background:#1b1512}
.kop img{width:100%;height:100%;object-fit:cover;display:block}
.kop .fade{background:linear-gradient(180deg,rgba(10,10,10,.45) 0%,rgba(10,10,10,.2) 30%,rgba(10,10,10,.7) 70%,#0a0a0a 100%)}
.kop-t{position:absolute;left:12mm;right:12mm;bottom:5mm;z-index:2}
.kop-t h2{font-family:'Anton',sans-serif;font-size:40px;line-height:1.05;text-transform:uppercase;margin-top:1.6mm;text-shadow:0 2px 14px rgba(0,0,0,.6)}
/* Inhoud */
.pg{position:absolute;top:70mm;left:12mm;right:12mm}
.pg .intro{font-size:19px;line-height:1.45;color:#d0d0d0}
.tiles{display:flex;gap:6mm;margin-top:6mm}
.tile{flex:1;padding-top:3.4mm;border-top:2px solid #fff}
.tile .n{font-family:'Anton',sans-serif;font-size:54px;line-height:1;margin-top:2.6mm;white-space:nowrap}
.tile .n.m{font-size:44px}
.tile .n small{font-size:.5em;color:#b0b0b0;margin-left:1mm}
.tile .n.goud{color:#fff}
.tile p{font-size:18px;line-height:1.4;color:#bdbdbd;margin-top:2.4mm}
.toc{display:grid;grid-template-columns:1fr 1fr;column-gap:6mm;margin-top:1.4mm}
.toc-r{display:flex;align-items:baseline;gap:4mm;padding:2.6mm 0;border-bottom:1px solid #1e1e1e}
.toc-r .no{font-family:'Anton',sans-serif;font-size:22px;color:#6a6a6a;width:9mm}
.toc-t{font-family:'Anton',sans-serif;font-size:22px;text-transform:uppercase}
.msg{display:flex;gap:4mm;align-items:flex-start;margin-top:7mm}
.msg img{width:13mm;height:13mm;border-radius:50%;object-fit:cover;background:#1c1c1c;flex:none;border:2px solid #fff}
.msg-b{flex:1;min-width:0;padding-top:.6mm}
.msg-t{font-size:19px;line-height:1.5;color:#d0d0d0;margin-top:1.8mm}
.plan .msg-t{margin-top:2mm}
.noot{font-size:17px;color:#bdbdbd;margin-top:2mm}
/* Binnen tegenover nu */
.bn{margin-top:4mm}
.bn-h,.bn-r{display:grid;grid-template-columns:1fr 46mm 46mm;align-items:center}
.bn-h{padding-bottom:2mm}
.bn-h .lab{text-align:right}
.bn-r{height:20mm;border-bottom:1px solid #1e1e1e}
.bn-l{font-family:'Anton',sans-serif;font-size:25px;line-height:1.1;text-transform:uppercase}
.bn-v{font-family:'Anton',sans-serif;font-size:31px;line-height:1;text-align:right;white-space:nowrap;color:#fff}
.bn-v.oud{color:#8a8a8a}
.lijst .li{margin-top:3.4mm}
.li-k{font-size:13px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:#fff}
.li-t{font-size:18px;line-height:1.45;color:#bdbdbd;margin-top:.6mm}
/* Gewicht */
.chart{display:block;margin-top:6mm}
/* Foto's: MY ARC before/after-kaarten (4:5) */
.bks{display:flex;gap:4mm;margin-top:5mm;align-items:flex-start}
.bk{position:relative;width:100%;aspect-ratio:4/5;border-radius:3mm;overflow:hidden;background:#000}
.bk-img{position:absolute;inset:0;width:100%;height:100%;display:block}
.bk-half{position:absolute;top:0;bottom:0;width:50%;overflow:hidden}
.bk-half.l{left:0}.bk-half.r{right:0}
.bk-half img{width:100%;height:100%;object-fit:cover;object-position:center top}
.bk-ov{position:absolute;inset:0;width:100%;height:100%;z-index:1}
.bk-lab{position:absolute;top:2.6mm;left:3mm;z-index:2;font-size:15px;font-weight:800;letter-spacing:1.8px;text-transform:uppercase;color:#fff;text-shadow:0 1px 6px rgba(0,0,0,.8)}
.bks.n1 .bk-groot{width:118mm;margin:0 auto}
.bks.n2 .bk-groot,.bks.n2 .bk-rest{flex:1}
.bks.n3 .bk-groot{width:122mm;flex:none}
.bks.n3 .bk-rest{flex:1;display:flex;flex-direction:column;gap:3mm}
/* Kracht */
.leg{display:flex;gap:6mm;margin-top:3mm;font-size:17px;color:#bdbdbd}
.leg b{font-weight:800;color:#fff}.leg .m b{color:#8a8a8a}.leg .r b{color:${RED}}
.rks{margin-top:2mm}
.rk{display:flex;align-items:center;height:29.4mm;border-bottom:1px solid #1e1e1e}
.rk .th{width:18mm;height:18mm;border-radius:2.2mm;overflow:hidden;background:#1c1c1c;flex:none;margin-right:4mm}
.rk .th img{width:100%;height:100%;object-fit:cover;display:block}
.rk .no{font-family:'Anton',sans-serif;font-size:28px;color:#3a3a3a;width:13mm;flex:none}
.rk .mid{flex:1;min-width:0}
.rk .nm{font-family:'Anton',sans-serif;font-size:25px;line-height:1.1;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rk .ds{font-size:17.5px;color:#bdbdbd;margin-top:1.4mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rk .ds b{color:#fff}
.rk .c{width:30mm;flex:none;text-align:right}
.rk .big{font-family:'Anton',sans-serif;font-size:31px;line-height:1;color:#fff;white-space:nowrap}
.rk .sm{font-size:13px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:#b0b0b0;margin-top:2.2mm;white-space:nowrap}
.rk .c.midden .big,.rk .c.midden .sm{color:#8a8a8a}
.rk .c.rood .big,.rk .c.rood .sm{color:${RED}}
</style></head><body>
<button class="dl-btn" onclick="window.print()">Download PDF</button>
${body}
</body></html>`
}

// De before/after-kaarten tekenen zoals op de tracking-pagina en als JPEG
// meegeven. Lukt een kaart niet (CORS), dan valt de PDF terug op HTML.
async function maakKaarten(data = {}) {
  const angles = { ...(data.angles || {}) }
  if (!angles.front?.before && data.photoPair) angles.cover = { before: data.photoPair.first, after: data.photoPair.last }
  const uit = {}
  await Promise.all(['front', 'side', 'back', 'cover'].map(async k => {
    const p = angles[k]
    if (!p?.before) return
    try {
      const canvas = document.createElement('canvas')
      const ok = await tekenTransformatie(canvas, p.before, p.after || p.before)
      if (ok) uit[k] = canvas.toDataURL('image/jpeg', 0.9)
    } catch (e) { console.warn('Transformatiekaart', k, 'via HTML:', e?.message) }
  }))
  return uit
}

// `bron` mag de data zelf zijn of een Promise ervan: dan gaat het venster al
// open vóór het ophalen, zodat de pop-upblokker niet ingrijpt.
export async function openTrajectForPrint(bron, meta) {
  // Venster meteen openen (anders blokkeert de browser de pop-up na het wachten).
  const win = window.open('', '_blank', 'width=900,height=1000')
  if (win) win.document.write('<body style="background:#0a0a0a;color:#fff;font:800 16px sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">PDF maken...</body>')
  let data
  try { data = await bron } catch (e) { if (win) win.close(); throw e }
  const kaarten = await maakKaarten(data || {})
  const html = generateTrajectHTML(data, { ...meta, kaarten })
  if (win && !win.closed) {
    // Kersten klikt zelf op "Download PDF" in het nieuwe venster.
    win.document.open(); win.document.write(html); win.document.close()
    return
  }
  // Pop-up geblokkeerd: printen via een verborgen iframe.
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'position:fixed;width:0;height:0;border:0'
  document.body.appendChild(iframe)
  const doc = iframe.contentDocument || iframe.contentWindow.document
  doc.open(); doc.write(html); doc.close()
  const go = () => { iframe.contentWindow.focus(); iframe.contentWindow.print(); setTimeout(() => document.body.removeChild(iframe), 1500) }
  const fonts = iframe.contentDocument?.fonts
  if (fonts?.ready) fonts.ready.then(() => setTimeout(go, 300), () => setTimeout(go, 300))
  else setTimeout(go, 1500)
}

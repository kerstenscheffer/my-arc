// src/modules/results/trajectPdfGenerator.js
// Bouwt de eind-van-traject-PDF (HTML → print → PDF) in de MA COACHING
// "PREP"-huisstijl: #0a0a0a, rood #E31837, koppen in Anton, tekst in Source Sans 3,
// vaste A4-pagina's met logo linksboven en paginateller rechtsonder.
// Geen CTA-pagina: dit rapport is voor bestaande klanten.

const RED = '#E31837'
const YEL = '#FFD700'
const LOGO = `${typeof window !== 'undefined' ? window.location.origin : ''}/ma-coaching-wit.png`
// Zelfde avatar als het coach-bericht op de client-home.
const COACH_PHOTO = 'https://i.ibb.co/mCQzTZrZ/ea169061-c9f1-4b4d-ab88-fc746cbde003.jpg'
const RIJEN_PER_PAGINA = 8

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

// Lijngrafiek gewicht: rode lijn, witte start- en eindpunt, grijze min/max.
function gewichtGrafiek(series) {
  if (!series || series.length < 2) return ''
  const W = 690, H = 250, px = 54, py = 24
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
    <polyline points="${pts}" fill="none" stroke="${RED}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${x(0)}" cy="${y(ws[0])}" r="7" fill="#fff"/>
    <circle cx="${x(series.length - 1)}" cy="${y(ws[ws.length - 1])}" r="7" fill="#fff"/>
  </svg>`
}

// Bericht van Kersten: kader met ronde foto, rood label en de tekst.
const bericht = (html, label = 'Bericht van Kersten') => `<div class="msg">
    <div class="msg-h"><img src="${COACH_PHOTO}" alt=""><span class="lab">${esc(label)}</span></div>
    <div class="msg-t">${html}</div>
  </div>`

// Kleur van de krachtwinst: wit = goed, geel = midden, rood = slecht.
const krachtKlasse = (pct) => pct == null ? 'rijk' : pct >= 10 ? '' : pct > 0 ? 'midden' : 'rijk'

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

  // ── Foto's per hoek ──
  const HOEKEN = [['front', 'Front'], ['side', 'Side'], ['back', 'Back']].filter(([k]) => angles[k]?.before)
  const coverPaar = angles.front?.before
    ? { voor: angles.front.before, na: angles.front.after || angles.front.before }
    : photoPair ? { voor: photoPair.first, na: photoPair.last } : null

  const pages = []

  // ── 1. Cover ──
  pages.push({ cover: true, html: `
    <div class="ph">
      ${coverPaar ? `<div class="half l"><img src="${esc(coverPaar.voor.photo_url)}" alt=""></div>
      <div class="half r"><img src="${esc(coverPaar.na.photo_url)}" alt=""></div>
      <div class="phlab l">Start</div><div class="phlab r">Nu</div>` : ''}
      <div class="fade"></div>
    </div>
    <div class="txt">
      <div class="eyebrow">${aantalWeken ? `${aantalWeken} weken` : 'Transformatie'} met ${esc(voornaam)}</div>
      <h1>Jouw<br>traject</h1>
      <p>${t('coverText') ? txt(t('coverText')) : `${esc(naam)}. Van ${esc(periodeStr || 'je start tot nu')}.`}</p>
      <div class="bar"></div>
    </div>` })

  // ── 2. Inleiding: jouw traject in cijfers ──
  const inhoud = [
    ['Gewicht', 'Je gewicht per week, van start tot nu.'],
    ...(HOEKEN.length ? [["Foto's", 'Front, side en back. Start naast nu.']] : []),
    ['Kracht', 'Je meest gedane oefeningen, van startgewicht naar eindgewicht.'],
    ...(t('journeyText') ? [['Voeding', 'Hoe je binnenkwam en wat we hebben bereikt.']] : []),
    ...((t('coachText') || t('planText')) ? [['Van je coach', 'Een persoonlijk woord en je plan voor hierna.']] : []),
  ]
  pages.push({ label: 'Inleiding', html: `
    <h2>Jouw traject in cijfers</h2>
    <p class="intro">${esc(voornaam)}, dit rapport laat zien wat je hebt neergezet. Alles komt uit je eigen logs in de app.</p>
    <div class="tiles">
      <div class="tile"><div class="lab">Gewicht</div><div class="n">${weight ? `${tekenGetal(weight.diff)} kg` : '-'}</div><p>${weight ? `Van ${num(weight.first.weight)} naar ${num(weight.last.weight)} kg.` : 'Geen gewicht gelogd.'}</p></div>
      <div class="tile"><div class="lab">Weken</div><div class="n">${aantalWeken ?? '-'}</div><p>${period ? `Sinds ${fmtKort(period.start)}.` : 'Geen data.'}</p></div>
      <div class="tile"><div class="lab">Kracht</div><div class="n">${gemPct != null ? `${tekenGetal(gemPct)}%` : '-'}</div><p>${metWinst.length ? `Gemiddeld over ${metWinst.length} oefeningen.` : 'Geen kracht gelogd.'}</p></div>
    </div>
    <h3>In dit rapport</h3>
    <div class="toc">${inhoud.map(([k, d], i) => `<div class="toc-r"><div class="no">${String(i + 1).padStart(2, '0')}</div><div><div class="toc-t">${k}</div><div class="toc-d">${d}</div></div></div>`).join('')}</div>
    ${t('introText') ? bericht(txt(t('introText'))) : ''}` })

  // ── 2b. Binnen tegenover nu (intake) ──
  // Hoogtes geschat in px (794 px paginabreedte): ruimte van bovenkant inhoud
  // tot voetregel ±1010 px. Past alles niet, dan krijgt "trots" een eigen pagina,
  // en zo nodig ook de intake-citaten.
  const binnen = meta.binnen || {}
  const bRijen = binnen.rijen || []
  const bVragen = (binnen.vragen || []).map(v => ({ ...v, tekst: kort(v.tekst, 320) }))
  const bTrots = (binnen.trots || []).map(x => ({ ...x, tekst: kort(x.tekst, 220) }))
  if (bRijen.length || bVragen.length || bTrots.length) {
    const regelsVan = (s) => String(s).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 76)), 0)
    const lijstPx = (items) => items.length ? 95 + items.reduce((h, it) => h + 34 + regelsVan(it.tekst) * 27, 0) : 0
    const kopPx = 110
    const tabelPx = bRijen.length ? 40 + bRijen.length * 84 : 0
    const tabel = bRijen.length ? `<div class="bn">
      <div class="bn-h"><span></span><span class="lab w">Binnen</span><span class="lab">Nu</span></div>
      ${bRijen.map(r => `<div class="bn-r"><div class="bn-l">${esc(r.label)}</div><div class="bn-v oud">${esc(r.binnen || '-')}</div><div class="bn-v">${esc(r.nu)}</div></div>`).join('')}
    </div>` : ''
    const vragenBox = bVragen.length ? `<div class="box lijst"><span class="lab y">Je kwam binnen met</span>${bVragen.map(v => `<div class="li"><div class="li-k">${esc(v.label)}</div><div class="li-t">${txt(v.tekst)}</div></div>`).join('')}</div>` : ''
    const trotsBox = bTrots.length ? `<div class="box lijst"><span class="lab">Waar je trots op was</span>${bTrots.map(x => `<div class="li"><div class="li-k">${fmtKort(x.datum)}</div><div class="li-t">${txt(x.tekst)}</div></div>`).join('')}</div>` : ''
    const intro = `<p class="intro">${binnen.datum ? `Zo kwam je binnen op ${fmtDate(binnen.datum)}. En zo ga je weg.` : 'Zo kwam je binnen. En zo ga je weg.'}</p>`
    const PAGINA = 1010
    if (kopPx + tabelPx + lijstPx(bVragen) + lijstPx(bTrots) <= PAGINA) {
      pages.push({ label: 'Binnen tegenover nu', html: `<h2>Binnen tegenover nu</h2>${intro}${tabel}${vragenBox}${trotsBox}` })
    } else if (kopPx + tabelPx + lijstPx(bVragen) <= PAGINA) {
      pages.push({ label: 'Binnen tegenover nu', html: `<h2>Binnen tegenover nu</h2>${intro}${tabel}${vragenBox}` })
      pages.push({ label: 'Trots op', html: `<h2>Waar je trots op was</h2><p class="intro">Uit je wekelijkse check-ins.</p>${trotsBox.replace('<span class="lab">Waar je trots op was</span>', '')}` })
    } else {
      pages.push({ label: 'Binnen tegenover nu', html: `<h2>Binnen tegenover nu</h2>${intro}${tabel}` })
      if (bVragen.length) pages.push({ label: 'Intake', html: `<h2>Zo kwam je binnen</h2><p class="intro">Je eigen antwoorden uit de intake.</p>${vragenBox.replace('<span class="lab y">Je kwam binnen met</span>', '')}` })
      if (bTrots.length) pages.push({ label: 'Trots op', html: `<h2>Waar je trots op was</h2><p class="intro">Uit je wekelijkse check-ins.</p>${trotsBox.replace('<span class="lab">Waar je trots op was</span>', '')}` })
    }
  }

  // ── 3. Gewicht ──
  pages.push({ label: 'Gewicht', html: `
    <h2>Gewicht</h2>
    <p class="intro">${weight ? `Je startte op ${num(weight.first.weight)} kg en staat nu op ${num(weight.last.weight)} kg.` : 'Er is nog geen gewicht gelogd.'}</p>
    ${weight ? `<div class="vs">
      <div class="vs-k"><div class="lab w">Start</div><div class="big">${num(weight.first.weight)} kg</div><div class="sub">${fmtKort(weight.first.date)}</div></div>
      <div class="vs-k"><div class="lab w">Nu</div><div class="big">${num(weight.last.weight)} kg</div><div class="sub">${fmtKort(weight.last.date)}</div></div>
      <div class="vs-k rood"><div class="lab">Verschil</div><div class="big">${tekenGetal(weight.diff)} kg</div><div class="sub">in ${weken(weight.first.date, weight.last.date)} weken</div></div>
    </div>
    ${gewichtGrafiek(weight.series)}
    <div class="box"><span class="lab y">Zo is het gemeten</span><br><b>${weight.series.length} weegmomenten</b> uit je logs in de app, van ${fmtKort(weight.first.date)} tot ${fmtKort(weight.last.date)}.</div>` : ''}
    ${t('photoText') ? bericht(txt(t('photoText'))) : ''}` })

  // ── 4. Foto's ──
  if (HOEKEN.length) {
    const kolom = (k) => {
      const p = angles[k]
      return [p.before, p.after || p.before]
    }
    pages.push({ label: "Foto's", html: `
    <h2>Foto's</h2>
    <p class="intro">Links je start, rechts nu. Zelfde hoek, zelfde houding.</p>
    <div class="fotos">${HOEKEN.map(([k, lbl]) => {
      const [voor, na] = kolom(k)
      return `<div class="frij">
        <div class="lab">${lbl}</div>
        <div class="fpaar">
          <div class="fv"><img src="${esc(voor.photo_url)}" alt=""><div class="fdat">Start. ${fmtKort(voor.photo_date)}</div></div>
          <div class="fv"><img src="${esc(na.photo_url)}" alt=""><div class="fdat">Nu. ${fmtKort(na.photo_date)}</div></div>
        </div>
      </div>`
    }).join('')}</div>` , fotos: HOEKEN.length })
  }

  // ── 5. Kracht: ranglijst, 8 rijen per pagina ──
  const krachtRij = (o, i) => `<div class="rk">
      <div class="no">${String(i + 1).padStart(2, '0')}</div>
      <div class="mid"><div class="nm">${esc(o.name)}</div><div class="ds">${esc(o.spier)}. ${o.count}x gedaan${o.start != null && o.end != null ? `. Van ${num(o.start)} kg` : ''}</div></div>
      <div class="c"><div class="big">${o.end != null ? `${num(o.end)} kg` : '-'}</div><div class="sm">nu</div></div>
      <div class="c ${krachtKlasse(o.pct)}"><div class="big">${o.pct != null ? `${tekenGetal(o.pct)}%` : '-'}</div><div class="sm">${o.kgErbij != null ? `${tekenGetal(o.kgErbij)} kg` : 'geen start'}</div></div>
    </div>`
  const legenda = `<div class="leg"><span><b>Wit</b> 10% of meer</span><span class="y"><b>Geel</b> tot 10%</span><span class="r"><b>Rood</b> gelijk of minder</span></div>`
  if (!oefeningen.length) {
    pages.push({ label: 'Kracht', html: `<h2>Kracht</h2><p class="intro">Er zijn nog geen trainingen gelogd.</p>${t('workoutText') ? bericht(txt(t('workoutText'))) : ''}` })
  } else {
    // Pagina 1: kop + legenda, en eventueel het bericht. Schat de hoogte van het
    // bericht (±70 tekens per regel, 28,5 px per regel) en vul de rest met rijen
    // van 111 px. Ruimte onder de legenda tot de voetregel: ±885 px.
    const regels = t('workoutText') ? t('workoutText').split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / 70)), 0) : 0
    const berichtPx = regels ? 115 + regels * 28.5 : 0
    const eerste = Math.min(RIJEN_PER_PAGINA - 1, Math.max(1, Math.floor((885 - berichtPx) / 111)))
    const delen = [oefeningen.slice(0, eerste)]
    for (let i = eerste; i < oefeningen.length; i += RIJEN_PER_PAGINA) delen.push(oefeningen.slice(i, i + RIJEN_PER_PAGINA))
    delen.forEach((deel, d) => {
      const start = d === 0 ? 0 : eerste + (d - 1) * RIJEN_PER_PAGINA
      pages.push({ label: `Kracht ${String(start + 1).padStart(2, '0')} tot ${String(start + deel.length).padStart(2, '0')}`, html: `
    ${d === 0 ? `<h2>Kracht</h2>
    <p class="intro">${sterker} van de ${metWinst.length} oefeningen ben je sterker geworden. Gesorteerd op procent sterker.</p>
    ${legenda}
    ${t('workoutText') ? bericht(txt(t('workoutText'))) : ''}` : `<h2>Kracht</h2>`}
    <div class="rks">${deel.map((o, i) => krachtRij(o, start + i)).join('')}</div>` })
    })
  }

  // ── 6. Voeding ──
  if (t('journeyText')) {
    pages.push({ label: 'Voeding', html: `
    <h2>Voeding</h2>
    <p class="intro">Hoe je binnenkwam en wat we samen hebben bereikt.</p>
    ${bericht(txt(t('journeyText')))}` })
  }

  // ── 7. Van je coach ──
  if (t('coachText') || t('planText')) {
    pages.push({ label: 'Van je coach', html: `
    <h2>Van je coach</h2>
    ${t('coachText') ? bericht(txt(t('coachText'))) : ''}
    ${t('planText') ? `<div class="box plan"><span class="lab">Jouw plan voor hierna</span><div class="msg-t">${txt(t('planText'))}</div></div>` : ''}` })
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
      <div class="top"><div class="brand"></div><div class="toplab">${esc(p.label)}</div></div>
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
.dl-btn{position:fixed;top:14px;right:14px;z-index:99;background:${RED};color:#fff;border:none;border-radius:8px;padding:12px 18px;font:800 13px 'Source Sans 3',sans-serif;letter-spacing:.6px;text-transform:uppercase;cursor:pointer}
@media print{body{background:#0a0a0a;padding:0}.page{margin:0}.dl-btn{display:none}}
h1,h2,h3{font-weight:400}
.top{position:absolute;top:6.4mm;left:12mm;right:12mm;display:flex;justify-content:space-between;align-items:flex-start;z-index:3}
.brand{width:13.4mm;height:12mm;background:url(${LOGO}) left top/contain no-repeat}
.toplab{margin-top:2.6mm;font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:#8a8a8a}
.ft{position:absolute;bottom:4.6mm;left:12mm;right:12mm;display:flex;justify-content:space-between;align-items:flex-end;font-size:10.5px;font-weight:800;letter-spacing:2.2px;text-transform:uppercase;color:#666}
.flogo{width:5.6mm;height:5mm;background:url(${LOGO}) left bottom/contain no-repeat;opacity:.5}
.lab{font-size:13px;font-weight:800;letter-spacing:1.8px;text-transform:uppercase;color:${RED}}
.lab.y{color:${YEL}}
.lab.w{color:#fff}
/* Cover */
.cover .ph{position:absolute;top:0;left:0;right:0;height:210mm;background:#1b1512}
.cover .half{position:absolute;top:0;bottom:0;width:50%;overflow:hidden}
.cover .half.l{left:0}.cover .half.r{right:0;border-left:2px solid #0a0a0a}
.cover .half img{width:100%;height:100%;object-fit:cover;object-position:center top;display:block}
.cover .phlab{position:absolute;top:24mm;z-index:2;font-size:15px;font-weight:800;letter-spacing:3px;text-transform:uppercase;text-shadow:0 2px 10px rgba(0,0,0,.7)}
.cover .phlab.l{left:12mm}.cover .phlab.r{left:calc(50% + 6mm)}
.cover .ph .fade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,10,10,.34) 0%,rgba(10,10,10,.12) 16%,rgba(10,10,10,.5) 36%,rgba(10,10,10,.74) 52%,rgba(10,10,10,.9) 76%,#0a0a0a 100%)}
.cover .txt{position:absolute;left:0;right:0;top:115mm;text-align:center;padding:0 12mm}
.cover .eyebrow{font-size:15px;font-weight:800;letter-spacing:3px;color:${RED};text-transform:uppercase}
.cover h1{font-family:'Anton',sans-serif;font-size:118px;line-height:1.02;text-transform:uppercase;margin-top:4mm;text-shadow:0 2px 18px rgba(0,0,0,.55)}
.cover p{font-size:20.5px;line-height:1.5;color:#d6d6d6;margin:6mm auto 0;max-width:150mm}
.cover .bar{width:16mm;height:2px;background:${RED};margin:8mm auto 0}
/* Inhoudspagina's */
.pg{padding:20mm 12mm 0}
.pg h2{font-family:'Anton',sans-serif;font-size:38px;text-transform:uppercase;line-height:1.08}
.pg .intro{font-size:19px;line-height:1.45;color:#d0d0d0;margin-top:2.4mm}
.pg h3{font-family:'Anton',sans-serif;font-size:24px;text-transform:uppercase;margin-top:7mm}
.tiles{display:flex;gap:3.4mm;margin-top:6mm}
.tile{flex:1;border:1px solid #2a2a2a;padding:4.6mm 4.6mm 5mm}
.tile .n{font-family:'Anton',sans-serif;font-size:54px;line-height:1;margin-top:3mm;white-space:nowrap}
.tile p{font-size:18px;line-height:1.4;color:#d0d0d0;margin-top:3mm}
.toc{margin-top:2mm}
.toc-r{display:flex;align-items:center;padding:3.6mm 0;border-bottom:1px solid #1e1e1e}
.toc-r .no{font-family:'Anton',sans-serif;font-size:28px;color:${RED};width:16mm;flex:none}
.toc-t{font-family:'Anton',sans-serif;font-size:25px;line-height:1.1;text-transform:uppercase}
.toc-d{font-size:17.5px;color:#bdbdbd;margin-top:1mm}
.box{margin-top:6mm;border:1px solid #2a2a2a;padding:4.6mm 5mm 5mm;font-size:18px;line-height:1.5;color:#d0d0d0}
.box b{color:#fff;font-weight:800}
.msg{margin-top:6mm;border:1px solid #2a2a2a;padding:4.6mm 5mm 5mm}
.msg-h{display:flex;align-items:center;gap:3.4mm}
.msg-h img{width:12mm;height:12mm;border-radius:50%;object-fit:cover;background:#1c1c1c;flex:none}
.msg-t{font-size:19px;line-height:1.5;color:#d0d0d0;margin-top:3.4mm}
.plan .msg-t{margin-top:2.6mm}
/* Binnen tegenover nu */
.bn{margin-top:5mm}
.bn-h,.bn-r{display:grid;grid-template-columns:1fr 46mm 46mm;align-items:center}
.bn-h{padding-bottom:2mm;border-bottom:1px solid #2a2a2a}
.bn-h .lab{text-align:right}
.bn-r{height:22mm;border-bottom:1px solid #1e1e1e}
.bn-l{font-family:'Anton',sans-serif;font-size:25px;line-height:1.1;text-transform:uppercase}
.bn-v{font-family:'Anton',sans-serif;font-size:31px;line-height:1;text-align:right;white-space:nowrap;color:#fff}
.bn-v.oud{color:#8a8a8a}
.lijst .li{margin-top:3.4mm}
.lijst .li:first-of-type{margin-top:2.4mm}
.li-k{font-size:13px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:#b0b0b0}
.li-t{font-size:18px;line-height:1.45;color:#d0d0d0;margin-top:.8mm}
/* Gewicht */
.vs{display:flex;gap:3.4mm;margin-top:6mm}
.vs-k{flex:1;border:1px solid #2a2a2a;padding:4.6mm 4.6mm 5mm}
.vs-k.rood{border-color:${RED}}
.vs-k .big{font-family:'Anton',sans-serif;font-size:44px;line-height:1;margin-top:3mm;white-space:nowrap}
.vs-k .sub{font-size:17px;color:#bdbdbd;margin-top:2.4mm}
.chart{display:block;margin-top:6mm}
/* Foto's */
.fotos{margin-top:4mm}
.frij{margin-top:4mm}
.fpaar{display:flex;gap:2mm;margin-top:2mm}
.fv{flex:1;position:relative;height:66mm;overflow:hidden;background:#1c1c1c;border-radius:2.2mm}
.fv img{width:100%;height:100%;object-fit:cover;object-position:center top;display:block}
.fdat{position:absolute;left:0;right:0;bottom:0;padding:6mm 3mm 2.4mm;background:linear-gradient(180deg,rgba(10,10,10,0),rgba(10,10,10,.85));font-size:13px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;text-shadow:0 1px 6px rgba(0,0,0,.6)}
/* Kracht */
.leg{display:flex;gap:6mm;margin-top:3mm;font-size:17px;color:#d0d0d0}
.leg b{font-weight:800;color:#fff}.leg .y b{color:${YEL}}.leg .r b{color:${RED}}
.rks{margin-top:3mm}
.rk{display:flex;align-items:center;height:29.4mm;border-bottom:1px solid #1e1e1e}
.rk .no{font-family:'Anton',sans-serif;font-size:28px;color:#3a3a3a;width:14mm;flex:none}
.rk .mid{flex:1;min-width:0}
.rk .nm{font-family:'Anton',sans-serif;font-size:25px;line-height:1.1;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rk .ds{font-size:17.5px;color:#bdbdbd;margin-top:1.4mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rk .c{width:30mm;flex:none;text-align:right}
.rk .big{font-family:'Anton',sans-serif;font-size:31px;line-height:1;color:#fff;white-space:nowrap}
.rk .sm{font-size:13px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:#b0b0b0;margin-top:2.2mm;white-space:nowrap}
.rk .c.midden .big,.rk .c.midden .sm{color:${YEL}}
.rk .c.rijk .big,.rk .c.rijk .sm{color:${RED}}
</style></head><body>
<button class="dl-btn" onclick="window.print()">Download PDF</button>
${body}
</body></html>`
}

export function openTrajectForPrint(data, meta) {
  const html = generateTrajectHTML(data, meta)
  const win = window.open('', '_blank', 'width=900,height=1000')
  if (win) {
    // Kersten klikt zelf op "Download PDF" in het nieuwe venster.
    win.document.write(html); win.document.close()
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

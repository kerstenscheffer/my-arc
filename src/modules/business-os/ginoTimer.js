// src/modules/business-os/ginoTimer.js
//
// Taaktimer van Business OS (6 nov 2026). Eén timer tegelijk, met de eindtijd in
// localStorage zodat hij herladen en andere tabbladen overleeft. Afvinken en tijd
// loggen gaan via de bestaande routes: projectStappen.schrijfPlan voor bordkaarten,
// het Vandaag-afvinken + ProductivityService.logTime voor productivity_tasks
// (dezelfde tijdlog als de CoachHub-timer, FloatingTaskTimer).
//
// Stand: { taak: { soort: 'kaart' | 'taak' | 'eigen', id, projectId, titel },
//          totaal: ms gepland (incl. verlengingen), eind: ms-tijdstip of null (pauze),
//          rest: ms over tijdens pauze of null }

import { useState, useEffect, useCallback } from 'react'
import { eerstvolgendeVanKersten } from './testBord.js'

const KEY = 'business_os_timer'

const leesStand = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY))
    return s?.taak && s.totaal > 0 ? s : null
  } catch { return null }
}
// Zelfde tabblad: 'storage' vuurt alleen in andere tabbladen. Dit event houdt
// de grote timer (TimerOverlay, overal in de app) en Business OS gelijk.
export const TIMER_EVENT = 'gino-timer-stand'
// Kiezer openen vanaf elke plek (puntjesmenu van Gino): TimerOverlay luistert.
export const KIES_EVENT = 'gino-timer-kies'
export const TIMER_SLEUTEL = KEY
export const openTimerKiezer = () => { try { window.dispatchEvent(new Event(KIES_EVENT)) } catch { /* geen window */ } }
const bewaarStand = (s) => {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s))
    else localStorage.removeItem(KEY)
  } catch { /* privé-venster */ }
  try { window.dispatchEvent(new Event(TIMER_EVENT)) } catch { /* geen window */ }
}

// Timer starten buiten een component (week in Business OS, 4 dec 2026): zelfde
// stand als useGinoTimer().start; de grote timer (TimerPoort) pakt hem via het event op.
export function startTimerBuiten(taak, minuten) {
  ontgrendelGeluid()
  const ms = Math.round(minuten * 60000)
  bewaarStand({ taak, totaal: ms, eind: Date.now() + ms, rest: null, gestart: Date.now() })
}
export const leesTimerStand = () => leesStand()

export const restVan = (s, nu = Date.now()) => (!s ? 0 : s.eind ? Math.max(0, s.eind - nu) : Math.max(0, s.rest || 0))
export const gewerktMinuten = (s) => (s ? Math.round((s.totaal - restVan(s)) / 60000) : 0)
export const klok = (ms) => {
  const t = Math.ceil(ms / 1000)
  const u = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60
  const mm = String(m).padStart(u ? 2 : 1, '0'), ss = String(s).padStart(2, '0')
  return u ? `${u}:${mm}:${ss}` : `${mm}:${ss}`
}

// ── Geluid: kort tweetonig signaal via Web Audio. Ontgrendelen bij de Start-tik
// (iOS speelt anders niets af). Faalt stil: het licht in de bol blijft.
let audio = null
export function ontgrendelGeluid() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    if (!audio) audio = new AC()
    if (audio.state === 'suspended') audio.resume()
  } catch { /* geen audio */ }
}
export function speelGeluid() {
  try {
    ontgrendelGeluid()
    if (!audio) return
    const t0 = audio.currentTime + 0.02
    ;[[880, 0], [1320, 0.18], [880, 0.5], [1320, 0.68]].forEach(([hz, na]) => {
      const osc = audio.createOscillator()
      const vol = audio.createGain()
      osc.type = 'sine'
      osc.frequency.value = hz
      vol.gain.setValueAtTime(0.0001, t0 + na)
      vol.gain.exponentialRampToValueAtTime(0.25, t0 + na + 0.02)
      vol.gain.exponentialRampToValueAtTime(0.0001, t0 + na + 0.16)
      osc.connect(vol).connect(audio.destination)
      osc.start(t0 + na)
      osc.stop(t0 + na + 0.18)
    })
  } catch { /* geen audio */ }
}

export function useGinoTimer() {
  const [stand, setStand] = useState(leesStand)
  const [nu, setNu] = useState(() => Date.now())

  const zet = useCallback((s) => { bewaarStand(s); setStand(s); setNu(Date.now()) }, [])

  // Ander tabblad startte of stopte een timer.
  useEffect(() => {
    const opOpslag = (e) => { if (!e.key || e.key === KEY) { setStand(leesStand()); setNu(Date.now()) } }
    window.addEventListener('storage', opOpslag)
    window.addEventListener(TIMER_EVENT, opOpslag)
    return () => {
      window.removeEventListener('storage', opOpslag)
      window.removeEventListener(TIMER_EVENT, opOpslag)
    }
  }, [])

  const loopt = !!stand?.eind
  const rest = restVan(stand, nu)
  const af = loopt && rest <= 0

  // Tikken zolang hij loopt; stopt vanzelf bij nul.
  useEffect(() => {
    if (!loopt || af) return undefined
    const t = setInterval(() => setNu(Date.now()), 1000)
    return () => clearInterval(t)
  }, [loopt, af])

  const start = useCallback((taak, minuten) => {
    ontgrendelGeluid()
    const ms = Math.round(minuten * 60000)
    zet({ taak, totaal: ms, eind: Date.now() + ms, rest: null, gestart: Date.now() })
  }, [zet])
  const pauze = useCallback(() => { if (stand?.eind) zet({ ...stand, eind: null, rest: restVan(stand) }) }, [stand, zet])
  const hervat = useCallback(() => {
    ontgrendelGeluid()
    if (stand && !stand.eind) zet({ ...stand, eind: Date.now() + (stand.rest || 0), rest: null })
  }, [stand, zet])
  // Ook negatief (-10 knop, 4 dec 2026): er blijft altijd minstens 1 minuut over.
  // Gepauzeerd blijft gepauzeerd.
  const verleng = useCallback((minuten) => {
    if (!stand) return
    const oud = restVan(stand)
    const nieuw = Math.max(minuten < 0 ? Math.min(oud, 60000) : 0, oud + minuten * 60000)
    const totaal = Math.max(nieuw, stand.totaal + (nieuw - oud))
    zet(stand.eind
      ? { ...stand, totaal, eind: Date.now() + nieuw, rest: null }
      : { ...stand, totaal, eind: null, rest: nieuw })
  }, [stand, zet])
  const sluit = useCallback(() => zet(null), [zet])

  return { stand, rest, af, gepauzeerd: !!stand && !stand.eind, start, pauze, hervat, verleng, sluit }
}

// Lopende timer voor de tijdaudit (4 dec 2026): { titel, start, gepauzeerd } of
// null. Tikt elke 30 s (genoeg voor een agenda) in plaats van elke seconde.
export function useLopendeTimer() {
  const [stand, setStand] = useState(leesStand)
  const [, tik] = useState(0)
  useEffect(() => {
    const opnieuw = () => setStand(leesStand())
    window.addEventListener('storage', opnieuw)
    window.addEventListener(TIMER_EVENT, opnieuw)
    const t = setInterval(() => tik(n => n + 1), 30000)
    return () => {
      window.removeEventListener('storage', opnieuw)
      window.removeEventListener(TIMER_EVENT, opnieuw)
      clearInterval(t)
    }
  }, [])
  if (!stand) return null
  const nu = Date.now()
  return {
    titel: stand.taak.titel,
    start: stand.gestart || nu - Math.max(0, stand.totaal - restVan(stand, nu)),
    nu,
    gepauzeerd: !stand.eind,
  }
}

// Open bordkaarten van Kersten (projecten in uitvoering, wie kersten, klaar niet true) in drie groepen:
//   nu: per fase de eerstvolgende kaart, dezelfde regel als de witte rand (eerstvolgendeVanKersten, zonder voorstellen)
//   later: overige open kaarten zonder voorstel
//   voorstellen: voorstel true (Gino bedacht, Kersten bevestigde nog niet)
// Elke groep op dag, zonder dag achteraan.
export function openKaarten(projecten) {
  const nu = [], later = [], voorstellen = []
  for (const p of projecten || []) {
    for (const fase of p.plan?.fases || []) {
      const stappen = fase.stappen || []
      const eerst = eerstvolgendeVanKersten(stappen)
      stappen.forEach((s, si) => {
        if (!s?.id || s.wie !== 'kersten' || s.klaar === true || !s.titel) return
        const k = { soort: 'kaart', id: s.id, projectId: p.id, titel: s.titel, project: p.titel, fase: fase.naam || '', dag: s.dag || null }
        if (s.voorstel === true) voorstellen.push(k)
        else if (si === eerst) nu.push(k)
        else later.push(k)
      })
    }
  }
  const opDag = (a, b) => (a.dag || '9').localeCompare(b.dag || '9')
  return { nu: nu.sort(opDag), later: later.sort(opDag), voorstellen: voorstellen.sort(opDag) }
}

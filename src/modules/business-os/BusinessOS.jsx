// src/modules/business-os/BusinessOS.jsx
//
// Business OS (30 okt 2026): het ene scherm waar alles samenkomt. Bovenaan het
// maanddoel, in het midden de keten content → lead → reactie → call → sale met
// de zwakste schakel en de terugrekensom, links de agents (pg_cron-jobs), rechts
// de calls van vandaag en de laatste sales. Indeling van het Jarvis-dashboard,
// kleuren MY ARC: zwart, dik wit, groen accent, blokken los op de pagina in
// plaats van in kaders. Data: RPC get_business_os (business-os.sql).
// Sinds 30 okt: de reactor-ring (% van maanddoel) is het gezicht van de AI-chat
// eronder: hij ademt rustig en versnelt zolang de chat denkt.
// Sinds 30 okt (middag): de pagina staat vast op schermhoogte, alleen de chat
// scrolt. De cijferpanelen zitten achter de puntjes-knop rechtsboven en openen
// als zijpaneel (desktop) of bottom sheet (mobiel).
// Sinds 30 okt (avond): geen begroeting meer; ring, cijferregel en chatbalk
// vormen één groep midden op het scherm, de ring schaalt mee met de hoogte.
// Stem-modus (30 okt): klik op de ring = Gino spreekt antwoorden hardop
// (stem.js). Klik tijdens het praten stopt alleen het praten. Zolang hij praat
// pulseert de ring in een eigen, sneller ritme.
// Stem (30 okt, avond): altijd eerst ElevenLabs (Gino-stem); de Mac-stem is
// alleen noodterugval. Faalt ElevenLabs, dan gloeit de bol kort oranjerood
// (.fout), zonder tekst of icoon.

import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { MoreHorizontal, X, CalendarDays, ChevronLeft, User, PhoneForwarded, PhoneCall, Trophy, FileText } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { colors } from '../../ui/tokens'
import { createPortal } from '../../client/paginaPortal'
import { useModalHost } from '../../coach/ModalHost'
import BusinessChat from './BusinessChat'
import GinoToneel from './GinoToneel'
import GinoHerinnering from './GinoHerinnering'
import GinoKalender from './GinoKalender'
import { useTijdPlek } from './tijdPlek'
import Geldplan from './Geldplan'
import { laadGeldplan, geldplanVoorGino } from './geldplanData'
import Aanbod from './Aanbod'
import { useAanbod } from './aanbodOpslag'
import { aanbodVoorGino } from './aanbodData'
import { useNieuweMannen } from './useNieuweMannen'
import { nieuweMannenVoorGino } from './nieuweMannenData'
import { bewaarOordeel } from './feedback'
import { BewaarKnop, SchermenLijst } from './schermen'
import { laadSchermen, verwijderScherm, markeerGetoond, schermenVoorGino } from './schermenData'
import Notities from './Notities'
import { useNotities, notitiesVoorGino } from './notitiesData'
import GinoDocument from './GinoDocument'
import { useGinoDocumenten, useDocumentDicht, documentenVoorGino } from './documentData'
import * as stem from './stem'
import ContentPlanningService from '../output-planning/ContentPlanningService'
import { typeLabel } from './contentStand'
import { metStand, laadStandPerDag, standVoorGino, STANDEN, STAND_KLEUR, zonderTest, contentLink, contentUitHash, openContent, CONTENT_OPEN, CONTENT_GEWIJZIGD } from './contentStatusData'
import ContentPreview from './ContentPreview'
import { StandChip, StandLegenda } from './contentStatus'
// Met extensie: GinoTimer.jsx en ginoTimer.js botsen anders op macOS (hoofdletterongevoelig).
import { TimerKiezer, TimerBlok } from './GinoTimer.jsx'
import { useGinoTimer, speelGeluid, gewerktMinuten } from './ginoTimer.js'
import { schrijfPlan, wijzigStap } from './projectStappen'
import ProductivityService from '../productivity/ProductivityService'
import PrioriteitenMatrix from './PrioriteitenMatrix'

const contentService = new ContentPlanningService(supabase)
const productivityService = new ProductivityService(supabase)

const C = {
  bg: colors.bg,
  rand: colors.borderSubtle,
  wit: colors.textPrimary,
  gloed: 'rgba(255, 255, 255, 0.35)',
  tekst: colors.textPrimary,
  zacht: colors.textSecondary,
  groen: colors.success,
  oranje: '#f59e0b',
  rood: colors.danger,
}
const NUM = { fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em' }
const LABEL = { fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase' }
const DOEL_KEY = 'business_os_doel'
const PRIJS_KEY = 'business_os_prijs'

// De onderdelen achter de puntjes-knop, in deze volgorde.
const ONDERDELEN = [
  ['vandaag', 'Vandaag · agenda, taken, beloftes en calls'],
  ['timer', 'Timer'],
  ['prioriteiten', 'Prioriteiten'],
  ['geldplan', 'Geldplan · 6 maanden cashflow en break-even'],
  ['aanbod', 'Aanbod'],
  ['schermen', 'Mijn schermen · tik om opnieuw te laten zien'],
  ['notities', 'Notities · vastgezette antwoorden van Gino'],
  ['content', 'Content · komende 14 dagen'],
  ['week', 'Week · inputs vs doel'],
  ['kern', 'Kerncijfers · deze maand'],
  ['keten', 'De keten · deze maand vs. gemiddelde'],
  ['acties', 'Acties deze week'],
  ['som', 'Terugrekensom · wat is er nodig'],
  ['calls', 'Calls · komende 3 dagen'],
  ['sales', 'Laatste sales'],
  ['opvolgen', 'Opvolgen · uitgestelde sales'],
  ['agents', 'Agents'],
]

// Niet voor teamleden: bevat agenda, privé geldplan, aanbod-rekenaar of de Mac-agents.
const BEPERKT_VERBORGEN = ['vandaag', 'timer', 'prioriteiten', 'geldplan', 'aanbod', 'calls', 'agents']

// Leesbare namen voor de cron-jobs. Onbekende jobs tonen hun eigen naam.
const AGENTS = {
  'instagram-sync': 'Instagram-sync',
  'meta-ad-insights': 'Meta ads-cijfers',
  'meta-ad-spend': 'Adspend',
  'meta-capi-flush': 'Meta conversies',
  'run-notification-schedules': 'Klantmeldingen',
  'sync-calendly-bookings': 'Calendly-boekingen',
  'agenda-sync': 'Google Agenda',
  'weekreview-herinnering': 'Weekreview-herinnering',
}

// Per schakel: wat je doet als 'ie de zwakste is.
const ACTIES = {
  views: 'Bereik zakt: post weer dagelijks een reel en 4-5 magnets, hergebruik je best bekeken hooks.',
  leads: 'Minder leads op het bord: zet elke commenter dezelfde dag op het bord en post meer magnets.',
  reactie: 'Minder reacties: herschrijf het eerste magnet-bericht en stuur de outreach-ronde van 100 per dag.',
  call: 'Reacties worden geen calls: stel in elk gesprek binnen 3 berichten een call voor.',
  sale: 'Calls worden geen sales: luister je laatste 3 calls terug op bezwaren en pas je pitch aan.',
  prijs: 'Lagere orderwaarde: verkoop vaker het 12-weken traject of verhoog je prijs.',
}

const euro = (n) => '€' + Math.round(Number(n) || 0).toLocaleString('nl-NL')
const getal = (n) => {
  const v = Number(n) || 0
  if (v >= 1e6) return (v / 1e6).toFixed(1).replace('.', ',') + 'M'
  if (v >= 1e4) return Math.round(v / 1e3) + 'K'
  return Math.round(v).toLocaleString('nl-NL')
}
const lees = (key, std) => {
  try { return Number(localStorage.getItem(key)) || std } catch { return std }
}
const bewaar = (key, v) => {
  try { localStorage.setItem(key, String(v)) } catch { /* privé-venster */ }
}

// Paneel voor één onderdeel: zijpaneel rechts op desktop, bottom sheet op
// mobiel. Scrolt zelf; sluit met het kruisje, een klik ernaast of Escape.
// vol = het hele scherm, dicht zwart (Aanbod in de stand Laten zien: bij scherm
// delen in een call mag er niets van Business OS doorheen schemeren). De stand
// Rekenen van het Aanbod staat niet in een Blad maar boven de bol.
function Blad({ titel, isMobile, breed, vol, onSluit, children }) {
  const host = useModalHost()
  useEffect(() => {
    const toets = (e) => { if (e.key === 'Escape') onSluit() }
    window.addEventListener('keydown', toets)
    return () => window.removeEventListener('keydown', toets)
  }, [onSluit])
  if (!host) return null
  return createPortal(
    <>
      <div onClick={onSluit} style={{ position: 'fixed', inset: 0, zIndex: 2147483400, background: 'rgba(0,0,0,0.6)' }} />
      <div role="dialog" aria-label={titel} style={{
        position: 'fixed', zIndex: 2147483401, background: '#0a0a0a', color: C.tekst,
        display: 'flex', flexDirection: 'column',
        ...(vol
          ? { inset: 0, background: C.bg }
          : isMobile
            ? { left: 0, right: 0, bottom: 0, maxHeight: breed ? '92dvh' : '80dvh', borderRadius: '20px 20px 0 0', borderTop: `1px solid ${C.rand}` }
            : { top: 0, right: 0, bottom: 0, width: breed ? 'min(720px, 100%)' : 'min(440px, 100%)', borderLeft: `1px solid ${C.rand}` }),
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: vol ? 'calc(12px + env(safe-area-inset-top, 0px)) 12px 12px 20px' : '12px 12px 12px 20px', borderBottom: `1px solid ${C.rand}`, flexShrink: 0 }}>
          <span style={{ ...LABEL, color: C.wit }}>{titel}</span>
          <button type="button" onClick={onSluit} title="Sluiten" style={{
            width: 40, height: 40, borderRadius: '50%', border: 'none', background: 'transparent',
            color: C.wit, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <X size={20} />
          </button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '16px 20px calc(24px + env(safe-area-inset-bottom, 0px))' }}>
          {children}
        </div>
      </div>
    </>,
    host,
  )
}

// Reactor = Gino, de AI-assistent. In het midden alleen licht: een gloeiende
// kern die ademt. Status via licht, geen iconen: stem uit = gedimd en traag,
// stem aan = fel en sneller, bezig = ringen jagen en de kern flikkert, praat =
// ritmisch pulseren. Aanzetten geeft een lichtgolf + flits (.ontwaakt), uitzetten
// dooft zacht (.dooft). De dunne groene boog = % van het maanddoel.
// Bij reduced-motion wisselt alleen de helderheid.
const REACTOR_CSS = `
  @keyframes bos-draai { to { transform: rotate(360deg) } }
  @keyframes bos-terug { to { transform: rotate(-360deg) } }
  @keyframes bos-puls { 0%,100% { opacity: .75; transform: scale(.95) } 50% { opacity: 1; transform: scale(1.03) } }
  @keyframes bos-sluimer { 0%,100% { opacity: .45; transform: scale(.9) } 50% { opacity: .8; transform: scale(1) } }
  @keyframes bos-adem { 0%,100% { opacity: .3; transform: scale(.9) } 50% { opacity: .6; transform: scale(1) } }
  @keyframes bos-adem-aan { 0%,100% { opacity: .6; transform: scale(1.02) } 50% { opacity: .95; transform: scale(1.12) } }
  @keyframes bos-flikker { 0%,100% { opacity: 1 } 20% { opacity: .55 } 35% { opacity: .95 } 55% { opacity: .65 } 80% { opacity: .9 } }
  @keyframes bos-praat { 0%,100% { opacity: .6; transform: scale(.92) } 30% { opacity: 1; transform: scale(1.1) } 60% { opacity: .8; transform: scale(.98) } }
  @keyframes bos-golf { 0% { opacity: .9; transform: scale(.5) } 100% { opacity: 0; transform: scale(2.3) } }
  @keyframes bos-flits { 0% { opacity: 0 } 25% { opacity: 1 } 100% { opacity: 0 } }
  @keyframes bos-dooft { 0% { opacity: 1; transform: scale(1.03) } 100% { opacity: .45; transform: scale(.9) } }
  .bos-r .bos-lijf { position: absolute; inset: 0; opacity: .5; transition: opacity .6s ease }
  .bos-r.aan .bos-lijf, .bos-r.praat .bos-lijf { opacity: 1 }
  .bos-r .bos-a { transform-origin: 120px 120px; transform-box: view-box; animation: bos-draai calc(var(--d) * 1.6) linear infinite }
  .bos-r .bos-a.terug { animation-name: bos-terug }
  .bos-r.aan .bos-a { animation-duration: calc(var(--d) * .7) }
  .bos-r .bos-kern { transform-origin: 120px 120px; transform-box: view-box; animation: bos-sluimer 6s ease-in-out infinite }
  .bos-r.aan .bos-kern { animation: bos-puls 3s ease-in-out infinite }
  .bos-r .bos-halo { animation: bos-adem 6s ease-in-out infinite }
  .bos-r.aan .bos-halo { animation: bos-adem-aan 3.5s ease-in-out infinite }
  .bos-r.bezig .bos-a { animation-duration: calc(var(--d) / 5) }
  .bos-r.bezig .bos-kern { animation: bos-flikker 1.1s ease-in-out infinite }
  .bos-r.bezig .bos-halo { animation-duration: 1.4s }
  .bos-r.praat .bos-kern { animation: bos-praat .7s ease-in-out infinite }
  .bos-r.praat .bos-halo { animation: bos-praat 1.1s ease-in-out infinite }
  .bos-r.dooft .bos-kern { animation: bos-dooft .6s ease-out forwards }
  @keyframes bos-fout { 0% { opacity: 0 } 20% { opacity: .9 } 45% { opacity: .5 } 65% { opacity: .8 } 100% { opacity: 0 } }
  .bos-r .bos-fout { opacity: 0 }
  .bos-r.fout .bos-fout { animation: bos-fout 1.8s ease-out }
  .bos-r .bos-golf, .bos-r .bos-flits { opacity: 0 }
  .bos-r.ontwaakt .bos-golf { animation: bos-golf .7s ease-out }
  .bos-r.ontwaakt .bos-flits { animation: bos-flits .7s ease-out }
  /* timer afgelopen: dezelfde lichtgolf + flits, drie keer */
  .bos-r.wekker .bos-golf { animation: bos-golf .9s ease-out 3 }
  .bos-r.wekker .bos-flits { animation: bos-flits .9s ease-out 3 }
  @media (prefers-reduced-motion: reduce) {
    .bos-r.wekker .bos-golf { animation: none }
    .bos-r.wekker .bos-flits { animation: none; opacity: .7 }
    .bos-r .bos-a, .bos-r .bos-kern, .bos-r .bos-halo, .bos-r.aan .bos-a, .bos-r.aan .bos-kern, .bos-r.aan .bos-halo,
    .bos-r.bezig .bos-a, .bos-r.bezig .bos-kern, .bos-r.praat .bos-kern, .bos-r.praat .bos-halo,
    .bos-r.dooft .bos-kern, .bos-r.ontwaakt .bos-golf, .bos-r.fout .bos-fout { animation: none }
    .bos-r.fout .bos-fout { opacity: .6 }
    .bos-r .bos-halo { opacity: .4 }
    .bos-r.aan .bos-halo, .bos-r.bezig .bos-halo, .bos-r.praat .bos-halo { opacity: .85 }
  }
`

// iPhone (ook Capacitor): rondjes rechtsboven onder de statusbalk.
const BOVEN_MOBIEL = 'calc(12px + env(safe-area-inset-top, 0px))'
// Chatbalk-maten (BusinessChat): invoerveld 40 hoog (knoppen 30 + marge 2 + padding 2 + rand 1), statusregel 26, vast 6 px ertussen.
const BALK_H = 40
const STATUS_H = 26
const STATUS_GAT = 6
const KLEIN_BOL = 40 // bol naast de balk op telefoon: even hoog als de balk
// Het losse Mac-lampje op de bol is weg (6 nov): de Mac/API-aanduiding staat nu
// boven de bol, gerenderd door BusinessChat in het vak macPlekEl.

function Reactor({ pct, maat, bezig, praat, stemAan, fout, wekker = false, melding, onKlik, zonderNaam = false, klikTitel = null }) {
  const R = 96
  const omtrek = 2 * Math.PI * R
  // Eenmalige overgang bij wisselen van de stem: .ontwaakt (aan) of .dooft (uit).
  const [overgang, setOvergang] = useState(null)
  const vorige = useRef(stemAan)
  useEffect(() => {
    if (vorige.current === stemAan) return
    vorige.current = stemAan
    setOvergang(stemAan ? 'ontwaakt' : 'dooft')
    const t = setTimeout(() => setOvergang(null), stemAan ? 700 : 600)
    return () => clearTimeout(t)
  }, [stemAan])
  const klassen = ['bos-r', stemAan && 'aan', fout && 'fout', praat ? 'praat' : bezig && 'bezig', overgang, wekker && 'wekker'].filter(Boolean).join(' ')
  const labelMaat = maat >= 200 ? '0.62rem' : '0.56rem'
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={klassen} style={{ position: 'relative', width: maat, height: maat, margin: '0 auto', cursor: 'pointer' }}
        role="button" tabIndex={0} title={klikTitel || `Gino, stem ${stemAan ? 'uit' : 'aan'}zetten`} aria-pressed={stemAan}
        aria-label={`Gino, stem ${stemAan ? 'aan' : 'uit'}${praat ? '. Gino praat' : bezig ? '. Gino denkt na' : ''}`}
        onClick={onKlik} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onKlik() } }}>
        <style>{REACTOR_CSS}</style>
        <div className="bos-lijf">
          <div className="bos-halo" style={{
            position: 'absolute', inset: '-14%', borderRadius: '50%', pointerEvents: 'none',
            background: `radial-gradient(circle, ${C.groen}66 0%, ${C.groen}1f 45%, transparent 70%)`,
          }} />
          <svg viewBox="0 0 240 240" width={maat} height={maat} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
            <defs>
              <radialGradient id="bos-kern">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
                <stop offset="18%" stopColor={C.groen} stopOpacity="0.9" />
                <stop offset="50%" stopColor={C.groen} stopOpacity="0.35" />
                <stop offset="100%" stopColor={C.groen} stopOpacity="0" />
              </radialGradient>
              <filter id="bos-gloed" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="3" result="b" />
                <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
            </defs>

            {/* tikkenring */}
            <g className="bos-a" style={{ '--d': '60s' }}>
              {Array.from({ length: 72 }, (_, i) => (
                <line key={i} x1="120" y1="4" x2="120" y2={i % 6 ? 9 : 14}
                  stroke="#ffffff" strokeOpacity={i % 6 ? 0.18 : 0.5} strokeWidth={i % 6 ? 1 : 2}
                  transform={`rotate(${i * 5} 120 120)`} />
              ))}
            </g>

            {/* voortgangsboog = omzet / doel, bewust subtiel */}
            <circle cx="120" cy="120" r={R} fill="none" stroke="#ffffff" strokeOpacity="0.05" strokeWidth="3" />
            <circle cx="120" cy="120" r={R} fill="none" stroke={C.groen} strokeOpacity="0.5" strokeWidth="3" strokeLinecap="round"
              strokeDasharray={omtrek} strokeDashoffset={omtrek * (1 - pct / 100)}
              transform="rotate(-90 120 120)"
              style={{ transition: 'stroke-dashoffset 1s' }} />

            {/* segmenten */}
            <g className="bos-a terug" style={{ '--d': '18s' }}>
              <circle cx="120" cy="120" r="78" fill="none" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="4"
                strokeDasharray="22 10" />
            </g>
            <g className="bos-a" style={{ '--d': '10s' }}>
              <circle cx="120" cy="120" r="64" fill="none" stroke={C.groen} strokeOpacity="0.8" strokeWidth="2"
                strokeDasharray="60 40" strokeLinecap="round" filter="url(#bos-gloed)" />
            </g>

            {/* kern + flits bij ontwaken */}
            <circle className="bos-kern" cx="120" cy="120" r="60" fill="url(#bos-kern)" filter="url(#bos-gloed)" />
            <circle className="bos-flits" cx="120" cy="120" r="62" fill="url(#bos-kern)" />
          </svg>
        </div>
        {/* lichtgolf bij ontwaken: buiten het gedimde lijf, schiet vanuit de kern naar buiten */}
        <div className="bos-golf" style={{
          position: 'absolute', inset: '25%', borderRadius: '50%', pointerEvents: 'none',
          border: `2px solid ${C.groen}`, boxShadow: `0 0 24px ${C.groen}, inset 0 0 16px ${C.groen}88`,
        }} />
        {/* korte oranjerode gloed: ElevenLabs gaf een fout (stem.js zet teruggevallen) */}
        <div className="bos-fout" style={{
          position: 'absolute', inset: '-10%', borderRadius: '50%', pointerEvents: 'none',
          background: 'radial-gradient(circle, rgba(255,90,40,0.55) 0%, rgba(255,60,40,0.22) 45%, transparent 70%)',
        }} />
      </div>
      {/* naam onder de bol; een melding vervangt hem even */}
      {(!zonderNaam || melding) && (
      <div role="status" style={{
        ...LABEL, fontSize: labelMaat, letterSpacing: melding ? '0.04em' : '0.42em', textTransform: melding ? 'none' : 'uppercase',
        marginTop: maat >= 200 ? 10 : 6, height: 16, lineHeight: '16px', whiteSpace: 'nowrap', pointerEvents: 'none',
        color: melding ? C.zacht : C.wit, opacity: melding ? 1 : 0.35, paddingLeft: melding ? 0 : '0.42em',
      }}>
        {melding || 'Gino'}
      </div>
      )}
    </div>
  )
}

function Paneel({ titel, children, style }) {
  return (
    <div style={{ padding: '8px 0', ...style }}>
      {titel && (
        <div style={{ ...LABEL, color: C.wit, marginBottom: 12 }}>
          {titel}
        </div>
      )}
      {children}
    </div>
  )
}

// ── Vandaag: beloftes, taken en calls ──
// Lokale datum als 'YYYY-MM-DD' (scheduled_date/deadline zijn date-kolommen).
const dagIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const isBelofte = (t) => /^belofte/i.test(t.title || '')
const dagenOver = (datum, vandaag) => Math.round((new Date(vandaag) - new Date(datum)) / 864e5)

// Laadt de actieve taken van de ingelogde coach (zelfde filter als
// ProductivityService: coach_id = auth user id) en de calls van vandaag en morgen.
// Herhaaltaken blijven eruit: die mogen nooit permanent op 'completed'.
function useVandaag() {
  const [taken, setTaken] = useState(null)
  const [calls, setCalls] = useState([])
  const vandaag = dagIso(new Date())

  const laad = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user?.id) return
    const nu = new Date()
    const begin = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate())
    const eind = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() + 2)
    const [t, c] = await Promise.all([
      supabase.from('productivity_tasks')
        .select('id, title, scheduled_date, deadline, recurrence_active')
        .eq('coach_id', user.id)
        .eq('status', 'active')
        .or(`scheduled_date.lte.${vandaag},deadline.eq.${vandaag}`)
        .order('scheduled_date', { ascending: true, nullsFirst: false })
        .then(r => r, e => ({ data: null, error: e })),
      supabase.from('client_calls')
        .select('id, scheduled_date, call_title, clients!inner(first_name, coach_id)')
        .eq('clients.coach_id', user.id)
        .in('status', ['scheduled', 'completed'])
        .is('canceled_at', null)
        .gte('scheduled_date', begin.toISOString())
        .lt('scheduled_date', eind.toISOString())
        .order('scheduled_date', { ascending: true })
        .then(r => r, e => ({ data: null, error: e })),
    ])
    if (!t.error) setTaken((t.data || []).filter(x => !x.recurrence_active))
    if (!c.error) setCalls(c.data || [])
  }, [vandaag])

  useEffect(() => { laad() }, [laad])

  const lijsten = useMemo(() => {
    const alle = taken || []
    const beloftes = alle.filter(x => isBelofte(x) && x.scheduled_date && x.scheduled_date <= vandaag)
    const rest = alle.filter(x => !isBelofte(x))
    const takenVandaag = rest.filter(x => x.scheduled_date === vandaag || x.deadline === vandaag)
    const overDatum = rest.filter(x => x.scheduled_date && x.scheduled_date < vandaag && !takenVandaag.includes(x))
    return { beloftes, takenVandaag, overDatum }
  }, [taken, vandaag])

  // Optimistisch afvinken: regel weg, bij een fout komt 'ie terug.
  const vinkAf = useCallback(async (taak) => {
    setTaken(l => (l || []).filter(x => x.id !== taak.id))
    const { error } = await supabase.from('productivity_tasks')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('id', taak.id)
      .then(r => r, e => ({ error: e }))
    if (error) {
      console.error('Afvinken mislukt:', error)
      setTaken(l => [...(l || []), taak].sort((x, y) => (x.scheduled_date || '9').localeCompare(y.scheduled_date || '9')))
    }
    return !error
  }, [])

  return { geladen: taken !== null, vandaag, calls, ...lijsten, vinkAf, laad }
}

function TaakRegel({ taak, vandaag, toonDagen, onVink }) {
  const over = toonDagen && taak.scheduled_date ? dagenOver(taak.scheduled_date, vandaag) : 0
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
      <button type="button" onClick={() => onVink(taak)} title="Afvinken" aria-label={`${taak.title} afvinken`} style={{
        width: 32, height: 32, flexShrink: 0, border: 'none', background: 'transparent', padding: 0, cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ width: 18, height: 18, borderRadius: '50%', border: `2px solid ${C.groen}` }} />
      </button>
      <div style={{ flex: 1, minWidth: 0, fontSize: '0.85rem', fontWeight: 700, lineHeight: 1.35 }}>{taak.title}</div>
      {toonDagen && (
        <div style={{ ...NUM, fontSize: '0.75rem', fontWeight: 800, color: over >= 1 ? C.oranje : C.zacht, flexShrink: 0 }}>
          {over >= 1 ? `${over} d over` : 'vandaag'}
        </div>
      )}
    </div>
  )
}

// Google Agenda (agenda_events via get_business_os.agendaVandaag): de soorten
// die als call meetellen en hun korte label.
const AGENDA_CALLS = ['salescall', 'opstartcall', 'klantcall']
const AGENDA_SOORT = { salescall: 'sales', opstartcall: 'opstart', klantcall: 'klant', paviljoen: 'paviljoen' }
const nlTijd = (iso) => new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })

function AgendaRegel({ e }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, padding: '8px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
      <div style={{ ...NUM, fontSize: '0.8rem', fontWeight: 800, color: C.groen, minWidth: 96, flexShrink: 0 }}>
        {e.heleDag ? 'Hele dag' : `${nlTijd(e.start)}${e.eind ? `–${nlTijd(e.eind)}` : ''}`}
      </div>
      <div style={{ flex: 1, minWidth: 0, fontSize: '0.85rem', fontWeight: 700, color: C.wit, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {e.contactNaam && AGENDA_CALLS.includes(e.soort) ? `Call · ${e.contactNaam}` : (e.titel || 'Afspraak')}
      </div>
      {AGENDA_SOORT[e.soort] && (
        <div style={{ fontSize: '0.7rem', fontWeight: 800, color: C.zacht, flexShrink: 0 }}>{AGENDA_SOORT[e.soort]}</div>
      )}
    </div>
  )
}

// Doorstap na de week-5 evaluatie (client_doorstap via get_business_os.doorstap).
// Eén regel met het percentage, daaronder per status de namen.
const DOORSTAP_RIJEN = [
  ['ja_mondeling', 'Ja, mondeling', C.groen],
  ['betaald', 'Betaald', C.groen],
  ['denkt_na', 'Denkt na', C.oranje],
  ['nee', 'Nee', C.rood],
]

function DoorstapStat({ d }) {
  const metStatus = DOORSTAP_RIJEN.reduce((n, [k]) => n + (d[k]?.aantal || 0), 0)
  return (
    <Paneel titel="Doorstap na evaluatie" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ ...NUM, fontSize: '1.6rem', fontWeight: 900, color: C.wit }}>
          {d.pct == null ? '—' : `${d.pct}%`}
        </div>
        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: C.zacht }}>
          {(d.ja_mondeling?.aantal || 0) + (d.betaald?.aantal || 0)} van {metStatus} zegt ja · {d.eindigend_30d ?? 0} trajecten eindigen rond nu
        </div>
      </div>
      {DOORSTAP_RIJEN.filter(([k]) => d[k]?.aantal).map(([k, label, kleur]) => (
        <div key={k} style={{ display: 'flex', alignItems: 'baseline', gap: 10, padding: '8px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
          <div style={{ ...NUM, fontSize: '0.8rem', fontWeight: 800, color: kleur, minWidth: 110, flexShrink: 0 }}>
            {label} · {d[k].aantal}
          </div>
          <div style={{ flex: 1, minWidth: 0, fontSize: '0.85rem', fontWeight: 700, color: C.wit }}>
            {(d[k].namen || []).join(', ')}
          </div>
        </div>
      ))}
    </Paneel>
  )
}

function VandaagPaneel({ v, agenda, doorstap }) {
  const [alles, setAlles] = useState(false)
  if (!v.geladen) return <div style={{ fontSize: '0.85rem', color: C.zacht }}>Laden…</div>
  const leeg = (t) => <div style={{ fontSize: '0.85rem', color: C.zacht }}>{t}</div>
  const over = alles ? v.overDatum : v.overDatum.slice(0, 10)
  return (
    <>
      {doorstap && <DoorstapStat d={doorstap} />}
      <Paneel titel={`Agenda vandaag · ${agenda.length}`} style={{ marginBottom: 16 }}>
        {agenda.length === 0 && leeg('Geen afspraken in je agenda.')}
        {agenda.map((e, i) => <AgendaRegel key={`${e.start}-${i}`} e={e} />)}
      </Paneel>
      <Paneel titel={`Beloftes aan klanten · ${v.beloftes.length}`}>
        {v.beloftes.length === 0 && leeg('Geen openstaande beloftes.')}
        {v.beloftes.map(t => <TaakRegel key={t.id} taak={t} vandaag={v.vandaag} toonDagen onVink={v.vinkAf} />)}
      </Paneel>
      <Paneel titel={`Taken vandaag · ${v.takenVandaag.length}`} style={{ marginTop: 16 }}>
        {v.takenVandaag.length === 0 && leeg('Niets gepland voor vandaag.')}
        {v.takenVandaag.map(t => <TaakRegel key={t.id} taak={t} vandaag={v.vandaag} onVink={v.vinkAf} />)}
      </Paneel>
      <Paneel titel={`Over datum · ${v.overDatum.length}`} style={{ marginTop: 16 }}>
        {v.overDatum.length === 0 && leeg('Niets over datum.')}
        {over.map(t => <TaakRegel key={t.id} taak={t} vandaag={v.vandaag} toonDagen onVink={v.vinkAf} />)}
        {v.overDatum.length > 10 && (
          <button type="button" onClick={() => setAlles(a => !a)} style={{
            background: 'none', border: 'none', padding: '10px 0 0', minHeight: 40, cursor: 'pointer',
            color: C.groen, fontFamily: 'inherit', fontSize: '0.8rem', fontWeight: 800,
          }}>
            {alles ? 'Toon minder' : `Toon alles (${v.overDatum.length})`}
          </button>
        )}
      </Paneel>
      <Paneel titel={`Calls vandaag en morgen · ${v.calls.length}`} style={{ marginTop: 16 }}>
        {v.calls.length === 0 && leeg('Geen calls vandaag of morgen.')}
        {v.calls.map(c => {
          const d = new Date(c.scheduled_date)
          const dag = dagIso(d) === v.vandaag ? 'Vandaag' : 'Morgen'
          return (
            <div key={c.id} style={{ display: 'flex', gap: 10, padding: '8px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
              <div style={{ ...NUM, fontSize: '0.8rem', fontWeight: 800, color: C.groen, minWidth: 96 }}>
                {dag} {d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
              </div>
              <div style={{ fontSize: '0.85rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {c.clients?.first_name || 'Klant'}{c.call_title ? ` · ${c.call_title}` : ''}
              </div>
            </div>
          )
        })}
      </Paneel>
    </>
  )
}

// ── Content: planner voor de komende 14 dagen ──
// Leest content_items van de ingelogde coach via ContentPlanningService
// (coach_id = auth user id). Gino zet editpakketten klaar als type reel,
// status planned, met title/hook/script/edit_notes en planned_date.
const STATUS_LABEL = { idea: 'idee', planned: 'gepland', created: 'gepost' }

function useContent() {
  const [items, setItems] = useState(null)
  const [ideeen, setIdeeen] = useState([])
  const [perStand, setPerStand] = useState({}) // dag → aantallen per status (content_stand_per_dag)
  const vandaag = dagIso(new Date())
  const dagen = useMemo(() => {
    const [j, m, d] = vandaag.split('-').map(Number)
    return Array.from({ length: 14 }, (_, i) => new Date(j, m - 1, d + i))
  }, [vandaag])

  const laad = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user?.id) return
    const [lijst, idee, st] = await Promise.all([
      contentService.getContentItems(user.id, { weekStart: dagIso(dagen[0]), weekEnd: dagIso(dagen[13]) }),
      contentService.getContentIdeas(user.id),
      laadStandPerDag(supabase, dagIso(dagen[0]), dagIso(dagen[13])),
    ])
    setItems(await metStand(supabase, zonderTest(lijst).filter(x => x.autopilot_status !== 'overgeslagen')))
    setPerStand(st)
    setIdeeen(zonderTest(idee).slice(0, 10))
  }, [dagen])

  useEffect(() => { laad() }, [laad])

  const perDag = useMemo(() => dagen.map(d => {
    const datum = dagIso(d)
    return { datum, dag: d, items: (items || []).filter(x => x.planned_date === datum) }
  }), [dagen, items])

  const gepost = useCallback(async (item) => {
    try {
      const nieuw = await contentService.updateContentItem(item.id, { status: 'created', posted_at: new Date().toISOString() })
      setItems(l => (l || []).map(x => (x.id === item.id ? { ...x, ...nieuw, stand: 'gepost' } : x)))
      return true
    } catch { return false }
  }, [])

  const plan = useCallback(async (idee, datum) => {
    if (!datum) return false
    try {
      await contentService.scheduleContent(idee.id, datum)
      await laad()
      return true
    } catch { return false }
  }, [laad])

  return { geladen: items !== null, perDag, perStand, ideeen, gepost, plan, laad }
}

const editpakket = (it) => [
  ['Titel', it.title], ['Hook', it.hook], ['Script', it.script], ['Editnotities', it.edit_notes],
].map(([k, w]) => `${k}\n${(w || '').trim() || '-'}`).join('\n\n')

function Knop({ children, onClick, vol }) {
  return (
    <button type="button" onClick={onClick} style={{
      flex: 1, minHeight: 40, borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit',
      fontSize: '0.8rem', fontWeight: 800, padding: '0 12px',
      background: vol ? C.groen : 'transparent', color: vol ? '#000' : C.groen,
      border: `1px solid ${C.groen}`,
    }}>
      {children}
    </button>
  )
}

function ContentItem({ it, c }) {
  const [open, setOpen] = useState(false)
  const [melding, setMelding] = useState(null)
  const kopieer = async () => {
    try {
      await navigator.clipboard.writeText(editpakket(it))
      setMelding('Gekopieerd')
    } catch { setMelding('Kopiëren lukt niet in deze browser') }
  }
  const post = async () => setMelding(await c.gepost(it) ? 'Op gepost gezet' : 'Opslaan mislukt')
  const blok = (kop, tekst) => tekst ? (
    <div style={{ marginTop: 10 }}>
      <div style={{ ...LABEL, fontSize: '0.65rem', color: C.zacht }}>{kop}</div>
      <div style={{ fontSize: '0.85rem', lineHeight: 1.45, whiteSpace: 'pre-wrap', marginTop: 2 }}>{tekst}</div>
    </div>
  ) : null
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left', background: 'none',
        border: 'none', padding: '4px 0', minHeight: 32, cursor: 'pointer', color: C.wit, fontFamily: 'inherit',
      }}>
        <span style={{ flex: 1, minWidth: 0, fontSize: '0.85rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: open ? 'normal' : 'nowrap' }}>
          {it.title || 'Zonder titel'}
        </span>
        {it.type && (
          <span style={{ fontSize: '0.65rem', fontWeight: 800, padding: '2px 6px', borderRadius: 6, flexShrink: 0, color: C.zacht, border: `1px solid ${C.rand}` }}>{typeLabel(it.type, it.autopilot_woord)}</span>
        )}
        {it.stand ? <StandChip stand={it.stand} views={it.views} /> : STATUS_LABEL[it.status] && (
          <span style={{ fontSize: '0.65rem', fontWeight: 800, padding: '2px 6px', borderRadius: 6, flexShrink: 0, color: C.zacht, border: `1px solid ${C.rand}` }}>{STATUS_LABEL[it.status]}</span>
        )}
        <span role="button" tabIndex={0} onClick={e => { e.stopPropagation(); openContent(it.id) }}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openContent(it.id) } }}
          style={{ fontSize: '0.72rem', fontWeight: 900, padding: '4px 10px', borderRadius: 8, flexShrink: 0, color: '#000', background: C.groen, cursor: 'pointer' }}>
          Bekijk
        </span>
      </button>
      {open && (
        <div style={{ paddingBottom: 6 }}>
          {blok('Hook', it.hook)}
          {blok('Script', it.script)}
          {blok('Editnotities', it.edit_notes)}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <Knop vol onClick={kopieer}>Kopieer editpakket</Knop>
            {it.stand !== 'gepost' && it.status !== 'created' && <Knop onClick={post}>Gepost</Knop>}
          </div>
          {it.stand === 'gepost' && it.comments != null && (
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: C.zacht, marginTop: 6 }}>{it.views ?? 0} views · {it.comments} comments</div>
          )}
          {it.stand === 'mislukt' && it.autopilot_fout && (
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: STAND_KLEUR.mislukt, marginTop: 6 }}>{it.autopilot_fout}</div>
          )}
          {melding && <div style={{ fontSize: '0.75rem', fontWeight: 700, color: C.zacht, marginTop: 6 }}>{melding}</div>}
        </div>
      )}
    </div>
  )
}

function IdeeRegel({ idee, c }) {
  const [fout, setFout] = useState(false)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
      <div style={{ flex: 1, minWidth: 0, fontSize: '0.85rem', fontWeight: 700, lineHeight: 1.35 }}>
        {idee.title || 'Zonder titel'}
        {fout && <div style={{ fontSize: '0.72rem', color: C.rood }}>Plannen mislukt</div>}
      </div>
      <input type="date" aria-label={`Plan ${idee.title || 'idee'}`} min={c.perDag[0]?.datum}
        onChange={async e => setFout(!(await c.plan(idee, e.target.value)))}
        style={{
          background: 'transparent', border: `1px solid ${C.rand}`, borderRadius: 8, color: C.tekst,
          fontFamily: 'inherit', fontSize: '0.8rem', padding: '6px 8px', minHeight: 36, colorScheme: 'dark',
        }} />
    </div>
  )
}

function ContentPaneel({ c }) {
  if (!c.geladen) return <div style={{ fontSize: '0.85rem', color: C.zacht }}>Laden…</div>
  const gepland = c.perDag.filter(d => d.items.length > 0).length
  return (
    <>
      <div style={{ fontSize: '0.85rem', color: C.zacht, marginBottom: 10 }}>
        <b style={{ ...NUM, color: gepland >= 14 ? C.groen : C.wit }}>{gepland} van 14</b> dagen gepland
      </div>
      <StandLegenda style={{ marginBottom: 12 }} />
      {c.perDag.map(d => {
        const leeg = d.items.length === 0
        const st = c.perStand?.[d.datum]
        const losGepost = st?.los_gepost || 0
        return (
          <div key={d.datum} style={{
            padding: '8px 10px', marginBottom: 6, borderRadius: 10,
            border: `1px solid ${leeg ? 'rgba(245,158,11,0.35)' : 'rgba(255,255,255,0.06)'}`,
            opacity: leeg ? 0.6 : 1,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ ...NUM, fontSize: '0.8rem', fontWeight: 800, color: leeg ? C.zacht : C.groen, minWidth: 64 }}>
                {d.dag.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })}
              </div>
              {leeg && <div style={{ fontSize: '0.8rem', fontWeight: 600, color: C.zacht }}>nog niets gepland</div>}
              <div style={{ flex: 1 }} />
              {st && STANDEN.filter(s => st[s.id]).map(s => (
                <span key={s.id} title={s.label} style={{ ...NUM, fontSize: '0.75rem', fontWeight: 900, color: STAND_KLEUR[s.id] }}>{st[s.id]} {s.label.toLowerCase()}</span>
              ))}
            </div>
            {losGepost > 0 && <div style={{ fontSize: '0.75rem', fontWeight: 600, color: C.zacht, marginTop: 4 }}>{losGepost} zelf gepost zonder planning</div>}
            {d.items.map(it => <ContentItem key={it.id} it={it} c={c} />)}
          </div>
        )
      })}
      <Paneel titel={`Ideeën · ${c.ideeen.length}`} style={{ marginTop: 16 }}>
        {c.ideeen.length === 0 && <div style={{ fontSize: '0.85rem', color: C.zacht }}>Geen losse ideeën.</div>}
        {c.ideeen.map(i => <IdeeRegel key={i.id} idee={i} c={c} />)}
      </Paneel>
    </>
  )
}

// ── Week: dagelijkse inputs tegen het doel, ma t/m zo ──
// Dagindeling in Europe/Amsterdam (database-tijden zijn UTC). Magnets en
// praatreels uit content_ig_media (kolom dag), outreach via dezelfde RPC als
// de ring in de leadbalk (content_lead_stats), reacties = call_leads met
// first_reply_at, calls = verplaatsingen naar 'Call voorgesteld'.
const amsDag = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(d))
const plusDagen = (dag, n) => { const d = new Date(dag + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const WEEK_RIJEN = [
  { id: 'magnet', label: 'Magnets', doel: 8 },
  { id: 'reel', label: 'Praatreels', doel: 1 },
  { id: 'outreach', label: 'Ochtendronde', doel: 100 },
  { id: 'reacties', label: 'Reacties' },
  { id: 'calls', label: 'Calls voorgesteld' },
]

function useWeek() {
  const [week, setWeek] = useState(null)

  const laad = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user?.id) return
    const vandaag = amsDag(Date.now())
    const ma = plusDagen(vandaag, -((new Date(vandaag + 'T12:00:00Z').getUTCDay() + 6) % 7))
    const van = plusDagen(ma, -7), tot = plusDagen(ma, 6)
    // Ruime UTC-grenzen; de Amsterdamse dag wordt hieronder per rij bepaald.
    const vanTs = plusDagen(van, -1) + 'T00:00:00Z', totTs = plusDagen(tot, 2) + 'T00:00:00Z'
    const leeg = () => ({ data: [] })
    const team = await supabase.rpc('team_coach_ids', { p_coach_id: user.id }).then(r => r, leeg)
    const ids = Array.isArray(team.data) && team.data.length ? team.data : [user.id]
    const [media, doelen, stats, reacties, calls] = await Promise.all([
      supabase.from('content_ig_media').select('dag, soort').in('soort', ['magnet', 'reel'])
        .gte('dag', van).lte('dag', tot).limit(5000).then(r => r, leeg),
      supabase.from('content_doelen').select('soort, doel').then(r => r, leeg),
      supabase.rpc('content_lead_stats', { van, tot }).then(r => r, leeg),
      supabase.from('call_leads').select('first_reply_at').in('coach_id', ids).is('deleted_at', null)
        .gte('first_reply_at', vanTs).lt('first_reply_at', totTs).limit(5000).then(r => r, leeg),
      supabase.from('lead_movements').select('moved_at').is('reverted_at', null)
        .ilike('to_section_title', 'call voorgesteld%')
        .gte('moved_at', vanTs).lt('moved_at', totTs).limit(5000).then(r => r, leeg),
    ])
    const telling = {}
    const tel = (dag, id, n = 1) => { if (dag >= van && dag <= tot) telling[`${dag}|${id}`] = (telling[`${dag}|${id}`] || 0) + n }
    for (const r of media.data || []) tel(r.dag, r.soort)
    for (const r of stats.data || []) tel(r.dag, 'outreach', Number(r.outreach) || 0)
    for (const r of reacties.data || []) tel(amsDag(r.first_reply_at), 'reacties')
    for (const r of calls.data || []) tel(amsDag(r.moved_at), 'calls')
    const dl = {}
    for (const r of doelen.data || []) dl[r.soort] = r.doel
    setWeek({ vandaag, dagen: Array.from({ length: 7 }, (_, i) => plusDagen(ma, i)), telling, doelen: dl })
  }, [])

  const rijen = useMemo(() => {
    if (!week) return []
    const { dagen, telling, doelen, vandaag } = week
    return WEEK_RIJEN.map(r => {
      const doel = r.doel ? (doelen[r.id] ?? r.doel) : null
      const perDag = dagen.map(d => telling[`${d}|${r.id}`] || 0)
      const vorige = dagen.reduce((t, d) => t + (telling[`${plusDagen(d, -7)}|${r.id}`] || 0), 0)
      const gehaald = doel ? dagen.filter((d, i) => d <= vandaag && perDag[i] >= doel).length : 0
      return { ...r, doel, perDag, totaal: perDag.reduce((t, n) => t + n, 0), weekdoel: doel ? doel * 7 : null, vorige, gehaald }
    })
  }, [week])

  return { geladen: week !== null, dagen: week?.dagen || [], vandaag: week?.vandaag, rijen, laad }
}

function WeekPaneel({ w }) {
  if (!w.geladen) return <div style={{ fontSize: '0.85rem', color: C.zacht }}>Laden…</div>
  const metDoel = w.rijen.filter(r => r.doel)
  const verstreken = w.dagen.filter(d => d <= w.vandaag).length
  const gehaald = metDoel.reduce((t, r) => t + r.gehaald, 0)
  const mogelijk = metDoel.length * verstreken
  const raster = { display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }
  return (
    <>
      <div style={{ fontSize: '0.85rem', color: C.zacht, marginBottom: 16 }}>
        <b style={{ ...NUM, color: mogelijk && gehaald >= mogelijk ? C.groen : C.wit }}>{gehaald} van {mogelijk}</b> daggoals gehaald deze week
      </div>
      <div style={{ ...raster, marginBottom: 4 }}>
        {w.dagen.map(d => (
          <div key={d} style={{
            textAlign: 'center', fontSize: '0.7rem', fontWeight: 800, textTransform: 'capitalize',
            color: d === w.vandaag ? C.wit : C.zacht,
            ...(d === w.vandaag ? { textDecoration: 'underline', textUnderlineOffset: 3 } : {}),
          }}>
            {new Date(d + 'T12:00:00Z').toLocaleDateString('nl-NL', { weekday: 'short', timeZone: 'UTC' }).replace('.', '')}
          </div>
        ))}
      </div>
      {w.rijen.map(r => (
        <div key={r.id} style={{ padding: '10px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: '0.85rem', fontWeight: 800 }}>
              {r.label}
              {r.doel && <span style={{ fontSize: '0.72rem', fontWeight: 700, color: C.zacht }}> · doel {r.doel}/dag</span>}
            </span>
            <span style={{ ...NUM, fontSize: '0.85rem', fontWeight: 900, color: r.weekdoel && r.totaal >= r.weekdoel ? C.groen : C.wit }}>
              {r.totaal}{r.weekdoel ? ` / ${r.weekdoel}` : ''}
            </span>
            <span style={{ ...NUM, fontSize: '0.72rem', fontWeight: 700, color: C.zacht }}>({r.vorige})</span>
          </div>
          <div style={raster}>
            {r.perDag.map((n, i) => {
              const toekomst = w.dagen[i] > w.vandaag
              const kleur = toekomst || !r.doel ? (n ? C.wit : C.zacht) : n >= r.doel ? C.groen : C.oranje
              return (
                <div key={w.dagen[i]} style={{
                  ...NUM, textAlign: 'center', fontSize: '0.85rem', fontWeight: 900, padding: '4px 0',
                  color: kleur, opacity: toekomst ? 0.3 : 1,
                }}>
                  {toekomst && !n ? '·' : n}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <div style={{ fontSize: '0.75rem', color: C.zacht, marginTop: 8 }}>
        Groen = daggoal gehaald, oranje = lager. Tussen haakjes: vorige week.
      </div>
    </>
  )
}

function Invoer({ label, waarde, onChange }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', fontWeight: 700, color: C.zacht, flex: 1 }}>
      {label}
      <input
        type="number" inputMode="numeric" value={waarde}
        onChange={e => onChange(Math.max(1, Number(e.target.value) || 0))}
        style={{
          background: 'transparent', border: 'none', borderBottom: `1px solid ${C.rand}`, borderRadius: 0,
          color: C.tekst, ...NUM, fontSize: '1rem', fontWeight: 800, padding: '8px 0', minHeight: 44, outline: 'none',
        }}
      />
    </label>
  )
}

// zwevend (10 nov 2026): op elke andere CoachHub-pagina staat Gino als
// zwevende bol aan de zijkant; klik = het chatblok (zelfde gesprekken, die
// staan per apparaat in localStorage). Geen pagina, geen ring, geen panelen.
export default function BusinessOS({ isMobile, beperkt = false, zwevend = false }) {
  const [data, setData] = useState(null)
  const [fout, setFout] = useState(null)
  const [doel, setDoel] = useState(() => lees(DOEL_KEY, 10000))
  const [prijs, setPrijs] = useState(() => lees(PRIJS_KEY, 0))
  const [menu, setMenu] = useState(false)
  const [blad, setBlad] = useState(null)
  // Prioriteiten = zwevend venster (Eisenhower-matrix), geen blad.
  const [matrix, setMatrix] = useState(false)
  const [denkt, setDenkt] = useState(false)
  // Avatar-document boven de bol (19 nov 2026); na elk Gino-antwoord opnieuw laden, hij kan hem aanpassen.
  const docs = useGinoDocumenten()
  const [docDicht, setDocDicht] = useDocumentDicht()
  // Document volledig scherm; de bol (en chatbalk) komt er dan bovenop (26 nov 2026).
  const [docVol, zetDocVolState] = useState(() => { try { return localStorage.getItem('bos_doc_vol') === '1' } catch { return false } })
  const setDocVol = (v) => { zetDocVolState(v); try { localStorage.setItem('bos_doc_vol', v ? '1' : '0') } catch { /* leeg */ } }
  const laadDocs = docs.laad
  const dachtNet = useRef(false)
  useEffect(() => { if (dachtNet.current && !denkt) laadDocs(); dachtNet.current = denkt }, [denkt, laadDocs])
  // Aanbod-rekenaar (23 nov 2026): de gegevens wonen hier, zodat de pagina kan
  // wisselen tussen boven de bol (Rekenen) en schermvullend (Laten zien) en Gino
  // dezelfde waarden in zijn context krijgt. Na elk Gino-antwoord opnieuw laden
  // als de pagina open staat: hij kan de rij hebben bijgewerkt.
  const aanbodOpen = blad === 'aanbod' && !beperkt && !zwevend
  const aanbod = useAanbod({ aan: !beperkt && !zwevend, open: aanbodOpen })
  const laadAanbodNu = aanbod.laad
  const dachtAanbod = useRef(false)
  useEffect(() => { if (dachtAanbod.current && !denkt && aanbodOpen) laadAanbodNu(); dachtAanbod.current = denkt }, [denkt, aanbodOpen, laadAanbodNu])
  const [herinnertPraat, setHerinnertPraat] = useState(false)
  // Wat Gino rond de bol laat zien, per gesprek-tabje: wissel je van tabje,
  // dan wisselt het beeld mee (geen beeld = leeg). Blijft staan tot het
  // kruisje. GinoToneel schoont de ruwe actie zelf op.
  const [beelden, setBeelden] = useState(() => { try { return JSON.parse(localStorage.getItem('business_os_beelden')) || {} } catch { return {} } })
  const [actieveTab, setActieveTab] = useState(null)
  const actieveTabRef = useRef(null)
  const kiesTab = useCallback((id) => { actieveTabRef.current = id; setActieveTab(id) }, [])
  // tab: het tabje waar het beeld bij hoort (standaard het open tabje).
  const toonVisueel = useCallback((v, tab = actieveTabRef.current) => {
    if (!tab) return
    setBeelden(b => {
      const n = { ...b }
      if (v) n[tab] = v; else delete n[tab]
      try { localStorage.setItem('business_os_beelden', JSON.stringify(n)) } catch { /* vol of geen opslag */ }
      return n
    })
  }, [])
  const visueel = actieveTab ? beelden[actieveTab] || null : null
  // Bewaarde schermen: lijst voor het menu én voor Gino's context.
  const [schermen, setSchermen] = useState({ lijst: [], geladen: false })
  const laadSchermenNu = useCallback(() => { laadSchermen().then(lijst => setSchermen({ lijst, geladen: true })) }, [])
  useEffect(() => { laadSchermenNu() }, [laadSchermenNu])
  // Notities: blad, Vastzetten-knoppen in de chat en Gino's context.
  const notities = useNotities()
  const laadNotitiesNu = notities.laad
  useEffect(() => { if (blad === 'notities') laadNotitiesNu() }, [blad, laadNotitiesNu])
  const stuurRef = useRef(null)
  // Tik = meteen de vorige versie tonen en Gino het opnieuw laten maken met
  // verse data; zijn nieuwe visueel vervangt de preview vanzelf.
  const kiesScherm = (s) => {
    setBlad(null)
    if (s.visueel) toonVisueel({ ...s.visueel, _vorige: true, _vraag: s.vraag })
    markeerGetoond(s.id)
    stuurRef.current?.(`Laat ${s.naam} zien`)
  }
  const verwijderSchermNu = (s) => {
    setSchermen(x => ({ ...x, lijst: x.lijst.filter(y => y.id !== s.id) }))
    verwijderScherm(s.id).then(ok => { if (!ok) laadSchermenNu() })
  }
  const sluitBlad = useCallback(() => setBlad(null), [])
  // Geldplan voor Gino: zelfde RPC en opgeslagen instellingen als het scherm.
  // Opnieuw laden na sluiten van het Geldplan (schuifjes kunnen verschoven zijn).
  const [geldplan, setGeldplan] = useState(null)
  useEffect(() => { if (blad !== 'geldplan') laadGeldplan().then(d => { if (d) setGeldplan(d) }) }, [blad])
  const vandaag = useVandaag()
  const { laad: laadVandaag } = vandaag
  useEffect(() => { if (blad === 'vandaag' || blad === 'timer') laadVandaag() }, [blad, laadVandaag])
  // Taaktimer (ginoTimer.js): kiezen in het blad Timer, aftellen bij de bol.
  // Afgelopen = bol licht op (zelfde golf + flits als ontwaken) en een kort signaal.
  const timer = useGinoTimer()
  const [wekker, setWekker] = useState(false)
  useEffect(() => {
    if (!timer.af) return undefined
    setWekker(true)
    speelGeluid()
    const t = setTimeout(() => setWekker(false), 2800)
    return () => clearTimeout(t)
  }, [timer.af])
  // Gewerkte tijd op een productivity_task: zelfde tijdlog als de CoachHub-timer.
  const logTimerTijd = async (s) => {
    if (s?.taak?.soort !== 'taak') return
    const min = gewerktMinuten(s)
    if (min < 1) return
    const { data } = await supabase.auth.getUser().then(r => r, () => ({ data: null }))
    if (data?.user?.id) await productivityService.logTime(data.user.id, s.taak.id, s.taak.titel, null, min)
  }
  const startTimer = (taak, minuten) => {
    if (timer.stand) logTimerTijd(timer.stand)
    setBlad(null)
    timer.start(taak, minuten)
  }
  const stopTimer = () => {
    const s = timer.stand
    timer.sluit()
    logTimerTijd(s)
  }
  // Bordkaart via projectStappen (leest het plan vlak voor het schrijven opnieuw, alleen die kaart);
  // productivity_task via het Vandaag-afvinken (status completed + completed_at); eigen taak: alleen sluiten.
  const vinkTimerAf = async () => {
    const s = timer.stand
    if (!s) return true
    const { taak } = s
    let ok = true
    if (taak.soort === 'kaart') {
      ok = (await schrijfPlan(supabase, taak.projectId, wijzigStap(taak.id, { klaar: true }))).ok
    } else if (taak.soort === 'taak') {
      ok = await vandaag.vinkAf({ id: taak.id, title: taak.titel, scheduled_date: taak.scheduled_date || null })
    }
    if (!ok) return false
    timer.sluit()
    logTimerTijd(s)
    return true
  }
  useEffect(() => { if (blad === 'schermen') laadSchermenNu() }, [blad, laadSchermenNu])
  const content = useContent()
  const { laad: laadContent } = content
  useEffect(() => { if (blad === 'content') laadContent() }, [blad, laadContent])
  useTijdPlek(blad === 'content' ? 'contentpaneel' : null)
  // Preview van één post: deeplink #business-os:content=<id> (ook als Business
  // OS net pas opent) of een Bekijk-knop (event, hash blijft staan).
  const [previewId, setPreviewId] = useState(() => contentUitHash())
  useEffect(() => {
    const opHash = () => { const id = contentUitHash(); if (id) setPreviewId(id) }
    const opKnop = (e) => setPreviewId(e.detail || null)
    window.addEventListener('hashchange', opHash)
    window.addEventListener(CONTENT_OPEN, opKnop)
    return () => { window.removeEventListener('hashchange', opHash); window.removeEventListener(CONTENT_OPEN, opKnop) }
  }, [])
  const sluitPreview = useCallback(() => {
    setPreviewId(null)
    if (contentUitHash()) window.location.hash = 'business-os'
  }, [])
  // Na een actie in het venster: Content-paneel opnieuw laden.
  useEffect(() => {
    window.addEventListener(CONTENT_GEWIJZIGD, laadContent)
    return () => window.removeEventListener(CONTENT_GEWIJZIGD, laadContent)
  }, [laadContent])
  // Week laadt alleen als het paneel opengaat; Gino krijgt de cijfers daarna mee.
  const week = useWeek()
  const { laad: laadWeek } = week
  useEffect(() => { if (blad === 'week') laadWeek() }, [blad, laadWeek])
  // Laadt meteen: Kerstens hoofdcijfer gaat altijd mee in de context van Gino.
  const mannen = useNieuweMannen()
  // Stem-modus: eerste klik zet aan (en ontgrendelt iOS), klik tijdens praten
  // stopt alleen, klik in stilte zet uit.
  const { aan: stemAan, spreekt, teruggevallen } = stem.useStem()
  const [stemMelding, setStemMelding] = useState(null)
  const meldTimer = useRef(null)
  useEffect(() => () => clearTimeout(meldTimer.current), [])
  const meld = useCallback((tekst, ms) => {
    clearTimeout(meldTimer.current)
    setStemMelding(tekst)
    meldTimer.current = setTimeout(() => setStemMelding(null), ms)
  }, [])
  // ElevenLabs gaf een fout: kort oranjerood licht in de bol (1,8 s), geen tekst.
  const [stemFout, setStemFout] = useState(false)
  useEffect(() => {
    if (!teruggevallen) return
    setStemFout(true)
    const t = setTimeout(() => setStemFout(false), 1800)
    return () => clearTimeout(t)
  }, [teruggevallen])
  const klikRing = () => {
    if (!stem.beschikbaar()) {
      meld('Stem niet beschikbaar in deze browser', 2500)
      return
    }
    if (stem.isBezig()) { stem.stop(); return }
    if (!stemAan) stem.ontgrendel()
    stem.zetAan(!stemAan)
  }
  // Ringmaat volgt de beschikbare ruimte: hoogte min ringlabel + chatbalk.
  const [ruimte, setRuimte] = useState(null)
  const ro = useRef(null)
  const midden = useCallback((el) => {
    ro.current?.disconnect()
    ro.current = null
    if (!el || typeof ResizeObserver === 'undefined') return
    ro.current = new ResizeObserver(([e]) => {
      const b = Math.round(e.contentRect.width), h = Math.round(e.contentRect.height)
      setRuimte(r => (r && r.b === b && r.h === h ? r : { b, h }))
    })
    ro.current.observe(el)
  }, [])
  // Kalender boven de bol (Gino's actie 'kalender' of de knop linksboven):
  // { maand?, dag?, concept?, _t } of null. Open = bol kleiner, kalender krijgt de ruimte.
  // Blijft open na herladen (devserver of app-update): anders kwam het oude
  // beeld van het tabje terug en leek de agenda weg.
  const [kalender, setKalender] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('business_os_kalender') || 'null') } catch { return null }
  })
  useEffect(() => {
    try {
      if (kalender) sessionStorage.setItem('business_os_kalender', JSON.stringify({ weergave: kalender.weergave, maand: kalender.maand, dag: kalender.dag }))
      else sessionStorage.removeItem('business_os_kalender')
    } catch { /* geen opslag */ }
  }, [kalender])
  // Gino laat iets zien: podium boven de bol (alleen als de kalender dicht is).
  const [podiumEl, setPodiumEl] = useState(null)
  // Vak boven de Gino-bol voor de Mac/API-aanduiding (BusinessChat portalt erin).
  const [macPlekEl, setMacPlekEl] = useState(null)
  // Aanbod in de stand Rekenen staat ook boven de bol (zelfde plek als de
  // kalender), zodat chatbalk en bol bruikbaar blijven. Eén tegelijk: de
  // kalender openen sluit het Aanbod en andersom; een beeld van Gino wacht.
  // Schermvullend (Laten zien) sluit nooit vanzelf: in een call mag er niets
  // van Business OS doorheen komen, ook niet als Gino net dan de agenda opent.
  const aanbodBoven = aanbodOpen && aanbod.stand !== 'tonen'
  const openKalender = (k) => { if (aanbodBoven) setBlad(null); setKalender(k) }
  const podiumOpen = !kalender && !aanbodBoven && !!visueel
  const boven = !!kalender || podiumOpen || aanbodBoven
  // Klein venster: bol en chatbalk samen in een sleepbaar blokje, zodat de pagina de ruimte
  // krijgt. Blijft hetzelfde element, dus een lopend gesprek of de stem gaat gewoon door.
  // Eigen opslag voor de zwevende Gino, zodat de Business OS-pagina zelf
  // niet ineens als bolletje opent (en andersom).
  const OPSLAG = zwevend ? 'bos_zw_' : 'bos_'
  const [mini, setMini] = useState(() => { try { return localStorage.getItem(`${OPSLAG}mini`) === '1' } catch { return false } })
  const [miniPos, setMiniPos] = useState(() => { try { return JSON.parse(localStorage.getItem(`${OPSLAG}mini_pos`)) } catch { return null } })
  const miniVak = useRef(null)
  const miniSleep = useRef(false)
  const binnenBeeld = useCallback((p) => {
    const el = miniVak.current
    const b = el?.offsetWidth || 760, h = el?.offsetHeight || 110
    return { x: Math.max(8, Math.min(window.innerWidth - b - 8, p.x)), y: Math.max(8, Math.min(window.innerHeight - h - 8, p.y)) }
  }, [])
  // Zijkant: alleen de bol tegen de rand van het scherm. Klik = terug naar het blokje.
  const [zijkant, setZijkant] = useState(() => { try { return localStorage.getItem(`${OPSLAG}zijkant`) === '1' } catch { return false } })
  const zetZijkant = (aan) => {
    setZijkant(aan)
    try { localStorage.setItem(`${OPSLAG}zijkant`, aan ? '1' : '0') } catch { /* privémodus */ }
    if (!aan) {
      setMini(true)
      try { localStorage.setItem(`${OPSLAG}mini`, '1') } catch { /* privémodus */ }
    }
  }
  // Het pijltje wijst naar links, dus daar komt de bol ook terecht.
  const naarLinks = () => {
    const p = binnenBeeld({ x: 0, y: miniPos?.y ?? 80 })
    setMiniPos(p)
    try { localStorage.setItem(`${OPSLAG}mini_pos`, JSON.stringify(p)) } catch { /* privémodus */ }
    zetZijkant(true)
  }
  const wisselMini = () => {
    setMini((o) => {
      try { localStorage.setItem(`${OPSLAG}mini`, o ? '0' : '1') } catch { /* privémodus */ }
      return !o
    })
  }
  // Eerste keer onderin het midden; en altijd terug in beeld als het venster kleiner wordt.
  useEffect(() => {
    if ((!mini && !zijkant && !zwevend) || isMobile) return undefined
    const pas = () => setMiniPos(p => binnenBeeld(p || { x: (window.innerWidth - (miniVak.current?.offsetWidth || 760)) / 2, y: window.innerHeight - 130 }))
    pas()
    window.addEventListener('resize', pas)
    return () => window.removeEventListener('resize', pas)
  }, [mini, zijkant, zwevend, isMobile, binnenBeeld])
  // Overal in de balk vastpakken. Typen, knoppen en links blijven gewoon werken, en de bol blijft
  // klikbaar: pas na 4 pixels bewegen is het slepen.
  const sleepMini = (e) => {
    if (e.button !== 0 || !miniPos) return
    const t = e.target
    if (t.closest('textarea, input, select, a')) return
    if (t.closest('button') && !t.closest('[data-sleep-ok]')) return
    if (t !== miniVak.current && !t.closest('[data-sleep-ok], [data-sleep-balk]')) return
    const beginX = e.clientX, beginY = e.clientY
    const dx = beginX - miniPos.x, dy = beginY - miniPos.y
    let laatste = miniPos
    miniSleep.current = false
    const beweeg = (m) => {
      if (!miniSleep.current && Math.hypot(m.clientX - beginX, m.clientY - beginY) < 4) return
      miniSleep.current = true
      laatste = binnenBeeld({ x: m.clientX - dx, y: m.clientY - dy })
      setMiniPos(laatste)
    }
    const los = () => {
      window.removeEventListener('pointermove', beweeg)
      window.removeEventListener('pointerup', los)
      window.removeEventListener('pointercancel', los)
      try { localStorage.setItem(`${OPSLAG}mini_pos`, JSON.stringify(laatste)) } catch { /* privémodus */ }
    }
    window.addEventListener('pointermove', beweeg)
    window.addEventListener('pointerup', los)
    window.addEventListener('pointercancel', los)
  }
  // Na slepen geen klik op wat er toevallig onder de muis lag (de bol zet anders de stem om).
  const naMiniSleep = (e) => {
    if (miniSleep.current) { e.stopPropagation(); e.preventDefault(); miniSleep.current = false }
  }
  // Zwevend: altijd blokje of zijkant; nog niets gekozen = bol aan de zijkant.
  const isZij = (zijkant || (zwevend && !mini)) && !isMobile
  const isMini = (mini || isZij || zwevend) && !isMobile
  // Telefoon met agenda of beeld open: bol klein naast de balk, anders houdt de pagina maar de helft over.
  const telefoonKlein = isMobile && boven
  // Bol naast de balk (klein blokje of telefoon met agenda): maten voor één lijn met de statusregel.
  const bolNaast = (isMini && !isZij) || telefoonKlein
  const kleineMaat = isMini ? 64 : KLEIN_BOL
  const bolOnder = Math.max(-8, (BALK_H - kleineMaat) / 2) // bol verticaal op het invoerveld (blokje: binnen de rand)
  // Links of rechts: de helft van het scherm waar hij het laatst stond.
  const zijLinks = isZij && !!miniPos && miniPos.x + 40 < (typeof window !== 'undefined' ? window.innerWidth / 2 : 0)
  // Mobiel kleiner, met ruimte boven de bol voor Gino's herinnering.
  const maxMaat = boven ? (isMobile ? 84 : 132) : (isMobile ? 160 : 240)
  const maat = ruimte
    ? Math.round(Math.max(boven ? 72 : 96, Math.min(maxMaat, ruimte.h - (isMobile ? 330 : 196), ruimte.b - 48)))
    : (isMobile ? 150 : 210)

  const nu = new Date()
  const van = new Date(nu.getFullYear(), nu.getMonth(), 1)
  const tot = new Date(nu.getFullYear(), nu.getMonth() + 1, 1)
  const dagenInMaand = Math.round((tot - van) / 864e5)
  const dagenVoorbij = Math.max(1, (nu - van) / 864e5)

  useEffect(() => {
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
    let weg = false
    const laad = () => supabase.rpc('get_business_os', { p_van: iso(van), p_tot: iso(tot) })
      .then(({ data: d, error }) => {
        if (weg) return
        if (error) setFout(error.message)
        else { setData(d); setFout(null) }
      })
    laad()
    const t = setInterval(laad, 60000)
    return () => { weg = true; clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const a = useMemo(() => {
    if (!data?.nu) return null
    const n = data.nu, v = data.voor
    // Tempo deze maand vs. gemiddelde maand van de 3 ervoor, per dag.
    const perDagNu = (x) => (Number(n[x]) || 0) / dagenVoorbij
    const perDagVoor = (x) => (Number(v[x]) || 0) / (dagenInMaand * 3)
    const ratio = (o, x, y) => (Number(o[y]) > 0 ? Number(o[x]) / Number(o[y]) : 0)
    const schakels = [
      { key: 'views', label: 'Views', nu: perDagNu('views'), voor: perDagVoor('views'), toon: getal(n.views) },
      { key: 'leads', label: 'Leads', nu: perDagNu('leads'), voor: perDagVoor('leads'), toon: getal(n.leads) },
      { key: 'reactie', label: 'Reactie', nu: ratio(n, 'reacties', 'leads'), voor: ratio(v, 'reacties', 'leads'), toon: getal(n.reacties), pct: true },
      { key: 'call', label: 'Call', nu: ratio(n, 'calls', 'reacties'), voor: ratio(v, 'calls', 'reacties'), toon: getal(n.calls), pct: true },
      { key: 'sale', label: 'Sale', nu: ratio(n, 'sales', 'calls'), voor: ratio(v, 'sales', 'calls'), toon: getal(n.sales), pct: true },
      { key: 'prijs', label: '€ / sale', nu: ratio(n, 'omzet', 'sales'), voor: ratio(v, 'omzet', 'sales'), toon: euro(ratio(n, 'omzet', 'sales')) },
    ].map(s => ({ ...s, verschil: s.voor > 0 ? s.nu / s.voor - 1 : 0 }))
    const zwakste = [...schakels].sort((x, y) => x.verschil - y.verschil)
    // Omzet = binnen t/m vandaag (get_payment_schedule), overal hetzelfde getal als bovenaan
    // het scherm en in het omzetscherm (24 nov 2026). n.omzet (orderwaarde) alleen nog voor € / sale.
    const omzet = Number(n.binnen ?? n.omzet) || 0
    const prognose = omzet / dagenVoorbij * dagenInMaand
    // Terugrekensom op de omzetting van de afgelopen 3 maanden.
    const p = prijs || Math.round(ratio(v, 'omzet', 'sales')) || 297
    const sales = Math.ceil(doel / p)
    const calls = Math.ceil(sales / (ratio(v, 'sales', 'calls') || 0.3))
    const reacties = Math.ceil(calls / (ratio(v, 'calls', 'reacties') || 0.06))
    const leads = Math.ceil(reacties / (ratio(v, 'reacties', 'leads') || 0.13))
    return { schakels, zwakste, omzet, prognose, p, som: { sales, calls, reacties, leads } }
  }, [data, doel, prijs, dagenVoorbij, dagenInMaand])

  if (zwevend && isMobile) return null
  if (fout) return zwevend ? null : <div style={{ background: C.bg, color: C.rood, padding: 24 }}>Business OS laadt niet: {fout}</div>
  if (!a) return zwevend ? null : <div style={{ background: C.bg, color: C.zacht, padding: 24, minHeight: '60vh', fontWeight: 700 }}>Laden…</div>

  // Beperkt (Marcel): Kerstens agenda komt nergens in beeld en niet in Gino's context.
  const agendaVandaag = !beperkt && Array.isArray(data.agendaVandaag) ? data.agendaVandaag : []
  const pctDoel = Math.min(100, a.omzet / doel * 100)
  const nodigPerDag = Math.max(0, doel - a.omzet) / Math.max(1, dagenInMaand - dagenVoorbij)
  const zw = a.zwakste[0]

  // Aanbod voor Gino's context (sleutel Aanbod): hele rij als de pagina open staat, anders de verwijzing.
  const aanbodGino = aanbodVoorGino({ id: aanbod.id, gegevens: aanbod.g, open: aanbodOpen, duur: aanbod.duur, stand: aanbod.stand })

  // Inhoud van de onderdelen: precies wat eerder in de inklap-secties stond.
  const inhoud = (k) => {
    if (k === 'geldplan') return <Geldplan />
    if (k === 'aanbod') return <Aanbod a={aanbod} />
    if (k === 'vandaag') return <VandaagPaneel v={vandaag} agenda={agendaVandaag} doorstap={data.doorstap} />
    if (k === 'timer') return <TimerKiezer taken={vandaag.takenVandaag} lopend={timer.stand?.taak?.titel || null} onStart={startTimer} />
    if (k === 'content') return <ContentPaneel c={content} />
    if (k === 'schermen') return <SchermenLijst {...schermen} onKies={kiesScherm} onVerwijder={verwijderSchermNu} />
    if (k === 'notities') return <Notities {...notities} />
    if (k === 'week') return <WeekPaneel w={week} />
    if (k === 'kern') return (
      <>
        <div style={{ fontSize: '0.85rem', color: C.zacht, marginBottom: 12 }}>
          Nog <b style={{ ...NUM, color: C.wit }}>{euro(nodigPerDag)}</b> per dag nodig voor je doel.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          {[
            ['VIEWS', getal(data.nu.views)],
            ['LEADS', getal(data.nu.leads)],
            ['CALLS', getal(data.nu.calls)],
            ['KLANTEN', `${data.klanten?.actief ?? 0}`],
          ].map(([l, w]) => (
            <Paneel key={l}>
              <div style={{ ...LABEL, color: C.zacht }}>{l}</div>
              <div style={{ ...NUM, fontSize: '1.6rem', fontWeight: 900, marginTop: 4 }}>{w}</div>
            </Paneel>
          ))}
        </div>
      </>
    )
    if (k === 'keten') return (
      <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {a.schakels.map(s => {
            const kleur = s.verschil <= -0.25 ? C.rood : s.verschil < -0.05 ? C.oranje : C.groen
            return (
              <div key={s.key} style={{ borderBottom: `2px solid ${s.key === zw.key ? C.rood : 'transparent'}`, padding: '8px 0', textAlign: 'center' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: C.zacht }}>{s.label}</div>
                <div style={{ ...NUM, fontSize: '1.1rem', fontWeight: 900, margin: '4px 0' }}>{s.toon}</div>
                <div style={{ ...NUM, fontSize: '0.75rem', fontWeight: 800, color: kleur }}>
                  {s.verschil >= 0 ? '+' : ''}{Math.round(s.verschil * 100)}%
                </div>
              </div>
            )
          })}
        </div>
        <div style={{ fontSize: '0.75rem', color: C.zacht, marginTop: 8 }}>
          Views en leads per dag; reactie, call en sale als omzetting van de stap ervoor.
        </div>
      </>
    )
    if (k === 'acties') return (
      <>
        {a.zwakste.filter(s => s.verschil < -0.05).slice(0, 3).map((s, i) => (
          <div key={s.key} style={{ display: 'flex', gap: 10, padding: '6px 0', fontSize: '0.9rem', lineHeight: 1.45 }}>
            <span style={{ ...NUM, color: C.groen, fontWeight: 900 }}>{i + 1}</span>
            <span>{ACTIES[s.key]}</span>
          </div>
        ))}
        {!a.zwakste.some(s => s.verschil < -0.05) && (
          <div style={{ fontSize: '0.9rem' }}>Alle schakels draaien op of boven je gemiddelde. Schaal het volume op: meer magnets en meer outreach.</div>
        )}
      </>
    )
    if (k === 'som') return (
      <>
        <div style={{ display: 'flex', gap: 16, marginBottom: 24, paddingBottom: 16, borderBottom: `1px solid ${C.rand}` }}>
          <Invoer label="Doel per maand (€)" waarde={doel} onChange={v => { setDoel(v); bewaar(DOEL_KEY, v) }} />
          <Invoer label="Prijs per sale (€)" waarde={prijs || a.p} onChange={v => { setPrijs(v); bewaar(PRIJS_KEY, v) }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, textAlign: 'center' }}>
          {[['Sales', a.som.sales], ['Calls', a.som.calls], ['Reacties', a.som.reacties], ['Leads', a.som.leads]].map(([l, w]) => (
            <div key={l}>
              <div style={{ ...NUM, fontSize: '1.2rem', fontWeight: 900 }}>{getal(w)}</div>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: C.zacht }}>{l} / mnd</div>
              <div style={{ ...NUM, fontSize: '0.75rem', fontWeight: 700, color: C.groen }}>{getal(w / 4.33)} / week</div>
            </div>
          ))}
        </div>
        <div style={{ fontSize: '0.75rem', color: C.zacht, marginTop: 8 }}>
          Gerekend met jouw omzetting van de afgelopen 3 maanden.
        </div>
      </>
    )
    if (k === 'calls') return (
      <>
        {(data.calls || []).length === 0 && <div style={{ fontSize: '0.85rem', color: C.zacht }}>Geen calls ingepland.</div>}
        {(data.calls || []).map((c, i) => (
          <div key={i} style={{ display: 'flex', gap: 10, padding: '8px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
            <div style={{ ...NUM, fontSize: '0.8rem', fontWeight: 800, color: C.groen, minWidth: 64 }}>
              {new Date(c.datum).toLocaleDateString('nl-NL', { weekday: 'short' })} {c.tijd || ''}
            </div>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.naam}</div>
          </div>
        ))}
      </>
    )
    if (k === 'sales') return (data.sales || []).map((s, i) => (
      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '8px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.85rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.naam}</div>
          <div style={{ fontSize: '0.75rem', fontWeight: 600, color: C.zacht }}>{new Date(s.at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}</div>
        </div>
        <div style={{ ...NUM, fontSize: '0.9rem', fontWeight: 900, color: C.groen }}>{euro(s.bedrag)}</div>
      </div>
    ))
    // Uitgestelde sales: tellen nergens mee, staan hier om op te volgen.
    // Terugzetten op open gaat in het Challenge-overzicht.
    if (k === 'opvolgen') return (
      <>
        {(data.uitgesteld || []).length === 0 && <div style={{ fontSize: '0.85rem', color: C.zacht }}>Geen uitgestelde sales.</div>}
        {(data.uitgesteld || []).map((s, i) => (
          <div key={s.id || i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '8px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.85rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.naam || 'Lead'}</div>
              <div style={{ fontSize: '0.75rem', fontWeight: 600, color: C.zacht }}>
                sinds {s.sinds ? new Date(s.sinds).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) : '—'}
              </div>
            </div>
            <div style={{ ...NUM, fontSize: '0.9rem', fontWeight: 900, color: C.groen }}>{euro(s.bedrag)}</div>
          </div>
        ))}
      </>
    )
    if (k === 'agents') return (data.agents || []).map(ag => {
      const ok = ag.actief && ag.status === 'succeeded'
      const kleur = !ag.actief ? C.zacht : ok ? C.groen : C.rood
      return (
        <div key={ag.naam} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: kleur, flexShrink: 0 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.85rem', fontWeight: 700 }}>{AGENTS[ag.naam] || ag.naam}</div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: C.zacht }}>
              {!ag.actief ? 'uit' : ag.laatst ? new Date(ag.laatst).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) : 'nog niet gedraaid'}
              {ag.actief && ag.status && ag.status !== 'succeeded' ? ` · ${ag.status}` : ''}
            </div>
          </div>
        </div>
      )
    })
    return null
  }

  const docVolOpen = docVol && !docDicht && !zwevend && !beperkt && !kalender && !podiumOpen && !aanbodBoven
  return (
    // Vaste pagina: precies de ruimte boven de zwevende navbalk (in split
    // screen de hele helft). Alleen de chatlijst scrolt. Ring en chatbalk
    // staan als één groep in het midden; de ring schaalt mee met de
    // hoogte zodat de groep altijd past.
    <div data-bos-pagina="" style={zwevend ? {
      // Zwevend: geen eigen pagina; alleen het blokje/de bol (position fixed)
      // is klikbaar, de pagina eronder blijft gewoon werken.
      // --gino-laag: hoger zolang Coach Inzicht openstaat (lib/huidigePagina.js).
      position: 'fixed', inset: 0, zIndex: 'var(--gino-laag, 59)', pointerEvents: 'none', color: C.tekst,
    } : {
      background: C.bg, color: C.tekst, position: 'relative', overflow: 'hidden',
      // Mobiel: ook de icoonrij boven de onderbalk en de safe-area vrijhouden.
      height: isMobile
        ? 'calc(var(--paneel-hoogte, 100dvh) - 124px - env(safe-area-inset-bottom, 0px))'
        : 'calc(var(--paneel-hoogte, 100dvh) - var(--paneel-navruimte, 120px))',
      display: 'flex', flexDirection: 'column', boxSizing: 'border-box',
      padding: isMobile ? '12px 16px 8px' : '20px 24px 12px',
    }}>
      {/* ── Kalender-knop rechtsboven, naast de puntjes (linksboven zweeft
          CoachHub's Terug-knop) ── */}
      {!zwevend && <button type="button" onClick={() => (aanbodBoven ? openKalender(kalender || { _t: Date.now() }) : setKalender(k => (k ? null : { _t: Date.now() })))} data-bos-agenda title={beperkt ? 'Content' : 'Agenda'} aria-pressed={!!kalender && !aanbodBoven} style={{
        position: 'absolute', top: isMobile ? BOVEN_MOBIEL : 20, right: (isMobile ? 12 : 20) + 46, zIndex: 20,
        width: 36, height: 36, borderRadius: '50%', border: 'none',
        background: 'transparent', color: kalender && !aanbodBoven ? colors.success : C.wit, cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <CalendarDays size={16} strokeWidth={2.6} />
      </button>}

      {/* ── Avatar-knop links van de agenda: document boven de bol open/dicht (19 nov 2026) ── */}
      {!zwevend && !beperkt && !kalender && !podiumOpen && !aanbodBoven && <button type="button" onClick={() => setDocDicht(!docDicht)} title={docDicht ? 'Document openen' : 'Document sluiten'} aria-label="Document" aria-pressed={!docDicht} style={{
        position: 'absolute', top: isMobile ? BOVEN_MOBIEL : 20, right: (isMobile ? 12 : 20) + 92, zIndex: 20,
        width: 36, height: 36, borderRadius: '50%', border: 'none',
        background: 'transparent', color: docDicht ? C.wit : colors.success, cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <FileText size={16} strokeWidth={2.6} />
      </button>}

      {/* ── Puntjes-knop rechtsboven: de cijferpanelen ── */}
      {!zwevend && <div style={{ position: 'absolute', top: isMobile ? BOVEN_MOBIEL : 20, right: isMobile ? 12 : 20, zIndex: 20 }}>
        <button type="button" onClick={() => setMenu(m => !m)} title="Cijfers" aria-expanded={menu} style={{
          width: 36, height: 36, borderRadius: '50%', border: 'none',
          background: 'transparent', color: C.wit, cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <MoreHorizontal size={16} strokeWidth={2.6} />
        </button>
        {menu && (
          <>
            <div onClick={() => setMenu(false)} style={{ position: 'fixed', inset: 0, zIndex: -1 }} />
            <div role="menu" style={{
              position: 'absolute', top: 48, right: 0, width: 240, background: '#0a0a0a',
              border: `1px solid ${C.rand}`, borderRadius: 14, padding: 6, boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
              // De lijst groeit (23 nov: Aanbod erbij): op een laag scherm scrollen in plaats van afkappen.
              maxHeight: isMobile
                ? 'calc(var(--paneel-hoogte, 100dvh) - 196px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))'
                : 'calc(var(--paneel-hoogte, 100dvh) - 200px)',
              overflowY: 'auto', WebkitOverflowScrolling: 'touch',
            }}>
              {ONDERDELEN.filter(([k]) => !beperkt || !BEPERKT_VERBORGEN.includes(k)).map(([k, titel]) => (
                <button key={k} type="button" role="menuitem" onClick={() => { setMenu(false); if (k === 'prioriteiten') setMatrix(true); else { if (k === 'aanbod') setKalender(null); setBlad(k) } }}
                  onMouseEnter={e => { e.currentTarget.style.background = colors.surface }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'none' }}
                  style={{
                    width: '100%', display: 'block', textAlign: 'left', background: 'none', border: 'none',
                    color: C.wit, fontFamily: 'inherit', fontSize: '0.85rem', fontWeight: 700,
                    padding: '0 12px', minHeight: 40, borderRadius: 10, cursor: 'pointer',
                  }}>
                  {titel.split(' · ')[0]}
                </button>
              ))}
            </div>
          </>
        )}
      </div>}

      {/* ── Ring en chatbalk onderaan; erboven ruimte voor Gino (kalender, beelden) ── */}
      <div ref={midden} style={{
        flex: 1, minHeight: 0, width: '100%', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'flex-end',
      }}>
        {/* Standaard beeld: doel / omzet van deze maand, met de leus eronder (19 nov 2026). */}
        {!zwevend && !beperkt && !kalender && !podiumOpen && !aanbodBoven && (
          <div style={{
            flex: 1, minHeight: 0, width: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: isMobile ? 8 : 14,
            paddingTop: isMobile ? 'calc(52px + env(safe-area-inset-top, 0px))' : 0, boxSizing: 'border-box',
          }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: isMobile ? 8 : 14, pointerEvents: 'none', userSelect: 'none', flexShrink: 1, minHeight: 0, overflow: 'hidden' }}>
            {/* Vaag en zonder gloed, zodat het als achtergrond leest (Kersten, 19 nov 2026).
                Het avatar-document zweeft er sinds 20 nov los overheen. */}
            <div style={{
              ...NUM, color: C.wit, fontWeight: 900, lineHeight: 1, opacity: 0.2,
              fontSize: isMobile ? 'clamp(2.2rem, 12vw, 3.8rem)' : 'clamp(4rem, 9vw, 8.5rem)',
            }}>
              {/* Rechts: binnengekomen van de 1e t/m vandaag (get_business_os.nu.binnen, 19 nov 2026);
                  een oudere RPC zonder dat veld valt terug op de nieuwe sales. */}
              {doel >= 1000 ? `${String(Math.round(doel / 100) / 10).replace('.', ',')}K` : euro(doel)} / {euro(a.omzet)}
            </div>
            {/* Leus met de stand van deze maand eronder, even breed en even vaag (19 nov 2026).
                Stand komt uit get_business_os.nu; een oudere RPC zonder deze velden toont een streepje. */}
            <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'stretch', gap: isMobile ? 4 : 6, opacity: 0.2 }}>
              <div style={{
                color: C.wit, fontWeight: 900, lineHeight: 1.05, letterSpacing: '0.02em', textTransform: 'uppercase', whiteSpace: 'nowrap',
                fontSize: isMobile ? 'clamp(1.25rem, 6.6vw, 2.1rem)' : 'clamp(2.2rem, 4.8vw, 4.5rem)',
              }}>
                Kill the bitch inside
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                {[
                  ['mannen', User, 'Nieuwe mannelijke leads deze maand'],
                  ['callsVoorgesteld', PhoneForwarded, 'Calls voorgesteld'],
                  ['callsGevoerd', PhoneCall, 'Calls gevoerd'],
                  ['sales', Trophy, 'Sales'],
                ].map(([k, icoon, titel]) => ({ k, icoon, titel })).map((st) => { const k = st.k; return (
                  <div key={k} title={st.titel} style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 5 : 8, whiteSpace: 'nowrap' }}>
                    <st.icoon size={isMobile ? 15 : 22} strokeWidth={3} color={C.wit} />
                    <span style={{ ...NUM, color: C.wit, fontWeight: 900, fontSize: isMobile ? '1rem' : '1.5rem', lineHeight: 1 }}>
                      {data?.nu?.[k] == null ? '–' : getal(data.nu[k])}
                    </span>
                  </div>
                ) })}
              </div>
            </div>
            </div>
          </div>
        )}
        {/* Avatar zweeft sleepbaar over de pagina (Kersten, 20 nov 2026). */}
        {!docDicht && !zwevend && !beperkt && !kalender && !podiumOpen && !aanbodBoven && (
          <GinoDocument docs={docs} isMobile={isMobile} dicht={docDicht} setDicht={setDocDicht} vol={docVol} setVol={setDocVol} />
        )}
        {/* Aanbod, stand Rekenen: boven de bol, scrolt in zijn eigen vak. De stand
            Laten zien opent onderaan als schermvullend Blad. */}
        {aanbodBoven && (
          <div role="region" aria-label="Aanbod" style={{
            flex: 1, minHeight: 0, width: '100%', boxSizing: 'border-box', overflowY: 'auto', WebkitOverflowScrolling: 'touch',
            overscrollBehavior: 'contain', scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.2) transparent',
            // Onder de zwevende knoppen rechtsboven (en de Terug-knop van CoachHub) beginnen.
            marginTop: isMobile ? 'calc(52px + env(safe-area-inset-top, 0px))' : 44, paddingBottom: 16,
          }}>
            <Aanbod a={aanbod} onSluit={sluitBlad} />
          </div>
        )}
        {kalender && !aanbodBoven && !zwevend && (
          <div style={{ flex: 1, minHeight: 0, width: '100%', display: 'flex', justifyContent: 'center', paddingTop: isMobile ? 'calc(52px + env(safe-area-inset-top, 0px))' : 0 }}>
            <GinoKalender beperkt={beperkt} verzoek={kalender} isMobile={isMobile} onSluit={() => setKalender(null)}
              onVraag={(t, o) => stuurRef.current?.(t, o)} inspring={telefoonKlein ? KLEIN_BOL + 6 : 0} />
          </div>
        )}
        {podiumOpen && !zwevend && (
          <div ref={setPodiumEl} style={{ flex: 1, minHeight: 0, width: '100%', display: 'flex', justifyContent: 'center', paddingTop: isMobile ? 'calc(52px + env(safe-area-inset-top, 0px))' : 44 }} />
        )}
        {/* Mobiel: vaste ruimte boven de bol voor Gino's herinnering, ook op lage schermen. */}
        <div ref={miniVak} data-bos-blok="" onPointerDown={isMini ? sleepMini : undefined} onClickCapture={isMini ? naMiniSleep : undefined} style={isZij ? {
          cursor: 'grab', userSelect: 'none',
          // Alleen de bol tegen de rand, zonder vak eromheen (10 nov 2026).
          position: 'fixed', top: miniPos?.y ?? 80, zIndex: 60, pointerEvents: 'auto', ...(zijLinks ? { left: 8 } : { right: 8 }),
          display: 'flex', boxSizing: 'border-box',
        } : isMini ? {
          cursor: 'grab', userSelect: 'none',
          position: 'fixed', left: miniPos?.x ?? 0, top: miniPos?.y ?? 0, zIndex: 60, pointerEvents: 'auto', width: 'min(760px, calc(100vw - 16px))',
          display: 'flex', alignItems: 'flex-end', gap: 10, padding: '8px 12px', boxSizing: 'border-box',
          background: 'rgba(10,10,10,0.97)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 18, boxShadow: '0 16px 44px rgba(0,0,0,0.7)',
        } : { ...(telefoonKlein ? { width: '100%', display: 'flex', alignItems: 'flex-end', gap: 6, flexShrink: 0, paddingTop: STATUS_H + STATUS_GAT } : { width: '100%', maxWidth: 680, display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: isMobile && !boven ? 150 : 0, flexShrink: 0  }),
          ...(docVolOpen ? { position: 'relative', zIndex: 61 } : null) }}>
          {/* Bol met erboven (gecentreerd) de Mac/API-aanduiding; de timer staat boven het geheel. */}
          {/* Bol naast de balk (klein): bol gecentreerd op het invoerveld, Mac-label erboven op de hoogte van de statusregel. */}
          <div style={{ position: 'relative', flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', ...(bolNaast ? { marginBottom: bolOnder } : null) }}>
            {!isZij && !beperkt && <div ref={setMacPlekEl} style={bolNaast ? {
              position: 'absolute', left: 0, right: 0, bottom: '100%', height: STATUS_H, marginBottom: BALK_H + STATUS_GAT - (bolOnder + kleineMaat),
              display: 'flex', flexDirection: 'column', justifyContent: 'center',
            } : { alignSelf: 'stretch', marginBottom: 4 }} />}
            <div data-sleep-ok="" style={{ position: 'relative', flexShrink: 0 }}>
              <Reactor zonderNaam={isMini || telefoonKlein} klikTitel={isZij ? 'Gino openen' : null} pct={pctDoel} maat={isMini ? 64 : telefoonKlein ? KLEIN_BOL : maat} bezig={denkt} praat={spreekt || herinnertPraat} stemAan={stemAan} fout={stemFout} wekker={wekker} melding={stemMelding} onKlik={isZij ? () => zetZijkant(false) : klikRing} />
              {!isZij && <GinoHerinnering maat={isMini ? 64 : telefoonKlein ? KLEIN_BOL : maat} isMobile={isMobile} onPraat={setHerinnertPraat} kaart={isMini || telefoonKlein} onder={!telefoonKlein && (miniPos?.y ?? 999) < 240} />}
            </div>
            {!beperkt && (
              <TimerBlok key={timer.stand?.taak?.titel || ''} timer={timer} onAfvinken={vinkTimerAf} onStop={stopTimer}
                plek={isZij ? (zijLinks ? 'onder-links' : 'onder-rechts') : isMini || telefoonKlein ? 'links' : 'boven'} />
            )}
          </div>

          {/* ── Chat: de ring praat ── */}
          {/* Vaste tussenlaag: zo blijft de chat gemonteerd bij het wisselen tussen groot en klein. */}
          <div style={isZij ? { display: 'none' } : isMini || telefoonKlein ? { flex: 1, minWidth: 0 } : { width: '100%' }}>
          <BusinessChat zwevend={zwevend} beperkt={beperkt} macPlek={macPlekEl ? { el: macPlekEl, links: isMini || telefoonKlein } : null} vastgezet={notities.vastgezet} onVastzetten={notities.zetVast} onPrioriteiten={beperkt ? undefined : () => setMatrix(true)} onBezig={setDenkt} onVisueel={toonVisueel} onKalender={(k) => openKalender({ ...k, _t: Date.now() })} onTab={kiesTab} stuurRef={stuurRef} marginTop={isMini || telefoonKlein ? 0 : isMobile ? 22 : 28} klein={isMobile ? null : { aan: isMini, wissel: zwevend ? () => { window.location.hash = 'business-os' } : wisselMini, inklappen: () => zetZijkant(true) }} context={{
            // Vooraan: de context wordt na 4000 tekens afgekapt.
            // Aanbod-pagina open: de hele rij als eerste, daar praat Kersten dan over.
            ...(aanbodOpen && aanbodGino ? { Aanbod: aanbodGino } : null),
            'Bewaarde schermen': schermenVoorGino(schermen.lijst),
            // Avatar van de ideale klant: Kersten bewerkt hem boven de bol; Gino mag hem aanvullen.
            // Document met tabs (zoals Google Docs): Kersten en Gino schrijven erin, avatar-tekst ingekort mee.
            Document: documentenVoorGino(docs, 1000),
            nieuweMannen: nieuweMannenVoorGino(mannen.weken),
            geldplan: geldplanVoorGino(geldplan),
            omzet: Math.round(a.omzet), doel, prognose: Math.round(a.prognose), prijsPerSale: a.p,
            dezeMaand: data.nu, gemiddeldeAfgelopen3Maanden: data.voor,
            schakels: a.schakels.map(s => ({ schakel: s.label, verschilTovGemiddelde: Math.round(s.verschil * 100) + '%' })),
            zwaksteSchakel: zw.label, nodigVoorDoel: a.som, actieveKlanten: data.klanten?.actief,
            // Aanbod-pagina dicht: alleen de verwijzing (tabel en id), na de kerncijfers
            // zodat die niet over de afkapgrens schuiven. De waarden leest Gino zelf.
            ...(!aanbodOpen && aanbodGino ? { Aanbod: aanbodGino } : null),
            uitgesteldeSalesNietMeegeteld: data.uitgesteld || [],
            doorstapNaEvaluatie: data.doorstap || null,
            vandaag: {
              beloftesOpen: vandaag.beloftes.length, takenVandaag: vandaag.takenVandaag.length,
              overDatum: vandaag.overDatum.length,
              callsVandaag: vandaag.calls.filter(c => dagIso(new Date(c.scheduled_date)) === vandaag.vandaag).length
                + agendaVandaag.filter(e => AGENDA_CALLS.includes(e.soort)).length,
              oudsteBeloftes: vandaag.beloftes.slice(0, 5).map(t => t.title),
            },
            agendaVandaag: agendaVandaag.map(e => ({
              titel: e.titel, start: e.heleDag ? 'hele dag' : nlTijd(e.start), eind: e.eind && !e.heleDag ? nlTijd(e.eind) : null, soort: e.soort,
              contactNaam: e.contactNaam || null,
            })),
            contentKomende14Dagen: {
              geplandeDagen: content.perDag.filter(d => d.items.length > 0).length,
              legeDagen: content.perDag.filter(d => d.items.length === 0).map(d => d.datum),
              // Wat er echt staat: draft (nog niet klaar), ingepland (gaat vanzelf live), gepost (incl. zelf geplaatst), mislukt,
              // niet_gepost (goedgekeurd in Metricool, maar Automatisch plaatsen stond uit: alleen een herinnering, niet live).
              perDagStand: standVoorGino(content.perStand, content.perDag.flatMap(d => d.items)),
              // link = deeplink naar het preview-venster; Gino mag hem zo in de chat zetten.
              items: content.perDag.flatMap(d => d.items.map(it => ({ datum: d.datum, titel: it.title, status: it.status, stand: it.stand || null, link: contentLink(it.id) }))),
            },
            weekInputs: week.geladen
              ? week.rijen.map(r => ({ input: r.label, dezeWeek: r.totaal, weekdoel: r.weekdoel, vorigeWeek: r.vorige, daggoalsGehaald: r.doel ? r.gehaald : null }))
              : null,
            // Achteraan: de Mac zet dit onder een eigen kopje; op de API-route gaan de cijfers voor.
            Notities: notitiesVoorGino(notities.lijst),
          }} />
          </div>
          {/* Op de rand, zodat hij geen ruimte in het blokje kost. */}
          {isMini && !isZij && (
            <button type="button" onClick={naarLinks} aria-label="Inklappen naar links" title="Inklappen naar links" style={{
              position: 'absolute', left: -11, top: '50%', transform: 'translateY(-50%)', zIndex: 7, width: 22, height: 22, padding: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: '#0a0a0a', border: '1px solid rgba(255,255,255,0.35)', borderRadius: '50%', color: '#fff', cursor: 'pointer',
            }}>
              <ChevronLeft size={14} strokeWidth={3} />
            </button>
          )}
        </div>
      </div>

      {/* ── Gino laat iets zien: blokken naast de groep (smal scherm: strook bovenaan) ── */}
      {!zwevend && <GinoToneel visueel={kalender || aanbodBoven ? null : visueel} podium={podiumOpen ? podiumEl : null} isMobile={isMobile || (ruimte?.b ?? 0) < 1140} breedte={680} onSluit={() => toonVisueel(null)}
        label={visueel?._vorige ? 'vorige versie' : null}
        extra={visueel && !visueel._vorige ? <BewaarKnop visueel={visueel} vraag={visueel._vraag} onKlaar={laadSchermenNu} /> : null}
        onOordeel={(oordeel) => { bewaarOordeel({ soort: 'visueel', oordeel, inhoud: visueel?.titel, visueel }) }} />}

      {/* Ook bij de zwevende Gino op andere pagina's (via zijn puntjesmenu). */}
      {matrix && !beperkt && <PrioriteitenMatrix isMobile={isMobile} onClose={() => setMatrix(false)} />}

      {previewId && !zwevend && <ContentPreview id={previewId} isMobile={isMobile} onSluit={sluitPreview} />}

      {blad && !zwevend && !aanbodBoven && (
        <Blad titel={ONDERDELEN.find(([k]) => k === blad)?.[1]} isMobile={isMobile} breed={blad === 'geldplan'} vol={blad === 'aanbod'} onSluit={sluitBlad}>
          {inhoud(blad)}
        </Blad>
      )}
    </div>
  )
}

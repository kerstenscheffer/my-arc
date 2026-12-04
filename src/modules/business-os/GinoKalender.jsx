// src/modules/business-os/GinoKalender.jsx
//
// Agenda boven Gino's bol (31 okt 2026). Twee weergaven:
// - week (standaard): de tijdlijn als HUD in de stijl van de bol (GinoWeek.jsx)
// - content: contentkalender in de opbouw van de content-checklist (soorten
//   met doel als rijen, dagen als kolommen; GinoContent.jsx + contentStand.js).
//
// Eén beeld van alles wat er gepland staat: Google Agenda (agenda_events),
// klantcalls (client_calls), content (content_items.planned_date), taken
// (productivity_tasks) en herinneringen. Klik een dag → wat er die dag staat.
//
// Gino opent hem met de actie
//   { soort: 'kalender', maand: 'YYYY-MM', dag?: 'YYYY-MM-DD',
//     concept?: [{ datum, titel, hook?, type? }] }
// Aanwijzen (31 okt): focus: 'coaching' | ['reel', '2026-12-05'] | … licht op wat
// Gino bedoelt (de rest dimt) en notitie verschijnt als mini-bol met getypte
// tekst bovenin. Een dag springt naar die week/maand.
// Concepten zijn zijn voorstellen (gestippeld); "Inplannen" zet ze als
// content_items (status planned). Zo plan je samen de content van de maand.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown, ChevronLeft, ChevronRight, X, Calendar, Phone, Film, CheckCircle2, Bell, Sparkles, Plus, Check, Zap, Users, CalendarPlus, Trophy,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import GinoWeek from './GinoWeek'
import GinoContent from './GinoContent'
import GinoAutopilot from './GinoAutopilot'
import { laadContentStand, typeLabel } from './contentStand'
import { metStand, laadStandPerDag, zonderTest, openContent, CONTENT_GEWIJZIGD, NIET_GEPOST } from './contentStatusData'
import { useTijdPlek } from './tijdPlek'
import { StandChip, NietGepostKnop } from './contentStatus'
import { botsingenPerDag, BOTS_KLEUR } from './contentBotsing'
import GinoOmzet from './GinoOmzet'
import GinoKeten from './GinoKeten'
import GinoProjecten from './GinoProjecten'
import GinoTijd, { TijdLegenda } from './GinoTijd'
import PrioKolom from './PrioKolom'
import { laadTijdWeek } from './tijdData'
import CheckinRonde from './CheckinRonde'
import GinoDoorstap from './GinoDoorstap'
import GinoVerlengen from './GinoVerlengen'
import LeadManagementService from '../lead-management/LeadManagementService'
import { colors } from '../../ui/tokens'
import { googleKleur, GOOGLE_KLEUREN } from './googleKleur'

const G = colors.success
const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']
const WEEKLETTER = ['Z', 'M', 'D', 'W', 'D', 'V', 'Z']

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const nlDag = (ts) => new Date(ts).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' })
const nlTijd = (ts) => new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })
const nlMin = (ts) => { const [h, m] = nlTijd(ts).split(':').map(Number); return h * 60 + m }
// 'HH:MM[:SS]' (Postgres time) → minuten na middernacht.
const tijdMin = (t) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
const maandagVan = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
const plusDagen = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const maandVan = (s) => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})/)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : null
}

const SOORT_ICOON = { call: Phone, agenda: Calendar, content: Film, taak: CheckCircle2, herinnering: Bell, concept: Sparkles }
const SOORT_LABEL = { call: 'Call', agenda: 'Agenda', content: 'Content', taak: 'Taak', herinnering: 'Herinnering', concept: 'Voorstel van Gino' }
const VOLGORDE = ['call', 'agenda', 'content', 'concept', 'taak', 'herinnering']

const leeg = () => ({ data: null })

// 'dw' / 'deep work' staat alleen in Google zodat er niets in geboekt wordt; Gino plant daar zelf blokken in.
const isDeepWork = (t) => /^(dw|deep ?work)$/i.test(String(t || '').trim())
// Calls: alleen de voornaam ('G.' of 'DJ' alleen is te weinig, dan de hele naam).
const voornaam = (naam) => {
  const n = String(naam || '').trim().replace(/\s+/g, ' ')
  const eerste = n.split(' ')[0]
  return eerste.length <= 2 || eerste.endsWith('.') ? n : eerste
}
const zonderKersten = (t) => String(t || '').replace(/\s+(en|and)\s+Kersten Scheffer\s*$/i, '').trim()

async function laadPeriode(van, tot, beperkt = false) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.id) return []
  const a = iso(van), b = iso(tot)
  // Beperkt (Marcel): alleen de content van het team, geen agenda, calls of taken.
  const team = beperkt ? await supabase.rpc('team_coach_ids', { p_coach_id: user.id }).then(r => r, leeg) : null
  const coachIds = beperkt ? (Array.isArray(team.data) && team.data.length ? team.data : [user.id]) : [user.id]
  const [ag, ca, co, ta, he] = await Promise.all([
    beperkt ? leeg() : supabase.from('agenda_events').select('id, titel, start_at, end_at, hele_dag, soort, contact_naam, kleur, notitie, verborgen')
      .gte('start_at', van.toISOString()).lt('start_at', tot.toISOString()).order('start_at').limit(500).then(r => r, leeg),
    beperkt ? leeg() : supabase.from('client_calls').select('id, scheduled_date, call_title, clients!inner(first_name, coach_id)')
      .eq('clients.coach_id', user.id).in('status', ['scheduled', 'completed']).is('canceled_at', null)
      .gte('scheduled_date', van.toISOString()).lt('scheduled_date', tot.toISOString()).limit(300).then(r => r, leeg),
    supabase.from('content_items').select('id, title, hook, type, status, planned_date, planned_time, posted_at, ig_media_id, autopilot_status, autopilot_fout, autopilot_woord, metricool_link, metricool_stand')
      .in('coach_id', coachIds).gte('planned_date', a).lt('planned_date', b)
      .or('is_template.is.null,is_template.eq.false').limit(300).then(r => r, leeg),
    beperkt ? leeg() : supabase.from('productivity_tasks').select('id, title, description, scheduled_date, deadline, scheduled_start_time, scheduled_end_time, estimated_minutes, color')
      .eq('coach_id', user.id).eq('status', 'active')
      .or(`and(scheduled_date.gte.${a},scheduled_date.lt.${b}),and(deadline.gte.${a},deadline.lt.${b})`)
      .limit(300).then(r => r, leeg),
    beperkt ? leeg() : supabase.from('business_os_herinneringen').select('id, tekst, moment').is('klaar_at', null)
      .gte('moment', van.toISOString()).lt('moment', tot.toISOString()).limit(200).then(r => r, leeg),
  ])
  const items = []
  ;(ag.data || []).filter(e => !isDeepWork(e.titel) && !e.verborgen).forEach(e => items.push({
    id: `a${e.id}`, agendaId: e.id, beschrijving: e.notitie || null, soort: ['salescall', 'opstartcall', 'klantcall'].includes(e.soort) ? 'call' : 'agenda',
    dag: nlDag(e.start_at), tijd: e.hele_dag ? null : nlTijd(e.start_at),
    startMin: e.hele_dag ? null : nlMin(e.start_at),
    eindMin: e.hele_dag ? null : (e.end_at && nlDag(e.end_at) === nlDag(e.start_at) ? nlMin(e.end_at) : (e.end_at ? 24 * 60 : nlMin(e.start_at) + 30)),
    titel: e.contact_naam ? voornaam(e.contact_naam) : (zonderKersten(e.titel) || 'Afspraak'),
    kleur: googleKleur(e),
  }))
  ;(ca.data || []).forEach(c => items.push({
    id: `c${c.id}`, soort: 'call', dag: nlDag(c.scheduled_date), tijd: nlTijd(c.scheduled_date),
    startMin: nlMin(c.scheduled_date), eindMin: nlMin(c.scheduled_date) + 30,
    titel: c.clients?.first_name ? voornaam(c.clients.first_name) : (c.call_title || 'Call'),
    kleur: GOOGLE_KLEUREN[6],
  }))
  // Stand (draft/ingepland/gepost/mislukt) uit content_items_status; niet_gepost
  // (metricool_stand 'melding' en het moment is voorbij) komt uit metStand.
  // Testrijen ('__test…') tellen nergens mee.
  ;(await metStand(supabase, zonderTest(co.data).filter(c => c.autopilot_status !== 'overgeslagen'))).forEach(c => {
    const label = typeLabel(c.type, c.autopilot_woord)
    items.push({
      id: `i${c.id}`, contentId: c.id, soort: 'content', type: c.type, status: c.status, woord: c.autopilot_woord, dag: c.planned_date, tijd: c.planned_time || null,
      titel: c.title || c.hook || 'Content', stand: c.stand, views: c.views, permalink: c.permalink, metricoolLink: c.metricool_link || null,
      sub: c.stand === 'mislukt' && c.autopilot_fout ? `${label || 'post'} · ${c.autopilot_fout}`
        : c.stand === 'ingepland' && c.autopilot_status ? `${label || 'post'} · ingepland voor ${c.planned_time || '14:00'}` : label,
      klaar: c.stand === 'gepost',
    })
  })
  // Taak met begintijd = blok van begin tot eind (10 nov 2026); zonder tijd blijft hij los in de dagkop.
  ;(ta.data || []).forEach(t => {
    const start = tijdMin(t.scheduled_start_time)
    const eind = tijdMin(t.scheduled_end_time)
    const getimed = start != null && !!t.scheduled_date
    items.push({
      id: `t${t.id}`, taakId: t.id, beschrijving: t.description || null, soort: 'taak', dag: t.scheduled_date || t.deadline,
      tijd: getimed ? String(t.scheduled_start_time).slice(0, 5) : null,
      startMin: getimed ? start : null,
      eindMin: getimed ? (eind != null && eind > start ? eind : Math.min(24 * 60, start + (Number(t.estimated_minutes) > 0 ? Number(t.estimated_minutes) : 30))) : null,
      kleur: t.color || null,
      titel: t.title, sub: t.deadline && t.deadline !== t.scheduled_date ? 'deadline' : null,
    })
  })
  // Herinnering = moment, geen blok: de week tekent hem als dunne lijn.
  ;(he.data || []).forEach(h => items.push({
    id: `h${h.id}`, soort: 'herinnering', dag: nlDag(h.moment), tijd: nlTijd(h.moment), titel: h.tekst,
    startMin: nlMin(h.moment), eindMin: nlMin(h.moment),
  }))
  return items
}

// Gino zegt iets over wat hij aanwijst: mini-bol + getypte tekst.
function GinoZegt({ tekst, onWeg, accent = G }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    setN(0)
    let i = 0
    const t = setInterval(() => { i += 1; setN(i); if (i >= tekst.length) clearInterval(t) }, 22)
    return () => clearInterval(t)
  }, [tekst])
  const klaar = n >= tekst.length
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, paddingBottom: 12, flexShrink: 0, animation: 'gk-blad .35s ease-out both' }}>
      <span style={{ position: 'relative', width: 20, height: 20, flexShrink: 0, marginTop: 1 }}>
        <span style={{
          position: 'absolute', inset: 0, borderRadius: '50%', border: `1.5px solid ${accent}`,
          background: `radial-gradient(circle, ${accent}66 0%, ${accent}14 55%, rgba(0,0,0,.6) 72%)`, boxShadow: `0 0 10px ${accent}88`,
          animation: klaar ? 'none' : 'gk-puls .5s ease-in-out infinite',
        }} />
        <span style={{ position: 'absolute', inset: -4, borderRadius: '50%', border: `1px dashed ${accent}66`, animation: 'gk-draai 6s linear infinite' }} />
      </span>
      <div style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 800, color: '#fff', lineHeight: 1.4 }}>
        {tekst.slice(0, n)}
        {!klaar && <span style={{ display: 'inline-block', width: 2, height: '1em', marginLeft: 2, verticalAlign: '-2px', background: accent, animation: 'gk-puls .8s steps(1) infinite' }} />}
      </div>
      <button type="button" onClick={onWeg} aria-label="Aanwijzing weg" style={{ ...rond, width: 24, height: 24, border: 'none', color: 'rgba(255,255,255,0.5)' }}><X size={14} strokeWidth={2.6} /></button>
    </div>
  )
}

// Weergave kiezen (12 nov 2026): eigen dropdown in plaats van <select>, die
// opende soms naar boven en zag eruit als het systeemmenu. Opent naar beneden.
function WeergaveKiezer({ waarde, opties, onKies, rechts }) {
  const [open, setOpen] = useState(false)
  const huidig = opties.find(o => o.toLowerCase() === waarde) || opties[0]
  return (
    <>
      <button type="button" onClick={() => setOpen(o => !o)} aria-haspopup="listbox" aria-expanded={open} aria-label="Weergave kiezen" style={{
        display: 'flex', alignItems: 'center', gap: 6, height: 32, padding: '0 4px', border: 'none', background: 'transparent',
        color: '#fff', fontFamily: 'inherit', fontSize: 14, fontWeight: 900, cursor: 'pointer',
      }}>
        {huidig}
        <ChevronDown size={15} strokeWidth={2.8} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 49 }} />
          <div role="listbox" style={{
            position: 'absolute', top: '100%', marginTop: 6, [rechts ? 'right' : 'left']: 0, zIndex: 50, minWidth: 160,
            background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, padding: 4,
            boxShadow: '0 14px 36px rgba(0,0,0,0.7)',
          }}>
            {opties.map(naam => {
              const id = naam.toLowerCase()
              const aan = id === waarde
              return (
                <button key={id} type="button" role="option" aria-selected={aan} onClick={() => { setOpen(false); if (!aan) onKies(id) }} style={{
                  display: 'flex', alignItems: 'center', width: '100%', gap: 8, height: 34, padding: '0 10px', border: 'none', borderRadius: 8,
                  background: aan ? 'rgba(255,255,255,0.08)' : 'transparent', color: aan ? '#fff' : 'rgba(255,255,255,0.7)',
                  fontFamily: 'inherit', fontSize: 13, fontWeight: 900, cursor: 'pointer', textAlign: 'left',
                }}>
                  <span style={{ flex: 1 }}>{naam}</span>
                  {aan && <Check size={14} strokeWidth={3} />}
                </button>
              )
            })}
          </div>
        </>
      )}
    </>
  )
}

const BEPERKT_WEERGAVEN = ['content', 'keten', 'omzet', 'klanten']

// inspring: px vanaf links tot het invoerveld (kleine bol ernaast), zodat de rij onderaan op dezelfde linkerrand begint.
const KLANTEN_DEEL_KEY = 'myarc.gino.klantenDeel'
const KLANTEN_DELEN = [
  { id: 'klanten', label: 'Klanten', Icoon: Users },
  { id: 'verlengen', label: 'Verlengen', Icoon: CalendarPlus },
  { id: 'challenge', label: 'Challenge', Icoon: Trophy },
]
function KlantenKnoppen({ open, onKies }) {
  return (
    <div style={{ display: 'flex', gap: 6, padding: '4px 0 8px', alignItems: 'center' }}>
      {KLANTEN_DELEN.map((deel) => {
        const { id, label } = deel
        const aan = open === id
        return (
          <button key={id} type="button" onClick={() => onKies(id)} title={label} aria-label={label} aria-pressed={aan} style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', width: 38, height: 34, borderRadius: 999,
            border: 'none', cursor: 'pointer', background: 'transparent',
            color: aan ? '#fff' : 'rgba(255,255,255,0.4)',
          }}>
            <deel.Icoon size={16} strokeWidth={2.5} />
          </button>
        )
      })}
    </div>
  )
}

export default function GinoKalender({ verzoek, onSluit, onVraag, isMobile = false, beperkt = false, inspring = 0 }) {
  // Klanten-scherm: Klanten, Verlengen en Challenge achter een icoon, één tegelijk open (6 nov 2026).
  const [klantenDeel, setKlantenDeel] = useState(() => { try { return localStorage.getItem(KLANTEN_DEEL_KEY) || null } catch { return null } })
  const kiesKlantenDeel = (id) => setKlantenDeel(d => {
    const nieuw = d === id ? null : id
    try { if (nieuw) localStorage.setItem(KLANTEN_DEEL_KEY, nieuw); else localStorage.removeItem(KLANTEN_DEEL_KEY) } catch { /* geen opslag */ }
    return nieuw
  })
  const [maand, setMaand] = useState(() => maandVan(verzoek?.maand) || maandVan(verzoek?.dag) || new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [gekozen, setGekozen] = useState(verzoek?.dag || null)
  const [items, setItems] = useState(null)
  // Gemeten tijd + timersessies in de week (4 dec 2026: tijd-agenda en agenda samen).
  const [tijd, setTijd] = useState(null)
  // Prio's als kolom rechts naast de week (4 dec 2026), zoals de SOP bij de leads.
  const [prios, setPrios] = useState(() => { try { return localStorage.getItem('gino_week_prios') === '1' } catch { return false } })
  const wisselPrios = () => setPrios(v => { try { localStorage.setItem('gino_week_prios', v ? '0' : '1') } catch { /* privé-venster */ } return !v })
  const [concept, setConcept] = useState(() => (Array.isArray(verzoek?.concept) ? verzoek.concept : []))
  const [bezig, setBezig] = useState(null)
  // Week (agenda, standaard), content (contentkalender) of omzet.
  const [weergave, zetWeergave] = useState(beperkt ? 'content' : ['omzet', 'projecten', 'klanten', 'tijd', 'keten'].includes(verzoek?.weergave) ? verzoek.weergave : ['maand', 'content', 'autopilot'].includes(verzoek?.weergave) ? 'content' : 'week')
  const setWeergave = (w) => { if (!beperkt || BEPERKT_WEERGAVEN.includes(w)) zetWeergave(w) }
  // Weekweergave: dik wit, geen groen als accent (10 nov 2026). Groen alleen nog als Google-kleur.
  const A = weergave === 'week' ? '#fff' : G
  useTijdPlek(!beperkt && weergave === 'content' ? 'contentkalender' : null)
  const [projectId, setProjectId] = useState(verzoek?.project || null)
  // Telefoon + open project: balk over twee regels (terug, naam, kruisje / test, KPI, ring, dropdown).
  const projectBalkMobiel = isMobile && weergave === 'projecten' && !!projectId
  // Op smalle schermen zou de balk onder de zwevende knoppen schuiven: dan ruimte vrijhouden.
  const kopRef = useRef(null)
  const [kopRuimte, setKopRuimte] = useState({ links: 0, rechts: 0 })
  useEffect(() => {
    if (isMobile) return undefined
    const meet = () => {
      const paneel = kopRef.current?.parentElement?.getBoundingClientRect()
      if (!paneel) return
      const agenda = document.querySelector('[data-bos-agenda]')?.getBoundingClientRect()
      const terug = document.querySelector('button[title="Terug"]')?.getBoundingClientRect()
      const links = terug ? Math.max(0, Math.ceil(terug.right + 12 - paneel.left)) : 0
      const rechts = agenda ? Math.max(0, Math.ceil(paneel.right - agenda.left + 12)) : 0
      setKopRuimte(o => (o.links === links && o.rechts === rechts ? o : { links, rechts }))
    }
    meet()
    window.addEventListener('resize', meet)
    return () => window.removeEventListener('resize', meet)
  }, [isMobile, weergave])
  // Plek in de kopbalk waar het open project zijn terugknop, titel en voortgang zet.
  const [kopVak, setKopVak] = useState(null)
  const [omzet, setOmzet] = useState(null)
  const [omzetMaand, setOmzetMaand] = useState(null) // 'YYYY-MM'; null = deze maand
  // Wat Gino aanwijst + wat hij erbij zegt.
  const focusVan = (v) => {
    const f = [].concat(v?.focus || []).map(x => String(x).trim().toLowerCase()).filter(Boolean)
    if (v?.dag) f.push(v.dag)
    return f.length ? new Set(f) : null
  }
  const [focus, setFocus] = useState(() => focusVan(verzoek))
  const [notitie, setNotitie] = useState(() => (typeof verzoek?.notitie === 'string' ? verzoek.notitie.slice(0, 240) : ''))
  const [stand, setStand] = useState(null)
  const [autopilot, setAutopilot] = useState(verzoek?.weergave === 'autopilot')
  const [anker, setAnker] = useState(() => maandagVan(verzoek?.dag ? new Date(`${verzoek.dag}T12:00:00`) : new Date()))
  const weekDagen = useMemo(() => Array.from({ length: 7 }, (_, i) => plusDagen(anker, i)), [anker])
  const [weekH, setWeekH] = useState(380)
  const weekVak = useRef(null)
  useEffect(() => {
    const el = weekVak.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setWeekH(Math.round(e.contentRect.height)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [weergave])

  // Nieuw verzoek van Gino (zelfde component blijft staan): springen.
  useEffect(() => {
    if (!verzoek) return
    const m = maandVan(verzoek.maand) || maandVan(verzoek.dag)
    if (m) setMaand(m)
    if (verzoek.dag) setAnker(maandagVan(new Date(`${verzoek.dag}T12:00:00`)))
    if (['omzet', 'projecten', 'klanten', 'tijd', 'keten'].includes(verzoek.weergave)) setWeergave(verzoek.weergave)
    if (verzoek.weergave === 'projecten') setProjectId(verzoek.project || null)
    else if (['maand', 'content'].includes(verzoek.weergave)) setWeergave('content')
    else if (verzoek.weergave === 'week') setWeergave('week')
    setGekozen(null)
    setFocus(focusVan(verzoek))
    setNotitie(typeof verzoek.notitie === 'string' ? verzoek.notitie.slice(0, 240) : '')
    const maandFocus = [].concat(verzoek.focus || []).find(f => /^\d{4}-\d{2}$/.test(String(f)))
    if (maandFocus) setOmzetMaand(maandFocus)
    if (Array.isArray(verzoek.concept)) setConcept(verzoek.concept)
  }, [verzoek])

  const dagen = useMemo(() => {
    const n = new Date(maand.getFullYear(), maand.getMonth() + 1, 0).getDate()
    return Array.from({ length: n }, (_, i) => new Date(maand.getFullYear(), maand.getMonth(), i + 1))
  }, [maand])

  const laad = useCallback(async () => {
    if (weergave === 'projecten' || weergave === 'klanten' || weergave === 'tijd' || weergave === 'keten') { setItems([]); return }
    if (weergave === 'omzet') {
      // Zelfde service en vaste lasten als het omzetscherm in de leadbalk.
      const { data: { user } } = await supabase.auth.getUser()
      if (!user?.id) return
      const svc = new LeadManagementService()
      let vast = 250
      try { const v = Number(localStorage.getItem('lead_fixed_costs')); if (Number.isFinite(v) && v > 0) vast = v } catch { /* geen opslag */ }
      const [revenue, payouts, doel] = await Promise.all([
        svc.getRevenueProjection(user.id, 6, 12),
        svc.getPartnerPayouts(user.id, 12, 6, vast),
        svc.getMaandOmzetDoel(user.id),
      ])
      setOmzet({ revenue, payouts, doel: doel || 10000 })
      setItems([])
      return
    }
    if (weergave === 'week') {
      const keys = Array.from({ length: 7 }, (_, i) => iso(plusDagen(anker, i)))
      const [lijst, t] = await Promise.all([
        laadPeriode(anker, plusDagen(anker, 7), beperkt),
        beperkt ? null : laadTijdWeek(keys).then(r => r, () => null),
      ])
      setTijd(t)
      setItems(lijst)
    }
    else {
      const eind = new Date(maand.getFullYear(), maand.getMonth() + 1, 0)
      const [lijst, st, perStand] = await Promise.all([
        laadPeriode(maand, plusDagen(eind, 1), beperkt),
        laadContentStand(supabase, iso(maand), iso(eind)),
        laadStandPerDag(supabase, iso(maand), iso(eind)),
      ])
      setStand({ ...st, perStand })
      setItems(lijst)
    }
  }, [maand, anker, weergave])
  useEffect(() => { setItems(null); laad() }, [laad])
  // Goedgekeurd/aangepast/overgeslagen in het preview-venster: opnieuw laden.
  useEffect(() => {
    window.addEventListener(CONTENT_GEWIJZIGD, laad)
    return () => window.removeEventListener(CONTENT_GEWIJZIGD, laad)
  }, [laad])

  const perDag = useMemo(() => {
    const m = {}
    ;(items || []).forEach(it => { if (it.dag) (m[it.dag] ||= []).push(it) })
    concept.forEach((c, i) => {
      if (!c?.datum) return
      ;(m[c.datum] ||= []).push({ id: `x${i}`, soort: 'concept', type: c.type || 'reel', dag: c.datum, tijd: null, titel: c.titel || c.hook || 'Voorstel', sub: c.type || 'reel', concept: c })
    })
    Object.values(m).forEach(l => l.sort((x, y) => (VOLGORDE.indexOf(x.soort) - VOLGORDE.indexOf(y.soort)) || String(x.tijd || '').localeCompare(String(y.tijd || ''))))
    return m
  }, [items, concept])

  // Posts binnen 15 minuten van elkaar: { [dag]: { [item-id]: tijd van de andere post } } (contentBotsing.js).
  const botsing = useMemo(() => {
    const content = {}
    for (const [dag, lijst] of Object.entries(perDag)) content[dag] = lijst.filter(x => x.soort === 'content')
    return botsingenPerDag(content)
  }, [perDag])

  const vandaag = iso(new Date())

  const telling = useMemo(() => {
    const periode = weergave === 'week' ? weekDagen : dagen
    const sleutels = new Set(periode.map(iso))
    const inMaand = Object.entries(perDag).filter(([k]) => sleutels.has(k)).flatMap(([, l]) => l)
    const content = inMaand.filter(x => x.soort === 'content').length
    const calls = inMaand.filter(x => x.soort === 'call').length
    const leegContent = periode.filter(d => iso(d) >= vandaag && !(perDag[iso(d)] || []).some(x => x.soort === 'content' || x.soort === 'concept')).length
    return { content, calls, leegContent }
  }, [perDag, dagen, weekDagen, weergave, vandaag])

  const inplannen = async (lijst) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user?.id || !lijst.length) return
    setBezig('plannen')
    if (beperkt) {
      const { error } = await supabase.rpc('business_os_content_concept', { p_rijen: lijst.map(c => ({
        titel: String(c.titel || c.hook || 'Content'), hook: c.hook || null, type: c.type, datum: c.datum,
      })) }).then(r => r, e => ({ error: e }))
      setBezig(null)
      if (error) return
      setConcept(cs => cs.filter(c => !lijst.includes(c)))
      laad()
      return
    }
    const rijenIn = lijst.map(c => ({
      coach_id: user.id, title: String(c.titel || c.hook || 'Content').slice(0, 200), hook: c.hook || null,
      type: ['reel', 'story', 'post', 'carousel', 'video'].includes(c.type) ? c.type : 'reel',
      status: 'planned', planned_date: c.datum, notes: 'Gepland met Gino',
    }))
    const { error } = await supabase.from('content_items').insert(rijenIn).then(r => r, e => ({ error: e }))
    setBezig(null)
    if (error) return
    setConcept(cs => cs.filter(c => !lijst.includes(c)))
    laad()
  }

  // Esc = terug uit de dag.
  useEffect(() => {
    if (!gekozen) return
    const op = (e) => { if (e.key === 'Escape') setGekozen(null) }
    window.addEventListener('keydown', op)
    return () => window.removeEventListener('keydown', op)
  }, [gekozen])

  const omzetMaanden = omzet?.revenue?.months || []
  const omzetHuidig = omzetMaand || omzetMaanden.find(m => m.isCurrent)?.key
  const verzet = (n) => {
    setGekozen(null)
    setFocus(null)
    setNotitie('')
    if (weergave === 'omzet') {
      const i = omzetMaanden.findIndex(m => m.key === omzetHuidig)
      const nieuw = omzetMaanden[i + n]
      if (nieuw) setOmzetMaand(nieuw.key)
      return
    }
    if (weergave === 'week' || weergave === 'tijd') setAnker(a => plusDagen(a, 7 * n))
    else setMaand(m => new Date(m.getFullYear(), m.getMonth() + n, 1))
  }
  const kiesWeergave = (w) => {
    setGekozen(null)
    setFocus(null)
    setNotitie('')
    if (w === 'content') setMaand(new Date(anker.getFullYear(), plusDagen(anker, 3).getMonth(), 1))
    else setAnker(maandagVan(maand.getMonth() === new Date().getMonth() && maand.getFullYear() === new Date().getFullYear() ? new Date() : maand))
    setWeergave(w)
  }
  const weekTitel = (() => {
    const a = weekDagen[0], b = weekDagen[6]
    const m = (d) => MAANDEN[d.getMonth()].slice(0, 3)
    return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} ${m(b)}` : `${a.getDate()} ${m(a)} – ${b.getDate()} ${m(b)}`
  })()
  const maandNaam = MAANDEN[maand.getMonth()]
  const dagLijst = gekozen ? (perDag[gekozen] || []) : []
  const gekozenDatum = gekozen ? new Date(`${gekozen}T12:00:00`) : null

  // Een dag open: wat er staat, en samen plannen (week én maand).
  const dagBlad = gekozen && (

          <div style={{
            // Boven de vaste dagkoppen en urenliniaal van de week (die liggen op 5-6).
            position: 'absolute', inset: 0, zIndex: 30, background: 'rgba(0,0,0,0.96)', backdropFilter: 'blur(6px)',
            border: `1px solid ${A}33`, borderRadius: 16, boxShadow: `0 0 40px ${A}14`,
            display: 'flex', flexDirection: 'column', padding: isMobile ? 14 : 20, animation: 'gk-blad .25s ease-out both',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <button type="button" onClick={() => setGekozen(null)} aria-label="Terug" style={{
                display: 'inline-flex', alignItems: 'center', gap: 4, height: 32, padding: '0 12px 0 8px', borderRadius: 999,
                border: `1px solid ${A}66`, background: `${A}14`, color: '#fff', cursor: 'pointer', fontFamily: 'inherit',
                fontSize: 12.5, fontWeight: 800, flexShrink: 0,
              }}><ChevronLeft size={16} strokeWidth={2.6} /> Terug</button>
              <div>
                <div style={{ fontSize: 18, fontWeight: 900, color: '#fff', textTransform: 'capitalize' }}>
                  {gekozenDatum.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.5)', textTransform: 'none', marginLeft: 10 }}>
                    {dagLijst.length ? `${dagLijst.length} gepland` : 'nog leeg'}
                  </span>
                </div>
              </div>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
              {dagLijst.map((it, i) => {
                const Icoon = SOORT_ICOON[it.soort]
                const groen = it.soort === 'content' || it.soort === 'concept'
                const botstMet = botsing[gekozen]?.[it.id] || null
                return (
                  <div key={it.id} style={{
                    display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: '1px solid rgba(255,255,255,0.06)',
                    animation: `gk-blad .3s ease-out ${i * 40}ms both`,
                  }}>
                    <Icoon size={16} strokeWidth={2.4} style={{ color: groen ? A : 'rgba(255,255,255,0.7)', flexShrink: 0, filter: groen && A === G ? `drop-shadow(0 0 5px ${G})` : 'none' }} />
                    <div style={{ width: 44, flexShrink: 0, fontSize: 12, fontWeight: 800, color: botstMet ? BOTS_KLEUR : 'rgba(255,255,255,0.55)', fontVariantNumeric: 'tabular-nums' }}>{it.tijd || ''}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 800, color: '#fff', textDecoration: it.klaar ? 'line-through' : 'none', opacity: it.klaar ? 0.6 : 1 }}>{it.titel}</div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>
                        {[SOORT_LABEL[it.soort], it.sub, it.concept?.hook && `"${it.concept.hook}"`].filter(Boolean).join(' · ')}
                      </div>
                      {botstMet && (
                        <div style={{ fontSize: 11, fontWeight: 600, color: 'rgba(255,255,255,0.45)', marginTop: 2 }}>Binnen 15 min van {botstMet}</div>
                      )}
                    </div>
                    {it.soort === 'content' && it.stand && (it.stand === NIET_GEPOST
                      ? <NietGepostKnop it={it} />
                      : <StandChip stand={it.stand} views={it.views} />)}
                    {it.soort === 'content' && it.contentId && (
                      it.permalink
                        ? <a href={it.permalink} target="_blank" rel="noreferrer" title="Open op Instagram" style={{ ...bekijk, background: A, textDecoration: 'none' }}>Bekijk</a>
                        : <button type="button" onClick={() => openContent(it.contentId)} style={{ ...bekijk, background: A }}>Bekijk</button>
                    )}
                    {it.soort === 'concept' && (
                      <button type="button" className="gk-link" disabled={!!bezig} onClick={() => inplannen([it.concept])}
                        style={{ ...link, color: A, opacity: 1 }}>
                        <Plus size={13} strokeWidth={2.8} /> Inplannen
                      </button>
                    )}
                  </div>
                )
              })}
              {!dagLijst.length && (
                <div style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.5)', padding: '12px 0' }}>Niets gepland op deze dag.</div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 18, paddingTop: 12, flexWrap: 'wrap' }}>
              <button type="button" className="gk-link" style={{ ...link, color: A, opacity: 1 }}
                onClick={() => onVraag?.(`Laten we ${gekozenDatum.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })} (${gekozen}) plannen. Kijk wat er al staat en stel content voor als concept in de kalender.`)}>
                <Sparkles size={13} /> Plan deze dag met Gino
              </button>
            </div>
          </div>
  )

  return (
    <div style={{
      // De week even breed als Google Agenda; de andere weergaven zijn smal beter te lezen.
      position: 'relative', width: '100%', maxWidth: isMobile ? 1180 : weergave === 'week' ? 'min(1600px, calc(100vw - 48px))' : weergave === 'klanten' && klantenDeel === 'challenge' ? 'calc(100vw - 140px)' : 1180, height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column',
      transformOrigin: '50% 100%', animation: 'gk-op .55s cubic-bezier(.2,.8,.2,1) both',
    }}>
      <style>{`
        @keyframes gk-op { from { opacity: 0; transform: translateY(28px) scale(.94) } to { opacity: 1; transform: none } }
        @keyframes gk-cel { 0% { opacity: 0; transform: scale(.6) } 70% { transform: scale(1.06) } 100% { opacity: 1; transform: none } }
        @keyframes gk-rij { from { opacity: 0; transform: translateX(-10px) } to { opacity: 1; transform: none } }
        @keyframes gk-draai { to { transform: rotate(360deg) } }
        @keyframes gk-puls { 0%,100% { opacity: .55 } 50% { opacity: 1 } }
        @keyframes gk-ring { from { stroke-dashoffset: 60 } to { stroke-dashoffset: var(--gk-tot) } }
        @keyframes gk-scan { from { transform: translateX(-100%); opacity: 1 } 85% { opacity: 1 } to { transform: translateX(260%); opacity: 0 } }
        @keyframes gk-blad { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: none } }
        .gk-vak { transition: transform .15s, box-shadow .15s }
        .gk-vak:hover { transform: scale(1.12); box-shadow: 0 0 0 1px ${G}, 0 0 16px ${G}66; z-index: 2 }
        .gk-kol:hover .gk-dagnr { color: ${G} }
        .gk-link { opacity: .7; transition: opacity .15s, color .15s }
        .gk-link:hover { opacity: 1; color: ${A} !important }
        .gk-scroll { scrollbar-width: none } .gk-scroll::-webkit-scrollbar { display: none }
      `}</style>

      {/* Kop: ring met hoeveel dagen content hebben, maand en pijltjes */}
      {/* Desktop: vaste hoogte van 36, zodat hij op één lijn staat met de agendaknop rechtsboven. */}
      <div ref={kopRef} style={{ display: 'flex', alignItems: 'center', flexWrap: isMobile ? 'wrap' : 'nowrap', gap: isMobile ? 8 : 10, ...(projectBalkMobiel ? { rowGap: 4 } : null), paddingBottom: isMobile ? 8 : 0, flexShrink: 0, ...(isMobile ? null : { height: 36, marginBottom: 14, marginLeft: kopRuimte.links, marginRight: kopRuimte.rechts }) }}>
        {(weergave === 'week' || weergave === 'content') && (
          <div style={{ minWidth: 0, flexBasis: isMobile ? '100%' : 'auto', order: isMobile ? 9 : 0, fontSize: isMobile ? 12 : 13, fontWeight: 700, color: 'rgba(255,255,255,0.6)' }}>
            {weergave === 'week' ? `${telling.calls} calls · ` : ''}{telling.content} content gepland
            {telling.leegContent > 0 && <span style={{ color: '#fff' }}> · {telling.leegContent} dagen nog zonder content</span>}
          </div>
        )}
        {weergave === 'projecten'
          // display: contents: het projectdetail zet zijn knoppen als losse items in deze balk (zelfde regel als dropdown en kruisje).
          ? <div ref={setKopVak} style={{ display: 'contents' }} />
          : !isMobile && <div style={{ flex: 1 }} />}
        <div style={{
          position: 'relative', flexShrink: 0,
          ...(projectBalkMobiel ? { order: 8, marginLeft: 'auto' } : weergave === 'projecten' && !isMobile ? { marginLeft: 'auto' } : { marginRight: isMobile ? 'auto' : 0 }),
        }}>
          {weergave === 'week' && !beperkt && !isMobile && (
            <button type="button" onClick={wisselPrios} aria-pressed={prios} title={prios ? "Prio's inklappen" : "Prio's rechts openen"} style={{
              position: 'absolute', right: '100%', top: '50%', transform: 'translateY(-50%)', marginRight: 8, height: 30, padding: '0 12px',
              borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 900, whiteSpace: 'nowrap',
              display: 'inline-flex', alignItems: 'center', gap: 6,
              background: prios ? '#fff' : 'transparent', color: prios ? '#000' : '#fff', boxShadow: prios ? 'none' : 'inset 0 0 0 1px rgba(255,255,255,0.3)',
            }}><Zap size={13} strokeWidth={2.8} /> Prio's</button>
          )}
          <WeergaveKiezer
            waarde={weergave}
            opties={beperkt ? ['Content', 'Keten', 'Omzet', 'Klanten'] : ['Week', 'Content', 'Keten', 'Omzet', 'Tijd', 'Projecten', 'Klanten']}
            onKies={kiesWeergave}
            rechts={!isMobile}
          />
        </div>
        {weergave !== 'projecten' && weergave !== 'klanten' && weergave !== 'keten' && <>
        <button type="button" onClick={() => verzet(-1)} aria-label="Vorige" style={rond}><ChevronLeft size={16} strokeWidth={2.6} /></button>
        <div style={{ minWidth: isMobile ? 72 : 140, whiteSpace: 'nowrap', textAlign: 'center', fontSize: isMobile ? 13 : 17, fontWeight: 900, color: '#fff', textTransform: 'capitalize' }}>
          {weergave === 'week' || weergave === 'tijd' ? weekTitel
            : weergave === 'omzet' ? (omzetHuidig ? new Date(`${omzetHuidig}-15T12:00:00`).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' }) : '')
            : `${maandNaam} ${maand.getFullYear()}`}
        </div>
        <button type="button" onClick={() => verzet(1)} aria-label="Volgende" style={rond}><ChevronRight size={16} strokeWidth={2.6} /></button>
        </>}
        <button type="button" onClick={onSluit} aria-label="Planning sluiten" style={projectBalkMobiel ? { ...rond, order: 3 } : rond}><X size={16} strokeWidth={2.6} /></button>
      </div>

      {notitie && <GinoZegt accent={A} tekst={notitie} onWeg={() => { setNotitie(''); setFocus(null) }} />}

      {/* Week: de agenda als HUD */}
      {weergave === 'week' && (
        <div ref={weekVak} style={{ position: 'relative', flex: 1, minHeight: 0, padding: '14px 14px 10px', display: 'flex', gap: 12 }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 0, height: '100%' }}>
          <GinoWeek isMobile={isMobile} dagen={weekDagen} items={Object.values(perDag).flat()} tijd={tijd} onGewijzigd={laad} onKies={setGekozen} uitlicht={focus ? [...focus].find(f => /^\d{4}-\d{2}-\d{2}$/.test(f)) || null : null} hoogte={Math.max(220, weekH - 24)} />
          {items === null && (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
              <span style={{ width: 28, height: 28, borderRadius: '50%', border: `1.5px dashed ${A}`, animation: 'gk-draai 1.2s linear infinite' }} />
            </div>
          )}
          {dagBlad}
          </div>
          {prios && !beperkt && !isMobile && <PrioKolom onSluit={wisselPrios} />}
        </div>
      )}

      {/* Keten: van content tot geld, per week */}
      {weergave === 'keten' && (
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          <GinoKeten isMobile={isMobile} onVraag={onVraag} />
        </div>
      )}

      {/* Projecten: Gino's onderzoek en plannen */}
      {weergave === 'projecten' && (
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          <GinoProjecten projectId={projectId} onKies={setProjectId} onVraag={onVraag} isMobile={isMobile} kopVak={kopVak} />
        </div>
      )}

      {/* Klanten: de check-in ronde over de volle breedte; Gino-vragen lopen via het Klanten-tabje */}
      {weergave === 'klanten' && (
        <div className="gk-scroll" style={{ position: 'relative', flex: 1, minHeight: 0, overflowY: 'auto', padding: isMobile ? '0 2px' : '0 4px' }}>
          <KlantenKnoppen open={klantenDeel} onKies={kiesKlantenDeel} />
          {klantenDeel === 'klanten' && <CheckinRonde onVraagGino={(t) => onVraag?.(t, { tab: 'klanten' })} />}
          {klantenDeel === 'verlengen' && <GinoVerlengen isMobile={isMobile} />}
          {klantenDeel === 'challenge' && <GinoDoorstap isMobile={isMobile} />}
        </div>
      )}

      {/* Omzet: doelwijzer, bronnen, verdeling, maandgrafiek */}
      {weergave === 'omzet' && (
        <div ref={weekVak} style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          {omzet
            ? <GinoOmzet data={omzet} maandKey={omzetHuidig} onKiesMaand={(k) => { setOmzetMaand(k); setFocus(null) }} focus={focus} isMobile={isMobile} hoogte={weekH} />
            : <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ width: 28, height: 28, borderRadius: '50%', border: `1.5px dashed ${G}`, animation: 'gk-draai 1.2s linear infinite' }} />
              </div>}
        </div>
      )}

      {/* Tijd: waar zijn uren achter de Mac heen gingen (Gino's tijdmeter) */}
      {weergave === 'tijd' && (
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          <GinoTijd dagen={weekDagen} focus={focus} isMobile={isMobile} />
        </div>
      )}

      {/* Content: wat er gedaan is, gepland en voorgesteld, per soort per dag */}
      {weergave === 'content' && (
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          <GinoContent dagen={dagen} stand={stand} perDag={perDag} botsing={botsing} onKies={setGekozen} isMobile={isMobile} focus={focus} />
          {items === null && (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
              <span style={{ width: 28, height: 28, borderRadius: '50%', border: `1.5px dashed ${G}`, animation: 'gk-draai 1.2s linear infinite' }} />
            </div>
          )}
          {dagBlad}
          {autopilot && <GinoAutopilot onSluit={() => setAutopilot(false)} isMobile={isMobile} />}
        </div>
      )}

      {/* Onder het overzicht: Gino's voorstellen of samen plannen. Bol ernaast (inspring): zelfde linkerrand als het invoerveld en 6 px tot de statusregel. */}
      {/* De dunne groene lijn naar de bol is weg (6 nov): puur sier, hing los als de bol naast de balk staat. */}
      <div style={{ display: isMobile && weergave !== 'content' ? 'none' : 'flex', alignItems: 'center', gap: inspring ? 12 : 16, paddingTop: 10, paddingLeft: inspring, paddingBottom: inspring ? 6 : 18, flexShrink: 0, minHeight: 26, boxSizing: 'content-box',
        // Naast de bol: altijd één regel; past het niet, dan schuift hij zijwaarts.
        ...(inspring ? { flexWrap: 'nowrap', overflowX: 'auto', overflowY: 'hidden', scrollbarWidth: 'none' } : { flexWrap: 'wrap' }) }}>
        {weergave === 'week' && <TijdLegenda tijd={tijd} />}
        {weergave === 'tijd' ? (
          <button type="button" className="gk-link" style={{ ...link, color: A, opacity: 1 }}
            onClick={() => onVraag?.(`Kijk naar mijn tijd van de week van ${weekTitel}: waar valt winst te halen?`)}>
            <Sparkles size={13} /> Waar zit de winst?
          </button>
        ) : weergave === 'omzet' || weergave === 'projecten' || weergave === 'keten' ? null : concept.length > 0 ? (
          <>
            <span style={{ fontSize: 12, fontWeight: 800, color: A }}>{concept.length} voorstel{concept.length === 1 ? '' : 'len'} van Gino</span>
            <button type="button" className="gk-link" disabled={!!bezig} onClick={() => inplannen(concept)} style={{ ...link, color: A, opacity: 1 }}>
              <Check size={13} strokeWidth={2.8} /> {bezig ? 'Bezig…' : 'Alles inplannen'}
            </button>
            <button type="button" className="gk-link" onClick={() => setConcept([])} style={link}>Weg</button>
          </>
        ) : (
          <button type="button" className="gk-link" style={{ ...link, color: A, opacity: 1 }}
            onClick={() => onVraag?.(`Laten we samen de content voor ${weergave === 'week' ? `de week van ${weekTitel}` : `${maandNaam} ${maand.getFullYear()}`} plannen. Kijk wat er al gepland staat en wat er in mijn agenda staat, en zet per lege dag een voorstel als concept in de kalender.`)}>
            <Sparkles size={13} /> Content plannen met Gino
          </button>
        )}
        {weergave === 'content' && (
          <button type="button" className="gk-link" onClick={() => setAutopilot(a => !a)} style={{ ...link, color: autopilot ? A : '#fff' }}>
            <Zap size={13} /> Autopilot
          </button>
        )}
      </div>
    </div>
  )
}


const rond = {
  width: 32, height: 32, borderRadius: '50%', border: 'none', background: 'transparent', color: '#fff',
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0,
}
const bekijk = {
  flexShrink: 0, minHeight: 32, padding: '0 12px', borderRadius: 8, border: 'none', background: G, color: '#000',
  cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 900,
}
const link = {
  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 0', border: 'none', background: 'none',
  cursor: 'pointer', whiteSpace: 'nowrap', fontSize: 12, fontWeight: 800, letterSpacing: '.04em', fontFamily: 'inherit', color: '#fff',
}

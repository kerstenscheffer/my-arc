// src/modules/lead-management/components/kanban/KanbanCard.jsx
// VERSION 7.0 - CRM UPGRADE + STYLING GUIDE COMPLIANT
// PRESERVED: All v6.2 logic (real-time sync, immediate UI, DM modal, snooze, drag, reply counter)
// NEW: Info panel (struggle/goal/magnets/temp), conversation button, lead magnet tags, better styling
// STYLING: Flush rows, borderBottom dividers, no gradient backgrounds, compact data-driven

import { useState, useEffect, useRef } from 'react'
import { createPortal } from '../../../../client/paginaPortal'
import { useModalHost } from '../../../../coach/ModalHost'
import {
  MessageCircle, Plus, Minus,
  ArrowLeftCircle, Clock, CheckCircle, Circle, Flame,
  Info, FileText, Send, Gift, FolderInput, ChevronDown, Trash2, Target,
  Mars, Venus, VenusAndMars, AtSign, Instagram,
} from 'lucide-react'

// Insta-gebruikersnaam van een lead: het eigen veld, anders de naam (bij
// volgers is de naam de gebruikersnaam). Alleen als het een geldige naam is.
const instaHandle = (lead) => {
  const h = String(lead?.instagram_handle || lead?.first_name || '').trim().replace(/^@/, '').toLowerCase()
  return /^[a-z0-9._]{1,30}$/.test(h) ? h : ''
}

// Groet die bij de Insta-knop op het klembord komt. De naam is het eerste
// woord, en bij een gebruikersnaam alleen de letters vooraan
// ("viktor10283" → "Viktor", "kriss.mohabir" → "Kriss").
const instaGroet = (lead) => {
  const eerste = String(lead?.first_name || '').trim().split(/\s+/)[0] || ''
  const letters = (eerste.match(/^\p{L}+/u) || [''])[0]
  const naam = letters ? letters.charAt(0).toUpperCase() + letters.slice(1).toLowerCase() : ''
  const uur = new Date().getHours()
  const dagdeel = uur < 12 ? 'morgen' : uur < 18 ? 'middag' : 'avond'
  return `Een hele goede ${dagdeel}${naam ? ` ${naam}` : ''}, alles goed?`
}

// Opent het profiel: eerst de app, lukt dat niet binnen 800ms dan de website.
const openInstaProfiel = (handle) => {
  const web = `https://www.instagram.com/${handle}`
  const timer = setTimeout(() => { window.open(web, '_blank') }, 800)
  const cancel = () => { clearTimeout(timer); document.removeEventListener('visibilitychange', cancel) }
  document.addEventListener('visibilitychange', cancel)
  window.location.href = `instagram://user?username=${handle}`
}

// De drie standen van de geslacht-knop, in de volgorde waarin je er met
// klikken doorheen loopt. Leeg = nog niet bekend, en dat is de beginstand.
const GESLACHTEN = [
  { id: '',       label: 'Onbekend', Icon: VenusAndMars },
  { id: 'male',   label: 'Man',      Icon: Mars },
  { id: 'female', label: 'Vrouw',    Icon: Venus },
]

// Doel van een lead. Slaat op in call_leads.lead_goal; de lege waarde wist het.
const DOELEN = [
  { id: 'vetverlies', label: 'Vet verliezen' },
  { id: 'spieropbouw', label: 'Spier opbouwen' },
  { id: 'in_shape', label: 'In shape komen' },
  { id: '', label: 'Geen doel' },
]
const DOEL_LABEL = Object.fromEntries(DOELEN.filter(d => d.id).map(d => [d.id, d.label]))
import DMConversationModal from "../../../dm-conversation/components/DMConversationModal"
import LeadDetailModalV2 from "./LeadDetailModalV2"
import { opvolgStatus } from "./opvolgen"

// ============================================
// DM-RUN (Nieuwe volgers kolom)
// ============================================
// Alleen in deze kolom krijgt elke card een DM-Run knop: 1 tik → bericht op
// klembord + Instagram-profiel open + lead als 'contacted' gemarkeerd.
const NIEUWE_VOLGERS_SECTION_ID = '68c7837a-a779-49df-9c66-cce76fb39e39'
// Outreach-campagne waaraan we een nieuwe volger koppelen zodra je 'm DM't,
// zodat z'n reactie-% zichtbaar wordt in de bron-breakdown van de stats-modal.
const NIEUWE_VOLGERS_CAMPAIGN_ID = 'f0cda767-9a17-4925-8cae-7e68d75d57a5'
// Standaard-DM voor de DM-Run knop. De voornaam van de lead komt op de plek
// van "x"; zonder voornaam valt 'ie terug op een neutrale begroeting.
function buildDMRunMessage(lead) {
  // Alleen de voornaam: pak het eerste woord uit de naam (first_name kan de
  // volledige Insta-naam bevatten, bv. "Sanne de Vries" → "Sanne").
  const first = (lead?.first_name || '').trim().split(/\s+/)[0] || ''
  const name = first ? first.charAt(0).toUpperCase() + first.slice(1) : ''
  const greeting = name ? `Heyy ${name},` : 'Heyy,'
  return `${greeting} bedankt voor het volgen! Ben je zelf ook bezig met een fitness journey of vind je de content gewoon interessant?`
}

// Synchroon kopiëren via execCommand — betrouwbaar binnen dezelfde tik, óók
// vlak voordat we naar de Instagram-app/-tab springen (moderne clipboard-API
// kan falen zodra de pagina focus verliest). Best-effort, geeft succes terug.
function copyToClipboardSync(text) {
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.readOnly = false
    ta.contentEditable = 'true'
    ta.style.position = 'fixed'
    ta.style.top = '0'; ta.style.left = '0'; ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.focus()
    ta.select()
    try { ta.setSelectionRange(0, text.length) } catch {}
    let ok = false
    try { ok = document.execCommand('copy') } catch {}
    document.body.removeChild(ta)
    return ok
  } catch { return false }
}

// ============================================
// CRM CONFIG
// ============================================
const LEAD_MAGNET_OPTIONS = [
  'Gratis E-book',
  'Eiwitten PDF',
  'Calorie Calculator',
  'Workout Plan',
  'Meal Prep Guide',
  'Macro Cheatsheet',
  'Supplement Guide',
  'Grocery List'
]

// Eén klik = één stap warmer; na hot begint het weer bij koud.
const VOLGENDE_TEMP = { cold: 'warm', warm: 'hot', hot: 'cold' }

const TEMP_CONFIG = {
  cold: { label: 'KOUD', color: '#3b82f6', bg: 'rgba(59,130,246,0.12)', border: 'rgba(59,130,246,0.25)' },
  warm: { label: 'WARM', color: '#f59e0b', bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.25)' },
  hot:  { label: 'HOT',  color: '#ef4444', bg: 'rgba(239,68,68,0.12)',  border: 'rgba(239,68,68,0.25)' }
}

// De secties waar een lead het vaakst heen gaat staan bovenaan in de Move-lijst
// (19 nov 2026, Kersten): call voorgesteld, sales call, sale. De rest volgt in
// de volgorde van het bord.
const MOVE_EERST = [/call\s*voorgesteld/i, /sales\s*call/i, /^sale(?!\s*verloren)/i, /gesprek/i, /call\s*afgewezen/i, /no\s*show/i, /sale\s*verloren/i]
function moveVolgorde(lijst) {
  const rang = (s) => { const i = MOVE_EERST.findIndex(re => re.test(String(s.title || '').trim())); return i === -1 ? MOVE_EERST.length : i }
  return lijst.map((s, i) => ({ s, i, r: rang(s) })).sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.s)
}

// Naam onleesbaar voor een screenshot: eerste letter en bolletjes.
function maskeerNaam(deel) {
  if (!deel) return ''
  const rest = Math.min(Math.max(deel.length - 1, 2), 8)
  return deel.charAt(0).toUpperCase() + '•'.repeat(rest)
}

// Dag waarop de lead de weekmenu- of split-tool invulde, bv. "wo 3 dec".
function toolDagTekst(iso) {
  const d = iso ? new Date(iso) : null
  if (!d || Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '')
}

export default function KanbanCard({
  lead,
  sectionColor,
  isMobile,
  // Naam onleesbaar maken voor een deelbare screenshot van het bord.
  verbergNaam = false,
  onDragStart,
  onEdit,
  onDelete,
  onClick,
  sections = [],
  currentSectionId,
  onMoveToSection,
  coachId,
  db,
  onRefresh,
  sectionTitle = '',
  onSalesCallClick,
  onMagnetAttached,
  activeCampaign = null,
  uitgesteld = false,
}) {
  const modalHost = useModalHost()
  const [showMoveDropdown, setShowMoveDropdown] = useState(false)
  const [movePos, setMovePos] = useState({ top: 0, left: 0 })
  const moveBtnRef = useRef(null)
  const moveMenuRef = useRef(null)
  // Doel van de lead (vetverlies / spieropbouw / in shape). Staat in
  // call_leads.lead_goal en is los van de kwalificatie-velden.
  const [showGoalDropdown, setShowGoalDropdown] = useState(false)
  const [goalPos, setGoalPos] = useState({ top: 0, left: 0 })
  const [leadGoal, setLeadGoal] = useState(lead.lead_goal || '')
  // Man of vrouw. Staat in call_leads.gender ('male' | 'female' | leeg) en
  // stuurt onder andere de vrouw-filter op het bord en de man/vrouw-telling
  // in de stats. Bij het merendeel van de leads is het leeg, vandaar dat je
  // het hier in één tik kunt zetten.
  const [geslacht, setGeslacht] = useState(lead.gender || '')
  const goalBtnRef = useRef(null)
  const goalMenuRef = useRef(null)
  const tempBtnRef = useRef(null)
  // Lokale temperatuur zodat een keuze meteen zichtbaar is (optimistisch),
  // ook al werkt de parent de lead-prop pas later bij.
  const [localTemp, setLocalTemp] = useState(lead.lead_temperature || 'cold')
  const [showDMModal, setShowDMModal] = useState(false)
  // Central tabbed lead-detail modal — primary path for "open this lead and
  // see/edit everything". Triggered by card click + by the explicit button.
  const [showDetail, setShowDetail] = useState(false)

  const [replyCount, setReplyCount] = useState(lead.reply_count || 0)
  const [updatingReply, setUpdatingReply] = useState(false)
  const [followupCount, setFollowupCount] = useState(lead.followup_count || 0)
  const [updatingFollowup, setUpdatingFollowup] = useState(false)
  // Brief "Gekopieerd!" feedback after click-to-copy on the name.
  const [nameCopied, setNameCopied] = useState(false)

  // Wat er op de kaart staat. Verborgen: de eerste letter en bolletjes, met
  // ongeveer de lengte van de echte naam — dan blijft het bord er normaal
  // uitzien op een screenshot in plaats van dat de kolommen versmallen.
  // Bolletjes en geen blur: een blur is op een screenshot soms nog te lezen,
  // en tekst die weg is, is weg.
  const toonNaam = (() => {
    const voor = (lead.first_name || '').trim()
    // Instagram-leads hebben dezelfde gebruikersnaam in voor- én achternaam.
    // Dan één keer tonen in plaats van "dylan dylan".
    const achterRaw = (lead.last_name || '').trim()
    const achter = achterRaw.toLowerCase() === voor.toLowerCase() ? '' : achterRaw
    if (!verbergNaam) return `${voor} ${achter}`.trim()
    return `${maskeerNaam(voor)} ${maskeerNaam(achter)}`.trim() || '•••••'
  })()
  // Koppeling tool ↔ Instagram (tool-koppeling.sql). Op de Instagram-kaart:
  // de dag waarop hij de tool invulde. Op de tool-kaart: zijn Instagram-naam.
  // Die naam komt mee uit het bord; na een live-update of een zoektreffer
  // ontbreekt hij en zoeken we hem op in de geladen kaarten.
  const toolDag = toolDagTekst(lead.tool_ingevuld_at)
  const gekoppeldeNaam = (() => {
    if (!lead.gekoppelde_lead_id) return ''
    let naam = lead.gekoppelde_lead_naam || ''
    if (!naam) {
      for (const s of sections) {
        const gevonden = (s.leads || []).find(l => l.id === lead.gekoppelde_lead_id)
        if (gevonden) { naam = gevonden.first_name || ''; break }
      }
    }
    naam = String(naam).trim()
    return verbergNaam ? maskeerNaam(naam) : naam
  })()
  const [contactedToday, setContactedToday] = useState(false)
  // Vandaag opgevolgd? Dan wordt de kaart donkerder, net als op Command
  // (4 dec 2026): zo zie je in één oogopslag wie je vandaag al gehad hebt.
  const [opgevolgdOp, setOpgevolgdOp] = useState(lead.last_followup_sent_at || null)
  useEffect(() => { setOpgevolgdOp(lead.last_followup_sent_at || null) }, [lead.last_followup_sent_at])
  const vandaagOpgevolgd = !!opgevolgdOp && new Date(opgevolgdOp).toDateString() === new Date().toDateString()
  // Gouden bolletje: deze lead moet vandaag opgevolgd worden (opvolgen.js).
  const opvolg = vandaagOpgevolgd ? null : opvolgStatus(lead, sectionTitle)
  const [updatingContacted, setUpdatingContacted] = useState(false)
  // DM-Run status (alleen relevant in de "Nieuwe volgers"-kolom). Bron van
  // waarheid = lead.last_contacted_at; lokaal voor optimistische feedback.
  const [dmDone, setDmDone] = useState(!!lead.last_contacted_at)
  const [dmBusy, setDmBusy] = useState(false)
  // Campagne-DM status (per card, per actieve campagne). Lokaal — reset zodra
  // een andere campagne wordt gestart.
  const [campaignDmDone, setCampaignDmDone] = useState(false)
  useEffect(() => { setCampaignDmDone(false) }, [activeCampaign?.id])

  useEffect(() => {
    setReplyCount(lead.reply_count || 0)
  }, [lead.reply_count])
  useEffect(() => {
    setFollowupCount(lead.followup_count || 0)
  }, [lead.followup_count])
  useEffect(() => {
    setLocalTemp(lead.lead_temperature || 'cold')
  }, [lead.lead_temperature])
  useEffect(() => {
    setGeslacht(lead.gender || '')
  }, [lead.gender])
  useEffect(() => {
    setDmDone(!!lead.last_contacted_at)
  }, [lead.last_contacted_at])

  // Close dropdowns on outside click
  // NOTE: magnet picker uses createPortal with its own backdrop, so NOT handled here
  // De return-dropdown is óók fixed-geportald (zoals de move-dropdown) zodat 'ie
  // niet onder de card valt — daarom checken we hier zowel de knop als het menu.

  useEffect(() => {
    if (!showMoveDropdown) return
    const handleClickOutside = (event) => {
      const inBtn = moveBtnRef.current && moveBtnRef.current.contains(event.target)
      const inMenu = moveMenuRef.current && moveMenuRef.current.contains(event.target)
      if (!inBtn && !inMenu) setShowMoveDropdown(false)
    }
    // Menu is fixed-positioned (portal). Sluit als de PAGINA/het bord eronder
    // scrollt (anders blijft 'ie los van de knop hangen), maar NIET als je in
    // het menu zelf scrollt — dat is de lange sectie-lijst.
    const closeOnScroll = (ev) => {
      if (moveMenuRef.current && moveMenuRef.current.contains(ev.target)) return
      setShowMoveDropdown(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('touchstart', handleClickOutside)
    window.addEventListener('scroll', closeOnScroll, true)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('touchstart', handleClickOutside)
      window.removeEventListener('scroll', closeOnScroll, true)
    }
  }, [showMoveDropdown])

  useEffect(() => {
    if (!showGoalDropdown) return
    const buitenKlik = (event) => {
      const inBtn = goalBtnRef.current && goalBtnRef.current.contains(event.target)
      const inMenu = goalMenuRef.current && goalMenuRef.current.contains(event.target)
      if (!inBtn && !inMenu) setShowGoalDropdown(false)
    }
    const sluitBijScroll = (ev) => {
      if (goalMenuRef.current && goalMenuRef.current.contains(ev.target)) return
      setShowGoalDropdown(false)
    }
    document.addEventListener('mousedown', buitenKlik)
    document.addEventListener('touchstart', buitenKlik)
    window.addEventListener('scroll', sluitBijScroll, true)
    return () => {
      document.removeEventListener('mousedown', buitenKlik)
      document.removeEventListener('touchstart', buitenKlik)
      window.removeEventListener('scroll', sluitBijScroll, true)
    }
  }, [showGoalDropdown])

  useEffect(() => { setLeadGoal(lead.lead_goal || '') }, [lead.lead_goal])

  const openMoveDropdown = (e) => {
    e.stopPropagation()
    if (showMoveDropdown) { setShowMoveDropdown(false); return }
    const r = moveBtnRef.current?.getBoundingClientRect()
    if (r) setMovePos({ top: r.bottom + 4, left: r.left })
    setShowMoveDropdown(true)
  }

  const openGoalDropdown = (e) => {
    e.stopPropagation()
    if (showGoalDropdown) { setShowGoalDropdown(false); return }
    const r = goalBtnRef.current?.getBoundingClientRect()
    if (r) setGoalPos({ top: r.bottom + 4, left: r.left })
    setShowGoalDropdown(true)
  }

  // Eén knop die doorschakelt: onbekend, man, vrouw en weer terug. Een menu
  // voor drie standen is meer geklik dan de keuze waard is, en zo kun je een
  // verkeerde tik gewoon doorklikken tot je weer bij de goede staat.
  const volgendGeslacht = async (e) => {
    e?.stopPropagation()
    const vorig = geslacht
    const nu = GESLACHTEN.findIndex(g => g.id === (geslacht || ''))
    const nieuw = GESLACHTEN[(nu + 1) % GESLACHTEN.length].id
    setGeslacht(nieuw)
    try { await onEdit({ gender: nieuw || null }) }
    catch (err) { console.error('Geslacht opslaan mislukt:', err); setGeslacht(vorig) }
  }

  const kiesDoel = async (waarde) => {
    setShowGoalDropdown(false)
    const vorig = leadGoal
    setLeadGoal(waarde)
    try { await onEdit({ lead_goal: waarde || null }) }
    catch (e) { console.error('Doel opslaan mislukt:', e); setLeadGoal(vorig) }
  }


  useEffect(() => {
    if (lead.contacted_today_date) {
      const today = new Date().toISOString().split('T')[0]
      const contactedDate = lead.contacted_today_date.split('T')[0]
      setContactedToday(contactedDate === today)
    } else {
      setContactedToday(false)
    }
  }, [lead.contacted_today_date])

  // ============================================
  // COMPUTED VALUES
  // ============================================
  const previousSectionTitle = lead.previous_section_title || ''
  // Elke lead toont standaard "cold" als er nog geen temperatuur gezet is —
  // zo is het één klik om iemand op warm/hot te zetten. We tonen de lokale
  // (optimistische) waarde zodat een keuze meteen zichtbaar is.
  const temp = localTemp
  const tempConfig = TEMP_CONFIG[temp] || TEMP_CONFIG.cold
  const geslachtInfo = GESLACHTEN.find(g => g.id === (geslacht || '')) || GESLACHTEN[0]

  const qualScore = [
    lead.qual_goal_checked,
    lead.qual_pain_checked,
    lead.qual_urgency_checked,
    lead.qual_open_checked
  ].filter(Boolean).length
  const isCallReady = qualScore >= 3
  const isNieuweVolgers = currentSectionId === NIEUWE_VOLGERS_SECTION_ID

  const getDaysSinceStale = () => {
    if (!lead.moved_to_stale_at) return null
    const movedDate = new Date(lead.moved_to_stale_at)
    const now = new Date()
    return Math.floor(Math.abs(now - movedDate) / (1000 * 60 * 60 * 24))
  }
  const daysSinceStale = getDaysSinceStale()

  // De dagen-sinds-actie-teller is met de badge meeverdwenen; stond hier
  // alleen nog voor de kleur van die badge.

  // ============================================
  // ✅ HANDLERS — ALL PRESERVED FROM v6.2
  // ============================================
  const handleContactedTodayToggle = async (e) => {
    e.stopPropagation()
    if (updatingContacted) return
    setUpdatingContacted(true)
    const newValue = !contactedToday
    const today = new Date().toISOString()
    setContactedToday(newValue)
    try {
      await onEdit({ contacted_today_date: newValue ? today : null })
    } catch (error) {
      setContactedToday(!newValue)
      console.error('Update contacted today failed:', error)
    } finally {
      setUpdatingContacted(false)
    }
  }

  // DM-Run: één tik doet 3 dingen — bericht kopiëren, Instagram openen en de
  // lead als 'contacted' markeren. Optimistisch: card gaat direct op "Gedaan",
  // rollback bij een opslag-fout.
  const handleDMRun = async (e) => {
    e.stopPropagation()
    if (dmDone || dmBusy) return
    setDmBusy(true)

    // 1) Bericht naar het klembord — synchroon (execCommand) zodat het staat
    // vóór we naar Instagram springen; daarnaast nog een best-effort moderne
    // clipboard-call (niet ge-await, zodat de tik-context voor stap 2 intact blijft).
    const dmMessage = buildDMRunMessage(lead)
    copyToClipboardSync(dmMessage)
    try { navigator.clipboard?.writeText(dmMessage)?.catch(() => {}) } catch {}

    // 2) Profiel openen — betrouwbaar (Instagram laat direct-in-nieuwe-chat via
    // username niet toe). App-deeplink eerst; opent de app niet binnen 800ms
    // (niet geïnstalleerd), dan fallback naar web. Als de app wél opent (pagina
    // wordt verborgen) annuleren we de web-fallback. Vanaf het profiel is het
    // één tik op "Bericht" → plakken (staat al op klembord) → sturen.
    const handle = (lead.first_name || '').trim().toLowerCase()
    if (handle) {
      const web = `https://www.instagram.com/${handle}`
      const timer = setTimeout(() => { window.open(web, '_blank') }, 800)
      const cancel = () => { clearTimeout(timer); document.removeEventListener('visibilitychange', cancel) }
      document.addEventListener('visibilitychange', cancel)
      window.location.href = `instagram://user?username=${handle}`
    }

    // 3) Optimistisch markeren + persisteren via het bestaande onEdit-pad
    // (updateLead stempelt last_contacted_at bij status 'contacted'). De DM
    // telt óók als opvolging: followup_count +1 (+ timestamp), zodat de card
    // zakt bij sorteren op 'weinig opvolgingen ↑'.
    setDmDone(true)
    const prevFollowup = followupCount
    const newFollowup = followupCount + 1
    setFollowupCount(newFollowup)
    const nowISO = new Date().toISOString()
    setOpgevolgdOp(nowISO)
    try {
      await onEdit({
        status: 'contacted',
        last_contacted_at: nowISO,
        followup_count: newFollowup,
        last_followup_sent_at: nowISO,
        // Nieuwe volger die je nu ge-DM't hebt → koppel aan de "Nieuwe volgers"-
        // campagne, MAAR alleen als de lead nog geen bron heeft (magnet/campagne
        // niet overschrijven). Zo verschijnt-ie met reactie-% in de bron-breakdown.
        ...(!lead.outreach_campaign_id && !lead.source_lead_magnet_id
          ? { outreach_campaign_id: NIEUWE_VOLGERS_CAMPAIGN_ID, campaign_message_sent_at: nowISO }
          : {}),
      })
    } catch (error) {
      console.error('DM-Run markeren mislukt:', error)
      setDmDone(false)
      setFollowupCount(prevFollowup)
    } finally {
      setDmBusy(false)
    }
  }

  // Campagne-DM: zelfde mechaniek als de Nieuwe volgers-knop, maar met het
  // bericht + de attributie van de ACTIEVE campagne. Kopieert het campagne-
  // bericht (met voornaam ingevuld), opent het IG-profiel, +1 follow-up, en
  // koppelt de lead aan de campagne zodat de reacties in de bron-breakdown komen.
  const handleCampaignDM = async (e) => {
    e.stopPropagation()
    if (!activeCampaign || campaignDmDone || dmBusy) return
    setDmBusy(true)

    const first = (lead?.first_name || '').trim().split(/\s+/)[0] || ''
    const name = first ? first.charAt(0).toUpperCase() + first.slice(1) : 'maat'
    // Placeholders → voornaam/handle van de lead. Ondersteunt [naam], {naam},
    // {first_name} én de {{ name }}-stijl (met/zonder spaties).
    const msg = (activeCampaign.message_text || '')
      .replace(/\{\{\s*(name|naam|first_name)\s*\}\}|\[naam\]|\[first_name\]|\{first_name\}|\{naam\}/gi, name)
    copyToClipboardSync(msg)
    try { navigator.clipboard?.writeText(msg)?.catch(() => {}) } catch {}

    const handle = (lead.first_name || '').trim().toLowerCase()
    if (handle) {
      const web = `https://www.instagram.com/${handle}`
      const timer = setTimeout(() => { window.open(web, '_blank') }, 800)
      const cancel = () => { clearTimeout(timer); document.removeEventListener('visibilitychange', cancel) }
      document.addEventListener('visibilitychange', cancel)
      window.location.href = `instagram://user?username=${handle}`
    }

    setCampaignDmDone(true)
    const prevFollowup = followupCount
    const newFollowup = followupCount + 1
    setFollowupCount(newFollowup)
    const nowISO = new Date().toISOString()
    setOpgevolgdOp(nowISO)
    try {
      await onEdit({
        status: 'contacted',
        last_contacted_at: nowISO,
        followup_count: newFollowup,
        last_followup_sent_at: nowISO,
        outreach_campaign_id: activeCampaign.id,
        // Stabiel anker voor "reacties ná dit campagne-bericht" (reset niet bij reactie).
        campaign_message_sent_at: nowISO,
      })
    } catch (error) {
      console.error('Campagne-DM markeren mislukt:', error)
      setCampaignDmDone(false)
      setFollowupCount(prevFollowup)
    } finally {
      setDmBusy(false)
    }
  }

  const handleReplyChange = async (delta, e) => {
    e.stopPropagation()
    if (updatingReply) return
    if (delta < 0 && replyCount <= 0) return
    setUpdatingReply(true)
    const newCount = Math.max(0, replyCount + delta)
    setReplyCount(newCount)
    // Nieuwe regel: een reactie (+1) reset de opvolg-teller meteen naar 0.
    const prevFollowup = followupCount
    if (delta > 0) setFollowupCount(0)
    try {
      await onEdit({ reply_count: newCount })
    } catch (error) {
      setReplyCount(replyCount)
      if (delta > 0) setFollowupCount(prevFollowup)
      console.error('Update reply count failed:', error)
    } finally {
      setUpdatingReply(false)
    }
  }

  // Follow-up counter — same pattern as replies, but also stamps
  // last_followup_sent_at so the daily stats card can count "today" using
  // the stored timestamp instead of a separate events table.
  const handleFollowupChange = async (delta, e) => {
    e.stopPropagation()
    if (updatingFollowup) return
    if (delta < 0 && followupCount <= 0) return
    setUpdatingFollowup(true)
    const newCount = Math.max(0, followupCount + delta)
    setFollowupCount(newCount)
    try {
      const patch = { followup_count: newCount }
      const vorigeStempel = opgevolgdOp
      if (delta > 0) { patch.last_followup_sent_at = new Date().toISOString(); patch.last_touched = patch.last_followup_sent_at; setOpgevolgdOp(patch.last_followup_sent_at) }
      try { await onEdit(patch) } catch (err) { setOpgevolgdOp(vorigeStempel); throw err }
    } catch (error) {
      setFollowupCount(followupCount)
      console.error('Update followup count failed:', error)
    } finally {
      setUpdatingFollowup(false)
    }
  }

  const handleCardClick = (e) => {
    if (e.target.closest('button')) return
    if (e.target.closest('input')) return
    if (e.target.closest('textarea')) return
    if (e.target.closest('[data-no-click]')) return

    // Ook in de sales-kolom opent de kaart het infovenster (Kersten, 12 okt
    // 2026). Het sales-call-scherm zit achter het SALES-label.

    // Default: open the tabbed detail modal — replaces the old inline
    // info-toggle. onClick prop still fired so external listeners survive.
    setShowDetail(true)
    if (onClick) onClick(lead)
  }

  const handleDMModalClose = () => setShowDMModal(false)

  const handleLeadUpdate = async () => {
    setShowDMModal(false)
    if (onRefresh) await onRefresh()
  }

  // Lead magnet toggle handler removed — magnets are now managed inside
  // LeadDetailModalV2 (Magnets tab).

  // ============================================
  // NEW: Quick temperature toggle
  // ============================================
  const handleTempSelect = async (value, e) => {
    e.stopPropagation()
    if (value === localTemp) return
    const prev = localTemp
    setLocalTemp(value)  // direct zichtbaar
    try {
      await onEdit({ lead_temperature: value })
    } catch (error) {
      console.error('Update temp failed:', error)
      setLocalTemp(prev)  // terugdraaien als opslaan mislukt
    }
  }

  // Inline edit-mode + showInfo panel removed — all editing now flows
  // through LeadDetailModalV2 (opened by the "Open"-button or card click).

  // ============================================
  // MAIN CARD RENDER
  // ============================================
  return (
    <>
      <div
        // Op mobiel géén HTML5-drag: dat onderschept op iOS de touch op kleine
        // knoppen (zoals +1 reactie), waardoor die niet reageren. Slepen werkt
        // op touch toch niet — daar verplaats je via de "Verplaats"-dropdown.
        draggable={!isMobile}
        onDragStart={onDragStart}
        onClick={handleCardClick}
        style={{
          // Solide kaart (niet doorzichtig) in de app-stijl.
          background: '#141414',
          border: '1px solid rgba(255,255,255,0.08)',
          // Gekleurd accent links = de sectie (goud als de lead call-ready is).
          borderLeft: `3px solid ${isCallReady ? '#D4AF37' : sectionColor}`,
          borderRadius: 14,
          overflow: 'hidden',
          opacity: vandaagOpgevolgd ? 0.4 : contactedToday ? 0.6 : (isNieuweVolgers && dmDone ? 0.5 : 1),
          cursor: 'pointer',
          transition: 'all 0.2s ease',
          transform: 'translateZ(0)'
        }}
      >
        {/* ═══ ROW 1: CHECKBOX + NAME + TEMP + ACTIONS ═══ */}
        <div style={{ 
          display: 'flex', 
          alignItems: 'center', 
          gap: '0.375rem',
          // Vaste hoogte: elke kaart even hoog, wat er ook in de regel staat.
          height: isMobile ? 38 : 34, boxSizing: 'border-box',
          padding: isMobile ? '0 0.625rem' : '0 0.75rem',
          borderBottom: '1px solid rgba(255,255,255,0.06)'
        }}>
          {/* Contacted-today checkbox verwijderd — functie wordt niet meer
              gebruikt (op verzoek). */}

          {/* Gouden bolletje = vandaag opvolgen. */}
          {opvolg && (
            <span
              title={`Opvolgen: ${opvolg.dagenStil} dagen stil`}
              style={{ width: 9, height: 9, borderRadius: '50%', background: '#FFD700', boxShadow: '0 0 6px rgba(255,215,0,0.6)', flexShrink: 0 }}
            />
          )}

          {/* Name — click to copy to clipboard. Stops propagation so the
              card-click (open detail modal) doesn't fire. */}
          <span
            onClick={async (e) => {
              e.stopPropagation()
              // Niet kopiëren zolang de naam verborgen is: je zet 'm uit om
              // hem niet te delen, en dan wil je 'm ook niet per ongeluk in je
              // klembord hebben staan.
              if (verbergNaam) return
              const fullName = `${lead.first_name || ''} ${lead.last_name || ''}`.trim()
              if (!fullName) return
              try {
                await navigator.clipboard.writeText(fullName)
              } catch {
                // Older Safari / insecure context fallback
                const ta = document.createElement('textarea')
                ta.value = fullName
                ta.style.position = 'fixed'; ta.style.opacity = '0'
                document.body.appendChild(ta)
                ta.select()
                try { document.execCommand('copy') } catch {}
                document.body.removeChild(ta)
              }
              setNameCopied(true)
              setTimeout(() => setNameCopied(false), 1100)
            }}
            title={verbergNaam ? 'Naam verborgen voor een screenshot' : 'Klik om naam te kopiëren'}
            style={{
              flex: '0 1 auto', minWidth: 0, position: 'relative',
              fontSize: isMobile ? '0.8rem' : '0.85rem',
              fontWeight: '700',
              color: nameCopied
                ? '#10b981'
                : (contactedToday ? '#9ca3af' : (isCallReady ? '#FFD700' : '#fff')),
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              lineHeight: 1,
              cursor: verbergNaam ? 'default' : 'pointer',
              borderBottom: verbergNaam ? 'none' : '1px dotted rgba(255,255,255,0.18)',
              transition: 'color 0.15s ease',
              touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            }}
          >
            {toonNaam}
            {nameCopied && (
              <span style={{
                position: 'absolute',
                left: '50%', top: '100%', transform: 'translate(-50%, 4px)',
                background: '#10b981', color: '#fff',
                fontSize: '0.6rem', fontWeight: 800,
                padding: '2px 6px', borderRadius: 3,
                letterSpacing: '0.04em', textTransform: 'uppercase',
                whiteSpace: 'nowrap',
                pointerEvents: 'none',
                zIndex: 10,
              }}>
                Gekopieerd
              </span>
            )}
          </span>

          {/* Insta-knop: opent het profiel van deze lead. */}
          {instaHandle(lead) && (
            <button
              data-no-click
              onClick={(e) => {
                e.stopPropagation()
                // Moet hij opgevolgd worden, dan het opvolgbericht en telt de
                // tik als opvolging (+1); anders gewoon de groet.
                const tekst = opvolg ? opvolg.bericht : instaGroet(lead)
                copyToClipboardSync(tekst)
                try { navigator.clipboard?.writeText(tekst)?.catch(() => {}) } catch { /* klembord niet beschikbaar */ }
                openInstaProfiel(instaHandle(lead))
                if (opvolg) handleFollowupChange(1, e)
              }}
              title={opvolg ? `Opvolgbericht kopiëren + @${instaHandle(lead)} openen (telt als opvolging)` : `Groet kopiëren + @${instaHandle(lead)} openen`}
              style={{
                flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                width: isMobile ? 28 : 24, height: isMobile ? 28 : 24, padding: 0,
                background: 'transparent', border: 'none',
                color: '#fff', cursor: 'pointer',
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}
            >
              <Instagram size={isMobile ? 15 : 13} strokeWidth={2.4} />
            </button>
          )}
          <div style={{ flex: 1 }} />

          {/* Temperatuur-knop: elke klik één stap verder (koud → warm → hot → koud). */}
          <button
            ref={tempBtnRef}
            data-no-click
            onClick={(e) => handleTempSelect(VOLGENDE_TEMP[temp] || 'warm', e)}
            title="Klik: koud → warm → hot → koud"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              flexShrink: 0, height: 28,
              padding: '0 4px',
              background: 'transparent',
              border: 'none',
              fontSize: isMobile ? '0.7rem' : '0.66rem',
              fontWeight: 800,
              color: '#fff',
              letterSpacing: '0.04em',
              cursor: 'pointer',
              touchAction: 'manipulation',
              WebkitTapHighlightColor: 'transparent',
              lineHeight: 1.4
            }}
          >
            {/* Alleen een stip houdt de kleur; geen vak eromheen. */}
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: tempConfig.color, flexShrink: 0 }} />
            {tempConfig.label}
          </button>

          {/* De dag-tellers ("{n}d" en "{n}d stil") zijn eruit: ze vertelden
              niets waar je op handelde en vulden de kaart. */}

          {/* Call ready badge */}
          {isCallReady && !contactedToday && (
            <span style={{
              display: 'flex', alignItems: 'center', gap: '2px',
              padding: '1px 5px',
              background: 'rgba(212,175,55,0.12)',
              border: '1px solid rgba(212,175,55,0.35)',
              borderRadius: '3px'
            }}>
              <Flame size={9} color="#D4AF37" />
              <span style={{ fontSize: '0.6rem', fontWeight: '700', color: '#D4AF37', letterSpacing: '0.04em' }}>CALL</span>
            </span>
          )}

          {/* Uitgestelde sale: telt niet mee in de cijfers, wel opvolgen. */}
          {uitgesteld && (
            <span title="Sale uitgesteld · telt niet mee in de cijfers" style={{
              display: 'flex', alignItems: 'center',
              padding: '1px 5px',
              background: 'rgba(16,185,129,0.1)',
              border: '1px solid rgba(16,185,129,0.35)',
              borderRadius: '3px'
            }}>
              <span style={{ fontSize: '0.6rem', fontWeight: '800', color: '#fff', letterSpacing: '0.04em' }}>UITGESTELD</span>
            </span>
          )}

          {/* Sales call badge */}
          {/* Klik op het label = sales-call-scherm; de kaart zelf opent info. */}
          {sectionTitle?.toLowerCase().includes('sales') && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onSalesCallClick?.(lead) }}
              title="Open sales call"
              style={{
                display: 'flex', alignItems: 'center', gap: '2px',
                padding: '1px 5px',
                background: 'rgba(255,215,0,0.08)',
                border: '1px solid rgba(255,215,0,0.25)',
                borderRadius: '3px', cursor: 'pointer', fontFamily: 'inherit',
              }}>
              <span style={{ fontSize: '0.6rem', fontWeight: '700', color: '#FFD700', letterSpacing: '0.04em' }}>SALES</span>
            </button>
          )}

          {/* DM-Run knop — alleen in de "Nieuwe volgers"-kolom. Goud = nog te
              doen, groen "Gedaan" = al gecontacteerd (niet meer klikbaar). */}
          {isNieuweVolgers && !activeCampaign && (
            <button
              data-no-click
              onClick={dmDone ? (e) => e.stopPropagation() : handleDMRun}
              disabled={dmDone || dmBusy}
              title={dmDone ? 'Al gecontacteerd' : 'Kopieer bericht + open profiel'}
              style={{
                flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4,
                minHeight: 28, padding: isMobile ? '0 0.7rem' : '0 0.6rem',
                background: dmDone ? 'rgba(16,185,129,0.14)' : 'rgba(255,215,0,0.14)',
                border: `1px solid ${dmDone ? 'rgba(16,185,129,0.4)' : 'rgba(255,215,0,0.4)'}`,
                borderRadius: 8,
                color: dmDone ? '#10b981' : '#FFD700',
                fontSize: isMobile ? '0.62rem' : '0.6rem', fontWeight: 800, letterSpacing: '0.04em',
                cursor: dmDone ? 'default' : 'pointer',
                opacity: dmBusy ? 0.6 : 1,
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}
            >
              {dmDone ? <><CheckCircle size={12} /> Gedaan</> : <><Send size={12} /> DM</>}
            </button>
          )}

          {/* Campagne-DM knop — verschijnt op ELKE card zodra er een campagne
              actief is (behalve in Nieuwe volgers, die heeft z'n eigen knop).
              Paars = campagne-actie. */}
          {activeCampaign && (
            <button
              data-no-click
              onClick={campaignDmDone ? (e) => e.stopPropagation() : handleCampaignDM}
              disabled={campaignDmDone || dmBusy}
              title={campaignDmDone ? 'Campagne-DM verstuurd' : `Campagne-bericht kopiëren + profiel openen (${activeCampaign.name})`}
              style={{
                flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4,
                minHeight: 28, padding: isMobile ? '0 0.7rem' : '0 0.6rem',
                background: campaignDmDone ? 'rgba(16,185,129,0.14)' : 'rgba(255,255,255,0.05)',
                border: `1px solid ${campaignDmDone ? 'rgba(16,185,129,0.4)' : 'rgba(255,255,255,0.12)'}`,
                borderRadius: 999,
                color: campaignDmDone ? '#10b981' : 'rgba(255,255,255,0.7)',
                fontSize: isMobile ? '0.62rem' : '0.6rem', fontWeight: 800, letterSpacing: '0.04em',
                cursor: campaignDmDone ? 'default' : 'pointer',
                opacity: dmBusy ? 0.6 : 1,
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}
            >
              {campaignDmDone ? <><CheckCircle size={12} /> Gedaan</> : <><Send size={12} /> DM</>}
            </button>
          )}

          {/* Verwijder-knop — vraagt bevestiging via onDelete (handleLeadDelete). */}
          {onDelete && (
            <button
              data-no-click
              onClick={(e) => { e.stopPropagation(); onDelete() }}
              title="Lead verwijderen"
              style={{
                flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                width: isMobile ? 26 : 20, height: isMobile ? 26 : 20, padding: 0,
                background: 'transparent', border: 'none',
                color: 'rgba(255,255,255,0.45)', cursor: 'pointer',
                transition: 'color 0.15s ease',
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = '#fff' }}
              onMouseLeave={(e) => { e.currentTarget.style.color = 'rgba(255,255,255,0.45)' }}
            >
              <Trash2 size={isMobile ? 14 : 12} />
            </button>
          )}
        </div>

        {/* Instagram-kaart: deze man vulde de weekmenu- of split-tool in. */}
        {toolDag && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: isMobile ? '0.4rem 0.625rem' : '0.3rem 0.75rem',
            borderBottom: '1px solid rgba(255,255,255,0.06)',
            background: 'rgba(16,185,129,0.12)',
          }}>
            <CheckCircle size={isMobile ? 15 : 13} color="#10b981" strokeWidth={2.6} style={{ flexShrink: 0 }} />
            <span style={{
              fontSize: isMobile ? '0.9rem' : '0.74rem', fontWeight: 900, color: '#fff',
              letterSpacing: '-0.01em', whiteSpace: 'nowrap',
            }}>
              Tool ingevuld
            </span>
            <span style={{
              marginLeft: 'auto', flexShrink: 0,
              fontSize: isMobile ? '0.9rem' : '0.74rem', fontWeight: 900, color: '#10b981',
              letterSpacing: '-0.01em', whiteSpace: 'nowrap',
            }}>
              {toolDag}
            </span>
          </div>
        )}

        {/* Tool-kaart: de Instagram-naam van dezelfde man. */}
        {gekoppeldeNaam && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: isMobile ? '0.4rem 0.625rem' : '0.3rem 0.75rem',
            borderBottom: '1px solid rgba(255,255,255,0.06)',
          }}>
            <AtSign size={isMobile ? 15 : 13} color="#10b981" strokeWidth={2.6} style={{ flexShrink: 0 }} />
            <span style={{
              minWidth: 0, fontSize: isMobile ? '0.9rem' : '0.74rem', fontWeight: 900, color: '#fff',
              letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {gekoppeldeNaam}
            </span>
          </div>
        )}

        {/* ═══ ROW 2: META — source + return section + contacted label ═══ */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: isMobile ? '0.5rem' : '0.6rem',
          padding: isMobile ? '0.35rem 0.625rem' : '0.35rem 0.75rem',
          borderBottom: '1px solid rgba(255,255,255,0.06)',
          // Eén regel: lange campagne-/magnet-namen korten in met … i.p.v. naar
          // een nieuwe regel te springen.
          flexWrap: 'nowrap',
          overflow: 'hidden',
          minHeight: '22px'
        }}>
          {/* Verplaats-naar-sectie dropdown — alternatief voor slepen (handig
              als de doelsectie niet in beeld staat). */}
          {onMoveToSection && sections.filter(s => s.id !== 'unassigned' && s.id !== currentSectionId).length > 0 && (
            <>
              <div
                ref={moveBtnRef}
                data-no-click
                onClick={openMoveDropdown}
                style={{
                  flexShrink: 0,
                  display: 'flex', alignItems: 'center', gap: isMobile ? 6 : 4,
                  // Op de telefoon de belangrijkste knop van de kaart: groter en
                  // hoger, zodat je hem met je duim raakt (19 nov 2026, Kersten).
                  padding: isMobile ? '0 2px' : '2px 0', minHeight: isMobile ? 40 : undefined,
                  background: 'transparent', border: 'none',
                  cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                }}
              >
                <FolderInput size={isMobile ? 17 : 12} color="#fff" strokeWidth={2.6} style={{ flexShrink: 0 }} />
                <span style={{
                  fontSize: isMobile ? '0.95rem' : '0.72rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.01em',
                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: isMobile ? 150 : 120,
                }}>
                  {previousSectionTitle || 'Move'}
                </span>
                <ChevronDown size={isMobile ? 15 : 10} color={isMobile ? '#fff' : 'rgba(255,255,255,0.35)'} strokeWidth={isMobile ? 2.8 : 2} style={{ flexShrink: 0 }} />
              </div>

              {/* Portal + fixed positie zodat de dropdown niet wordt geclipt
                  door de card (overflow:hidden) of achter andere cards valt. */}
              {showMoveDropdown && createPortal(
                <div
                  ref={moveMenuRef}
                  onClick={(e) => e.stopPropagation()}
                  style={{ position: 'fixed', top: movePos.top, left: movePos.left, background: '#111', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '8px', boxShadow: '0 10px 30px rgba(0,0,0,0.7)', zIndex: 2147483600, minWidth: isMobile ? '240px' : '170px', maxHeight: isMobile ? 'min(70vh, 460px)' : '260px', overflowY: 'auto' }}
                >
                  <div style={{ padding: '6px 10px', fontSize: '0.6rem', fontWeight: 800, color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase', letterSpacing: '0.06em', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    {previousSectionTitle ? `Verplaats naar · nu uit ${previousSectionTitle}` : 'Verplaats naar'}
                  </div>
                  {moveVolgorde(sections.filter(s => s.id !== 'unassigned' && s.id !== currentSectionId)).map(section => (
                    <div
                      key={section.id}
                      onClick={(e) => { e.stopPropagation(); setShowMoveDropdown(false); onMoveToSection(section.id) }}
                      style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '10px' : '7px', padding: isMobile ? '0 14px' : '8px 11px', minHeight: isMobile ? 46 : undefined, cursor: 'pointer', borderBottom: '1px solid rgba(255,255,255,0.04)', fontSize: isMobile ? '0.95rem' : '0.74rem', fontWeight: isMobile ? 800 : undefined, color: isMobile ? '#fff' : 'rgba(255,255,255,0.85)' }}
                      onMouseEnter={(e) => e.currentTarget.style.background = `${section.color}18`}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                    >
                      <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: section.color, flexShrink: 0 }} />
                      {section.title}
                    </div>
                  ))}
                </div>,
                modalHost
              )}
            </>
          )}

          {/* Return section dropdown — fixed-geportald zodat 'ie niet onder de
              card valt (card heeft overflow:hidden). */}

          {/* Streepje tussen de knoppen, nu de vakjes weg zijn. */}
          <span style={{ flexShrink: 0, width: 1, height: 12, background: 'rgba(255,255,255,0.18)' }} />

          {/* Doel van de lead — wit zodra het ingevuld is, zodat je in één
              oogopslag ziet waar deze lead voor komt. */}
          <>
            <div
              ref={goalBtnRef}
              data-no-click
              onClick={openGoalDropdown}
              title={leadGoal ? DOEL_LABEL[leadGoal] : 'Doel kiezen'}
              style={{
                flexShrink: 0,
                display: 'flex', alignItems: 'center', gap: 4,
                padding: '2px 0',
                background: 'transparent', border: 'none',
                cursor: 'pointer',
              }}
            >
              <Target size={12} color={leadGoal ? '#fff' : 'rgba(255,255,255,0.45)'} strokeWidth={2.4} style={{ flexShrink: 0 }} />
              <span style={{
                fontSize: '0.72rem', fontWeight: 900, whiteSpace: 'nowrap', letterSpacing: '-0.01em',
                color: leadGoal ? '#fff' : 'rgba(255,255,255,0.45)',
              }}>
                {leadGoal ? DOEL_LABEL[leadGoal] : 'Doel'}
              </span>
              <ChevronDown size={10} color="rgba(255,255,255,0.35)" style={{ flexShrink: 0 }} />
            </div>

            {showGoalDropdown && createPortal(
              <div
                ref={goalMenuRef}
                onClick={(e) => e.stopPropagation()}
                style={{ position: 'fixed', top: goalPos.top, left: goalPos.left, background: '#0a0a0a', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, boxShadow: '0 12px 32px rgba(0,0,0,0.7)', zIndex: 2147483600, minWidth: 180, padding: 5 }}
              >
                {DOELEN.map(d => {
                  const aan = leadGoal === d.id
                  return (
                    <div
                      key={d.id || 'geen'}
                      onClick={(e) => { e.stopPropagation(); kiesDoel(d.id) }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 8,
                        minHeight: 34, padding: '0 0.6rem', borderRadius: 8,
                        background: aan ? 'rgba(255,255,255,0.1)' : 'transparent',
                        color: aan ? '#fff' : 'rgba(255,255,255,0.65)',
                        fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer',
                      }}
                      onMouseEnter={(e) => { if (!aan) e.currentTarget.style.background = 'rgba(255,255,255,0.05)' }}
                      onMouseLeave={(e) => { if (!aan) e.currentTarget.style.background = 'transparent' }}
                    >
                      <Target size={12} strokeWidth={2.5} style={{ flexShrink: 0, opacity: d.id ? 1 : 0.4 }} />
                      {d.label}
                    </div>
                  )
                })}
              </div>,
              modalHost
            )}
          </>

          {/* De losse 'terug naar'-chip is samengevoegd met Move: die knop
              draagt nu de sectienaam waar de lead vandaan komt. */}

          {/* Campagne — naam kort in met … en krimpt mee. */}
          {lead.outreach_campaign?.name && (
            <span style={{ flexShrink: 0, width: 1, height: 12, background: 'rgba(255,255,255,0.18)' }} />
          )}
          {lead.outreach_campaign?.name && (
            <span
              title={`Campagne: ${lead.outreach_campaign.name}${lead.outreach_campaign.variant_tag ? ` (${lead.outreach_campaign.variant_tag})` : ''}`}
              style={{
                flexShrink: 1, minWidth: 0,
                display: 'inline-flex', alignItems: 'center', gap: 4,
                padding: '2px 0',
                background: 'transparent', border: 'none',
                color: '#fff',
                fontSize: '0.72rem', fontWeight: 900, letterSpacing: '-0.01em',
                maxWidth: 190,
              }}
            >
              <Send size={12} strokeWidth={2.4} style={{ flexShrink: 0 }} />
              <span style={{ minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {lead.outreach_campaign.name}
                {lead.outreach_campaign.variant_tag ? ` · ${lead.outreach_campaign.variant_tag}` : ''}
              </span>
            </span>
          )}

          {/* De lead-magnet-chip is van de kaart af: je ziet 'm in het
              detailvenster en in de bron-breakdown, op de kaart was het
              alleen ruis. */}

          {/* Opvolg-teller verhuisd naar de actie-strip onderaan. */}
        </div>

        {/* ═══ ROW 3: NOTES (1 line truncated) ═══ */}
        {lead.notes && (
          <div style={{ 
            display: 'flex', alignItems: 'center', gap: '5px',
            padding: isMobile ? '0.3rem 0.625rem' : '0.3rem 0.75rem',
            borderBottom: '1px solid rgba(255,255,255,0.06)'
          }}>
            <FileText size={9} style={{ color: 'rgba(255,255,255,0.2)', flexShrink: 0 }} />
            <p style={{ 
              margin: 0, color: contactedToday ? 'rgba(156,163,175,0.4)' : 'rgba(255,255,255,0.4)', 
              fontSize: '0.6rem', lineHeight: '1.3',
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
            }}>
              {lead.notes}
            </p>
          </div>
        )}

        {/* ═══ ANTWOORD UIT DE MANYCHAT-FLOW (manychat.sql) ═══ */}
        {lead.manychat_antwoord && (
          <div title={lead.manychat_antwoord} style={{
            display: 'flex', alignItems: 'flex-start', gap: '5px',
            padding: isMobile ? '0.35rem 0.625rem' : '0.35rem 0.75rem',
            borderBottom: '1px solid rgba(255,255,255,0.06)'
          }}>
            <MessageCircle size={10} style={{ color: '#10b981', flexShrink: 0, marginTop: 1 }} />
            <p style={{
              margin: 0, color: '#fff', fontSize: '0.68rem', fontWeight: 700, lineHeight: '1.3',
              display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden'
            }}>
              {lead.manychat_antwoord}
            </p>
          </div>
        )}

        {/* ═══ ACTIE-STRIP — edge-to-edge met verticale scheidingslijntjes,
            in de stijl van de meal-cards. Reacties · Opvolg · Later. ═══ */}
        <div style={{ display: 'flex', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
          <Stepper
            label="Reacties van lead" Icon={MessageCircle} accent="#10b981"
            count={replyCount} disabled={updatingReply}
            onInc={(e) => handleReplyChange(1, e)}
          />
          <div style={{ width: 1, background: 'rgba(255,255,255,0.06)', alignSelf: 'stretch' }} />
          <Stepper
            label="Opvolg-berichten verstuurd" Icon={Send} accent="#facc15"
            count={followupCount} disabled={updatingFollowup}
            onInc={(e) => handleFollowupChange(1, e)}
          />
          <div style={{ width: 1, background: 'rgba(255,255,255,0.06)', alignSelf: 'stretch' }} />
          {/* Man of vrouw — één knop die doorschakelt. Alleen het icoon: het
              woord ernaast zei hetzelfde nog een keer. Wit zodra het bekend
              is, grijs zolang het onbekend is, zodat je in één blik ziet bij
              wie het nog mist. */}
          <button
            data-no-click
            onClick={volgendGeslacht}
            title={`${geslachtInfo.label} — tik om door te schakelen`}
            aria-label={`Geslacht: ${geslachtInfo.label}`}
            style={{
              flexShrink: 0,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              minHeight: 36, width: 38, padding: 0,
              background: 'transparent', border: 'none',
              color: geslacht ? '#fff' : 'rgba(255,255,255,0.3)',
              cursor: 'pointer',
              touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              transition: 'background 0.15s ease, color 0.15s ease',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.07)' }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
          >
            <geslachtInfo.Icon size={15} strokeWidth={2.8} />
          </button>
          {/* De Later-knop (snooze) is eruit; die hoorde bij een sectie die
              telkens opnieuw werd aangemaakt. */}
        </div>

        {/* Inline info panel removed — opens in LeadDetailModalV2. */}
      </div>

      {/* ═══ DM FLOW MODAL — PRESERVED FROM v6.2 ═══ */}
      {showDMModal && coachId && (
        <DMConversationModal
          lead={lead}
          db={db}
          coachId={coachId}
          isMobile={isMobile}
          sections={sections}
          onClose={handleDMModalClose}
          onLeadUpdate={handleLeadUpdate}
          onLeadMoved={handleLeadUpdate}
        />
      )}

      {/* ═══ CENTRAL LEAD DETAIL MODAL — tabbed; primary path for editing ═══ */}
      {showDetail && (
        <LeadDetailModalV2
          lead={lead}
          sectionColor={sectionColor}
          isMobile={isMobile}
          db={db}
          coachId={coachId}
          /*
            Vroeger: bij sluiten van de modal triggerden we onRefresh()
            wat loadBoard() draaide en alle kolommen + scroll resette.
            Dat veroorzaakte de "harde refresh" — bij elke per-ongeluk-tap
            in de stil-sectie sprong de coach terug naar boven-links.
            Alle edits in de modal lopen al via onEdit (handleLeadEdit
            doet optimistische state-updates) en delete via onDelete
            (handleLeadDelete idem). Dus geen reload nodig bij sluiten.
          */
          onClose={() => setShowDetail(false)}
          onEdit={onEdit}
          onDelete={async () => { setShowDetail(false); if (onDelete) await onDelete() }}
          onMagnetAttached={onMagnetAttached ? (name) => onMagnetAttached(lead, name) : null}
        />
      )}
    </>
  )
}

// ── Teller-cel voor de actie-strip (reacties / opvolg) ──
// De HELE cel is één +knop (tik = +1). Count + icoon blijven zichtbaar; geen
// min-knop meer. Edge-to-edge in de stijl van de meal-card actie-cellen.
// De tellers houden hun eigen kleur: groen voor reacties van de lead, geel
// voor wat jij hebt gestuurd. Op nul blijft het grijs.
function Stepper({ label, Icon, accent = '#fff', count, disabled, onInc }) {
  const valColor = count > 0 ? accent : 'rgba(255,255,255,0.35)'
  return (
    <button
      onClick={onInc}
      disabled={disabled}
      title={`${label} — tik voor +1`}
      style={{
        flex: 1,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
        minHeight: 36, padding: '0 0.4rem',
        background: 'transparent', border: 'none',
        cursor: disabled ? 'default' : 'pointer',
        touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
        transition: 'background 0.15s ease',
      }}
      onMouseEnter={(e) => { if (!disabled) e.currentTarget.style.background = `${accent}12` }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
    >
      <Icon size={13} color={valColor} />
      <span style={{ fontSize: '0.78rem', fontWeight: 800, color: valColor }}>{count}</span>
      <Plus size={13} color={accent} strokeWidth={2.6} style={{ opacity: 0.85 }} />
    </button>
  )
}

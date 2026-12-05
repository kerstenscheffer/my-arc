// src/modules/lead-management/components/kanban/KanbanBoard.jsx
// VERSION 7.0 - STYLING GUIDE COMPLIANT
// ALL LOGIC PRESERVED 1:1 FROM v6.4
// STYLING: Compact headers, flush rows, no gradients, no glow, no boxShadow animations

import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo, lazy, Suspense, cloneElement, isValidElement } from 'react'
import { createPortal } from '../../../../client/paginaPortal'
import { useModalHost } from '../../../../coach/ModalHost'
import { Plus, Settings, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, GripVertical, Save, RotateCcw, Users, Instagram, Search, X, ArrowUp, ArrowUpDown, Clock, Maximize2, Minimize2, CheckCircle, Send, Zap, Flame, Phone, SlidersHorizontal, BarChart3, Megaphone, Eye, EyeOff, BookOpen, Sparkles } from 'lucide-react'
import KanbanCard from './KanbanCard'
import AddLeadModal from './AddLeadModal'
import SaleValueModal from './SaleValueModal'
import RejectionReasonModal from './RejectionReasonModal'
import SaleLostReasonModal from './SaleLostReasonModal'
import DueCallsModal from './DueCallsModal'
import RapidAddLeadsModal from './RapidAddLeadsModal'
import SectionModal from './SectionModal'
import PeriodStatsBar from '../PeriodStatsBar'

// Korte namen voor de periode-dropdown in de werkbalk; gelijk aan die van de
// stats-balk zelf.
const PERIODE_KORT = { day: 'Vandaag', week: 'Week', month: 'Maand', lastMonth: 'Vorige maand', custom: 'Eigen datum' }
import LeadMoreMenu from '../LeadMoreMenu'
import WarmUpBoard from './WarmUpBoard'
import { exportDailyReport } from '../../utils/exportDailyReport'
import SalesCallModal from './SalesCallModal'
import LeadDetailModalV2 from './LeadDetailModalV2'
import OutreachLoggerModal from '../OutreachLoggerModal'
import LeadSourceModal from './LeadSourceModal'
import CallProposalModal from './CallProposalModal'
import DMBibleModal from '../DMBibleModal'
import StartCampaignModal from '../StartCampaignModal'
import WeekStatsModal from '../WeekStatsModal'
import ContentChecklist from '../ContentChecklist'
import { opvolgStatus, toolSoortMap } from './opvolgen'
import { sectieIcoon, statKleuren } from './sectieIcoon'
import SectieLabel from './SectieLabel'
import { useSectieLabels } from './useSectieLabels'

// Ads-overzicht (challenge-advertenties per hook) klapt open tussen de
// zoekbalk en de secties. Lazy: pas laden als je op Ads klikt.
const ChallengeAdsDashboard = lazy(() => import('../../../challenge-ads/ChallengeAdsDashboard'))


// "Nieuwe volgers"-kolom — hier krijgt elke card een DM-Run knop (75 volgers
// snel opvolgen via Instagram DM). Vaste section_id zodat de knop + de teller
// nergens anders verschijnen.
const NIEUWE_VOLGERS_SECTION_ID = '68c7837a-a779-49df-9c66-cce76fb39e39'

// "Follow up stil"-sectie herkennen — apart van snooze. Bevat 'stil' samen met
// een opvolg-woord, zodat het NIET botst met de snooze-detectie (die ook op
// 'follow up' matcht). "Later Follow Up" (snooze) bevat geen 'stil' en blijft
// dus snooze; "3+ Dagen Stil" bevat geen opvolg-woord en blijft een stil-sectie.
const FOLLOWUP_STIL_PATTERNS = ['follow up stil', 'followup stil', 'opvolg stil', 'opgevolgd stil']
const isFollowupStilTitle = (title) => {
  const t = (title || '').toLowerCase()
  return FOLLOWUP_STIL_PATTERNS.some(p => t.includes(p)) || (t.includes('stil') && (t.includes('follow') || t.includes('opvolg')))
}
// "3 dagen stil"-sectie herkennen (de bron voor de auto-verplaatsing).
const isThreeDaysSilentTitle = (title) => {
  const t = (title || '').toLowerCase()
  return (t.includes('3+') || t.includes('3 dag') || t.includes('3d')) && t.includes('stil')
}
// Elke "stil/stale"-sectie herkennen (1/2/3 dag stil, inactief). Spiegelt
// service.isStaleSectionByTitle — gebruikt voor de optimistische reply-restore.
const isStaleTitle = (title) => {
  const t = (title || '').toLowerCase().trim()
  return t.includes('1 dag') || t.includes('2 dag') || t.includes('3 dag') ||
         t.includes('3+') || t.includes('stil') || t.includes('stale') || t.includes('inactive')
}

// Gold theme tokens (consistent with CoachHub)
const G = {
  primary: '#FFD700',
  border: 'rgba(255, 215, 0, 0.15)',
  bg: 'rgba(255, 215, 0, 0.08)',
  text: 'rgba(255, 215, 0, 0.6)'
}

export default function KanbanBoard({
  leadService, db, coachId, isMobile, onUnsavedChanges, coachName = 'Coach',
  campaigns = [], activeCampaign = null,
  leadViews = [], activeLeadView = 'kanban', onSelectLeadView, onOpenSOP, sopOpen = false, sopKolom = null, sopVenster = null,
}) {
  const modalHost = useModalHost()
  const [viewMode, setViewMode] = useState('leads')
  const [sections, _setSections] = useState([])
  // Lui laden (23 okt 2026). Drie secties (Nieuwe volgers, 3+ Dagen Stil,
  // Follow up stil) bevatten ~95% van alle leads; het bord haalde ze elke keer
  // volledig op (~10 MB). Nu komen alleen secties tot SECTIE_DREMPEL leads mee.
  // Grotere secties staan `gesloten`: alleen hun aantal (`leadCount`) en een
  // knop "Open sectie". Een lead daarin vind je via de zoekbalk (server-side).
  //  - Elke wijziging via setSections verhoogt bordVersieRef. Verandert er
  //    iets terwijl het bord onderweg is, dan halen we het daarna nog één keer
  //    op, zodat die wijziging niet wordt overschreven.
  //  - Bij een gesloten sectie is `leads` onvolledig. setSections houdt
  //    `leadCount` daarom bij: komt er een lead bij of gaat er een af, dan
  //    schuift de teller mee.
  const bordVersieRef = useRef(0)
  const setSections = useCallback((v) => {
    bordVersieRef.current++
    _setSections(prev => {
      const next = typeof v === 'function' ? v(prev) : v
      const oud = new Map(prev.map(s => [s.id, s]))
      return next.map(s => {
        const p = oud.get(s.id)
        if (!s.gesloten || !p || p.leadCount !== s.leadCount) return s
        const verschil = (s.leads || []).length - (p.leads || []).length
        return verschil ? { ...s, leadCount: Math.max(0, (s.leadCount || 0) + verschil) } : s
      })
    })
  }, [])
  // Secties die je in deze sessie hebt geopend; blijven open bij herladen.
  const geopendRef = useRef(new Set())
  const [sectieLaden, setSectieLaden] = useState(null)
  const [originalSections, setOriginalSections] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [showAddLead, setShowAddLead] = useState(false)
  const [showRapidAdd, setShowRapidAdd] = useState(false)
  const [showSectionModal, setShowSectionModal] = useState(false)
  const [selectedSection, setSelectedSection] = useState(null)
  const [selectedSectionForLead, setSelectedSectionForLead] = useState(null)
  const [expandedSections, setExpandedSections] = useState({})
  // Mobiel: welke stage/sectie staat actief in de één-stage-weergave.
  const [activeMobileSectionId, setActiveMobileSectionId] = useState(null)
  // Sale-modal: opent na een move naar een sale-sectie om de omzet in te voeren.
  const [saleModalLead, setSaleModalLead] = useState(null)
  const [rejectionLead, setRejectionLead] = useState(null)
  const [saleLostLead, setSaleLostLead] = useState(null)
  // Call-datum modal: opent wanneer een lead naar een "ingepland"-sectie wordt gesleept
  // zodat de exacte calldatum wordt opgeslagen — close rate telt de call pas mee NA die datum.
  const [pendingScheduledMove, setPendingScheduledMove] = useState(null)
  const [callDateInput, setCallDateInput] = useState('')
  const [callTimeInput, setCallTimeInput] = useState('')
  // Openstaande calls (datum+tijd voorbij, nog niet afgehandeld) — pop-up bij openen.
  // Vrouwelijke leads worden standaard niet opgehaald — dat scheelt payload
  // bij het openen van het bord. De keuze wordt onthouden zodat je 'm niet
  // elke sessie opnieuw hoeft te maken.
  const [metVrouwen, setMetVrouwen] = useState(() => {
    try { return localStorage.getItem('leadsMetVrouwen') === 'true' } catch { return false }
  })
  // Namen verbergen op de kaarten, om een screenshot van het bord te kunnen
  // delen zonder dat er namen van leads op staan. Onthouden in localStorage:
  // je maakt zelden één screenshot, en na een herlaadbeurt opnieuw aanzetten
  // is precies het moment waarop je het vergeet.
  const [namenVerborgen, setNamenVerborgen] = useState(() => {
    try { return localStorage.getItem('leadsNamenVerborgen') === 'true' } catch { return false }
  })
  // Ads-paneel open/dicht. Onthouden; het oude #ads (Meer-menu) opent 'm ook.
  const [adsOpen, setAdsOpen] = useState(() => {
    if (/^#ads\b/.test(window.location.hash)) return true
    try { return localStorage.getItem('leadsAdsOpen') === 'true' } catch { return false }
  })
  const wisselAds = () => {
    const nieuw = !adsOpen
    setAdsOpen(nieuw)
    try { localStorage.setItem('leadsAdsOpen', String(nieuw)) } catch { /* private mode */ }
  }
  const wisselNamen = () => {
    const nieuw = !namenVerborgen
    setNamenVerborgen(nieuw)
    try { localStorage.setItem('leadsNamenVerborgen', String(nieuw)) } catch { /* private mode */ }
  }
  // Periode en 'alle statistieken' staan in de werkbalk; de stats-balk toont
  // alleen nog de cijfers en krijgt deze waarden als props.
  const [statsPeriode, setStatsPeriodeKaal] = useState('day')
  // Stap terug in de tijd bij de pijltjes (0 = vandaag/deze week/deze maand).
  const [statsStap, setStatsStap] = useState(0)
  // De SOP volgt de dag-pijltjes van het bord, en andersom (zie koppelSOP).
  const sopDagStap = statsPeriode === 'day' ? statsStap : 0
  const sopNaarStap = (n) => { setStatsPeriodeKaal('day'); setStatsStap(n) }
  const koppelSOP = (el) => (isValidElement(el) ? cloneElement(el, { stap: sopDagStap, onStap: sopNaarStap }) : el)
  const setStatsPeriode = (p) => { setStatsPeriodeKaal(p); setStatsStap(0) }
  const [statsRange, setStatsRange] = useState({ start: '', end: '' })
  const [statsVolledig, setStatsVolledig] = useState(false)
  const [dueCalls, setDueCalls] = useState([])
  // Voorbije Sales Calls zonder uitkomst per lead → label 'Gehouden?' op de kaart.
  const [gehoudenVragen, setGehoudenVragen] = useState({})
  // Closes die nog op geld wachten; tweede tabblad van hetzelfde venster.
  const [wachtBetaling, setWachtBetaling] = useState([])
  // Leads met een uitgestelde sale → label 'Uitgesteld' op de kaart.
  const [uitgesteldLeads, setUitgesteldLeads] = useState(() => new Set())
  const [showDueCalls, setShowDueCalls] = useState(false)
  // Klanten wiens traject afloopt of net afliep, zonder door/niet-door-keuze.
  // Bovenste stats-balk in/uitklapbaar (mobiel standaard dicht = rustiger).
  // boardFilter shape: {
  //   sort: string,
  //   types: Set<'magnet'|'outreach'>,        // leeg = alle types
  //   temps: Set<'hot'|'warm'|'cold'|'none'>, // leeg = alle temps
  //   followups: Set<number>,                 // leeg = alle aantallen opvolg
  // }
  // Eén overkoepelende filter voor het HELE bord (i.p.v. per sectie). Dezelfde
  // dimensies (type, temperatuur, opvolg-aantal, sortering) gelden nu in alle
  // secties tegelijk.
  const [boardFilter, setBoardFilter] = useState({ sort: 'default', types: new Set(), temps: new Set(), followups: new Set(), genders: new Set() })
  const [showBoardFilter, setShowBoardFilter] = useState(false)
  const boardFilterRef = useRef(null)
  const boardFilterBtnRef = useRef(null)
  const boardFilterMenuRef = useRef(null)
  // Het venster hangt in een portal (de knoppengroep heeft overflow:hidden en
  // knipte het anders weg), dus we rekenen zelf uit waar het moet staan.
  const [boardFilterPos, setBoardFilterPos] = useState(null)

  const openBoardFilter = () => {
    if (showBoardFilter) { setShowBoardFilter(false); return }
    const r = boardFilterBtnRef.current?.getBoundingClientRect()
    if (r) {
      const breedte = 230
      setBoardFilterPos({
        top: r.bottom + 6,
        left: Math.max(8, Math.min(r.left, window.innerWidth - breedte - 8)),
      })
    }
    setShowBoardFilter(true)
  }

  const toggleBoardSet = (key, value) => setBoardFilter(cur => {
    const next = new Set(cur[key])
    if (next.has(value)) next.delete(value); else next.add(value)
    return { ...cur, [key]: next }
  })
  const setBoardSort = (sort) => setBoardFilter(cur => ({ ...cur, sort }))
  const resetBoardFilter = () => setBoardFilter({ sort: 'default', types: new Set(), temps: new Set(), followups: new Set(), genders: new Set() })

  // Sluit de globale filter-dropdown bij een klik/touch buiten (document-niveau,
  // betrouwbaar ook binnen transform-ouders zoals de kanban-kolommen).
  useEffect(() => {
    if (!showBoardFilter) return
    const onDown = (e) => {
      const binnenKnop = boardFilterRef.current?.contains(e.target)
      const binnenVenster = boardFilterMenuRef.current?.contains(e.target)
      if (!binnenKnop && !binnenVenster) setShowBoardFilter(false)
    }
    // Scrollen zou het venster laten zweven; dan sluiten we het.
    const onScroll = () => setShowBoardFilter(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [showBoardFilter])
  // Globale "prioriteit" toggle — één knop die de coach in één klik ALLE
  // actie-leads laat zien over alle secties heen: hot OF warm OF een lead
  // waar al een call is voorgesteld. (Verving de drie losse knoppen hot/warm/
  // call-voorgesteld.)
  const [globalPriorityOnly, setGlobalPriorityOnly] = useState(false)
  // Alleen leads met een gouden bolletje tonen (vandaag opvolgen, opvolgen.js).
  const [alleenOpvolgen, setAlleenOpvolgen] = useState(false)
  // Insta-lead-id → welke tool hij invulde (menu/split), voor het juiste opvolgbericht.
  const toolSoorten = useMemo(() => toolSoortMap(sections), [sections])
  const [callProposedLeadIds, setCallProposedLeadIds] = useState(() => new Set())
  // Lopende outreach-campagne (DM-run) — als gezet krijgt elke card een
  // campagne-DM-knop. Los van de auto-attributie-`activeCampaign`-prop hierboven.
  const [runCampaign, setRunCampaign] = useState(null)
  const [showCampaignModal, setShowCampaignModal] = useState(false)

  // Eenmalig lijst van leads met een call-proposal note ophalen. Reload
  // gebeurt elke keer dat we de toggle aanzetten — zo blijft de set vers
  // ook als de coach intussen nieuwe proposals heeft gestuurd.
  useEffect(() => {
    if (!globalPriorityOnly || !coachId || !leadService?.db?.supabase) return
    let cancelled = false
    leadService.db.supabase
      .from('lead_notes')
      .select('lead_id')
      .eq('coach_id', coachId)
      .eq('note_type', 'call_proposal')
      .is('deleted_at', null)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) { console.error('load call_proposal notes failed:', error); return }
        setCallProposedLeadIds(new Set((data || []).map(r => r.lead_id)))
      })
    return () => { cancelled = true }
  }, [globalPriorityOnly, coachId, leadService])

  const sectionPassesFilter = (lead, filter, section = null) => {
    if (alleenOpvolgen && !opvolgStatus(lead, section?.title, toolSoorten[lead.id])) return false
    // Globale prioriteit-override — één gate die hot, warm én call-voorgesteld
    // combineert: de lead passeert als hij hot OF warm is, OF een call
    // voorgesteld heeft gekregen. Call-voorgesteld = staat NU in de "Call
    // voorgesteld"-sectie, óf is daarvandaan naar "stil" geschoven
    // (previous_section), óf er is een tracked call_proposal-note voor verstuurd.
    if (globalPriorityOnly) {
      const temp = lead.lead_temperature
      const isHotWarm = temp === 'hot' || temp === 'warm'
      const proposedRe = /voorgesteld|voorstel/i
      const isProposed =
        proposedRe.test(section?.title || '') ||
        proposedRe.test(lead.previous_section_title || '') ||
        callProposedLeadIds.has(lead.id)
      if (!isHotWarm && !isProposed) return false
    }

    // Type-filter — een lead heeft EITHER een lead_magnet OR een
    // outreach_campaign (zelden allebei). De coach kan beide aanvinken =
    // alles toegestaan, of slechts één voor exclusieve focus.
    if (filter.types.size > 0) {
      const isMagnet = !!lead.source_lead_magnet_id
      const isOutreach = !!lead.outreach_campaign_id
      const matches =
        (filter.types.has('magnet') && isMagnet) ||
        (filter.types.has('outreach') && isOutreach)
      if (!matches) return false
    }
    // Temperatuur-filter — null/empty count als 'none'. Geskipt als
    // de globale prioriteit-toggle al actief is.
    if (!globalPriorityOnly && filter.temps.size > 0) {
      const t = lead.lead_temperature || 'none'
      if (!filter.temps.has(t)) return false
    }
    // Opvolg-filter — alleen leads met EXACT (een van) de gekozen aantallen
    // opvolg-berichten. Leeg = alle aantallen toegestaan.
    if (filter.followups && filter.followups.size > 0) {
      if (!filter.followups.has(Number(lead.followup_count) || 0)) return false
    }
    // Geslacht-filter — man/vrouw. Leeg = alle. Leads zonder ingevuld geslacht
    // vallen buiten de selectie zodra je op man of vrouw filtert.
    if (filter.genders && filter.genders.size > 0) {
      if (!filter.genders.has(lead.gender)) return false
    }
    return true
  }
  const [activityData, setActivityData] = useState({})
  const [funnelData, setFunnelData] = useState({})
  // Bumpt bij elke reactie/DM-edit zodat de bovenste PeriodStatsBar direct
  // herlaadt (niet pas bij een periode-wissel).
  const [statsRefreshKey, setStatsRefreshKey] = useState(0)
  const [draggedLead, setDraggedLead] = useState(null)
  const [dragOverSectionId, setDragOverSectionId] = useState(null)
  const [draggedSection, setDraggedSection] = useState(null)
  const [dragOverForSection, setDragOverForSection] = useState(null)
  const [isDraggingSection, setIsDraggingSection] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [showSearchResults, setShowSearchResults] = useState(false)
  // Server-side duplicate check — runs when local board has no match. Surfaces
  // existing leads (e.g. in "Niet toegewezen") that the local sections array
  // didn't include, so we don't accidentally create dupes.
  const [dbCheckResults, setDbCheckResults] = useState([])
  const [dbCheckLoading, setDbCheckLoading] = useState(false)
  // Drop-triggered modal: when a lead is dropped into the Lead-magnets
  // section, this holds { lead, sectionColor } and forces the modal to
  // open on the Magnets tab so the coach can immediately pick which one.
  const [magnetPickerLead, setMagnetPickerLead] = useState(null)
  // Outreach logger modal — daily DMs sent per campaign.
  const [showOutreachLogger, setShowOutreachLogger] = useState(false)
  // Most recent active campaign id — pre-filled when a new lead is added so
  // attribution is automatic. Null when the coach has no active campaign.
  const [activeCampaignId, setActiveCampaignId] = useState(null)
  const [activeCampaignName, setActiveCampaignName] = useState('')
  // Dezelfde nieuwste actieve campagne, maar dan met bericht: de standaard voor
  // de paarse DM-knop in de kolom "📨 DM vandaag" zolang er in de megafoon nog
  // niets gekozen is. Een keuze in de megafoon gaat altijd voor.
  const [standaardCampagne, setStandaardCampagne] = useState(null)

  useEffect(() => {
    if (!coachId) return
    let cancelled = false
    leadService.db.supabase
      .from('outreach_campaigns')
      .select('id, name, variant_tag, message_text')
      .eq('coach_id', coachId)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        // Clear state when no active campaign exists — otherwise a deleted /
        // archived campaign id would stick around and cause an FK violation
        // on the next lead-add (call_leads_outreach_campaign_id_fkey).
        if (!data) {
          setActiveCampaignId(null)
          setActiveCampaignName('')
          setStandaardCampagne(null)
          return
        }
        setActiveCampaignId(data.id)
        setActiveCampaignName(data.variant_tag ? `${data.name} · ${data.variant_tag}` : data.name)
        // Zonder bericht valt er niets te kopiëren: dan geen standaard.
        setStandaardCampagne((data.message_text || '').trim() ? data : null)
      })
    return () => { cancelled = true }
    // Re-fetch when the logger modal closes (user may have created a new campaign).
    // Ook na het megafoon-venster: daar maak of bewerk je campagnes.
  }, [coachId, leadService, showOutreachLogger, showCampaignModal])
  const [highlightedLeadId, setHighlightedLeadId] = useState(null)
  // Holds the just-created lead so we can prompt for its source. Cleared
  // when the source modal closes (whether attributed or skipped).
  const [leadForSource, setLeadForSource] = useState(null)
  // Set when a lead just got dropped into a "Call voorgesteld" section
  // — opens the proposal-text logger so the coach can save the exact
  // message they sent for later review in the stats.
  const [leadForProposal, setLeadForProposal] = useState(null)
  const handleSourceAttributed = (leadId, updates) => {
    // Mirror the new attribution into local state so any open detail modal
    // or card label reflects it without a full board reload.
    setSections(prev => prev.map(s => ({
      ...s,
      leads: (s.leads || []).map(l => l.id === leadId ? { ...l, ...updates } : l),
    })))
  }
  const searchInputRef = useRef(null)
  const leadRefs = useRef({})
  const [gezochtLeadId, setGezochtLeadId] = useState(null)
  const [showScrollTop, setShowScrollTop] = useState(false)
  // Zoek-toolbar "pin-on-scroll": bovenaan de pagina staat de balk op z'n
  // natuurlijke plek; zodra die plek voorbij de bovenrand scrolt, klemt 'ie
  // vast (fixed) en beweegt mee in beeld. We meten een in-flow placeholder
  // (barSlotRef) en zetten top = max(PIN_OFFSET, natuurlijke top). left/width
  // volgen de placeholder zodat 'ie exact boven z'n eigen plek zit. Portal naar
  // body voorkomt dat een ouder met overflow/transform 'm vangt — dát brak de
  // oude sticky-versie.
  const toolbarRef = useRef(null)
  const barSlotRef = useRef(null)
  const naturalTopRef = useRef(0)                 // document-offset van de natuurlijke plek
  const goalsBarElRef = useRef(null)              // de vaste doelen-balk (WeekGoalsBar) bovenin
  const [barHoriz, setBarHoriz] = useState({ left: 8, width: 0 })  // links/breedte (wijzigt alleen bij resize)
  const [barHeight, setBarHeight] = useState(0)   // hoogte om de placeholder te vullen (geen sprong)
  // Webshop-header-gedrag. De balk staat hard op z'n natuurlijke plek en schuift
  // 1:1 met de pagina mee (top = natuurlijk − scroll); zodra dat onder de vastklem-
  // hoogte zakt klemt 'ie daar vast en blijft in beeld. De vastklem-hoogte is
  // DYNAMISCH: net onder de vaste doelen-balk (WeekGoalsBar), die over de content
  // zweeft — zo schuift 'ie er nooit meer achter (ook met notch/safe-area). De top
  // wordt DIRECT in de DOM gezet (geen setState → geen re-render → botersmooth).
  useLayoutEffect(() => {
    const GAP = 6
    const currentPinOffset = () => {
      // De doelen-balk verschijnt/verdwijnt met de doelen van de week, dus de
      // ref kan stale zijn: opnieuw opzoeken zodra 'ie leeg of losgekoppeld is.
      let gb = goalsBarElRef.current
      if (!gb || !gb.isConnected) {
        gb = document.querySelector('[data-goalsbar="1"]')
        goalsBarElRef.current = gb
      }
      const h = gb ? gb.getBoundingClientRect().height : 0
      return h > 0 ? Math.round(h + GAP) : (isMobile ? 8 : 12)
    }
    const positionTop = () => {
      const el = toolbarRef.current
      if (!el) return
      // Telefoon: altijd vast tegen de bovenkant, beweegt niet mee met scrollen.
      el.style.top = (isMobile ? currentPinOffset() : Math.max(currentPinOffset(), naturalTopRef.current - window.scrollY)) + 'px'
    }
    const measureLayout = () => {
      goalsBarElRef.current = document.querySelector('[data-goalsbar="1"]')
      const slot = barSlotRef.current
      if (!slot) return
      const r = slot.getBoundingClientRect()
      naturalTopRef.current = r.top + window.scrollY
      if (isMobile) {
        // De plekhouder schuift omhoog tot precies onder de vaste balk, zodat
        // de kolom direct onder de balk begint (geen gat, niet eronder).
        const marge = parseFloat(slot.style.marginTop) || 0
        const zonderMarge = naturalTopRef.current - marge
        const nieuw = Math.min(0, Math.round(currentPinOffset() - zonderMarge))
        if (nieuw !== marge) slot.style.marginTop = nieuw + 'px'
      }
      const left = Math.round(r.left), width = Math.round(r.width)
      setBarHoriz(prev => (prev.left !== left || prev.width !== width) ? { left, width } : prev)
      const h = toolbarRef.current?.offsetHeight
      if (h && h !== barHeight) setBarHeight(h)
      positionTop()
    }
    let raf = 0
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; positionTop() }) }
    measureLayout()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', measureLayout)
    // Ook meten als alleen de plek smaller/breder wordt (SOP-paneel open/dicht).
    const ro = typeof ResizeObserver !== 'undefined' && barSlotRef.current ? new ResizeObserver(() => measureLayout()) : null
    if (ro) ro.observe(barSlotRef.current)
    return () => {
      ro?.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', measureLayout)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [barHeight, loading, sections.length, statsRefreshKey, isMobile])
  const [staleCheckDone, setStaleCheckDone] = useState(false)
  // Urgente opvolg-melding: hot/call-voorgesteld leads die >24u stil zijn.
  const [staleCheckResult, setStaleCheckResult] = useState(null)
  // "Follow up stil"-sectie: leads die 3 dagen stil staan en al 1x opgevolgd
  // zijn, gaan hierheen zodat de opvolg-werklijst zuiver blijft.
  const [followupStilSection, setFollowupStilSection] = useState(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [salesCallLead, setSalesCallLead] = useState(null)
  const fullscreenContentRef = useRef(null)
  
  // Desktop: kolommen zo hoog als het scherm, dus ook meer kaarten zichtbaar.
  const [schermHoogte, setSchermHoogte] = useState(() => window.innerHeight)
  useEffect(() => {
    if (isMobile) return
    const op = () => setSchermHoogte(window.innerHeight)
    window.addEventListener('resize', op)
    return () => window.removeEventListener('resize', op)
  }, [isMobile])
  // Labels van Gino bovenaan een kolom (bv. DM vandaag: wie erin staan, wat hij nakeek).
  const sectieLabels = useSectieLabels(db?.supabase || leadService?.db?.supabase)
  const [labelOpen, setLabelOpen] = useState(null)
  const sluitLabel = useCallback(() => setLabelOpen(null), [])   // { id, anker } van het Gino-bericht dat onder zijn knop openstaat
  const MAX_VISIBLE_LEADS = isMobile ? 5 : Math.max(5, Math.floor((schermHoogte - 310) / 112))
  const SECTIE_DREMPEL = 250
  // tagged_at per lead in de DM vandaag kolom: gebruikt om te detecteren of
  // een lead reageerde nadat de campagne hem tagde (last_touched > tagged_at).
  const [dmVandaagTagTijden, setDmVandaagTagTijden] = useState({})

  // ========================================
  // REAL-TIME SUBSCRIPTION — PRESERVED 1:1
  // ========================================
  useEffect(() => {
    if (!db?.supabase || !coachId) return

    const timestamp = Date.now()
    const channelName1 = `kanban_leads_${coachId}_${timestamp}`
    const channelName2 = `kanban_items_${coachId}_${timestamp}`

    const subscription1 = db.supabase
      .channel(channelName1)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_leads' }, (payload) => {
        handleRealtimeEvent(payload, 'call_leads')
      })
      .subscribe()

    const subscription2 = db.supabase
      .channel(channelName2)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_section_items' }, (payload) => {
        handleRealtimeEvent(payload, 'lead_section_items')
      })
      .subscribe()

    return () => {
      subscription1.unsubscribe()
      subscription2.unsubscribe()
    }
  }, [db, coachId])

  // ========================================
  // REALTIME EVENT HANDLER — PRESERVED 1:1
  // ========================================
  const handleRealtimeEvent = async (payload, tableName) => {
    const updatedItem = payload.new
    const oldItem = payload.old
    
    if (tableName === 'lead_section_items') {
      const leadId = updatedItem?.lead_id || oldItem?.lead_id
      if (!leadId) return
      
      const { data: fullLead, error: leadError } = await db.supabase
        .from('call_leads').select('*').eq('id', leadId).single()
      
      if (leadError || !fullLead) { loadBoard(false); return }
      
      const enrichedLead = {
        ...fullLead,
        section_id: updatedItem?.section_id,
        position: updatedItem?.position || 0,
        previous_section_id: updatedItem?.previous_section_id,
        previous_section_title: updatedItem?.previous_section_title,
        previous_section_color: updatedItem?.previous_section_color
      }
      
      if (payload.eventType === 'UPDATE') handleLeadUpdate(enrichedLead, { ...fullLead, section_id: oldItem?.section_id })
      else if (payload.eventType === 'INSERT') handleLeadInsert(enrichedLead)
      else if (payload.eventType === 'DELETE') handleRealtimeLeadDelete(oldItem)
      return
    }
    
    const updatedLead = payload.new
    const oldLead = payload.old
    const isRelevant = updatedLead?.coach_id === coachId || updatedLead?.coach_id === null || oldLead?.coach_id === coachId || oldLead?.coach_id === null
    if (!isRelevant) return
    
    if (payload.eventType === 'UPDATE') handleLeadUpdate(updatedLead, oldLead)
    else if (payload.eventType === 'INSERT') handleLeadInsert(updatedLead)
    else if (payload.eventType === 'DELETE') handleRealtimeLeadDelete(oldLead)
  }

  // ========================================
  // LEAD UPDATE/INSERT/DELETE — PRESERVED 1:1
  // ========================================
  const handleLeadUpdate = (updatedLead, oldLead) => {
    const targetSectionId = updatedLead.section_id || null
    let currentSectionId = null
    for (const section of sections) {
      if ((section.leads || []).some(l => l.id === updatedLead.id)) { currentSectionId = section.id; break }
    }
    const isMove = targetSectionId && currentSectionId !== targetSectionId
    
    if (!isMove) {
      setSections(prev => prev.map(section => ({
        ...section,
        leads: (section.leads || []).map(l => l.id === updatedLead.id ? { ...l, ...updatedLead } : l)
      })))
    } else {
      // Find the existing card so we can carry its embed (outreach_campaign,
      // source_lead_magnet) forward — realtime payloads don't include joins,
      // so a raw replace would nuke the gold campaign pill on the card.
      let prevCard = null
      for (const s of sections) {
        const found = (s.leads || []).find(l => l.id === updatedLead.id)
        if (found) { prevCard = found; break }
      }
      const mergedLead = prevCard ? { ...prevCard, ...updatedLead } : updatedLead
      setSections(prev => prev.map(section => {
        if (section.id === currentSectionId) return { ...section, leads: (section.leads || []).filter(l => l.id !== updatedLead.id) }
        if (targetSectionId && section.id === targetSectionId) {
          const exists = (section.leads || []).some(l => l.id === updatedLead.id)
          if (exists) return { ...section, leads: (section.leads || []).map(l => l.id === updatedLead.id ? mergedLead : l) }
          return { ...section, leads: [mergedLead, ...(section.leads || [])] }
        }
        return section
      }))
      if (targetSectionId) setExpandedSections(prev => ({ ...prev, [targetSectionId]: true }))
      setHighlightedLeadId(updatedLead.id)
      setTimeout(() => setHighlightedLeadId(null), 3000)
      loadActivityData()
    }
  }

  const handleLeadInsert = (newLead) => {
    const targetSectionId = newLead.section_id || 'unassigned'
    // Een move = DELETE oude section_item + INSERT nieuwe. Het DELETE-realtime-
    // event bevat standaard alleen de primary key (geen lead_id), dus dat wordt
    // hierboven genegeerd → zonder deze globale dedup bleef de kaart óók in de
    // oude kolom staan (lead in twee secties tegelijk). Daarom: verwijder de
    // lead eerst uit ELKE andere sectie, dan toevoegen aan de doelsectie.
    setSections(prev => prev.map(section => {
      const without = (section.leads || []).filter(l => l.id !== newLead.id)
      if (section.id === targetSectionId) {
        return { ...section, leads: [newLead, ...without] }
      }
      return { ...section, leads: without }
    }))
    setHighlightedLeadId(newLead.id)
    setTimeout(() => setHighlightedLeadId(null), 3000)
    loadActivityData()
    setStatsRefreshKey(k => k + 1)  // nieuwe lead → stat-bar direct bijwerken
  }

  const handleRealtimeLeadDelete = (deletedLead) => {
    setSections(prev => prev.map(section => ({ ...section, leads: (section.leads || []).filter(l => l.id !== deletedLead.id) })))
    loadActivityData()
    setStatsRefreshKey(k => k + 1)
  }

  // ========================================
  // EFFECTS — PRESERVED 1:1
  // ========================================
  useEffect(() => {
    const handleKeyDown = (e) => { if (e.key === 'Escape' && isFullscreen) setIsFullscreen(false) }
    if (isFullscreen) { document.addEventListener('keydown', handleKeyDown); document.body.style.overflow = 'hidden' }
    else { document.body.style.overflow = '' }
    return () => { document.removeEventListener('keydown', handleKeyDown); document.body.style.overflow = '' }
  }, [isFullscreen])

  // Snooze is eruit. Er stond hier een effect dat een "💤 Snooze"-sectie
  // aanmaakte zodra er geen sectie met 'snooze', 'later follow', 'follow up'
  // of 'parkeer' in de titel bestond — daardoor kwam die kolom telkens terug
  // nadat je 'm had weggegooid (drie stuks in de database).

  // "Follow up stil"-sectie vinden. Hierheen verplaatsen leads die 3 dagen
  // stil staan zodra ze hun opvolg-bericht krijgen. Niet meer automatisch
  // aanmaken (4 dec 2026): Marcels bord maakte er zo drie extra aan. De
  // database laat per team nog maar één zo'n sectie toe.
  useEffect(() => {
    setFollowupStilSection(sections.find(s => isFollowupStilTitle(s.title)) || null)
  }, [sections])

  useEffect(() => {
    const handleScroll = () => setShowScrollTop(window.scrollY > 300)
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' })

  // Op te volgen leads bovenaan, dan hot, wie vandaag al opgevolgd is
  // onderaan (4 dec 2026, Kersten). Binnen elke groep blijft de gekozen
  // sortering staan (sort is stabiel).
  const getSortedLeads = (section) => {
    const vandaag = new Date().toDateString()
    // Volgorde: opvolgen (gouden bolletje, hot eerst) → hot → rest → vandaag gedaan.
    const rang = (l) => {
      if (l.last_followup_sent_at && new Date(l.last_followup_sent_at).toDateString() === vandaag) return 4
      const hot = l.lead_temperature === 'hot'
      if (opvolgStatus(l, section.title, toolSoorten[l.id])) return hot ? 0 : 1
      return hot ? 2 : 3
    }
    return sorteerSectie(section).sort((a, b) => rang(a) - rang(b))
  }

  // Overkoepelende sort + filter (geldt voor alle secties). Filters eerst, dan sort.
  const sorteerSectie = (section) => {
    const f = boardFilter
    // De lead die je net via zoeken opende blijft staan, ook als het filter hem zou verbergen.
    const leads = (section.leads || []).filter(lead => lead.id === gezochtLeadId || sectionPassesFilter(lead, f, section))
    const mode = f.sort || 'default'
    const num = (v) => Number(v) || 0
    const t = (v) => v ? new Date(v).getTime() : 0

    if (mode === 'followup-asc') {
      return [...leads].sort((a, b) => num(a.followup_count) - num(b.followup_count))
    }
    if (mode === 'followup-desc') {
      return [...leads].sort((a, b) => num(b.followup_count) - num(a.followup_count))
    }
    if (mode === 'reply-asc') {
      return [...leads].sort((a, b) => num(a.reply_count) - num(b.reply_count))
    }
    // Veel reacties eerst — de leads die het meest terugpraten bovenaan.
    // Bij gelijk aantal de meest recente reactie eerst, anders staan de
    // koudste leads met evenveel reacties er willekeurig doorheen.
    if (mode === 'reply-desc') {
      return [...leads].sort((a, b) =>
        (num(b.reply_count) - num(a.reply_count)) ||
        (t(b.first_reply_at) - t(a.first_reply_at)))
    }
    if (mode === 'created-desc') {
      return [...leads].sort((a, b) => t(b.created_at) - t(a.created_at))
    }
    if (mode === 'created-asc') {
      return [...leads].sort((a, b) => t(a.created_at) - t(b.created_at))
    }
    // default
    const today = new Date().toISOString().split('T')[0]
    // In Gesprek insta staat bovenaan wie de weekmenu- of split-tool invulde
    // (nieuwste eerst): dat zijn de mannen voor een call-voorstel.
    const toolEerst = /gesprek.*insta|insta.*gesprek/i.test(section.title || '')
    return [...leads].sort((a, b) => {
      if (toolEerst) {
        const ta = t(a.tool_ingevuld_at)
        const tb = t(b.tool_ingevuld_at)
        if (ta !== tb) return tb - ta
      }
      const aToday = a.contacted_today_date?.split('T')[0] === today
      const bToday = b.contacted_today_date?.split('T')[0] === today
      if (aToday && !bToday) return 1
      if (!aToday && bToday) return -1
      return (a.position || 0) - (b.position || 0)
    })
  }

  const SECTION_SORT_OPTIONS = [
    { id: 'default',       label: 'Standaard' },
    { id: 'followup-asc',  label: 'Weinig opvolgingen ↑' },
    { id: 'followup-desc', label: 'Veel opvolgingen ↓' },
    { id: 'reply-desc',    label: 'Veel reacties ↓' },
    { id: 'reply-asc',     label: 'Geen reactie eerst' },
    { id: 'created-desc',  label: 'Nieuwste eerst' },
    { id: 'created-asc',   label: 'Oudste eerst' },
  ]

  const getContactedTodayCount = (section) => {
    const today = new Date().toISOString().split('T')[0]
    return (section.leads || []).filter(l => l.contacted_today_date?.split('T')[0] === today).length
  }

  // SEARCH — PRESERVED 1:1
  const handleSearch = (query) => {
    setSearchQuery(query)
    if (!query.trim()) {
      setSearchResults([]); setShowSearchResults(false)
      setDbCheckResults([]); setDbCheckLoading(false)
      return
    }
    setGezochtLeadId(null) // nieuwe zoekopdracht: de vorige kaart niet meer volgen
    const q = query.toLowerCase().trim()
    const results = []
    sections.forEach(section => {
      (section.leads || []).forEach(lead => {
        const fn = (lead.first_name || '').toLowerCase()
        const ln = (lead.last_name || '').toLowerCase()
        const full = `${fn} ${ln}`.trim()
        const ig = (lead.instagram_handle || '').toLowerCase()
        const em = (lead.email || '').toLowerCase()
        const notes = (lead.notes || '').toLowerCase()
        // Ook zonder spaties vergelijken: "irene muller" hoort irenemuller11 te vinden.
        const qKaal = q.replace(/[\s._-]+/g, '')
        const kaal = (t) => t.replace(/[\s._-]+/g, '')
        if (fn.includes(q) || ln.includes(q) || full.includes(q) || ig.includes(q) || em.includes(q) || notes.includes(q)
          || (qKaal.length >= 3 && (kaal(ig).includes(qKaal) || kaal(full).includes(qKaal)))) {
          results.push({ ...lead, sectionId: section.id, sectionTitle: section.title, sectionColor: section.color })
        }
      })
    })
    setSearchResults(results.slice(0, 10))
    setShowSearchResults(true)
  }

  // Server-side zoeken — PRIMAIR, niet als vangnet.
  //
  // Het bord kan er seconden over doen om te laden, en het lokale zoeken werkt
  // alleen over `sections`. Zolang die leeg is leverde typen dus niets op.
  // Deze zoekopdracht draait onafhankelijk van het bord, via een geïndexeerde
  // RPC (~25 ms), zodat je meteen kunt typen.
  //
  // `sections` staat BEWUST niet in de dependencies: die verandert zodra het
  // bord binnen is, en dat herstartte de debounce en wiste net gevonden
  // resultaten. De sectie-info komt nu uit de RPC zelf, dus we hebben `sections`
  // hier niet nodig.
  useEffect(() => {
    const q = (searchQuery || '').trim()
    if (!coachId || !leadService || q.length < 2) {
      setDbCheckResults([])
      setDbCheckLoading(false)
      return
    }
    let cancelled = false
    setDbCheckLoading(true)
    const timer = setTimeout(async () => {
      try {
        // search_leads negeert zelf punten, streepjes en spaties (supabase/zoek-leads.sql).
        const found = await leadService.searchLeads(q, 10)
        if (!cancelled) setDbCheckResults(found)
      } catch (err) {
        console.error('Lead search failed:', err)
        if (!cancelled) setDbCheckResults([])
      } finally {
        if (!cancelled) setDbCheckLoading(false)
      }
    }, 150) // kort genoeg om mee te typen, lang genoeg om niet elke toets te vuren
    return () => { cancelled = true; clearTimeout(timer) }
  }, [searchQuery, coachId, leadService])

  // Wat de zoekbalk toont: lokale treffers (meteen), aangevuld met de
  // server-treffers. Grote secties zijn niet geladen, dus lokaal is nooit
  // compleet. Ze hebben dezelfde vorm — id + sectionId/sectionTitle/
  // sectionColor — dus dezelfde render en dezelfde klik-actie werken voor allebei.
  const displayedSearchResults = [
    ...searchResults,
    ...dbCheckResults.filter(r => r.sectionId && !searchResults.some(l => l.id === r.id)),
  ].slice(0, 10)

  // Called when a magnet is *added* to a lead via the modal. Auto-moves the
  // lead into the "Lead magnets" section if it isn't already there. No-op
  // if the section doesn't exist or the lead is already in it.
  const handleMagnetAttachedForLead = async (leadObj /* , magnetName */) => {
    const target = findLeadMagnetsSection()
    if (!target || !leadObj?.id) return
    let currentSectionId = null
    for (const s of sections) {
      if ((s.leads || []).some(l => l.id === leadObj.id)) { currentSectionId = s.id; break }
    }
    if (currentSectionId === target.id) return // already there, nothing to do
    // Optimistic move — strip currentSectionId annotation if present.
    const { currentSectionId: _x, ...cleanLead } = leadObj
    void _x
    setSections(prev => prev.map(s => {
      if (s.id === currentSectionId) return { ...s, leads: (s.leads || []).filter(l => l.id !== cleanLead.id) }
      if (s.id === target.id) return { ...s, leads: [cleanLead, ...(s.leads || []).filter(l => l.id !== cleanLead.id)] }
      return s
    }))
    setExpandedSections(prev => ({ ...prev, [target.id]: true }))
    setHighlightedLeadId(cleanLead.id)
    setTimeout(() => setHighlightedLeadId(null), 2000)
    try {
      await leadService.moveLeadToSection(cleanLead.id, target.id, 0, coachId)
    } catch (err) {
      console.error('Auto-move to lead-magnets failed:', err)
      await loadBoard(false)
    }
  }

  // Move an existing (server-side-found) lead into the Gesprek-Insta section.
  // Optimistic — drop it into the target section immediately so the user
  // doesn't see it bounce through "Niet toegewezen" while the realtime
  // DELETE/INSERT events on lead_section_items arrive out-of-order. We
  // intentionally skip loadBoard() here; the realtime subscription keeps
  // things eventually consistent.
  const handlePlaceExistingLead = async (existingLead) => {
    const section = findInstagramConversationSection()
    if (!section) return
    // Strip transient annotations added by the dbCheck (sectionId/etc) so the
    // lead object is purely call_leads-shaped for KanbanCard.
    const { sectionId: _s1, sectionTitle: _s2, sectionColor: _s3, ...cleanLead } = existingLead
    void _s1; void _s2; void _s3
    // 1) Optimistic UI: clear search + place card directly in target section.
    setSearchQuery(''); setSearchResults([]); setShowSearchResults(false)
    setDbCheckResults([])
    setSections(prev => prev.map(s => {
      // Drop the lead from any other local section it might already be in.
      const leadsWithout = (s.leads || []).filter(l => l.id !== cleanLead.id)
      if (s.id === section.id) return { ...s, leads: [cleanLead, ...leadsWithout] }
      return { ...s, leads: leadsWithout }
    }))
    setExpandedSections(prev => ({ ...prev, [section.id]: true }))
    setHighlightedLeadId(cleanLead.id)
    setTimeout(() => setHighlightedLeadId(null), 3000)
    // 2) Persist. On failure, revert the optimistic insert.
    try {
      await leadService.moveLeadToSection(cleanLead.id, section.id, 0, coachId)
    } catch (err) {
      console.error('Place existing lead failed:', err)
      alert('Verplaatsen mislukt')
      setSections(prev => prev.map(s => s.id === section.id
        ? { ...s, leads: (s.leads || []).filter(l => l.id !== cleanLead.id) }
        : s
      ))
    }
  }

  // Klik je een zoekresultaat aan terwijl het bord nog laadt, dan bestaat de
  // kaart nog niet in de DOM en valt de scroll in het niets. Onthouden en
  // opnieuw proberen zodra het bord er is.
  const pendingScrollRef = useRef(null)
  useEffect(() => {
    if (loading || !pendingScrollRef.current) return
    const pending = pendingScrollRef.current
    pendingScrollRef.current = null
    scrollToLead(pending.leadId, pending.sectionId)
    // scrollToLead is stabiel binnen deze render-scope; opnemen in de deps zou
    // 'm bij elke render opnieuw laten vuren.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading])

  // Wachten tot de kaart er echt staat, dan meteen naar het midden (19 nov
  // 2026). Eerst was dit één poging na 0,2 s met een zachte scroll: in een
  // grote sectie die net uitklapt was de kaart dan nog niet getekend en
  // gebeurde er niets. Nu: elke 80 ms kijken (tot 5 s), direct springen, en
  // daarna twee keer bijsturen voor als de pagina nog verschoof.
  const springNaarKaart = (leadId) => {
    const naarMidden = () => {
      const el = leadRefs.current[leadId]
      if (!el || !el.isConnected) return false
      // 'instant' en niet 'auto': 'auto' volgt zacht scrollen uit de stijl.
      el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' })
      return true
    }
    let pogingen = 0
    const zoek = setInterval(() => {
      pogingen += 1
      if (naarMidden()) {
        clearInterval(zoek)
        setTimeout(naarMidden, 250)
        setTimeout(naarMidden, 700)
      } else if (pogingen > 60) clearInterval(zoek)
    }, 80)
  }

  // De lead die je via zoeken opende blijft in beeld als hij van sectie wisselt
  // (19 nov 2026, Kersten). Tik je "+ reactie", dan schuift de kaart vanzelf
  // naar een andere sectie; op de telefoon staat alleen de actieve sectie in
  // beeld, dus de kaart was dan weg terwijl je er nog mee bezig was. Nu gaat
  // het scherm mee. Dat stopt zodra je iets nieuws zoekt.
  const gezochtSectieId = gezochtLeadId
    ? (sections.find(s => (s.leads || []).some(l => l.id === gezochtLeadId))?.id || null)
    : null
  const vorigGezochtSectie = useRef(null)
  useEffect(() => {
    const vorige = vorigGezochtSectie.current
    vorigGezochtSectie.current = gezochtSectieId
    if (!gezochtLeadId || !gezochtSectieId || !vorige || vorige === gezochtSectieId) return
    if (isMobile) setActiveMobileSectionId(gezochtSectieId)
    setExpandedSections(prev => ({ ...prev, [gezochtSectieId]: true }))
    setHighlightedLeadId(gezochtLeadId)
    springNaarKaart(gezochtLeadId)
    const t = setTimeout(() => setHighlightedLeadId(null), 4000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gezochtSectieId, gezochtLeadId])

  const scrollToLead = async (leadId, sectionId) => {
    // Bord nog niet binnen? Bewaar de sprong voor straks.
    if (loading) { pendingScrollRef.current = { leadId, sectionId }; return }
    // Zit de lead in een gesloten sectie, dan alleen die ene kaart ophalen en
    // erin zetten; de hele sectie openen kost seconden. _setSections: het
    // aantal in de sectie verandert niet, de lead stond er al.
    const doel = sections.find(s => s.id === sectionId)
    // Ook bij een open sectie kan de kaart ontbreken: het bord laadt standaard
    // geen vrouwen, dus een lead als irenemuller11 stond nergens (19 nov 2026).
    if (doel && !(doel.leads || []).some(l => l.id === leadId)) {
      try {
        const lead = await leadService.getBoardLead(leadId)
        _setSections(prev => prev.map(s => s.id === sectionId ? { ...s, leads: [lead, ...(s.leads || [])] } : s))
      } catch (e) { console.error('Lead ophalen mislukt:', e) }
    }
    // Op mobiel is alleen de actieve stage in de DOM — schakel eerst naar de
    // sectie van deze lead, anders bestaat de kaart niet en kan 'ie er niet
    // naartoe scrollen.
    if (isMobile && sectionId) setActiveMobileSectionId(sectionId)
    setExpandedSections(prev => ({ ...prev, [sectionId]: true }))
    setHighlightedLeadId(leadId)
    setGezochtLeadId(leadId)
    setShowSearchResults(false)
    setSearchQuery('')
    springNaarKaart(leadId)
    setTimeout(() => setHighlightedLeadId(null), 4000)
  }

  // DATA LOADING — PRESERVED 1:1
  const loadActivityData = async () => {
    try {
      const [activity, funnel] = await Promise.all([leadService.getTodayActivity(coachId), leadService.getTodayFunnelStats(coachId)])
      setActivityData(activity)
      setFunnelData(funnel)
    } catch (error) { console.error('❌ Load activity data failed:', error) }
  }

  const handleExportPDF = async () => {
    await loadActivityData()
    exportDailyReport(sections, { coachName, dailyGoal: 100 }, activityData, funnelData)
  }

  const hasUnsavedChanges = useCallback(() => {
    if (sections.length === 0 || originalSections.length === 0) return false
    const cur = sections.filter(s => s.id !== 'unassigned').map(s => s.id)
    const orig = originalSections.filter(s => s.id !== 'unassigned').map(s => s.id)
    if (cur.length !== orig.length) return true
    return cur.some((id, i) => id !== orig[i])
  }, [sections, originalSections])

  useEffect(() => { if (onUnsavedChanges) onUnsavedChanges(hasUnsavedChanges()) }, [sections, originalSections, hasUnsavedChanges, onUnsavedChanges])

  useEffect(() => {
    const handler = (e) => { if (hasUnsavedChanges()) { e.preventDefault(); e.returnValue = 'Je hebt onopgeslagen wijzigingen.'; return e.returnValue } }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [hasUnsavedChanges])

  useEffect(() => {
    if (leadService && coachId) { loadBoard(true); loadActivityData() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadService, coachId, metVrouwen])

  const wisselVrouwen = () => {
    const nieuw = !metVrouwen
    setMetVrouwen(nieuw)
    try { localStorage.setItem('leadsMetVrouwen', String(nieuw)) } catch { /* private mode */ }
  }

  // Haalt het bord op met alleen de kleine secties + wat je zelf open had.
  // 'unassigned' kent de RPC niet als open sectie; die halen we apart.
  const haalBord = async () => {
    const open = [...geopendRef.current]
    const board = await leadService.getKanbanBoardLui(coachId, { metVrouwen, drempel: SECTIE_DREMPEL, open })
    const un = board.find(s => s.id === 'unassigned')
    if (un?.gesloten && geopendRef.current.has('unassigned')) {
      const leads = await leadService.getBoardSectie('unassigned', { metVrouwen })
      return board.map(s => s.id === 'unassigned' ? { ...s, leads, leadCount: leads.length, gesloten: false } : s)
    }
    return board
  }

  // Knop "Open sectie": alle leads van één grote sectie ophalen.
  // _setSections: er verandert niets aan het bord, we vullen alleen aan.
  const openSectie = async (sectionId) => {
    setSectieLaden(sectionId)
    try {
      const leads = await leadService.getBoardSectie(sectionId, { metVrouwen })
      geopendRef.current.add(sectionId)
      _setSections(prev => prev.map(s => s.id === sectionId ? { ...s, leads, leadCount: leads.length, gesloten: false } : s))
    } catch (e) {
      console.error('Sectie openen mislukt:', e)
      alert('Sectie openen mislukt')
    } finally { setSectieLaden(null) }
  }

  const sluitSectie = (sectionId) => {
    geopendRef.current.delete(sectionId)
    _setSections(prev => prev.map(s => s.id === sectionId ? { ...s, leads: [], leadCount: (s.leads || []).length, gesloten: true } : s))
    setExpandedSections(prev => ({ ...prev, [sectionId]: false }))
  }

  const loadBoard = async (isInitialLoad = false) => {
    try {
      setLoading(true)
      const versieBijStart = bordVersieRef.current
      let board = await haalBord()
      // Tijdens het laden toch iets veranderd (bv. een lead toegevoegd via de
      // bovenbalk)? Dan nog één keer ophalen, anders verdwijnt die wijziging.
      if (bordVersieRef.current !== versieBijStart) board = await haalBord()
      if (isInitialLoad) { _setSections(board); setOriginalSections(board) }
      else {
        const currentOrder = sections.filter(s => s.id !== 'unassigned').map(s => s.id)
        const unassigned = board.find(s => s.id === 'unassigned')
        const reordered = currentOrder.map(id => board.find(s => s.id === id)).filter(Boolean)
        board.forEach(s => { if (s.id !== 'unassigned' && !currentOrder.includes(s.id)) reordered.push(s) })
        if (unassigned) reordered.push(unassigned)
        // Serverstand, geen wijziging: buiten de teller-correctie van setSections om.
        _setSections(reordered)
      }
      // Openstaande calls (ingepland, datum+tijd voorbij, nog niet afgehandeld)
      // → drijft de pop-up.
      try {
        const schedIds = board.filter(s => s.id !== 'unassigned' && isScheduledSectionTitle(s.title)).map(s => s.id)
        const due = schedIds.length ? await leadService.getDueScheduledCalls(schedIds) : []
        setDueCalls(due)
        leadService.getAwaitingPayment(coachId).then(setWachtBetaling).catch(() => {})
        leadService.getUitgesteldeLeadIds().then(setUitgesteldLeads)
        leadService.getCallsZonderUitkomst().then(setGehoudenVragen)
        if (isInitialLoad && due.length) setShowDueCalls(true) // auto-open bij openen bord
        // Einde traject staat sinds 24 nov 2026 alleen nog in Business OS → Klanten (Afhandelen):
        // de pop-up en de vlag op het leadbord zijn weg (Kersten).
      } catch (e) { console.warn('due calls load failed:', e?.message) }
    } catch (error) { console.error('❌ Load kanban failed:', error) }
    finally { setLoading(false) }
  }

  // STALE CHECK — dagelijkse opruiming, hoogstens 1× per dag.
  //
  // Dit is huishoudwerk ("leads die X dagen stil zijn naar de stil-sectie"), geen
  // weergave-logica: de uitkomst verandert alleen als er een DAG voorbij is. Het
  // draaide echter bij ELKE board-open, en `getLeadsWithLastActivity` haalt de
  // volledige call_leads- én lead_section_items-tabel op — precies wat
  // getKanbanBoard net al deed. Dat verdubbelde elke board-open, en bij een
  // treffer kwam er via loadBoard() nog een derde ronde overheen.
  // Nu: één keer per kalenderdag per coach, onthouden in localStorage.
  const staleCheckKey = coachId ? `staleCheck:${coachId}` : null
  useEffect(() => {
    const run = async () => {
      if (!leadService || !coachId || staleCheckDone || loading) return
      if (typeof leadService.checkAndMoveStaleLeads !== 'function') { setStaleCheckDone(true); return }
      const today = new Date().toISOString().slice(0, 10)
      let lastRun = null
      try { lastRun = localStorage.getItem(staleCheckKey) } catch { /* private mode */ }
      if (lastRun === today) { setStaleCheckDone(true); return }
      try {
        const result = await leadService.checkAndMoveStaleLeads(coachId)
        try { localStorage.setItem(staleCheckKey, today) } catch { /* private mode */ }
        setStaleCheckResult(result)
        setStaleCheckDone(true)
        if (result && result.moved > 0) { await loadBoard(true); await loadActivityData() }
      } catch (error) { console.error('❌ Stale check failed:', error); setStaleCheckDone(true) }
    }
    if (!loading && !staleCheckDone) run()
  }, [leadService, coachId, loading, staleCheckDone, staleCheckKey])

  // "Antwoordde"-groep in DM vandaag: haal tagged_at op voor leads die via een
  // campagne in de kolom terechtkwamen. Levert een map lead_id -> tagged_at.
  useEffect(() => {
    const dmSection = sections.find(s => /DM vandaag/i.test(s.title || ''))
    if (!dmSection || !leadService?.db?.supabase) { setDmVandaagTagTijden({}); return }
    const leads = (dmSection.leads || []).filter(l => l.outreach_campaign_id)
    if (!leads.length) { setDmVandaagTagTijden({}); return }
    let cancelled = false
    const leadIds = leads.map(l => l.id)
    const campaignIds = [...new Set(leads.map(l => l.outreach_campaign_id))]
    leadService.db.supabase
      .from('lead_campaign_tags')
      .select('lead_id, campaign_id, tagged_at')
      .in('lead_id', leadIds)
      .in('campaign_id', campaignIds)
      .then(({ data, error }) => {
        if (cancelled || error) return
        const map = {}
        ;(data || []).forEach(r => {
          if (!map[r.lead_id] || new Date(r.tagged_at) > new Date(map[r.lead_id])) map[r.lead_id] = r.tagged_at
        })
        setDmVandaagTagTijden(map)
      })
    return () => { cancelled = true }
  }, [sections, leadService])

  // ========================================
  // HANDLERS — ALL PRESERVED 1:1
  // ========================================

  const handleSave = async () => {
    if (!hasUnsavedChanges()) return
    try {
      setSaving(true)
      await leadService.reorderSections(coachId, sections.filter(s => s.id !== 'unassigned').map(s => s.id))
      setOriginalSections([...sections])
    } catch (error) { console.error('❌ Save failed:', error); alert('Opslaan mislukt') }
    finally { setSaving(false) }
  }

  const handleReset = () => { if (hasUnsavedChanges() && window.confirm('Wijzigingen ongedaan maken?')) setSections([...originalSections]) }

  const getReorderableSections = () => sections.filter(s => s.id !== 'unassigned')


  // SECTION DRAG — PRESERVED 1:1
  const onGripDragStart = (e, section) => { e.stopPropagation(); if (section.id === 'unassigned') { e.preventDefault(); return }; setIsDraggingSection(true); setDraggedSection(section); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('dragType', 'section') }
  const onGripDragEnd = () => { setDraggedSection(null); setDragOverForSection(null); setIsDraggingSection(false) }
  const onColumnDragOver = (e, section) => { e.preventDefault(); if (isDraggingSection && draggedSection) { if (section.id !== 'unassigned' && section.id !== draggedSection.id) setDragOverForSection(section.id) } else if (draggedLead) { setDragOverSectionId(section.id) } }
  const onColumnDragLeave = () => { setDragOverForSection(null); setDragOverSectionId(null) }

  const onColumnDrop = async (e, targetSection) => {
    e.preventDefault()
    if (isDraggingSection && draggedSection) {
      setDragOverForSection(null)
      if (targetSection.id === 'unassigned' || targetSection.id === draggedSection.id) { setDraggedSection(null); setIsDraggingSection(false); return }
      const reorderable = getReorderableSections()
      const di = reorderable.findIndex(s => s.id === draggedSection.id)
      const ti = reorderable.findIndex(s => s.id === targetSection.id)
      if (di !== -1 && ti !== -1) { const n = [...reorderable]; n.splice(di, 1); n.splice(ti, 0, draggedSection); setSections([...n, sections.find(s => s.id === 'unassigned')]) }
      setDraggedSection(null); setIsDraggingSection(false)
    } else if (draggedLead) {
      setDragOverSectionId(null)
      if (draggedLead.currentSectionId === targetSection.id) { setDraggedLead(null); return }
      const magnetsSection = findLeadMagnetsSection()
      const isMagnetsDrop = magnetsSection && targetSection.id === magnetsSection.id
      if (isScheduledSectionTitle(targetSection.title)) {
        setPendingScheduledMove({ lead: draggedLead, fromSectionId: draggedLead.currentSectionId, targetSection })
        setCallDateInput(new Date().toISOString().split('T')[0])
        setCallTimeInput(new Date().toTimeString().slice(0, 5))
        setDraggedLead(null)
        return
      }
      try {
        // Als een lead vanuit een ingeplande-call-sectie naar Sale/SaleLost
        // wordt gesleept zonder de due-calls popup, markeer de openstaande
        // call als gevoerd zodat "Call gevoerd" correct optelt.
        const fromSection = sections.find(s => s.id === draggedLead.currentSectionId)
        if (fromSection && isScheduledSectionTitle(fromSection.title) &&
            (isSaleSectionTitle(targetSection.title) || isSaleLostSectionTitle(targetSection.title))) {
          await leadService.autoResolveScheduledCallOnSale(draggedLead.id)
        }
        await leadService.moveLeadToSection(draggedLead.id, targetSection.id, 0, coachId)
        setSections(prev => prev.map(section => {
          if (section.id === draggedLead.currentSectionId) return { ...section, leads: (section.leads || []).filter(l => l.id !== draggedLead.id) }
          if (section.id === targetSection.id) return { ...section, leads: [draggedLead, ...(section.leads || []).filter(l => l.id !== draggedLead.id)] }
          return section
        }))
        setExpandedSections(prev => ({ ...prev, [targetSection.id]: true }))
        setHighlightedLeadId(draggedLead.id)
        setTimeout(() => setHighlightedLeadId(null), 2000)
        loadActivityData()
        // Sale-sectie → open de omzet-modal om de order-waarde in te voeren.
        if (isSaleSectionTitle(targetSection.title)) setSaleModalLead({ id: draggedLead.id, name: leadFullName(draggedLead) })
        // Call afgewezen-sectie → open de reden-modal.
        if (isRejectedSectionTitle(targetSection.title)) setRejectionLead({ id: draggedLead.id, name: leadFullName(draggedLead) })
        // Sale verloren-sectie → open de objectie-modal.
        if (isSaleLostSectionTitle(targetSection.title)) setSaleLostLead({ id: draggedLead.id, name: leadFullName(draggedLead) })
        // Auto-open the magnet picker when this drop landed in the
        // Lead-magnets section. Strip the dragged-lead's transient
        // currentSectionId before handing it to the modal.
        if (isMagnetsDrop) {
          const { currentSectionId: _csId, ...cleanLead } = draggedLead
          void _csId
          setMagnetPickerLead({ lead: cleanLead, sectionColor: targetSection.color })
        }
        // Auto-open the call-proposal logger when the drop landed in a
        // section whose title signals "I proposed a call". Keyword-based
        // so any custom section a coach renames (e.g. "Voorstel call · A")
        // still triggers it. Skipped for the negative-outcome sections
        // (Sale verloren / Lost) — those are dead-end buckets.
        const t = (targetSection.title || '').toLowerCase()
        const isProposalDrop = (t.includes('voorgesteld') || t.includes('voorstel'))
          && !t.includes('verloren') && !t.includes('lost')
        if (isProposalDrop) {
          const { currentSectionId: _x, ...cleanLead } = draggedLead
          void _x
          setLeadForProposal(cleanLead)
        }
      } catch (error) { console.error('❌ Move lead failed:', error); await loadBoard(true) }
      setDraggedLead(null)
    }
  }

  const onLeadDragStart = (e, lead, sectionId) => { e.stopPropagation(); setDraggedLead({ ...lead, currentSectionId: sectionId }); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('dragType', 'lead') }

  // CRUD — PRESERVED 1:1
  const handleCreateSection = async (sectionData) => {
    try {
      const ns = await leadService.createSection(coachId, { ...sectionData, position: sections.filter(s => s.id !== 'unassigned').length })
      const update = (prev) => { const u = prev.find(s => s.id === 'unassigned'); const o = prev.filter(s => s.id !== 'unassigned'); return [...o, { ...ns, leads: [] }, u] }
      setSections(update); setOriginalSections(update); setShowSectionModal(false)
    } catch (error) { console.error('❌ Create section failed:', error); alert('Sectie maken mislukt') }
  }

  const handleUpdateSection = async (sectionId, updates) => {
    try {
      await leadService.updateSection(sectionId, updates)
      const update = (prev) => prev.map(s => s.id === sectionId ? { ...s, ...updates } : s)
      setSections(update); setOriginalSections(update); setShowSectionModal(false)
    } catch (error) { console.error('❌ Update section failed:', error); alert('Sectie bijwerken mislukt') }
  }

  const handleDeleteSection = async (sectionId) => {
    if (!window.confirm('Sectie verwijderen?')) return
    try {
      await leadService.deleteSection(sectionId)
      const update = (prev) => { const d = prev.find(s => s.id === sectionId); const leads = d?.leads || []; return prev.filter(s => s.id !== sectionId).map(s => s.id === 'unassigned' ? { ...s, leads: [...leads, ...(s.leads || [])] } : s) }
      setSections(update); setOriginalSections(update); setShowSectionModal(false)
    } catch (error) { console.error('❌ Delete section failed:', error) }
  }

  const handleAddLead = async (leadData) => {
    try {
      const newLead = await leadService.createLeadWithSection(leadData, selectedSectionForLead, coachId)
      setSections(prev => prev.map(section => {
        if (section.id === selectedSectionForLead) return { ...section, leads: [newLead, ...(section.leads || []).filter(l => l.id !== newLead.id)] }
        return section
      }))
      setExpandedSections(prev => ({ ...prev, [selectedSectionForLead]: true }))
      setHighlightedLeadId(newLead.id)
      setTimeout(() => setHighlightedLeadId(null), 3000)
      loadActivityData(); setStatsRefreshKey(k => k + 1); setShowAddLead(false); setSelectedSectionForLead(null)
      // Prompt the coach to attribute the source while it's fresh.
      setLeadForSource(newLead)
    } catch (error) {
      console.error('❌ Add lead failed:', error)
      const msg = error?.message || error?.details || JSON.stringify(error)
      alert(`Lead toevoegen mislukt — ${msg}\n\ncoachId: ${coachId || '(leeg!)'}`)
    }
  }

  // ── Rapid-add modal callbacks: optimistisch de board-state bijwerken.
  const handleRapidAdded = (newLead, sectionId) => {
    if (!newLead || !sectionId) return
    setSections(prev => prev.map(s => s.id === sectionId
      ? { ...s, leads: [newLead, ...(s.leads || []).filter(l => l.id !== newLead.id)] }
      : s))
    setExpandedSections(prev => ({ ...prev, [sectionId]: true }))
    setStatsRefreshKey(k => k + 1)
  }
  const handleRapidRemoved = (leadId) => {
    if (!leadId) return
    setSections(prev => prev.map(s => ({ ...s, leads: (s.leads || []).filter(l => l.id !== leadId) })))
    setStatsRefreshKey(k => k + 1)
  }

  // ── Quick-add directly from the search bar when no match was found.
  //
  // - If the query starts with "@" we treat it as an Instagram handle (no
  //   first name yet) and stash it in the notes field for now.
  // - Otherwise the query becomes first_name.
  // - lead_source is hard-coded to "Instagram" and the lead is dropped into
  //   the first section whose title matches /gesprek.*insta/i (the
  //   "Gesprek insta" workflow). Falls back to the first available section
  //   if the user renames it.
  const findInstagramConversationSection = () => {
    const re = /gesprek.*insta|insta.*gesprek/i
    return sections.find(s => s.id !== 'unassigned' && re.test(s.title || ''))
        || sections.find(s => s.id !== 'unassigned')
  }
  // Lead-magnets workflow: matches "Lead magnets", "Lead magnet", "Magnets",
  // etc. — case-insensitive whole-name lookup so coach can rename loosely.
  // Genormaliseerde set van bestaande lead-namen/handles op het bord — gebruikt
  // door de snel-toevoegen modal om dubbele invoer te blokkeren.
  const getExistingLeadNames = () => {
    const s = new Set()
    const norm = (v) => (v || '').toString().trim().toLowerCase().replace(/^@+/, '')
    sections.forEach(sec => (sec.leads || []).forEach(l => {
      // Alleen op de VOLLEDIGE naam matchen (niet losse voornaam) + handle,
      // anders krijg je valse "bestaat al" bij verschillende mensen met
      // dezelfde voornaam.
      const full = `${l.first_name || ''} ${l.last_name || ''}`.trim()
      if (full) s.add(norm(full))
      if (l.instagram_handle) s.add(norm(l.instagram_handle))
    }))
    return s
  }

  const findLeadMagnetsSection = () => {
    const re = /lead\s*magnets?|^\s*magnets?\s*$/i
    return sections.find(s => s.id !== 'unassigned' && re.test(s.title || ''))
  }
  const handleQuickAddFromSearch = async () => {
    const q = (searchQuery || '').trim()
    if (!q) return
    const section = findInstagramConversationSection()
    if (!section) {
      alert('Geen sectie gevonden om de lead in te plaatsen.')
      return
    }
    const isHandle = q.startsWith('@')
    const handleClean = isHandle ? q.replace(/^@+/, '') : ''
    const leadData = {
      firstName: isHandle ? handleClean : q,
      source: 'Instagram',
      notes: isHandle ? `Instagram: @${handleClean}` : null,
      // Auto-attribute to the latest active outreach campaign so funnel
      // metrics tie back to a specific message variant. (campaign_id is the
      // old scrape_campaigns ref; outreach_campaign_id is the new column.)
      outreachCampaignId: activeCampaignId || null,
    }
    try {
      const newLead = await leadService.createLeadWithSection(leadData, section.id, coachId)
      setSections(prev => prev.map(s => {
        if (s.id === section.id) return { ...s, leads: [newLead, ...(s.leads || []).filter(l => l.id !== newLead.id)] }
        return s
      }))
      setExpandedSections(prev => ({ ...prev, [section.id]: true }))
      setHighlightedLeadId(newLead.id)
      setTimeout(() => setHighlightedLeadId(null), 3000)
      // Clear search + jump to the new card so the user sees it land.
      setSearchQuery('')
      setSearchResults([])
      setShowSearchResults(false)
      setTimeout(() => {
        const el = leadRefs.current?.[newLead.id]
        if (el?.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 250)
      loadActivityData()
      setStatsRefreshKey(k => k + 1)  // nieuwe lead → stat-bar direct bijwerken
      setLeadForSource(newLead)
    } catch (error) {
      console.error('❌ Quick add from search failed:', error)
      const msg = error?.message || error?.details || JSON.stringify(error)
      alert(`Lead toevoegen mislukt — ${msg}\n\ncoachId: ${coachId || '(leeg!)'}`)
    }
  }

  const handleLeadEdit = async (lead, section, updates) => {
    if (updates.previous_section_id !== undefined) {
      try {
        const { error } = await leadService.db.supabase.from('lead_section_items').update({ previous_section_id: updates.previous_section_id, previous_section_title: updates.previous_section_title, previous_section_color: updates.previous_section_color }).eq('lead_id', lead.id)
        if (error) throw error
        setSections(prev => prev.map(s => ({ ...s, leads: (s.leads || []).map(l => l.id === lead.id ? { ...l, ...updates } : l) })))
        return
      } catch (error) { console.error('❌ Update return section failed:', error); return }
    }
    
    if (updates.contacted_today_date !== undefined || updates.reply_count !== undefined) {
      let currentSectionId = null
      for (const sec of sections) { if ((sec.leads || []).some(l => l.id === lead.id)) { currentSectionId = sec.id; break } }
      if (!currentSectionId) { await leadService.updateLead(lead.id, updates, coachId); setStatsRefreshKey(k => k + 1); await loadBoard(false); return }

      // OPTIMISTISCHE restore bij een reactie op een lead in een stil-sectie.
      // Doel = de vorige sectie als die bekend is; anders val terug op de
      // "Gesprek insta"-sectie (het actieve gesprek). Zonder deze fallback bleef
      // een stille lead zónder previous_section_id staan (bv. dukkie99).
      const curSection = sections.find(s => s.id === currentSectionId)
      const isStaleReply = updates.reply_count !== undefined && curSection && isStaleTitle(curSection.title)
      let restoreTarget = null
      if (isStaleReply) {
        const prevValid = lead.previous_section_id && sections.some(s => s.id === lead.previous_section_id)
        restoreTarget = prevValid
          ? lead.previous_section_id
          : (findInstagramConversationSection()?.id || null)
      }
      // Nieuwe volgers → een +1 reactie betekent dat het gesprek begint: verplaats
      // de kaart direct naar "Gesprek insta" (in dezelfde actie).
      const isNieuweVolgersReply = updates.reply_count !== undefined
        && updates.reply_count > (lead.reply_count || 0)
        && currentSectionId === NIEUWE_VOLGERS_SECTION_ID
      if (!restoreTarget && isNieuweVolgersReply) {
        restoreTarget = findInstagramConversationSection()?.id || null
      }
      // Nieuwe regel: elke reactie (+1) reset de opvolg-teller direct naar 0 —
      // ook in de board-state, anders synct de card 'm terug naar de oude waarde.
      const replyReset = updates.reply_count !== undefined ? { followup_count: 0, last_followup_sent_at: null } : {}
      if (restoreTarget && restoreTarget !== currentSectionId) {
        setSections(prev => prev.map(s => {
          if (s.id === currentSectionId) return { ...s, leads: (s.leads || []).filter(l => l.id !== lead.id) }
          if (s.id === restoreTarget) return { ...s, leads: [{ ...lead, ...updates, ...replyReset }, ...(s.leads || []).filter(l => l.id !== lead.id)] }
          return s
        }))
        setExpandedSections(prev => ({ ...prev, [restoreTarget]: true }))
        setHighlightedLeadId(lead.id)
        setTimeout(() => setHighlightedLeadId(null), 2000)
      }

      try {
        const result = await leadService.updateLead(lead.id, updates, coachId)
        if (result.restored && result.restoredTo) {
          // Server restaureerde zelf (previous_section_id-pad) → plaats op de
          // juiste sectie + neem eventueel de gereset followup_count over.
          const restoredLead = { ...lead, ...updates, followup_count: result.followup_count }
          setSections(prev => prev.map(s => {
            const leads = (s.leads || []).filter(l => l.id !== lead.id)
            if (s.id === result.restoredTo.id) return { ...s, leads: [restoredLead, ...leads] }
            return { ...s, leads }
          }))
          setExpandedSections(prev => ({ ...prev, [result.restoredTo.id]: true }))
          setHighlightedLeadId(lead.id)
          setTimeout(() => setHighlightedLeadId(null), 2000)
        } else if (restoreTarget && restoreTarget !== currentSectionId) {
          // Server restaureerde niet (geen previous_section_id) → persisteer onze
          // fallback-verplaatsing zodat 'ie ook na reload op de juiste plek staat.
          try { await leadService.moveLeadToSection(lead.id, restoreTarget, 0, coachId) }
          catch (e) { console.error('❌ Fallback-restore persist mislukt:', e); await loadBoard(false) }
        } else {
          setSections(prev => prev.map(s => ({ ...s, leads: (s.leads || []).map(l => l.id === lead.id ? { ...l, ...updates, ...replyReset } : l) })))
        }
        setStatsRefreshKey(k => k + 1)  // bovenste stat-bar direct bijwerken
        loadActivityData()
      } catch (error) { console.error('❌ Update lead failed:', error); await loadBoard(false) }
      return
    }
    
    // Opvolg +1 vanuit een "3 dagen stil"-sectie → DIRECT naar "Follow up stil".
    // We bepalen dit op basis van de sectie waarin de kaart staat (section-param,
    // betrouwbaarder dan zoeken in de state) en verplaatsen OPTIMISTISCH (vóór de
    // netwerk-calls) zodat het meteen zichtbaar is.
    const isFollowupBump = updates.followup_count !== undefined && !!updates.last_followup_sent_at
    const moveToStil = isFollowupBump && followupStilSection && section
      && section.id !== followupStilSection.id && isThreeDaysSilentTitle(section.title)

    if (moveToStil) {
      setSections(prev => prev.map(s => {
        if (s.id === section.id) return { ...s, leads: (s.leads || []).filter(l => l.id !== lead.id) }
        if (s.id === followupStilSection.id) return { ...s, leads: [{ ...lead, ...updates }, ...(s.leads || []).filter(l => l.id !== lead.id)] }
        return s
      }))
      setExpandedSections(prev => ({ ...prev, [followupStilSection.id]: true }))
      setHighlightedLeadId(lead.id)
      setTimeout(() => setHighlightedLeadId(null), 2000)
    } else if (updates.followup_count !== undefined) {
      // Geen stil-move: werk de teller optimistisch bij in de sectie-state.
      // Zo herberekent een actieve per-sectie opvolg-filter direct → een lead
      // die niet meer aan het gekozen aantal voldoet verdwijnt meteen.
      setSections(prev => prev.map(s => ({
        ...s,
        leads: (s.leads || []).map(l => l.id === lead.id ? { ...l, ...updates } : l),
      })))
    } else if (updates.last_contacted_at !== undefined) {
      // DM-Run (Nieuwe volgers): markeer de lead optimistisch als gecontacteerd,
      // zodat de card-status én de "X van Y gedaan"-teller in de kolomheader
      // direct meelopen (board-state is de bron voor die teller).
      setSections(prev => prev.map(s => ({
        ...s,
        leads: (s.leads || []).map(l => l.id === lead.id ? { ...l, ...updates } : l),
      })))
    }

    try {
      await leadService.updateLead(lead.id, updates, coachId)
      if (moveToStil) await leadService.moveLeadToSection(lead.id, followupStilSection.id, 0, coachId)
    } catch (e) {
      console.error('❌ Follow-up update/verplaatsing mislukt:', e)
      await loadBoard(false) // herstel UI bij fout
    }
    if (updates.followup_count !== undefined) setStatsRefreshKey(k => k + 1)
    loadActivityData()
  }

  // Verplaats een lead naar een sectie via de dropdown op de card (alternatief
  // voor slepen — handig als de doelsectie niet in beeld staat). Spiegelt de
  // optimistische move uit onColumnDrop.
  // Is dit een positieve sale-sectie? (zelfde keywords als de omzet-stat, met
  // uitsluiting van verloren/no-show zodat die geen omzet-modal triggeren.)
  const isSaleSectionTitle = (title) => {
    const t = (title || '').toLowerCase()
    const SALE = ['sale', 'verkocht', 'klant', 'client', 'gewonnen', 'won', 'deal']
    const NEG = ['verloren', 'lost', 'no show', 'no-show', 'noshow', 'afgehaakt', 'geannuleerd', 'refund', 'afgewezen', 'geweigerd', 'call']
    return SALE.some(w => t.includes(w)) && !NEG.some(w => t.includes(w))
  }
  // Call afgewezen-sectie? → opent de reden-modal.
  const isRejectedSectionTitle = (title) => {
    const t = (title || '').toLowerCase()
    return ['afgewezen', 'geweigerd', 'rejected'].some(w => t.includes(w))
  }
  // Sale verloren-sectie? → opent de objectie-modal. (verloren/lost, maar niet
  // "afgewezen" — dat is de aparte call-afgewezen-flow.)
  const isSaleLostSectionTitle = (title) => {
    const t = (title || '').toLowerCase()
    return (t.includes('verloren') || t.includes('lost')) && !t.includes('afgewezen')
  }
  const leadFullName = (l) => `${l?.first_name || ''} ${l?.last_name || ''}`.trim() || (l?.instagram_handle ? `@${l.instagram_handle}` : 'deze lead')

  const isScheduledSectionTitle = (title) => {
    const t = (title || '').toLowerCase()
    const NEG = ['verloren', 'lost', 'no show', 'no-show', 'noshow', 'afgewezen', 'geweigerd']
    return ['sales call', 'ingepland', 'scheduled', 'booking', 'afspraak', 'meeting'].some(w => t.includes(w))
      && !NEG.some(w => t.includes(w))
  }

  const completePendingMove = async (callDate, callTime) => {
    if (!pendingScheduledMove) return
    const { lead, fromSectionId, targetSection } = pendingScheduledMove
    setPendingScheduledMove(null)
    try {
      await leadService.moveLeadToSection(lead.id, targetSection.id, 0, coachId, callDate || null, callTime || null)
      setSections(prev => prev.map(section => {
        if (section.id === fromSectionId) return { ...section, leads: (section.leads || []).filter(l => l.id !== lead.id) }
        if (section.id === targetSection.id) return { ...section, leads: [lead, ...(section.leads || []).filter(l => l.id !== lead.id)] }
        return section
      }))
      setExpandedSections(prev => ({ ...prev, [targetSection.id]: true }))
      setHighlightedLeadId(lead.id)
      setTimeout(() => setHighlightedLeadId(null), 2000)
      loadActivityData()
      leadService.getCallsZonderUitkomst().then(setGehoudenVragen)
    } catch (error) {
      console.error('❌ Move lead to scheduled section failed:', error)
      await loadBoard(true)
    }
  }

  // Antwoord op het label 'Gehouden?'. Het label gaat meteen weg; lukt het
  // opslaan niet, dan komt het terug en zeggen we waarom.
  const handleCallGehouden = async (leadId, vraag, gehouden) => {
    setGehoudenVragen(prev => {
      const rest = { ...prev }
      delete rest[leadId]
      return rest
    })
    const res = await leadService.zetCallGehouden(vraag.movementId, gehouden)
    if (!res?.success) {
      alert(res?.error || 'Opslaan mislukt')
      leadService.getCallsZonderUitkomst().then(setGehoudenVragen)
      return
    }
    setDueCalls(prev => prev.filter(d => d.movementId !== vraag.movementId))
    setStatsRefreshKey(k => k + 1)
  }

  // Betaling binnen bij een close die erop wachtte. De rij verdwijnt meteen uit
  // het tabblad; lukt het opslaan niet, dan zetten we 'm terug en zeggen we het.
  const handleBetalingBinnen = async (rij, gegevens) => {
    setWachtBetaling(prev => prev.filter(r => r.movement_id !== rij.movement_id))
    const res = await leadService.markSalePaid(rij.movement_id, gegevens)
    if (!res?.success) {
      setWachtBetaling(prev => (prev.some(r => r.movement_id === rij.movement_id) ? prev : [rij, ...prev]))
      alert(res?.error || 'Opslaan mislukt')
      return
    }
    // Opnieuw ophalen in plaats van gokken: wie alleen het bedrag vastlegde en
    // nog niet betaald kreeg, hoort gewoon in de lijst te blijven staan.
    leadService.getAwaitingPayment(coachId).then(setWachtBetaling).catch(() => {})
    setStatsRefreshKey(k => k + 1)
  }

  // Een close die op geld wachtte gaat toch niet door. De sale-verplaatsing
  // krijgt een reverted-stempel (telt niet meer als sale, geld valt uit het
  // betaalschema), de lead gaat naar Sale verloren en de objectie landt op die
  // nieuwe rij. Zo klopt de close rate én de objectie-verdeling achteraf.
  const handleSaleTerugdraaien = async (rij, reason) => {
    if (rij.verlenging) return // verlenging: geen lead te verplaatsen, loopt via Einde traject
    setWachtBetaling(prev => prev.filter(r => r.movement_id !== rij.movement_id))
    const res = await leadService.revertMovement(rij.movement_id)
    if (!res?.success) {
      setWachtBetaling(prev => (prev.some(r => r.movement_id === rij.movement_id) ? prev : [rij, ...prev]))
      alert(res?.error || 'Terugdraaien mislukt')
      return
    }
    const lead = sections.flatMap(s => s.leads || []).find(l => l.id === rij.lead_id)
      || { id: rij.lead_id, first_name: rij.lead_name || '' }
    const target = sections.find(s => s.id !== 'unassigned' && isSaleLostSectionTitle(s.title))
    if (target) {
      await handleMoveLeadToSection(lead, rij.to_section_id, target.id, true)
      if (reason) {
        try { await leadService.setMovementRejectionReason(rij.lead_id, reason) } catch (e) { console.error('Objectie opslaan mislukt:', e) }
      }
    } else {
      console.warn('Geen Sale verloren-sectie gevonden; sale is wel teruggedraaid')
      await loadBoard(false)
    }
    leadService.getAwaitingPayment(coachId).then(setWachtBetaling).catch(() => {})
    setStatsRefreshKey(k => k + 1)
  }

  // Openstaande-calls pop-up handmatig openen (ververst de lijst eerst).
  const openDueCalls = async () => {
    try {
      const schedIds = sections.filter(s => s.id !== 'unassigned' && isScheduledSectionTitle(s.title)).map(s => s.id)
      // true = ook de leads die nog nadenken en wiens datum nog niet bereikt
      // is. Bij het handmatig openen wil je élke openstaande call kunnen
      // afronden; bij het automatisch openen alleen wat vandaag speelt.
      const calls = schedIds.length ? await leadService.getDueScheduledCalls(schedIds, true) : []
      // De overige leads uit Sales Call: alleen wie ook op het bord staat (het
      // bord kan vrouwen verbergen), met de naam zoals de kaart hem toont.
      const opBord = new Map(sections.filter(s => schedIds.includes(s.id)).flatMap(s => (s.leads || []).map(l => [l.id, l])))
      setDueCalls(calls
        .filter(c => !c.overig || opBord.has(c.leadId))
        .map(c => (c.overig && !c.leadName ? { ...c, leadName: leadFullName(opBord.get(c.leadId)) } : c)))
      setWachtBetaling(await leadService.getAwaitingPayment(coachId))
    } catch (e) { console.warn('due calls open failed:', e?.message) }
    setShowDueCalls(true)
  }

  // Afhandeling van een openstaande call vanuit de pop-up (2-staps).
  //   sale / saleLost  → call gevoerd (call_happened=true) + verplaats naar de
  //                      sale- resp. sale-verloren-sectie (opent bedrag-/objectie-modal).
  //   noShow           → niet gevoerd + verplaats naar no-show-sectie.
  //   reschedule       → niet gevoerd + nieuwe ingeplande call (datum/tijd).
  // Een uitkomst die niet is opgeslagen mag niet stilletjes van het scherm
  // verdwijnen. De call is hierboven al uit de lijst gehaald voor een vlotte
  // reactie; lukt het schrijven niet, dan zetten we hem terug en zeggen we
  // waarom. Zonder dit lijkt de klik te werken en staat de call na een
  // herlaadbeurt gewoon weer open — precies hoe de pop-up bleef terugkomen.
  // Geeft true als het goed ging.
  const meldMislukt = (res, dc) => {
    if (res?.success) return true
    setDueCalls(prev => (prev.some(d => d.leadId === dc.leadId) ? prev : [...prev, dc]))
    alert(res?.error || 'Opslaan mislukt')
    return false
  }

  const handleDueCallOutcome = async (dc, kind, extra = {}) => {
    // Op lead, niet op movement: een lead zonder call-rij heeft geen movementId.
    setDueCalls(prev => prev.filter(d => d.leadId !== dc.leadId))
    const lead = (sections.find(s => s.id === dc.sectionId)?.leads || []).find(l => l.id === dc.leadId)
      || { id: dc.leadId, first_name: dc.leadName || '' }
    try {
      if (kind === 'reschedule') {
        const resVerpl = await leadService.rescheduleScheduledCall(dc.movementId, {
          leadId: dc.leadId, leadName: dc.leadName, sectionId: dc.sectionId, sectionTitle: dc.sectionTitle,
          callDate: extra.callDate || null, callTime: extra.callTime || null, coachId,
        })
        meldMislukt(resVerpl, dc)
        return
      }
      if (kind === 'afgezegd') {
        // Lead heeft de call afgezegd → call annuleren (telt niet als no-show)
        // en terug naar "Call voorgesteld" zodat je 'm opnieuw kunt inplannen.
        const resAfg = dc.movementId ? await leadService.cancelScheduledCall(dc.movementId, extra.reason || null) : { success: true }
        if (!meldMislukt(resAfg, dc)) return
        const proposed = sections.find(s => s.id !== 'unassigned' && /voorgesteld|voorstel/i.test(s.title || ''))
        if (proposed) await handleMoveLeadToSection(lead, dc.sectionId, proposed.id)
        setStatsRefreshKey(k => k + 1)
        return
      }
      if (kind === 'thinking') {
        // Lead denkt na: call telt als gevoerd, lead blijft waar hij staat en
        // komt op de gekozen datum terug in de pop-up.
        const res = await leadService.markCallThinking(dc.movementId, extra.followupDate || null)
        if (!meldMislukt(res, dc)) return
        setStatsRefreshKey(k => k + 1)
        return
      }
      const happened = (kind === 'sale' || kind === 'saleLost')
      // Geen call-rij (lead zonder datum in Sales Call gezet): niets te markeren, alleen verplaatsen.
      const resUitkomst = dc.movementId ? await leadService.resolveScheduledCall(dc.movementId, happened) : { success: true }
      if (!meldMislukt(resUitkomst, dc)) return
      let target = null
      if (kind === 'sale') target = sections.find(s => s.id !== 'unassigned' && isSaleSectionTitle(s.title))
      else if (kind === 'saleLost') target = sections.find(s => s.id !== 'unassigned' && isSaleLostSectionTitle(s.title))
      else if (kind === 'noShow') target = sections.find(s => s.id !== 'unassigned' && /no.?show/i.test(s.title || ''))
      // De call-lijst vraagt het bedrag / de objectie meteen zelf; dan hoeft
      // het losse venster er niet overheen te komen.
      const metBedrag = kind === 'sale' && extra.sale
      const alGevraagd = !!metBedrag || kind === 'saleLost'
      if (target) await handleMoveLeadToSection(lead, dc.sectionId, target.id, alGevraagd)
      else console.warn('Geen doel-sectie gevonden voor uitkomst:', kind)
      if (metBedrag) {
        // Ook zonder bedrag opslaan: bij "ja, betaling later" is er niets om te
        // tellen, maar moet de sale-rij wel weten dat het geld nog moet komen.
        const { value, paymentType, durationMonths, partnerSharePct, reservation, saleKind, challenge, paymentReceived } = extra.sale
        try {
          await leadService.setMovementOrderValue(
            dc.leadId, value ?? null, paymentType, durationMonths, partnerSharePct, reservation,
            { saleKind, challenge, paymentReceived },
          )
        } catch (e) { console.error('Omzet opslaan mislukt:', e) }
      }
      // Objectie pas ná de verplaatsing: hij landt op de laatste movement-rij.
      if (kind === 'saleLost' && extra.reason && target) {
        try { await leadService.setMovementRejectionReason(dc.leadId, extra.reason) } catch (e) { console.error('Objectie opslaan mislukt:', e) }
      }
      setStatsRefreshKey(k => k + 1)
    } catch (e) { console.error('due call outcome failed:', e) }
    finally { leadService.getCallsZonderUitkomst().then(setGehoudenVragen) }
  }

  // `zonderVenster`: bedrag of objectie is al gevraagd (bv. in de call-lijst),
  // dus het losse sale- / sale-verloren-venster hoeft er niet nog eens overheen.
  const handleMoveLeadToSection = async (lead, fromSectionId, targetSectionId, zonderVenster = false) => {
    if (!targetSectionId || targetSectionId === fromSectionId) return
    const targetSectionObj = sections.find(s => s.id === targetSectionId)
    if (targetSectionObj && isScheduledSectionTitle(targetSectionObj.title)) {
      setPendingScheduledMove({ lead, fromSectionId, targetSection: targetSectionObj })
      setCallDateInput(new Date().toISOString().split('T')[0])
      setCallTimeInput(new Date().toTimeString().slice(0, 5))
      return
    }
    try {
      await leadService.moveLeadToSection(lead.id, targetSectionId, 0, coachId)
      setSections(prev => prev.map(section => {
        if (section.id === fromSectionId) return { ...section, leads: (section.leads || []).filter(l => l.id !== lead.id) }
        if (section.id === targetSectionId) return { ...section, leads: [lead, ...(section.leads || []).filter(l => l.id !== lead.id)] }
        return section
      }))
      setExpandedSections(prev => ({ ...prev, [targetSectionId]: true }))
      setHighlightedLeadId(lead.id)
      setTimeout(() => setHighlightedLeadId(null), 2000)
      loadActivityData()
      const tgt = sections.find(s => s.id === targetSectionId)
      if (tgt && isSaleSectionTitle(tgt.title) && !zonderVenster) setSaleModalLead({ id: lead.id, name: leadFullName(lead) })
      // Call afgewezen → open de reden-modal.
      if (tgt && isRejectedSectionTitle(tgt.title)) setRejectionLead({ id: lead.id, name: leadFullName(lead) })
      // Sale verloren → open de objectie-modal.
      if (tgt && isSaleLostSectionTitle(tgt.title) && !zonderVenster) setSaleLostLead({ id: lead.id, name: leadFullName(lead) })
      // Call voorgesteld → open de bericht-modal (zelfde gedrag als drag-drop,
      // dat op mobiel via de dropdown niet gebeurde).
      const tt = (tgt?.title || '').toLowerCase()
      const isProposalMove = (tt.includes('voorgesteld') || tt.includes('voorstel'))
        && !tt.includes('verloren') && !tt.includes('lost')
      if (isProposalMove) setLeadForProposal(lead)
    } catch (error) {
      console.error('❌ Move lead via dropdown failed:', error)
      await loadBoard(false)
    }
  }

  const handleLeadDelete = async (lead) => {
    if (!window.confirm('Lead verwijderen?')) return
    try {
      await leadService.deleteLead(lead.id)
      setSections(prev => prev.map(section => ({ ...section, leads: (section.leads || []).filter(l => l.id !== lead.id) })))
      loadActivityData()
      setStatsRefreshKey(k => k + 1)
    } catch (error) { console.error('❌ Delete failed:', error); await loadBoard(false) }
  }

  const toggleSectionExpansion = (sectionId) => setExpandedSections(prev => ({ ...prev, [sectionId]: !prev[sectionId] }))

  const getVisibleLeads = (section) => {
    const sorted = getSortedLeads(section)
    const isExpanded = expandedSections[section.id]
    return (isExpanded || sorted.length <= MAX_VISIBLE_LEADS) ? sorted : sorted.slice(0, MAX_VISIBLE_LEADS)
  }

  // Search bar is now inline in the toolbar — renderSearchBar removed

  // ========================================
  // RENDER: LEAD CARD WRAPPER — PRESERVED
  // ========================================
  const renderLeadCard = (lead, section) => {
    const qualScore = [lead.qual_goal_checked, lead.qual_pain_checked, lead.qual_urgency_checked, lead.qual_open_checked].filter(Boolean).length
    const isCallReady = qualScore >= 3
    let cardShadow = 'none'
    if (highlightedLeadId === lead.id) cardShadow = `0 0 0 2px ${section.color}, 0 0 15px ${section.color}40`
    else if (isCallReady) cardShadow = '0 0 0 1px #D4AF37'
    const gehoudenVraag = isScheduledSectionTitle(section.title) ? gehoudenVragen[lead.id] : null
    const gehoudenKnop = (accent) => ({
      minHeight: isMobile ? 40 : 30, minWidth: 52, padding: '0 0.75rem', borderRadius: 8,
      background: accent ? '#10b981' : 'transparent',
      border: accent ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.3)',
      color: '#fff', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit',
    })

    return (
      <div key={lead.id} ref={(el) => { leadRefs.current[lead.id] = el }} style={{ transition: 'all 0.2s ease', borderRadius: isMobile ? '10px' : '12px', boxShadow: cardShadow }}>
        <KanbanCard
          lead={lead} sectionColor={section.color} isMobile={isMobile}
          toolSoort={toolSoorten[lead.id]}
          onDragStart={(e) => onLeadDragStart(e, lead, section.id)}
          onEdit={(updates) => handleLeadEdit(lead, section, updates)}
          onDelete={() => handleLeadDelete(lead)}
          sections={sections} currentSectionId={section.id}
          onMoveToSection={(targetSectionId) => handleMoveLeadToSection(lead, section.id, targetSectionId)}
          sectionTitle={section.title}
          onSalesCallClick={(lead) => setSalesCallLead(lead)}
          coachId={coachId} db={db} onRefresh={loadBoard}
          onMagnetAttached={handleMagnetAttachedForLead}
          activeCampaign={runCampaign || ((section.title || '').trim() === '📨 DM vandaag' ? standaardCampagne : null)}
          verbergNaam={namenVerborgen}
          uitgesteld={uitgesteldLeads.has(lead.id)}
        />
        {gehoudenVraag && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
            marginTop: 4, padding: '0.35rem 0.5rem 0.35rem 0.75rem', borderRadius: 10,
            background: 'rgba(249,115,22,0.14)', border: '1px solid rgba(249,115,22,0.55)',
          }}>
            <span style={{ color: '#f97316', fontSize: '0.8rem', fontWeight: 800 }}>Gehouden?</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" style={gehoudenKnop(true)} onClick={() => handleCallGehouden(lead.id, gehoudenVraag, true)}>Ja</button>
              <button type="button" style={gehoudenKnop(false)} onClick={() => handleCallGehouden(lead.id, gehoudenVraag, false)}>Nee</button>
            </div>
          </div>
        )}
      </div>
    )
  }

  // ========================================
  // RENDER: KANBAN COLUMNS — STYLING UPGRADED
  // ========================================
  // Teller per sectie: wat de filter doorlaat. Een gesloten sectie heeft haar
  // leads niet geladen; daar komt het aantal uit de database (zonder filter).
  const telLeads = (s) => s.gesloten ? (s.leadCount || 0) : getSortedLeads(s).length

  // Telefoon: sectie-slider in de kolomkop; de gekozen sectie in het midden schuiven.
  const sliderRef = useRef(null)
  // De kolom (en dus de slider) wordt per sectie opnieuw opgebouwd: zonder
  // animatie en vóór het tekenen in positie zetten, anders springt hij van 0 terug.
  useLayoutEffect(() => {
    const doos = sliderRef.current
    const knop = doos?.querySelector('[data-slider-actief="1"]')
    if (!doos || !knop) return
    doos.scrollLeft = Math.max(0, knop.offsetLeft - doos.clientWidth / 2 + knop.clientWidth / 2)
  }, [activeMobileSectionId, isMobile])
  const opvolgAantal = isMobile ? sections.reduce((n, sec) => n + (sec.leads || []).filter(l => opvolgStatus(l, sec.title, toolSoorten[l.id])).length, 0) : 0

  const renderKanbanColumns = (isFullscreenView = false) => {
    // Mobiel: kolom vult de volle breedte en je ziet één stage tegelijk (switcher
    // hierboven). Desktop: horizontale scroll van alle kolommen zoals voorheen.
    const colW = isMobile ? '100%' : (isFullscreenView ? '350px' : '320px')
    const mobileSecId = (isMobile && sections.length)
      ? (sections.some(s => s.id === activeMobileSectionId) ? activeMobileSectionId : sections[0].id)
      : null
    const renderList = isMobile ? sections.filter(s => s.id === mobileSecId) : sections
    return (
      <>
        {isMobile && sections.length > 1 && isFullscreenView && (
          <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch', marginBottom: 2, paddingBottom: 8 }}>
            <div style={{ display: 'inline-flex', background: '#161616', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, overflow: 'hidden' }}>
              {sections.map((s, i) => {
                const active = s.id === mobileSecId
                const n = telLeads(s)
                return (
                  <button key={s.id} onClick={() => setActiveMobileSectionId(s.id)} style={{
                    flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6,
                    minHeight: 40, padding: '0 0.8rem', border: 'none',
                    borderLeft: i === 0 ? 'none' : '1px solid rgba(255,255,255,0.1)',
                    background: active ? `${s.color}26` : 'transparent',
                    color: active ? s.color : 'rgba(255,255,255,0.6)',
                    fontSize: '0.72rem', fontWeight: 800, whiteSpace: 'nowrap', cursor: 'pointer',
                    touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                  }}>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
                    {s.title}
                    <span style={{ fontSize: '0.64rem', fontWeight: 800, opacity: 0.7 }}>{n}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <div
          style={{ display: 'flex', gap: '0.75rem', overflowX: isMobile ? 'visible' : 'auto', paddingBottom: '0.75rem', WebkitOverflowScrolling: 'touch' }}>
        {renderList.map((section) => {
          const isExpanded = expandedSections[section.id]
          // De teller toont het aantal leads dat de actieve filter doorstaat
          // (bv. "hoeveel met x opvolg"). Zonder filter = gewoon alle leads.
          const sortedLeads = getSortedLeads(section)
          const totalLeads = telLeads(section)
          const visibleLeads = (isExpanded || totalLeads <= MAX_VISIBLE_LEADS) ? sortedLeads : sortedLeads.slice(0, MAX_VISIBLE_LEADS)
          const hasMore = totalLeads > MAX_VISIBLE_LEADS
          const isUnassigned = section.id === 'unassigned'
          const isBeingDragged = draggedSection?.id === section.id
          const isSectionDrop = dragOverForSection === section.id
          const isLeadDrop = dragOverSectionId === section.id
          const contactedCount = getContactedTodayCount(section)
          // DM-Run voortgang — alleen in de "Nieuwe volgers"-kolom.
          const isNieuweVolgers = section.id === NIEUWE_VOLGERS_SECTION_ID
          const dmTotal = (isNieuweVolgers && !section.gesloten) ? (section.leads || []).length : 0
          const dmDoneCount = isNieuweVolgers ? (section.leads || []).filter(l => l.last_contacted_at).length : 0

          return (
            <div key={section.id}
              onDragOver={(e) => onColumnDragOver(e, section)}
              onDragLeave={onColumnDragLeave}
              onDrop={(e) => onColumnDrop(e, section)}
              style={{
                minWidth: colW, maxWidth: colW,
                background: isMobile ? '#000' : '#0a0a0a',
                border: isMobile ? 'none' : isSectionDrop ? `2px dashed ${section.color}` : isLeadDrop ? `2px solid ${section.color}` : `1px solid rgba(255,255,255,0.06)`,
                borderRadius: isMobile ? 0 : '12px',
                display: 'flex', flexDirection: 'column', flexShrink: 0,
                transition: 'all 0.2s ease',
                opacity: isBeingDragged ? 0.5 : 1,
                transform: 'translateZ(0)',
                overflow: 'hidden'
              }}
            >
              {/* Section Header — compact, flush */}
              <div style={{
                // Telefoon: de slider vult de kop helemaal, zonder rand ertussen.
                padding: isMobile ? 0 : '0.5rem 0.75rem',
                borderBottom: `2px solid ${section.color}`,
                display: 'flex', alignItems: isMobile ? 'stretch' : 'center', gap: isMobile ? 0 : '0.375rem'
              }}>
                {!isUnassigned && !isMobile && (
                  <div draggable onDragStart={(e) => onGripDragStart(e, section)} onDragEnd={onGripDragEnd}
                    style={{ color: 'rgba(255,255,255,0.2)', cursor: 'grab', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                    <GripVertical size={13} />
                  </div>
                )}
                {/* Telefoon: de kop is de sectie-slider (zelfde stijl als de slider eerst). */}
                {isMobile && (
                  <div ref={sliderRef} style={{ flex: 1, minWidth: 0, overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', position: 'relative' }}>
                    <div style={{ display: 'inline-flex', height: '100%', minHeight: 46, background: '#161616' }}>
                      {sections.map((s, i) => {
                        const actief = s.id === section.id
                        return (
                          <div key={s.id} data-slider-actief={actief ? '1' : undefined} style={{
                            flexShrink: 0, display: 'inline-flex', alignItems: 'center',
                            borderLeft: i === 0 ? 'none' : '1px solid rgba(255,255,255,0.1)',
                            background: actief ? `${s.color}26` : 'transparent',
                          }}>
                          <button onClick={() => setActiveMobileSectionId(s.id)} style={{
                            flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6,
                            alignSelf: 'stretch', minHeight: 46, padding: actief && sectieLabels[s.id] ? '0 0.35rem 0 0.9rem' : '0 0.9rem', border: 'none',
                            background: 'transparent',
                            color: actief ? s.color : 'rgba(255,255,255,0.6)',
                            fontSize: '0.8rem', fontWeight: 800, whiteSpace: 'nowrap', cursor: 'pointer', fontFamily: 'inherit',
                            touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                          }}>
                            <span style={{ width: 7, height: 7, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
                            {s.title}
                            <span style={{ fontSize: '0.64rem', fontWeight: 800, opacity: 0.7 }}>{telLeads(s)}</span>
                          </button>
                          {actief && sectieLabels[s.id] && (
                            <button type="button" data-gino-knop onClick={(e) => { const a = e.currentTarget.getBoundingClientRect(); setLabelOpen(o => (o?.id === s.id ? null : { id: s.id, anker: a })) }}
                              title="Bericht van Gino" aria-label="Bericht van Gino openen" aria-expanded={labelOpen?.id === s.id}
                              style={{ width: 26, height: 26, marginRight: 6, padding: 0, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: `${s.color}22`, border: `1px solid ${s.color}66`, borderRadius: 6, cursor: 'pointer', touchAction: 'manipulation' }}>
                              <Sparkles size={13} strokeWidth={2.6} color={s.color} />
                            </button>
                          )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
                {/* Telefoon: opvolg-teller (gouden bolletje), tik = alleen wie je vandaag opvolgt. */}
                {isMobile && (opvolgAantal > 0 || alleenOpvolgen) && (
                  <button onClick={() => setAlleenOpvolgen(v => !v)} aria-pressed={alleenOpvolgen}
                    title={alleenOpvolgen ? 'Toon weer alle leads' : 'Toon alleen wie je vandaag moet opvolgen'}
                    style={{
                      alignSelf: 'stretch', padding: '0 0.75rem', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6,
                      // Geen kader; aan = goudachtige achtergrond over de volle hoogte van de kop.
                      background: alleenOpvolgen ? 'rgba(255,215,0,0.18)' : 'transparent', border: 'none', borderRadius: 0,
                      color: '#fff', fontSize: '0.85rem', fontWeight: 900, fontVariantNumeric: 'tabular-nums',
                      cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                    }}>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#FFD700', boxShadow: '0 0 6px rgba(255,215,0,0.6)' }} />
                    {opvolgAantal}
                  </button>
                )}
                {/* Icoon per sectie (zelfde als de stat erboven); anders de stip. */}
                {!isMobile && (() => {
                  const { Icon } = sectieIcoon(section.title)
                  return Icon
                    ? <Icon size={14} strokeWidth={2.6} color={section.color} style={{ flexShrink: 0 }} />
                    : <div style={{ width: '7px', height: '7px', borderRadius: '50%', background: section.color, flexShrink: 0 }} />
                })()}
                {!isMobile && <h3 style={{
                  fontSize: isMobile ? '0.75rem' : '0.8rem', fontWeight: '700',
                  color: section.color, margin: 0,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  flex: 1, display: 'flex', alignItems: 'center', gap: '0.3rem'
                }}>
                  {sectieIcoon(section.title).titel}
                </h3>}

                {/* Count */}
                {!isMobile && <span style={{
                  fontSize: '0.6rem', fontWeight: '800', color: section.color, opacity: 0.8,
                  minWidth: '16px', textAlign: 'center'
                }}>
                  {totalLeads}
                </span>}

                {/* Bericht van Gino (ook na wegklikken) opnieuw openen. Telefoon: in de slider-tab. */}
                {sectieLabels[section.id] && !isMobile && (
                  <button type="button" data-gino-knop onClick={(e) => { const a = e.currentTarget.getBoundingClientRect(); setLabelOpen(o => (o?.id === section.id ? null : { id: section.id, anker: a })) }} title="Bericht van Gino" aria-label="Bericht van Gino openen" aria-expanded={labelOpen?.id === section.id}
                    style={{ width: 22, height: 22, padding: 0, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: `${section.color}22`, border: `1px solid ${section.color}66`, borderRadius: 6, cursor: 'pointer', touchAction: 'manipulation' }}>
                    <Sparkles size={12} strokeWidth={2.6} color={section.color} />
                  </button>
                )}

                {/* DM-Run voortgang — "X van Y gedaan", alleen bij Nieuwe volgers */}
                {isNieuweVolgers && dmTotal > 0 && (
                  <span style={{
                    fontSize: '0.4rem', fontWeight: 800, letterSpacing: '0.08em',
                    textTransform: 'uppercase', color: section.color, opacity: 0.2,
                    flexShrink: 0, whiteSpace: 'nowrap',
                  }}>
                    {dmDoneCount} van {dmTotal} gedaan
                  </span>
                )}

                {/* Contacted today count */}
                {contactedCount > 0 && (
                  <span style={{
                    display: 'flex', alignItems: 'center', gap: '2px',
                    fontSize: '0.5rem', fontWeight: '700', color: '#9ca3af',
                    opacity: 0.6
                  }}>
                    <CheckCircle size={8} />{contactedCount}
                  </span>
                )}

                {/* Actions */}
                {!isUnassigned && !isMobile && (
                  <button onClick={() => { setSelectedSection(section); setShowSectionModal(true) }}
                    style={{ width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '5px', color: 'rgba(255,255,255,0.25)', cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
                    <Settings size={11} />
                  </button>
                )}
                {!isMobile && (
                <button onClick={() => { setShowSearchResults(false); setSelectedSectionForLead(section.id); setShowAddLead(true) }}
                  style={{ width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: `${section.color}10`, border: `1px solid ${section.color}25`, borderRadius: '5px', color: section.color, cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
                  <Plus size={11} />
                </button>
                )}
              </div>

              {/* Links/Rechts-knoppen zijn weg (4 dec 2026): kolommen verplaats je aan het handvat. */}

              {sectieLabels[section.id] && <SectieLabel label={sectieLabels[section.id]} kleur={section.color} />}

              {/* Leads */}
              <div style={{
                padding: '0.5rem', flex: 1, overflowY: 'auto',
                display: 'flex', flexDirection: 'column', gap: '0.5rem',
                minHeight: isFullscreenView ? '300px' : '200px',
                maxHeight: isExpanded ? 'none' : (isFullscreenView ? '500px' : (isMobile ? '600px' : 'max(400px, calc(100vh - 310px))'))
              }}>
                {section.gesloten ? (
                  // Grote sectie: niet standaard geladen. Leads die je in deze
                  // sessie hierheen sleepte of via zoeken opende staan erboven.
                  <>
                    {sortedLeads.map(lead => renderLeadCard(lead, section))}
                    <button onClick={() => openSectie(section.id)} disabled={sectieLaden === section.id}
                      style={{ padding: '0.75rem', background: `${section.color}10`, border: `1px solid ${section.color}35`, borderRadius: '8px', color: section.color, cursor: sectieLaden === section.id ? 'progress' : 'pointer', fontSize: '0.75rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', minHeight: '40px', touchAction: 'manipulation' }}>
                      {sectieLaden === section.id
                        ? <><span style={{ width: 12, height: 12, border: '2px solid rgba(255,255,255,0.15)', borderTopColor: section.color, borderRadius: '50%', animation: 'kbSpin 0.8s linear infinite', display: 'inline-block' }} /> Laden…</>
                        : <><Eye size={13} /> Open sectie ({section.leadCount})</>}
                    </button>
                    <div style={{ textAlign: 'center', color: 'rgba(255,255,255,0.3)', fontSize: '0.65rem' }}>Zoek een lead via de zoekbalk</div>
                  </>
                ) : totalLeads === 0 ? (
                  <div style={{ padding: '1.5rem 0.75rem', textAlign: 'center', color: 'rgba(255,255,255,0.15)', fontSize: '0.7rem' }}>Geen leads</div>
                ) : (
                  <>
                    {(() => {
                      const isDmVandaag = /DM vandaag/i.test(section.title || '')
                      if (!isDmVandaag) return visibleLeads.map(lead => renderLeadCard(lead, section))
                      const antwoordde = visibleLeads.filter(l => {
                        const taggedAt = dmVandaagTagTijden[l.id]
                        return taggedAt && l.last_touched && new Date(l.last_touched) > new Date(taggedAt)
                      })
                      const rest = visibleLeads.filter(l => !antwoordde.some(a => a.id === l.id))
                      const callVoorgesteldSec = sections.find(s => /voorgesteld|voorstel/i.test(s.title || '') && !/verloren|lost/i.test(s.title || ''))
                      return (
                        <>
                          {antwoordde.length > 0 && (
                            <>
                              <div style={{ color: '#fff', fontWeight: 900, fontSize: '0.78rem', letterSpacing: '-0.01em', padding: '0.25rem 0 0.3rem', borderBottom: '2px solid rgba(255,255,255,0.25)', marginBottom: '0.35rem' }}>
                                Antwoordde ({antwoordde.length})
                              </div>
                              {antwoordde.map(lead => (
                                <div key={lead.id}>
                                  {renderLeadCard(lead, section)}
                                  {callVoorgesteldSec && (
                                    <button
                                      type="button"
                                      onClick={() => handleMoveLeadToSection(lead, section.id, callVoorgesteldSec.id)}
                                      style={{ width: '100%', marginTop: 4, padding: '0.4rem 0.75rem', background: 'rgba(255,215,0,0.12)', border: '1px solid rgba(255,215,0,0.4)', borderRadius: 8, color: '#FFD700', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontFamily: 'inherit', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}
                                    >
                                      <Phone size={12} /> Call voorgesteld
                                    </button>
                                  )}
                                </div>
                              ))}
                            </>
                          )}
                          {rest.map(lead => renderLeadCard(lead, section))}
                        </>
                      )
                    })()}
                    {hasMore && (
                      <button onClick={() => toggleSectionExpansion(section.id)}
                        style={{ padding: '0.4rem', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '6px', color: section.color, cursor: 'pointer', fontSize: '0.7rem', fontWeight: '600', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem', minHeight: '32px', touchAction: 'manipulation' }}>
                        {isExpanded ? <><ChevronUp size={13} /> Minder</> : <><ChevronDown size={13} /> +{totalLeads - MAX_VISIBLE_LEADS} meer</>}
                      </button>
                    )}
                    {/* Geopende grote sectie weer dichtklappen: scheelt geheugen en scrollen. */}
                    {geopendRef.current.has(section.id) && (
                      <button onClick={() => sluitSectie(section.id)}
                        style={{ padding: '0.4rem', background: 'transparent', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '6px', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', fontSize: '0.7rem', fontWeight: '600', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem', minHeight: '32px', touchAction: 'manipulation' }}>
                        <EyeOff size={13} /> Sectie sluiten
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )
        })}
        </div>
      </>
    )
  }

  // ========================================
  // LOADING
  // ========================================
  // Board-loader: alleen het board-gebied toont een spinner tijdens het laden,
  // zodat de bovenbalk (stats + zoekbalk) DIRECT zichtbaar is en je meteen kunt
  // zoeken — i.p.v. de hele pagina achter één spinner te verbergen.
  const boardLoader = (
    <div style={{ minHeight: '300px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: '36px', height: '36px', border: '2px solid rgba(255,255,255,0.06)', borderTopColor: '#10b981', borderRadius: '50%', animation: 'kbSpin 0.8s linear infinite' }} />
    </div>
  )

  // Inhoud van het zoekveld: op telefoon een eigen rij, op desktop in de balk.
  const zoekInhoud = (
    <>
      <Search size={isMobile ? 20 : 12} strokeWidth={isMobile ? 2.8 : 2} color={searchQuery ? '#10b981' : isMobile ? '#fff' : 'rgba(255,255,255,0.2)'} style={{ flexShrink: 0 }} />
      <input ref={searchInputRef} type="text" value={searchQuery}
        onChange={(e) => handleSearch(e.target.value)}
        onFocus={() => searchQuery && setShowSearchResults(true)}
        placeholder={isMobile ? 'Zoek op naam of Instagram...' : 'Zoek op naam, Instagram, email...'}
        // Telefoon (19 nov 2026, Kersten): groot en dik wit. 16 px voorkomt ook dat
        // iOS inzoomt zodra je het veld aantikt.
        style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontSize: isMobile ? '1.05rem' : '0.75rem', fontWeight: isMobile ? 800 : undefined, letterSpacing: isMobile ? '-0.01em' : undefined, fontFamily: 'inherit', minWidth: 0, height: isMobile ? 48 : undefined }} />
      {searchQuery && (
        <button onClick={() => { setSearchQuery(''); setSearchResults([]); setShowSearchResults(false) }} aria-label="Zoekveld leegmaken"
          style={isMobile
            ? { flexShrink: 0, width: 40, height: 40, padding: 0, background: 'rgba(255,255,255,0.12)', border: 'none', borderRadius: 12, color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }
            : { padding: '2px', background: 'rgba(255,255,255,0.06)', border: 'none', borderRadius: '3px', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
          <X size={isMobile ? 22 : 10} strokeWidth={isMobile ? 3 : 2} />
        </button>
      )}
    </>
  )

  const showSaveBar = hasUnsavedChanges()

  // ========================================
  // MAIN RENDER
  // ========================================
  // Eén balk met knoppen (desktop: met zoekveld). Telefoon: rechts van ‹ Vandaag ›,
  // schuift opzij als hij niet past.
  const knoppenBalk = (
            <>
            {/* Eén balk: (desktop) zoekveld + gelijke vierkante knoppen + periode,
                Stats en Ads, met één rand eromheen en lijnen ertussen. Dichte
                achtergrond: er zit geen container meer omheen, en vastgepind
                schuift de balk over de kaarten heen. */}
            <div style={{
              display: 'inline-flex', alignItems: 'center',
              ...(isMobile ? { flexShrink: 0 } : { flex: 1, minWidth: 0 }),
              background: isMobile ? 'transparent' : '#141414',
              border: isMobile ? 'none' : '1px solid rgba(255,255,255,0.12)',
              borderRadius: 10, overflow: 'hidden',
            }}>
            {!isMobile && (<>
            <div style={{ flex: 1, minWidth: 120, display: 'flex', alignItems: 'center', gap: '0.35rem', alignSelf: 'stretch', padding: '0 0.7rem' }}>
              {zoekInhoud}
            </div>
            <span style={{ width: 1, alignSelf: 'stretch', background: 'rgba(255,255,255,0.1)' }} />
            </>)}
            {/* Content van vandaag (reel, foto, stories, magnets) als ring. */}
            <ContentChecklist supabase={leadService?.db?.supabase} isMobile={isMobile} />
            <span style={{ width: 1, alignSelf: 'stretch', background: 'rgba(255,255,255,0.1)' }} />
            <DMBibleModal triggerVariant="inline" isMobile={isMobile} db={db} coachId={coachId} />
            <span style={{ width: 1, alignSelf: 'stretch', background: 'rgba(255,255,255,0.1)' }} />

            {/* Openstaande calls — opent de afhandel-pop-up (2-staps). */}
            <button
              onClick={openDueCalls}
              title="Openstaande calls afhandelen"
              style={{
                position: 'relative',
                width: 34, height: 34, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'transparent', border: 'none',
                color: dueCalls.some(c => !c.toekomstig && !c.overig) ? '#FFD700' : 'rgba(255,255,255,0.65)',
                cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}
            >
              <Phone size={16} />
              {/* De badge telt alleen wat om actie vraagt; de calls die nog
                  moeten komen staan wel in de lijst maar zijn geen alarm. */}
              {dueCalls.filter(c => !c.toekomstig && !c.overig).length > 0 && (
                <span style={{ position: 'absolute', top: 2, right: 2, minWidth: 14, height: 14, background: '#ef4444', color: '#fff', borderRadius: 7, padding: '0 3px', fontSize: '0.52rem', fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{dueCalls.filter(c => !c.toekomstig).length}</span>
              )}
            </button>

            {/* De prioriteit-knop (vlam) staat nu in het filtervenster, samen
                met de andere filters. */}

            <span style={{ width: 1, alignSelf: 'stretch', background: 'rgba(255,255,255,0.1)' }} />

            {/* Start campagne — kies een outreach-campagne; daarna krijgt elke
                card een campagne-DM-knop. Paars = actief. */}
            <button
              onClick={() => runCampaign ? setRunCampaign(null) : setShowCampaignModal(true)}
              title={runCampaign ? `Campagne "${runCampaign.name}" stoppen` : 'Start een outreach-campagne'}
              style={{
                width: 34, height: 34, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: runCampaign ? 'rgba(168,85,247,0.22)' : 'transparent',
                border: 'none',
                color: runCampaign ? '#a855f7' : 'rgba(255,255,255,0.65)',
                cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}
            >
              <Megaphone size={16} />
            </button>

            {/* Overkoepelende filter voor het HELE bord — Type, Temperatuur,
                Opvolg-aantal en Sortering, in alle secties tegelijk. */}
            {/* Opvolg-teller: hoeveel gouden bolletjes er vandaag staan. Tik =
                alleen die leads tonen; opgevolgd = weg uit de lijst. */}
            {(() => {
              // Op telefoon staat deze teller in de sectie-slider (naast Ads).
              if (isMobile) return null
              const aantal = sections.reduce((n, sec) => n + (sec.leads || []).filter(l => opvolgStatus(l, sec.title, toolSoorten[l.id])).length, 0)
              if (!aantal && !alleenOpvolgen) return null
              return (
                <button
                  onClick={() => setAlleenOpvolgen(v => !v)}
                  title={alleenOpvolgen ? 'Toon weer alle leads' : 'Toon alleen wie je vandaag moet opvolgen'}
                  style={{
                    flexShrink: 0, alignSelf: 'stretch', display: 'flex', alignItems: 'center', gap: 6,
                    padding: '0 0.7rem',
                    background: alleenOpvolgen ? 'rgba(255,215,0,0.16)' : 'transparent',
                    border: 'none', borderLeft: '1px solid rgba(255,255,255,0.1)',
                    color: '#fff', fontSize: '0.8rem', fontWeight: 800, whiteSpace: 'nowrap',
                    cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                  }}
                >
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#FFD700', boxShadow: '0 0 6px rgba(255,215,0,0.6)' }} />
                  {aantal} opvolgen
                </button>
              )
            })()}
            {(() => {
              const counts = [...new Set(sections.flatMap(s => (s.leads || []).map(l => Number(l.followup_count) || 0)))].sort((a, b) => a - b)
              const hasFilter = boardFilter.sort !== 'default' || boardFilter.types.size > 0 || boardFilter.temps.size > 0 || boardFilter.followups.size > 0 || boardFilter.genders.size > 0
              const filterCount = boardFilter.types.size + boardFilter.temps.size + boardFilter.followups.size + boardFilter.genders.size + (boardFilter.sort !== 'default' ? 1 : 0)
              return (
                <div style={{ position: 'relative', flexShrink: 0, display: 'flex', alignSelf: 'stretch' }} ref={boardFilterRef}>
                  <span style={{ width: 1, alignSelf: 'stretch', background: 'rgba(255,255,255,0.1)' }} />
                  <button
                    ref={boardFilterBtnRef}
                    onClick={openBoardFilter}
                    title="Filter & sorteer alle leads (hele bord)"
                    style={{
                      position: 'relative',
                      width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: hasFilter ? 'rgba(255,255,255,0.16)' : 'transparent',
                      border: 'none',
                      color: hasFilter ? '#fff' : 'rgba(255,255,255,0.65)',
                      cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                    }}
                  >
                    <SlidersHorizontal size={16} />
                    {filterCount > 0 && (
                      <span style={{ position: 'absolute', top: -4, right: -4, minWidth: 16, height: 16, background: '#fff', color: '#000', borderRadius: 8, padding: '0 4px', fontSize: '0.65rem', fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{filterCount}</span>
                    )}
                  </button>
                  {showBoardFilter && boardFilterPos && createPortal(
                    <div ref={boardFilterMenuRef} style={{
                      position: 'fixed', top: boardFilterPos.top, left: boardFilterPos.left,
                      zIndex: 2147483500, minWidth: 250,
                      background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.14)',
                      borderRadius: 12, overflow: 'hidden', boxShadow: '0 16px 40px rgba(0,0,0,0.65)',
                    }}>
                      {/* Type-filter */}
                      <div style={{ padding: '0.6rem 0.75rem 0.5rem', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                        <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.3rem' }}>Type lead</div>
                        {[{ id: 'magnet', label: 'Lead-magnet' }, { id: 'outreach', label: 'Zelf bericht' }].map(opt => {
                          const active = boardFilter.types.has(opt.id)
                          return (
                            <label key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 0.1rem', cursor: 'pointer', color: active ? '#fff' : 'rgba(255,255,255,0.75)', fontSize: '0.82rem', fontWeight: active ? 800 : 600 }}>
                              <input type="checkbox" checked={active} onChange={() => toggleBoardSet('types', opt.id)} style={{ accentColor: '#fff', width: 15, height: 15 }} />
                              {opt.label}
                            </label>
                          )
                        })}
                      </div>

                      {/* Wat eerst als losse icoontjes in de balk stond: de
                          actie-leads-knop en het meeladen van vrouwen. */}
                      <div style={{ padding: '0.6rem 0.75rem 0.5rem', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                        <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.3rem' }}>Snel</div>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 0.1rem', cursor: 'pointer', color: globalPriorityOnly ? '#fff' : 'rgba(255,255,255,0.75)', fontSize: '0.82rem', fontWeight: globalPriorityOnly ? 800 : 600 }}>
                          <input type="checkbox" checked={globalPriorityOnly} onChange={() => setGlobalPriorityOnly(v => !v)} style={{ accentColor: '#fff', width: 15, height: 15 }} />
                          Alleen actie-leads (hot, warm of call voorgesteld)
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 0.1rem', cursor: 'pointer', color: metVrouwen ? '#fff' : 'rgba(255,255,255,0.75)', fontSize: '0.82rem', fontWeight: metVrouwen ? 800 : 600 }}>
                          <input type="checkbox" checked={metVrouwen} onChange={wisselVrouwen} style={{ accentColor: '#fff', width: 15, height: 15 }} />
                          Vrouwen meeladen
                        </label>
                        {/* De oog-knop is uit de balk; het verbergen zelf blijft
                            hier bereikbaar, anders zit je vast aan wat er in
                            localStorage staat. */}
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 0.1rem', cursor: 'pointer', color: namenVerborgen ? '#fff' : 'rgba(255,255,255,0.75)', fontSize: '0.82rem', fontWeight: namenVerborgen ? 800 : 600 }}>
                          <input type="checkbox" checked={namenVerborgen} onChange={wisselNamen} style={{ accentColor: '#fff', width: 15, height: 15 }} />
                          Namen verbergen (screenshot)
                        </label>
                      </div>

                      {/* Temperatuur-filter */}
                      <div style={{ padding: '0.6rem 0.75rem 0.5rem', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                        <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.3rem' }}>Temperatuur</div>
                        {[{ id: 'hot', label: 'Hot', kleur: '#ef4444' }, { id: 'warm', label: 'Warm', kleur: '#f59e0b' }, { id: 'cold', label: 'Cold', kleur: '#3b82f6' }, { id: 'none', label: 'Geen', kleur: 'rgba(255,255,255,0.25)' }].map(opt => {
                          const active = boardFilter.temps.has(opt.id)
                          return (
                            <label key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 0.1rem', cursor: 'pointer', color: active ? '#fff' : 'rgba(255,255,255,0.75)', fontSize: '0.82rem', fontWeight: active ? 800 : 600 }}>
                              <input type="checkbox" checked={active} onChange={() => toggleBoardSet('temps', opt.id)} style={{ accentColor: '#fff', width: 15, height: 15 }} />
                              <span style={{ width: 7, height: 7, borderRadius: '50%', background: opt.kleur, flexShrink: 0 }} />
                              {opt.label}
                            </label>
                          )
                        })}
                      </div>

                      {/* Geslacht-filter */}
                      <div style={{ padding: '0.6rem 0.75rem 0.5rem', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                        <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.3rem' }}>Geslacht</div>
                        {[{ id: 'male', label: 'Man' }, { id: 'female', label: 'Vrouw' }].map(opt => {
                          const active = boardFilter.genders.has(opt.id)
                          return (
                            <label key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 0.1rem', cursor: 'pointer', color: active ? '#fff' : 'rgba(255,255,255,0.75)', fontSize: '0.82rem', fontWeight: active ? 800 : 600 }}>
                              <input type="checkbox" checked={active} onChange={() => toggleBoardSet('genders', opt.id)} style={{ accentColor: '#fff', width: 15, height: 15 }} />
                              {opt.label}
                            </label>
                          )
                        })}
                      </div>

                      {/* Opvolg-berichten filter */}
                      {counts.length > 0 && (
                        <div style={{ padding: '0.6rem 0.75rem 0.5rem', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                          <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.3rem' }}>Opvolg-berichten</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                            {counts.map(n => {
                              const active = boardFilter.followups.has(n)
                              return (
                                <button key={n} onClick={() => toggleBoardSet('followups', n)}
                                  style={{ padding: '0.3rem 0.6rem', background: active ? '#fff' : 'transparent', border: `1px solid ${active ? '#fff' : 'rgba(255,255,255,0.14)'}`, borderRadius: 7, color: active ? '#000' : 'rgba(255,255,255,0.7)', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', minHeight: 30, touchAction: 'manipulation' }}>
                                  {n}×
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {/* Sorteer */}
                      <div style={{ padding: '0.4rem 0' }}>
                        <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.06em', padding: '0 0.65rem 0.2rem' }}>Sorteer</div>
                        {SECTION_SORT_OPTIONS.map(opt => {
                          const active = (boardFilter.sort || 'default') === opt.id
                          return (
                            <button key={opt.id} onClick={() => setBoardSort(opt.id)}
                              style={{ display: 'block', width: '100%', padding: '0.45rem 0.65rem', background: active ? 'rgba(255,255,255,0.08)' : 'transparent', border: 'none', color: active ? '#fff' : 'rgba(255,255,255,0.72)', fontSize: '0.82rem', fontWeight: active ? 800 : 600, textAlign: 'left', cursor: 'pointer', minHeight: 32 }}>
                              {opt.label}
                            </button>
                          )
                        })}
                      </div>

                      {hasFilter && (
                        <button onClick={() => { resetBoardFilter(); setShowBoardFilter(false) }}
                          style={{ display: 'block', width: '100%', padding: '0.6rem 0.65rem', background: 'transparent', border: 'none', borderTop: '1px solid rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.7)', fontSize: '0.78rem', fontWeight: 700, textAlign: 'center', cursor: 'pointer' }}>
                          Filters wissen
                        </button>
                      )}
                    </div>,
                    document.body
                  )}
                </div>
              )
            })()}

            {/* 'Mijn berichten' stond hier als los icoon; die knop is eruit. */}

            {/* De knop om de cijfers te verbergen is eruit: de stats-balk
                staat nu altijd aan. */}

            {/* De oog-knop (namen verbergen) is eruit. */}

            {/* De vrouwen-schakelaar staat nu in het filtervenster. */}

            {/* Periode, Stats en Ads horen bij dezelfde balk: zelfde rand,
                scheidingslijnen ertussen, geen losse blokjes meer. */}
            {/* De periode staat met pijltjes bij de stats (desktop én telefoon). */}

            <span style={{ width: 1, alignSelf: 'stretch', background: 'rgba(255,255,255,0.1)' }} />
            <button onClick={() => setStatsVolledig(true)} title="Alle statistieken"
              style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5, padding: '0 0.7rem', minHeight: 34, background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.7)', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
              {/* Telefoon: alleen het icoon, zodat de hele balk op één regel past. */}
              <BarChart3 size={14} />{!isMobile && ' Stats'}
            </button>

            {/* SOP — op de plek van de oude Ads-knop (4 dec 2026). Ads zit nu in
                het Stats-scherm; op telefoon nog rechts in de sectie-slider. */}
            {/* Telefoon: SOP vooraan (links) in de balk via order, lijntje erachter. */}
            {onOpenSOP && (<>
            <span style={{ width: 1, alignSelf: 'stretch', background: 'rgba(255,255,255,0.1)', order: isMobile ? -1 : undefined }} />
            <button onClick={onOpenSOP} title={isMobile ? 'SOP' : (sopOpen ? 'SOP inklappen' : 'SOP rechts openen')} aria-label="SOP" aria-pressed={sopOpen}
              style={{ order: isMobile ? -2 : undefined, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5, padding: '0 0.7rem', minWidth: isMobile ? 44 : undefined, justifyContent: 'center', background: sopOpen ? '#fff' : 'transparent', border: 'none', color: sopOpen ? '#000' : '#fff', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', minHeight: 34, touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
              {isMobile ? (
                <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 1, lineHeight: 1 }}>
                  <BookOpen size={17} />
                  <span style={{ fontSize: '0.5rem', fontWeight: 900, letterSpacing: '0.04em' }}>SOP</span>
                </span>
              ) : <><BookOpen size={14} /> SOP</>}
            </button>
            </>)}
            </div>
            </>
  )

  return (
    <div style={{ transform: 'translateZ(0)' }}>

      {viewMode === 'warmup' ? (
        <>
          {/* Minimal back-to-leads */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', marginBottom: '0.5rem' }}>
            <button onClick={() => { setViewMode('leads'); setStaleCheckDone(false) }}
              style={{ padding: '0.3rem 0.5rem', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '6px', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', fontSize: '0.6rem', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '0.25rem', minHeight: '28px', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
              <Users size={10} /> Leads
            </button>
            <span style={{ fontSize: '0.7rem', fontWeight: '700', color: '#E1306C' }}>Warm-Up</span>
          </div>
          <WarmUpBoard leadService={leadService} coachId={coachId} isMobile={isMobile} sections={sections} />
        </>
      ) : (
        <div>
          {!isMobile && <PeriodStatsBar
                leadService={leadService} coachId={coachId} isMobile={isMobile} refreshKey={statsRefreshKey}
                verbergControls
                kleuren={statKleuren(sections)}
                period={statsPeriode} onPeriodChange={setStatsPeriode}
                periodeInRij stap={statsStap} onStap={setStatsStap}
                customRange={statsRange} onCustomRange={setStatsRange}
              />}

          {/* ═══ PIN-ON-SCROLL ACTIE-RIJ ═══
              barSlotRef = in-flow placeholder die de ruimte vasthoudt (zodat de
              inhoud niet verspringt). De echte balk is fixed via createPortal
              (body) en zit met top=max(PIN_OFFSET, natuurlijke top) exact boven
              die placeholder; zodra je voorbij scrollt klemt 'ie bovenin vast. */}
          <div ref={barSlotRef} style={isMobile ? { height: barHeight || 46 } : { height: barHeight || 46, margin: '0.2rem 0 0.4rem' }} />
          {createPortal(
          <div ref={toolbarRef} style={{
            position: 'fixed', zIndex: 500,
            top: isMobile ? 68 : 76,   // initieel; useLayoutEffect zet de echte top vóór paint
            left: isMobile ? 0 : barHoriz.left,
            width: isMobile ? '100vw' : (barHoriz.width || 'calc(100vw - 16px)'),
            background: isMobile ? '#000' : 'transparent',
          }}>
          {/* Desktop: geen container meer om de balk heen — de balk zelf is
              het enige kader. Mobiel houdt de volle strook (zoekveld en
              stats staan daar op eigen rijen). */}
          <div style={isMobile ? {
            display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap',
            justifyContent: 'center',
            padding: '0.2rem 8px 0.45rem',
            background: '#000',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            boxShadow: '0 6px 16px rgba(0,0,0,0.5)',
          } : {
            display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap',
          }}>
            {/* Uitgeklapte stats (mobiel) — opent BINNEN de balk, tussen de
                knoppen (order:0) en de zoekbalk (order:2) via order:1, volle breedte. */}
            {isMobile && (
              <div style={{ order: 1, flexBasis: '100%', width: '100%' }}>
                <PeriodStatsBar
                leadService={leadService} coachId={coachId} isMobile={isMobile} refreshKey={statsRefreshKey}
                verbergControls
                kleuren={statKleuren(sections)}
                period={statsPeriode} onPeriodChange={setStatsPeriode}
                customRange={statsRange} onCustomRange={setStatsRange}
                periodeInRij stap={statsStap} onStap={setStatsStap}
                naastPeriode={knoppenBalk}
              />
              </div>
            )}
            {/* Search — op mobiel op een eigen rij ONDER de knoppen (order:2 +
                volle breedte) zodat het zoekveld veel breder is. Op desktop
                zit het vooraan IN de balk, zie hieronder. */}
            {isMobile && (
            <div style={{
              flex: 1, minWidth: 120, display: 'flex', alignItems: 'center', gap: '0.6rem',
              order: 2, flexBasis: '100%',
              padding: '0 0.4rem 0 0.9rem',
              background: 'rgba(255,255,255,0.05)',
              border: showSearchResults && displayedSearchResults.length > 0 ? '1px solid rgba(16,185,129,0.45)' : '1px solid rgba(255,255,255,0.14)',
              borderRadius: 14, transition: 'all 0.2s ease', minHeight: 56
            }}>
              {zoekInhoud}
            </div>
            )}

            {/* De knoppenbalk staat in `knoppenBalk` (boven de return); op telefoon naast ‹ Vandaag ›. */}
            {!isMobile && knoppenBalk}
            {/* De knop voor volledig scherm is eruit. */}

            {/* Sectie-slider (telefoon) zit sinds 4 dec 2026 in de kolomkop, zie renderKanbanColumns. */}

            {/* Lead-suggesties — in-flow (order:3), pal ONDER de zoekbalk; duwt
                de sectie-slider (order:4) omlaag i.p.v. eroverheen. */}
            {showSearchResults && (
              <div style={{ order: 3, flexBasis: '100%', width: '100%', marginTop: -2, position: 'relative', zIndex: 1000 }}>
              {displayedSearchResults.length > 0 ? (
                <div style={{ width: '100%' }}>
                  <div style={{ background: '#111', border: '1px solid rgba(16,185,129,0.2)', borderRadius: '8px', overflowX: 'hidden', boxShadow: '0 8px 24px rgba(0,0,0,0.5)', maxHeight: '60vh', overflowY: 'auto' }}>
                    <div style={{ padding: '0.5rem 0.85rem', borderBottom: '1px solid rgba(255,255,255,0.06)', fontSize: '0.62rem', fontWeight: '800', color: '#10b981', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                      {displayedSearchResults.length} RESULTATEN
                    </div>
                    {displayedSearchResults.map(lead => (
                      <button key={lead.id} onClick={() => scrollToLead(lead.id, lead.sectionId)} style={{ width: '100%', padding: '0.75rem 0.85rem', background: 'transparent', borderTop: 'none', borderRight: 'none', borderLeft: 'none', borderBottom: '1px solid rgba(255,255,255,0.05)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', textAlign: 'left', minHeight: 52 }} onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(16,185,129,0.06)'} onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ color: '#fff', fontWeight: '800', fontSize: '0.95rem', letterSpacing: '-0.01em' }}>{lead.first_name} {lead.last_name}</div>
                          {lead.instagram_handle && <span style={{ fontSize: '0.7rem', color: '#E1306C', fontWeight: 600 }}>@{lead.instagram_handle}</span>}
                        </div>
                        <span style={{ padding: '3px 8px', background: `${lead.sectionColor}12`, border: `1px solid ${lead.sectionColor}25`, borderRadius: '5px', fontSize: '0.62rem', fontWeight: '700', color: lead.sectionColor, whiteSpace: 'nowrap', flexShrink: 0 }}>{lead.sectionTitle?.substring(0, 14)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : searchQuery && (() => {
                const quickSection = findInstagramConversationSection()
                const q = searchQuery.trim()
                const display = q.startsWith('@') ? q : `"${q}"`
                return (
                  <div style={{ width: '100%' }}>
                    <div style={{ background: '#111', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '6px', overflow: 'hidden' }}>
                      <div style={{ padding: isMobile ? '0.7rem 0.85rem' : '0.45rem 0.625rem', borderBottom: '1px solid rgba(255,255,255,0.04)', fontSize: isMobile ? '0.88rem' : '0.6rem', fontWeight: isMobile ? 800 : undefined, color: isMobile ? '#fff' : 'rgba(255,255,255,0.35)', display: 'flex', alignItems: 'center', gap: isMobile ? '0.5rem' : '0.35rem' }}>
                        <Search size={isMobile ? 15 : 10} />
                        {dbCheckLoading
                          ? <>Zoeken in database…</>
                          : <>Geen lead gevonden voor {display}</>
                        }
                      </div>

                      {/* Server-side hits — existing leads that weren't in the local board. */}
                      {dbCheckResults.length > 0 && (
                        <div style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', background: 'rgba(245,158,11,0.04)' }}>
                          <div style={{ padding: '0.4rem 0.625rem 0.2rem', fontSize: '0.5rem', fontWeight: '800', color: '#f59e0b', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                            Bestaat al — open in plaats van toevoegen
                          </div>
                          {dbCheckResults.map(existing => (
                            <button
                              key={existing.id}
                              onClick={() => handlePlaceExistingLead(existing)}
                              style={{
                                width: '100%',
                                display: 'flex', alignItems: 'center', gap: '0.5rem',
                                padding: '0.45rem 0.625rem',
                                background: 'transparent',
                                border: 'none',
                                borderTop: '1px solid rgba(255,255,255,0.03)',
                                color: '#fff', cursor: 'pointer', textAlign: 'left',
                                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                                minHeight: '38px',
                              }}
                              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(245,158,11,0.08)'}
                              onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                            >
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {[existing.first_name, existing.last_name].filter(Boolean).join(' ') || 'Naamloze lead'}
                                </div>
                                <div style={{ fontSize: '0.5rem', color: 'rgba(255,255,255,0.4)', marginTop: '0.1rem', fontWeight: '600' }}>
                                  {existing.lead_source ? `${existing.lead_source} · ` : ''}{existing.sectionTitle}
                                </div>
                              </div>
                              <span style={{ padding: '2px 6px', background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: '3px', fontSize: '0.5rem', fontWeight: '700', color: '#f59e0b', whiteSpace: 'nowrap' }}>
                                → {quickSection?.title || 'plaats'}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Always-available create-new button */}
                      <button
                        onClick={handleQuickAddFromSearch}
                        style={{
                          width: '100%',
                          display: 'flex', alignItems: 'center', gap: '0.5rem',
                          padding: '0.55rem 0.625rem',
                          background: 'rgba(225,48,108,0.08)',
                          border: 'none',
                          borderLeft: '3px solid #E1306C',
                          color: '#fff', cursor: 'pointer', textAlign: 'left',
                          touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                          minHeight: '40px',
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(225,48,108,0.14)'}
                        onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(225,48,108,0.08)'}
                      >
                        <div style={{
                          width: '22px', height: '22px', borderRadius: '5px',
                          background: '#E1306C',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          flexShrink: 0,
                        }}>
                          <Plus size={13} color="#fff" strokeWidth={2.8} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '0.7rem', fontWeight: '800', color: '#fff', letterSpacing: '-0.01em' }}>
                            {dbCheckResults.length > 0 ? `Toch nieuwe lead aanmaken (${display})` : `Voeg ${display} toe als nieuwe lead`}
                          </div>
                          <div style={{ fontSize: '0.55rem', color: 'rgba(255,255,255,0.4)', marginTop: '0.15rem', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
                            <span>Instagram · {quickSection?.title || 'eerste sectie'}</span>
                            {activeCampaignName && (
                              <span style={{ padding: '1px 5px', background: 'rgba(225,48,108,0.18)', color: '#E1306C', borderRadius: '3px', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.04em', fontSize: '0.48rem' }}>
                                ⮕ {activeCampaignName}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                )
              })()}
              </div>
            )}
          </div>
          </div>, document.body)}

          {/* Inline notifications — ultra compact, borderLeft only */}
          {staleCheckResult && staleCheckResult.moved > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.3rem 0.625rem', marginBottom: '0.375rem', borderLeft: '3px solid #fbbf24' }}>
              <Clock size={10} color="#fbbf24" style={{ flexShrink: 0 }} />
              <span style={{ color: '#fbbf24', fontWeight: '700', fontSize: '0.55rem' }}>{staleCheckResult.moved} verplaatst</span>
              <span style={{ color: 'rgba(255,255,255,0.15)', fontSize: '0.45rem' }}>geen activiteit</span>
              <div style={{ flex: 1 }} />
              <button onClick={() => setStaleCheckResult(null)} style={{ padding: '1px', background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.15)', cursor: 'pointer', touchAction: 'manipulation' }}><X size={9} /></button>
            </div>
          )}

          {/* Save bar — minimal inline */}
          {showSaveBar && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.3rem 0.625rem', marginBottom: '0.375rem', borderLeft: '3px solid #fbbf24' }}>
              <span style={{ color: '#fbbf24', fontSize: '0.55rem', fontWeight: '600' }}>Wijzigingen</span>
              <div style={{ display: 'flex', gap: '0.25rem' }}>
                <button onClick={handleReset} disabled={saving} style={{ padding: '0.2rem 0.35rem', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '4px', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', fontSize: '0.5rem', minHeight: '22px', touchAction: 'manipulation' }}>Reset</button>
                <button onClick={handleSave} disabled={saving} style={{ padding: '0.2rem 0.4rem', background: saving ? 'rgba(16,185,129,0.3)' : '#10b981', border: 'none', borderRadius: '4px', color: '#fff', cursor: saving ? 'not-allowed' : 'pointer', fontSize: '0.5rem', fontWeight: '700', minHeight: '22px', touchAction: 'manipulation' }}>{saving ? '...' : 'Opslaan'}</button>
              </div>
            </div>
          )}


          {adsOpen && (
            <div style={{ marginBottom: 16 }}>
              <Suspense fallback={boardLoader}>
                <ChallengeAdsDashboard db={db} isMobile={isMobile} />
              </Suspense>
            </div>
          )}

          {/* Telefoon: SOP als venster, aan dezelfde dag als het bord. */}
          {koppelSOP(sopVenster)}
          {/* Desktop: SOP als vaste kolom rechts, naast de scrollende kolommen. */}
          {sopKolom && !isMobile ? (
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
              <div style={{ flex: 1, minWidth: 0 }}>{loading ? boardLoader : renderKanbanColumns(false)}</div>
              {koppelSOP(sopKolom)}
            </div>
          ) : isMobile ? (
            // Telefoon: kolom van rand tot rand, direct tegen de balk (heft de 1rem-padding van de pagina op).
            <div style={{ margin: '0 -1rem' }}>{loading ? boardLoader : renderKanbanColumns(false)}</div>
          ) : (loading ? boardLoader : renderKanbanColumns(false))}

          {showAddLead && <AddLeadModal isMobile={isMobile} onClose={() => { setShowAddLead(false); setSelectedSectionForLead(null) }} onSubmit={handleAddLead} />}
          {showRapidAdd && (
            <RapidAddLeadsModal
              isOpen={showRapidAdd}
              onClose={() => setShowRapidAdd(false)}
              isMobile={isMobile}
              leadService={leadService}
              db={db || leadService?.db}
              coachId={coachId}
              campaigns={campaigns}
              instaSectionId={findInstagramConversationSection()?.id || sections.find(s => s.id !== 'unassigned')?.id}
              magnetsSectionId={findLeadMagnetsSection()?.id || findInstagramConversationSection()?.id || sections.find(s => s.id !== 'unassigned')?.id}
              existingNames={getExistingLeadNames()}
              onAdded={handleRapidAdded}
              onRemoved={handleRapidRemoved}
            />
          )}
          {/* Alle statistieken — hoort bij de Stats-knop in de werkbalk, dus
              hier en niet in de stats-balk (die is niet altijd zichtbaar). */}
          {labelOpen && sectieLabels[labelOpen.id] && (
            <SectieLabel label={sectieLabels[labelOpen.id]} anker={labelOpen.anker} kleur={sections.find(s => s.id === labelOpen.id)?.color} onClose={sluitLabel} />
          )}
          <WeekStatsModal isOpen={statsVolledig} onClose={() => setStatsVolledig(false)} leadService={leadService} coachId={coachId} isMobile={isMobile}
            adsOpen={adsOpen} onWisselAds={() => { wisselAds(); setStatsVolledig(false) }} />

          {showSectionModal && <SectionModal isMobile={isMobile} section={selectedSection} onClose={() => { setShowSectionModal(false); setSelectedSection(null) }} onSubmit={selectedSection ? (u) => handleUpdateSection(selectedSection.id, u) : handleCreateSection} onDelete={selectedSection ? () => handleDeleteSection(selectedSection.id) : null} />}
        </div>
      )}

      {/* ═══ URGENTE OPVOLG-MELDING ═══ */}

      {/* ═══ SCROLL TO TOP — compact ═══ */}
      {showScrollTop && createPortal(
        <button onClick={scrollToTop}
          style={{
            position: 'fixed', bottom: isMobile ? '96px' : '32px',
            left: '50%', transform: 'translateX(-50%)',
            padding: isMobile ? '0.85rem 1.5rem' : '0.8rem 1.6rem',
            background: 'linear-gradient(135deg, #FFD700 0%, #D4AF37 100%)', border: 'none', borderRadius: '999px',
            color: '#0a0a0a', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem',
            fontSize: isMobile ? '0.9rem' : '0.85rem', fontWeight: '800',
            boxShadow: '0 6px 20px rgba(255,215,0,0.4), 0 2px 6px rgba(0,0,0,0.4)',
            zIndex: 99999, minHeight: isMobile ? '52px' : '46px',
            touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            animation: 'kbFadeUp 0.2s ease'
          }}>
          <ArrowUp size={isMobile ? 20 : 18} strokeWidth={2.6} /> Naar boven
        </button>,
        modalHost
      )}

      {/* ═══ FULLSCREEN — clean, no gradients ═══ */}
      {isFullscreen && createPortal(
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 99999, background: '#000', display: 'flex', flexDirection: 'column', animation: 'kbFadeIn 0.2s ease' }}>
          {/* Fullscreen header — compact */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: isMobile ? '0.5rem 0.75rem' : '0.625rem 1rem',
            paddingTop: isMobile ? 'calc(0.5rem + env(safe-area-inset-top, 0px))' : '0.625rem',
            borderBottom: '1px solid rgba(255,255,255,0.06)',
            flexShrink: 0
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#10b981' }} />
              <h1 style={{ fontSize: isMobile ? '0.9rem' : '1rem', fontWeight: '800', color: '#fff', margin: 0 }}>Lead Board</h1>
              <span style={{ fontSize: '0.4rem', fontWeight: '700', color: 'rgba(255,255,255,0.15)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>FULLSCREEN</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
              {!isMobile && (
                <span style={{ fontSize: '0.6rem', color: 'rgba(255,255,255,0.25)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                  <kbd style={{ padding: '1px 4px', background: 'rgba(255,255,255,0.06)', borderRadius: '3px', fontSize: '0.55rem', fontFamily: 'monospace' }}>ESC</kbd>
                </span>
              )}
              <button onClick={() => setIsFullscreen(false)}
                style={{ width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '6px', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', touchAction: 'manipulation' }}>
                <Minimize2 size={14} />
              </button>
              <button onClick={() => setIsFullscreen(false)}
                style={{ width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.15)', borderRadius: '6px', color: '#ef4444', cursor: 'pointer', touchAction: 'manipulation' }}>
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Fullscreen content */}
          <div ref={fullscreenContentRef} style={{ flex: 1, overflow: 'auto', padding: isMobile ? '0.5rem' : '0.75rem' }}>
            {/* View toggle */}
            <div style={{ display: 'flex', gap: '0.25rem', padding: '0.375rem', background: 'rgba(255,255,255,0.02)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.04)', marginBottom: '0.75rem' }}>
              <button onClick={() => { setViewMode('leads'); setStaleCheckDone(false) }}
                style={{ flex: 1, padding: '0.4rem', background: viewMode === 'leads' ? '#10b981' : 'transparent', border: 'none', borderRadius: '6px', color: viewMode === 'leads' ? '#fff' : 'rgba(255,255,255,0.4)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', fontSize: '0.7rem', fontWeight: '700', minHeight: '32px', touchAction: 'manipulation' }}>
                <Users size={13} /> Leads
              </button>
              <button onClick={() => setViewMode('warmup')}
                style={{ flex: 1, padding: '0.4rem', background: viewMode === 'warmup' ? '#E1306C' : 'transparent', border: 'none', borderRadius: '6px', color: viewMode === 'warmup' ? '#fff' : 'rgba(255,255,255,0.4)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', fontSize: '0.7rem', fontWeight: '700', minHeight: '32px', touchAction: 'manipulation' }}>
                <Instagram size={13} /> Warm-Up
              </button>
            </div>

            {viewMode === 'warmup' ? (
              <WarmUpBoard leadService={leadService} coachId={coachId} isMobile={isMobile} sections={sections} />
            ) : (
              <>
                <PeriodStatsBar
                leadService={leadService} coachId={coachId} isMobile={isMobile} refreshKey={statsRefreshKey}
                verbergControls
                kleuren={statKleuren(sections)}
                period={statsPeriode} onPeriodChange={setStatsPeriode}
                customRange={statsRange} onCustomRange={setStatsRange}
                stap={statsStap}
              />
                {/* Fullscreen toolbar */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', marginBottom: '0.5rem' }}>
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.3rem 0.5rem', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '6px', minHeight: '28px' }}>
                    <Search size={12} color={searchQuery ? '#10b981' : 'rgba(255,255,255,0.2)'} />
                    <input ref={searchInputRef} type="text" value={searchQuery} onChange={(e) => handleSearch(e.target.value)} onFocus={() => searchQuery && setShowSearchResults(true)} placeholder="Zoek lead..." style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontSize: '0.7rem', minWidth: 0 }} />
                    {searchQuery && <button onClick={() => { setSearchQuery(''); setSearchResults([]); setShowSearchResults(false) }} style={{ padding: '2px', background: 'rgba(255,255,255,0.06)', border: 'none', borderRadius: '3px', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}><X size={10} /></button>}
                  </div>
                  <button onClick={() => { setSelectedSection(null); setShowSectionModal(true) }}
                    style={{ padding: '0 0.5rem', height: '28px', background: '#10b981', border: 'none', borderRadius: '6px', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.6rem', fontWeight: '700', touchAction: 'manipulation', flexShrink: 0 }}>
                    <Plus size={10} /> Sectie
                  </button>
                </div>
                {loading ? boardLoader : renderKanbanColumns(true)}
              </>
            )}
          </div>

          {showAddLead && <AddLeadModal isMobile={isMobile} onClose={() => { setShowAddLead(false); setSelectedSectionForLead(null) }} onSubmit={handleAddLead} />}
          {showRapidAdd && (
            <RapidAddLeadsModal
              isOpen={showRapidAdd}
              onClose={() => setShowRapidAdd(false)}
              isMobile={isMobile}
              leadService={leadService}
              db={db || leadService?.db}
              coachId={coachId}
              campaigns={campaigns}
              instaSectionId={findInstagramConversationSection()?.id || sections.find(s => s.id !== 'unassigned')?.id}
              magnetsSectionId={findLeadMagnetsSection()?.id || findInstagramConversationSection()?.id || sections.find(s => s.id !== 'unassigned')?.id}
              existingNames={getExistingLeadNames()}
              onAdded={handleRapidAdded}
              onRemoved={handleRapidRemoved}
            />
          )}
          {showSectionModal && <SectionModal isMobile={isMobile} section={selectedSection} onClose={() => { setShowSectionModal(false); setSelectedSection(null) }} onSubmit={selectedSection ? (u) => handleUpdateSection(selectedSection.id, u) : handleCreateSection} onDelete={selectedSection ? () => handleDeleteSection(selectedSection.id) : null} />}
        </div>,
        modalHost
      )}

      {salesCallLead && (
        <SalesCallModal
          lead={salesCallLead}
          db={db}
          coachId={coachId}
          isMobile={isMobile}
          onClose={() => setSalesCallLead(null)}
          onLeadUpdate={async () => {
            setSalesCallLead(null)
            await loadBoard(false)
          }}
        />
      )}

      {/* Outreach logger — daily DM counts per campaign */}
      {showOutreachLogger && (
        <OutreachLoggerModal
          coachId={coachId}
          isMobile={isMobile}
          onClose={() => setShowOutreachLogger(false)}
        />
      )}

      {/* Sale-modal: na een move naar een sale-sectie → order-waarde invoeren
          (voor de omzet-statistiek). Overslaan mag; dan telt de sale zonder omzet. */}
      {saleModalLead && (
        <SaleValueModal
          isMobile={isMobile}
          leadName={saleModalLead.name}
          onClose={() => setSaleModalLead(null)}
          onSave={async ({ value, paymentType, durationMonths, partnerSharePct, reservation, saleKind, challenge, paymentReceived }) => {
            const lead = saleModalLead
            setSaleModalLead(null)
            if (lead?.id) {
              try {
                await leadService.setMovementOrderValue(
                  lead.id, value ?? null, paymentType, durationMonths, partnerSharePct, reservation,
                  { saleKind, challenge, paymentReceived },
                )
              } catch (e) { console.error('Omzet opslaan mislukt:', e) }
              setStatsRefreshKey(k => k + 1)
            }
          }}
        />
      )}

      {/* Call afgewezen → reden vastleggen voor de stats-breakdown. Overslaan mag. */}
      {rejectionLead && (
        <RejectionReasonModal
          isMobile={isMobile}
          leadName={rejectionLead.name}
          onClose={() => setRejectionLead(null)}
          onSave={async (reason) => {
            const lead = rejectionLead
            setRejectionLead(null)
            if (lead?.id) {
              try { await leadService.setMovementRejectionReason(lead.id, reason) } catch (e) { console.error('Afwijzingsreden opslaan mislukt:', e) }
              setStatsRefreshKey(k => k + 1)
            }
          }}
        />
      )}

      {/* Sale verloren → objectie-reden opvragen; landt op de laatste movement-rij. */}
      {saleLostLead && (
        <SaleLostReasonModal
          isMobile={isMobile}
          leadName={saleLostLead.name}
          onClose={() => setSaleLostLead(null)}
          onSave={async (reason) => {
            const lead = saleLostLead
            setSaleLostLead(null)
            if (lead?.id) {
              try { await leadService.setMovementRejectionReason(lead.id, reason) } catch (e) { console.error('Objectie opslaan mislukt:', e) }
              setStatsRefreshKey(k => k + 1)
            }
          }}
        />
      )}

      {/* Auto-prompt: after a new lead is created, ask which source it
          came from (campaign vs lead magnet) so weekly metrics are accurate. */}
      <LeadSourceModal
        isOpen={!!leadForSource}
        onClose={() => setLeadForSource(null)}
        lead={leadForSource}
        db={leadService.db}
        coachId={coachId}
        onAttributed={handleSourceAttributed}
      />

      {/* Auto-prompt: log the exact message after dropping a lead into a
          "Call voorgesteld" section, so the stats modal can later show
          which proposal-wording actually converts. */}
      <CallProposalModal
        isOpen={!!leadForProposal}
        onClose={() => setLeadForProposal(null)}
        lead={leadForProposal}
        db={leadService.db}
        coachId={coachId}
        isMobile={isMobile}
      />

      {/* Drop-triggered magnet picker — opens after dragging a lead into the
          Lead-magnets section so the coach can immediately tag a magnet. */}
      {magnetPickerLead && (
        <LeadDetailModalV2
          lead={magnetPickerLead.lead}
          sectionColor={magnetPickerLead.sectionColor || '#6366f1'}
          isMobile={isMobile}
          initialTab="magnets"
          onClose={() => setMagnetPickerLead(null)}
          onEdit={(updates) => handleLeadEdit(magnetPickerLead.lead, { id: 'unknown' }, updates)}
          onDelete={async () => { await handleLeadDelete(magnetPickerLead.lead); setMagnetPickerLead(null) }}
          // Already in lead-magnets section (we just dropped them) so no
          // auto-move needed.
          onMagnetAttached={null}
        />
      )}

      {pendingScheduledMove && createPortal(
        <div
          onClick={() => completePendingMove(null, null)}
          style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: '#111', border: '1px solid rgba(255,215,0,0.3)', borderRadius: 14, padding: 24, width: 300, color: '#fff', boxShadow: '0 16px 48px rgba(0,0,0,0.6)' }}
          >
            <div style={{ fontWeight: 800, fontSize: '1rem', marginBottom: 8 }}>Wanneer is de call?</div>
            <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.5)', marginBottom: 16 }}>
              {leadFullName(pendingScheduledMove.lead)}
            </div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              <input
                type="date"
                value={callDateInput}
                onChange={(e) => setCallDateInput(e.target.value)}
                style={{ flex: 2, padding: '8px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.15)', background: '#1a1a1a', color: '#fff', fontSize: '0.9rem', boxSizing: 'border-box' }}
              />
              <input
                type="time"
                value={callTimeInput}
                onChange={(e) => setCallTimeInput(e.target.value)}
                style={{ flex: 1, padding: '8px 8px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.15)', background: '#1a1a1a', color: '#fff', fontSize: '0.9rem', boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={() => completePendingMove(callDateInput || null, callTimeInput || null)}
                style={{ flex: 1, padding: '9px 0', borderRadius: 8, border: 'none', background: '#FFD700', color: '#000', fontWeight: 700, fontSize: '0.88rem', cursor: 'pointer' }}
              >
                Bevestig
              </button>
              <button
                onClick={() => completePendingMove(null, null)}
                style={{ flex: 1, padding: '9px 0', borderRadius: 8, border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', color: 'rgba(255,255,255,0.6)', fontSize: '0.88rem', cursor: 'pointer' }}
              >
                Overslaan
              </button>
            </div>
          </div>
        </div>,
        modalHost
      )}

      {/* Openstaande calls — pop-up met 2-staps afhandeling (gevoerd → sale/
          sale verloren · niet gevoerd → no show/verplaatst). Opent automatisch
          bij openen bord en handmatig via de call-knop boven de zoekbalk. */}
      {showDueCalls && (
        <DueCallsModal
          dueCalls={dueCalls}
          wachtBetaling={wachtBetaling}
          mijnId={coachId}
          onOutcome={handleDueCallOutcome}
          onBetaling={handleBetalingBinnen}
          onTerugdraaien={handleSaleTerugdraaien}
          onClose={() => setShowDueCalls(false)}
        />
      )}

      {showCampaignModal && (
        <StartCampaignModal
          leadService={leadService}
          coachId={coachId}
          isMobile={isMobile}
          onSelect={(c) => { setRunCampaign(c); setShowCampaignModal(false) }}
          onClose={() => setShowCampaignModal(false)}
        />
      )}

      {/* Balk onderin als er een campagne actief is. */}
      {runCampaign && (
        <div style={{
          position: 'fixed', left: '50%', bottom: isMobile ? '76px' : '18px', transform: 'translateX(-50%)',
          zIndex: 2147483000, display: 'flex', alignItems: 'center', gap: 10,
          background: 'rgba(168,85,247,0.16)', border: '1px solid rgba(168,85,247,0.5)',
          backdropFilter: 'blur(10px)', borderRadius: 12, padding: '0.5rem 0.6rem 0.5rem 0.85rem',
          boxShadow: '0 8px 24px rgba(0,0,0,0.5)', maxWidth: 'calc(100vw - 24px)',
        }}>
          <Megaphone size={15} color="#a855f7" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Campagne actief: {runCampaign.name}</div>
            <div style={{ fontSize: '0.58rem', color: 'rgba(255,255,255,0.5)' }}>Tik de paarse DM-knop op een card</div>
          </div>
          <button
            onClick={() => setRunCampaign(null)}
            style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '0.35rem 0.6rem', borderRadius: 8, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', fontSize: '0.62rem', fontWeight: 800, cursor: 'pointer' }}
          >
            <X size={12} /> Stop
          </button>
        </div>
      )}

      <style>{`
        @keyframes kbSpin { to { transform: rotate(360deg); } }
        @keyframes kbFadeUp { from { opacity: 0; transform: translateX(-50%) translateY(10px); } to { opacity: 1; transform: translateX(-50%) translateY(0); } }
        @keyframes kbFadeIn { from { opacity: 0; } to { opacity: 1; } }
        div::-webkit-scrollbar { width: 4px; height: 4px; }
        div::-webkit-scrollbar-track { background: transparent; }
        div::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.06); border-radius: 2px; }
      `}</style>
    </div>
  )
}

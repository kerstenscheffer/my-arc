// src/coach/CoachHub.jsx - REFACTOR v3.0
// Gold Theme | Top Tabs | Hash Routing | Categorized Dropdown | Compact

import { openKlantkaart } from '../modules/coach-command-center/klantkaartOpenen'
import PaginaVangnet, { foutContext } from '../ui/PaginaVangnet'
import { useState, useEffect, useLayoutEffect, useRef, Suspense } from 'react'
import lazy from '../lazyMetHerlaad'
import { createPortal } from '../client/paginaPortal'
import DatabaseService from '../services/DatabaseService'
import { inlogPad } from '../startPagina'
import useIsMobile from '../hooks/useIsMobile'
import { ModalHostProvider } from './ModalHost'

// Component Imports (ALL PRESERVED)
import CoachCommandCenter from '../modules/coach-command-center/CoachCommandCenter'
import '../modules/supplements/SupplementPlanService'
import DMBibleModal from '../modules/lead-management/components/DMBibleModal'
import CoachNotificationBell from '../modules/notifications/CoachNotificationBell'
import AccountWisselKnop from '../components/AccountWisselKnop'
import IssueNotesWidget from '../components/IssueNotesWidget'
import QuickTodoModal from '../components/QuickTodoModal'
import PrioriteitenMatrix from '../modules/business-os/PrioriteitenMatrix'
import IntakeLookupModal from '../components/IntakeLookupModal'
import ContentIdeasWidget from '../components/ContentIdeasWidget'
import ClientProblemsWidget from '../components/ClientProblemsWidget'
import WidgetSidebar from '../components/WidgetSidebar'
import '../services/SpotsService'
import FloatingTaskTimer from '../modules/productivity/components/kanban/FloatingTaskTimer'
import { zetPagina } from '../lib/huidigePagina'
import WeekGoalsBar from './components/WeekGoalsBar'
import StartTaskModal from '../modules/productivity/components/kanban/StartTaskModal'
import ProductivityService from '../modules/productivity/ProductivityService'
import ClientContextPanel from '../modules/ai-meal-generator/tabs/plan-analyzer/ClientContextPanel'
import WorkoutContextPanel from '../modules/coach-command-center/components/WorkoutContextPanel'

import {

  Home, Wand2, Send, Users, ClipboardCheck, UserPlus, Shield,
  Sparkles, Trophy, Video, Phone, Activity, BarChart3, LogOut,
  Menu, X, ChevronDown, ChevronRight, Dumbbell, Target, Crown, FileText, Columns2,
  Flame, Globe, Save, Zap, DollarSign, Pill, MoreHorizontal, Settings, Calendar,
  Bell, Bug, Lightbulb, Smartphone, AlertCircle, Image as ImageIcon, FlaskConical,
  Eye, EyeOff, ListTodo, ArrowLeft, MessageSquare, CalendarCheck, Utensils
} from 'lucide-react'

// Tabbladen als losse stukken: alleen het tabblad dat je opent wordt
// opgehaald. Command blijft in de hoofdbundel (standaardtab).
const ClientInfoTab = lazy(() => import('./tabs/ClientInfoTab'))
const ClientViewTab = lazy(() => import('./tabs/ClientViewTab'))
const AppGebruikersTab = lazy(() => import('./tabs/AppGebruikersTab'))
const CoachChallengeHub = lazy(() => import('./pages/CoachChallengeHub'))
const MealPlanGenerator = lazy(() => import('../modules/ai-meal-generator/MealPlanGenerator'))
const CallPlanningTab = lazy(() => import('../modules/call-planning/CallPlanningComponents').then(m => ({ default: m.CallPlanningTab })))
const CoachVideoTab = lazy(() => import('../modules/videos/CoachVideoTab'))
const CoachWorkoutAnalytics = lazy(() => import('./pages/CoachWorkoutAnalytics'))
const ManualWorkoutBuilder = lazy(() => import('../modules/manual-workout-builder/ManualWorkoutBuilder'))
const LeadManagement = lazy(() => import('../modules/lead-management/LeadManagement'))
const PlanWizardHub = lazy(() => import('../modules/plan-wizard/PlanWizardHub'))
const CoachCheckinDashboard = lazy(() => import('../modules/client-checkin/CoachCheckinDashboard'))
const CoachOutputDashboard = lazy(() => import('../modules/output-planning/CoachOutputDashboard'))
const ProductivityHub = lazy(() => import('../modules/productivity/ProductivityHub'))
const FunnelDashboard = lazy(() => import('../modules/qualification-funnel').then(m => ({ default: m.FunnelDashboard })))
const SpotsManager = lazy(() => import('../modules/spots/SpotsManager'))
const AppVersiesPaneel = lazy(() => import('../modules/app-update/AppVersiesPaneel'))
const NotificationHub = lazy(() => import('../modules/notifications/NotificationHub'))
const TemplateManager = lazy(() => import('../modules/meal-templates/TemplateManager'))
const IngredientPhotoManager = lazy(() => import('../modules/ingredient-photos/IngredientPhotoManager'))
const ProductFotoKeuring = lazy(() => import('../modules/ingredient-photos/ProductFotoKeuring'))
const MealGuideManager = lazy(() => import('../modules/meal-plan/MealGuideManager'))
const SalesSection = lazy(() => import('../modules/sales/SalesSection'))
const SupplementsTab = lazy(() => import('../modules/supplements/SupplementsTab'))
const CoachFAQManager = lazy(() => import('../modules/faq/CoachFAQManager'))
const ResultsHub = lazy(() => import('../modules/results/ResultsHub'))
const CoachAgendaTab = lazy(() => import('../modules/client-agenda/CoachAgendaTab'))
const LabHub = lazy(() => import('../modules/lab/LabHub'))
const CoachWeekReview = lazy(() => import('../modules/week-review/CoachWeekReview'))
const BusinessOS = lazy(() => import('../modules/business-os/BusinessOS'))

// ============================================
// GOLD THEME
// ============================================
const G = {
  primary: '#FFD700',
  secondary: '#D4AF37',
  dark: '#B8962E',
  bg: 'rgba(255, 215, 0, 0.08)',
  bgStrong: 'rgba(255, 215, 0, 0.14)',
  border: 'rgba(255, 215, 0, 0.15)',
  borderActive: 'rgba(255, 215, 0, 0.4)',
  text: 'rgba(255, 215, 0, 0.6)',
  glow: '0 0 20px rgba(255, 215, 0, 0.1)'
}

// ============================================
// PRIMARY TABS (Always visible)
// ============================================
const PRIMARY_TABS = [
  { id: 'command', label: 'Command', icon: Shield },
  { id: 'leads', label: 'Leads', icon: UserPlus },
  // Business OS staat sinds 30 okt 2026 in de onderbalk; Output, Productivity
  // en Agenda zijn naar het Meer-menu verhuisd.
  // Eigenaar en, als TEAMLEDEN_BUSINESS_OS aan staat, teamleden. Teamleden (Marcel)
  // krijgen een beperkte versie, zonder agenda en tijdregistratie; de edge function
  // beperkt hun tools ook.
  { id: 'business-os', label: 'Business OS', icon: Activity, alleenTeam: true }
]

// Beperkte Business OS voor teamleden. Staat uit (5 nov 2026): teamleden zien niets,
// precies als nu live. Pas aanzetten als business-os-chat met LID_TOOLS is gedeployd.
const TEAMLEDEN_BUSINESS_OS = false

// ============================================
// DROPDOWN CATEGORIES (inside "Meer")
// ============================================
// De oude inline Meer-dropdown is vervangen door de geportaalde bottom-sheet.
// Vlag op false i.p.v. een kale `false &&` (dat laatste triggert een lint-error).
const SHOW_LEGACY_INLINE_DROPDOWN = false

const MORE_CATEGORIES = [
  {
    label: 'Gameplan',
    items: [
      { id: 'output', label: 'Output', icon: Send },
      { id: 'productivity', label: 'Productivity', icon: Target },
      // Ads zit sinds 23 okt 2026 in het Leads-tabblad (schakelaar bovenaan).
    ]
  },
  {
    label: 'Clients',
    items: [
      { id: 'week-review', label: 'Weekreview', icon: CalendarCheck },
      { id: 'checkins', label: 'Check-ins', icon: ClipboardCheck },
      { id: 'client-view', label: 'Meekijken', icon: Eye },
      // De challenge-hub stond wél in de switch maar niet in dit menu, dus je
      // kon er alleen komen door het hash zelf in te typen.
      { id: 'challenge-hub', label: 'Challenge', icon: Trophy },
      { id: 'results', label: 'Resultaten', icon: BarChart3 }, // eigen icoon: zonder tekst was hij niet te onderscheiden van Challenge
      // Zelf aangemelde app-gebruikers zonder coaching (24 nov 2026)
      { id: 'app-gebruikers', label: 'App-gebruikers', icon: Smartphone }
    ]
  },
  {
    label: 'Plan Making',
    items: [
      { id: 'client-agenda', label: 'Agenda', icon: Calendar },
      { id: 'ai-meals', label: 'Meal Builder', icon: Utensils },
      { id: 'workout-builder', label: 'Workout Builder', icon: Dumbbell },
      { id: 'coachvids', label: "Video's", icon: Video },
      // Productfoto's die klanten na het scannen maakten keuren (18 nov 2026)
      { id: 'productfotos', label: "Productfoto's", icon: ImageIcon }
    ]
  },
  {
    label: 'Systeem',
    items: [
      { id: 'notifications-hub', label: 'Meldingen', icon: Bell },
      { id: 'app-versies', label: 'App-versies', icon: Smartphone }
    ]
  }
]

// Het Meer-menu onderin: twee kolommen (13 nov 2026, Kersten). Links alles
// voor het bedrijf, rechts alles voor het coachen, met de bouwtools bovenaan.
// Meekijken staat als oogje naast de titel Coaching. Een tab die hier niet
// genoemd is, valt vanzelf onderaan Coaching, zodat er nooit een verdwijnt.
const MEER_BUSINESS = ['output', 'productivity', 'notifications-hub', 'app-versies']
const MEER_COACHING = ['client-agenda', 'ai-meals', 'workout-builder', 'coachvids', 'productfotos', 'week-review', 'checkins', 'challenge-hub', 'results']
const MEER_OOGJE = 'client-view'

// De zwevende navbalk staat fixed op bottom:14 en is ~50px hoog.
const ZWEVENDE_NAV_RUIMTE = 76

// Eén tint voor pagina, onderbalk en zijbalk — anders zie je onderin een band.
// Puur zwart, gelijk aan colors.bg waarmee Business OS z'n eigen vlak tekent.
const PAGINA_BG = '#000000'

const SPLIT_KEY = 'myarc_coachhub_split_tab'
const SPLIT_RATIO_KEY = 'myarc_coachhub_split_ratio'

// All valid tab IDs for hash routing
const ALL_TAB_IDS = [
  ...PRIMARY_TABS.map(t => t.id),
  ...MORE_CATEGORIES.flatMap(c => c.items.map(i => i.id))
]

// Find label for any tab id
const getTabLabel = (id) => {
  const primary = PRIMARY_TABS.find(t => t.id === id)
  if (primary) return primary.label
  for (const cat of MORE_CATEGORIES) {
    const item = cat.items.find(i => i.id === id)
    if (item) return item.label
  }
  return 'Dashboard'
}

// ============================================
// HASH ROUTING HELPERS
// ============================================
// Tabbladen die opgegaan zijn in een ander tabblad; oude links en
// bladwijzers komen daar uit. #ads opent Leads, en die toont dan Ads.
const OUDE_TABS = { ads: 'leads' }

const START_TAB = 'business-os'

const getHashTab = () => {
  const hash = window.location.hash.replace('#', '')
  // Tab + extra na ':' of '?' (#ai-meals:<id>, #business-os:content=<id>).
  const kop = hash.split(/[:?]/)[0]
  const base = OUDE_TABS[kop] || kop
  // Zonder hash (de hub net geopend) start je op Business OS (Kersten, 19 nov
  // 2026). Wie geen eigenaar of teamlid is, gaat hieronder vanzelf naar Command.
  if (!hash) return START_TAB
  return ALL_TAB_IDS.includes(base) ? base : 'command'
}

// Elke keer dat de hub opnieuw opent (nieuwe tab, app opnieuw gestart) start je
// op Business OS, ook als er nog een oude #tab in het adres staat (Kersten,
// 24 nov 2026). Een herlaadactie binnen dezelfde sessie houdt de tab vast
// (sessionStorage), en een deep link met extra (#ai-meals:<id>) gaat altijd voor.
const startTabBijOpenen = () => {
  const hash = window.location.hash.replace('#', '')
  if (/[:?]/.test(hash)) return getHashTab()
  let eerste = false
  try {
    eerste = !sessionStorage.getItem('coachhub_geopend')
    sessionStorage.setItem('coachhub_geopend', '1')
  } catch { eerste = false }
  if (eerste && hash !== START_TAB) {
    try { window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${START_TAB}`) } catch { /* adres laten staan */ }
  }
  return getHashTab()
}

const setHashTab = (id) => {
  window.location.hash = id
}

// ============================================
// MAIN COMPONENT
// ============================================
export default function CoachHub() {
  const [activeTab, setActiveTab] = useState(startTabBijOpenen)
  // Android-terugknop: vanaf elk tabblad terug naar Command.
  useEffect(() => {
    const terug = (ev) => { if (activeTab !== 'command') { ev.preventDefault(); setHashTab('command') } }
    window.addEventListener('myarc:back', terug)
    return () => window.removeEventListener('myarc:back', terug)
  }, [activeTab])
  // ── Split screen ──────────────────────────────────────────────────────
  // Twee tabbladen naast elkaar, bijvoorbeeld het voedingsplan links en de
  // workout builder rechts. null = uit. Alleen op desktop: op een telefoon
  // levert een halve kolom niets bruikbaars op.
  // Blijft bewaard over een herlaad heen — je zit er meestal een tijd in.
  const [splitTab, setSplitTab] = useState(() => {
    try {
      const v = localStorage.getItem(SPLIT_KEY)
      return v && ALL_TAB_IDS.includes(v) ? v : null
    } catch { return null }
  })
  const [splitRatio, setSplitRatio] = useState(() => {
    const v = Number(localStorage.getItem(SPLIT_RATIO_KEY))
    return Number.isFinite(v) && v >= 25 && v <= 75 ? v : 50
  })
  const splitRef = useRef(null)
  // DOM-knopen van beide helften, zodat modals daarin kunnen landen in plaats
  // van op document.body. State en geen ref: de kinderen moeten opnieuw
  // renderen zodra de knoop bestaat, anders portalt de eerste modal alsnog
  // naar het scherm.
  const [hostLinks, setHostLinks] = useState(null)
  const [hostRechts, setHostRechts] = useState(null)
  // De sleep-handler leest de verhouding bij het loslaten; via een ref, want
  // de listener wordt één keer aangehaakt en zou anders de oude waarde zien.
  const splitRatioRef = useRef(splitRatio)
  useEffect(() => { splitRatioRef.current = splitRatio }, [splitRatio])

  // html/body zijn #000 (index.html); de hub is PAGINA_BG. Waar de pagina
  // ophoudt (onderin, overscroll, safe-area) schemerde dat zwart door als band.
  useEffect(() => {
    const oud = [document.documentElement.style.background, document.body.style.background]
    document.documentElement.style.background = PAGINA_BG
    document.body.style.background = PAGINA_BG
    return () => {
      document.documentElement.style.background = oud[0]
      document.body.style.background = oud[1]
    }
  }, [])

  useEffect(() => {
    try {
      if (splitTab) localStorage.setItem(SPLIT_KEY, splitTab)
      else localStorage.removeItem(SPLIT_KEY)
    } catch { /* private mode */ }
  }, [splitTab])

  // Sleep de scheidslijn. Percentages i.p.v. pixels, zodat de verhouding
  // klopt blijft als het venster van formaat verandert.
  const startSplitResize = (e) => {
    e.preventDefault()
    const bak = splitRef.current
    if (!bak) return
    const verplaats = (ev) => {
      const r = bak.getBoundingClientRect()
      const pct = ((ev.clientX - r.left) / r.width) * 100
      setSplitRatio(Math.min(75, Math.max(25, pct)))
    }
    const stop = () => {
      window.removeEventListener('pointermove', verplaats)
      window.removeEventListener('pointerup', stop)
      try { localStorage.setItem(SPLIT_RATIO_KEY, String(Math.round(splitRatioRef.current))) } catch { /* ignore */ }
    }
    window.addEventListener('pointermove', verplaats)
    window.addEventListener('pointerup', stop)
  }

  const [navStack, setNavStack] = useState([]) // tab-geschiedenis voor de terug-knop
  const [moreOpen, setMoreOpen] = useState(false)
  const [, setLoading] = useState(false)
  const [selectedClient, setSelectedClient] = useState(null)
  const [reviewPlanId, setReviewPlanId] = useState(null)
  
  // Data
  const [clients, setClients] = useState([])
  const [, setWorkoutSchemas] = useState([])
  const [, setMealTemplates] = useState([])
  const [user, setUser] = useState(null)
  // null = nog onbekend; tot het antwoord er is blijft Business OS verborgen.
  const [isEigenaar, setIsEigenaar] = useState(null)
  const [isTeamlid, setIsTeamlid] = useState(null)
  const primaireTabs = PRIMARY_TABS.filter(t => !t.alleenTeam || isEigenaar || isTeamlid)
  
  // Timer state
  const [timerTask, setTimerTask] = useState(null)
  const [timerStartModal, setTimerStartModal] = useState(null)
  const [timerService, setTimerService] = useState(null)
  const [timerCoachId, setTimerCoachId] = useState(null)
  
  // Client context panel (floating)
  const [mealPanelClientId, setMealPanelClientId] = useState(null)
  const [workoutPanelClientId, setWorkoutPanelClientId] = useState(null)
  // Gino weet waar je bent: tabblad, adres (met id's na ':'), split en open
  // klantpanelen. De zichtbare tekst leest huidigePagina zelf bij het sturen.
  useEffect(() => {
    const naam = (id) => [...PRIMARY_TABS, ...MORE_CATEGORIES.flatMap(c => c.items || c.tabs || [])].find(t => t.id === id)?.label || id
    zetPagina({
      tabblad: activeTab, pagina: naam(activeTab),
      adres: typeof window !== 'undefined' ? window.location.hash : '',
      split: splitTab ? naam(splitTab) : null,
      extra: { openMaaltijdPaneelKlant: mealPanelClientId || null, openWorkoutPaneelKlant: workoutPanelClientId || null },
    })
  }, [activeTab, splitTab, mealPanelClientId, workoutPanelClientId])

  // WeekGoalsBar reports whether it renders (it hides itself on a week
  // without goals) so we only reserve top padding when it's actually there.
  const [goalsBarVisible, setGoalsBarVisible] = useState(false)

  // Widget sidebar — één van { 'notifications' | 'issues' | 'ideas' | 'problems' | null }
  // tegelijk geopend, plus live counts voor de badge per knop.
  const [widgetOpen, setWidgetOpen] = useState(null)
  const [showTodoModal, setShowTodoModal] = useState(false)
  // To-do-knop in de zijbalk opent direct de Prioriteiten-matrix (4 dec 2026, Kersten).
  const [showMatrix, setShowMatrix] = useState(false)
  // Intake van een willekeurige klant opzoeken, vanaf elke pagina. Zat eerder
  // alleen achter de klantkaart in Coach Command.
  const [showIntakeLookup, setShowIntakeLookup] = useState(false)
  const [showBerichten, setShowBerichten] = useState(false)
  // Klantmodus: verbergt de coach-only balken (quick-link sidebar + goals-balk)
  // zodat een klant die meekijkt niet alles ziet. Onthouden in localStorage.
  const [clientMode, setClientMode] = useState(() => {
    try { return localStorage.getItem('coachClientMode') === '1' } catch { return false }
  })
  const toggleClientMode = () => setClientMode(v => {
    const next = !v
    try { localStorage.setItem('coachClientMode', next ? '1' : '0') } catch { /* ignore */ }
    if (next) setWidgetOpen(null) // sluit open panelen bij verbergen
    return next
  })
  const [widgetCounts, setWidgetCounts] = useState({ notifications: 0, issues: 0, ideas: 0, problems: 0 })
  // Aantal app_issues waar Claude een open vraag/reactie heeft staan — gouden
  // badge op de Issues-knop in de WidgetSidebar.
  const [issuesClaudePending, setIssuesClaudePending] = useState(0)
  const setCount = (key) => (n) => setWidgetCounts(prev => prev[key] === n ? prev : { ...prev, [key]: n })
  
  const db = DatabaseService

  // Sweet spot finder: staat hij aan en is er deze week nog niet gedraaid, dan
  // nu, op de achtergrond (sweetspotRun.js). Standaard staat hij op proef.
  useEffect(() => {
    if (!db?.supabase) return
    const t = setTimeout(() => { import('../modules/manual-workout-builder/sweetspotRun').then(m => m.sweetspotAutomaat(db.supabase), () => null) }, 8000)
    return () => clearTimeout(t)
  }, [db])
  const isMobile = useIsMobile()

  // Split alleen op desktop. Op een telefoon is een halve kolom onbruikbaar,
  // en de meeste tabs hebben daar al hun eigen mobiele indeling.
  // Staat hier en niet bij de split-state hierboven: het leunt op isMobile,
  // die pas op deze regel bestaat.
  //
  // Klantmodus telt hier bewust NIET meer mee. Die stond er als voorzorg in,
  // maar zorgde ervoor dat de verbergknop je split screen dichtklapte —
  // terwijl juist dan twee tabs naast elkaar met de balken weg een prima
  // combinatie is. De split-weergave leunt verder nergens op clientMode.
  const splitActief = !!splitTab && !isMobile

  // Meekijken met een klant op volle breedte: de klant-app loopt dan tot de
  // onderrand en heeft daar zijn eigen navbalk. Die van de coach gaat zolang
  // weg, anders liggen er twee balken over elkaar. ClientViewTab seint dit.
  const [meekijkBezig, setMeekijkBezig] = useState(false)
  useEffect(() => {
    const op = (e) => setMeekijkBezig(!!e.detail?.actief)
    window.addEventListener('myarc:meekijken', op)
    return () => window.removeEventListener('myarc:meekijken', op)
  }, [])
  const meekijkVol = meekijkBezig && activeTab === 'client-view' && !splitActief

  // Hoe hoog mag de split-strook zijn? Dat hangt af van waar 'ie begint (de
  // header erboven verandert van hoogte met de doelgroepenbalk en de veilige
  // zone) en van de zwevende navbalk onderaan. Meten in plaats van een getal
  // invullen dat op de ene schermmaat wel en op de andere niet klopt.
  const [splitHoogte, setSplitHoogte] = useState('70vh')
  useLayoutEffect(() => {
    if (!splitActief) return
    const meet = () => {
      const el = splitRef.current
      if (!el) return
      const top = Math.round(el.getBoundingClientRect().top + window.scrollY)
      // In klantmodus is de zwevende navbalk verborgen, dus die ruimte
      // hoeft niet gereserveerd te worden — anders houdt de split onderaan
      // ruim honderd pixels leeg over.
      const navRuimte = clientMode ? 12 : ZWEVENDE_NAV_RUIMTE
      setSplitHoogte(`calc(100dvh - ${top + navRuimte}px)`)
    }
    meet()
    window.addEventListener('resize', meet)
    return () => window.removeEventListener('resize', meet)
    // clientMode hoort erbij: verdwijnen de balken erboven, dan begint de
    // split hoger en klopt de gemeten hoogte niet meer.
  }, [splitActief, clientMode])
  const moreRef = useRef(null)
  
  // ============================================
  // HASH ROUTING — persist tab on refresh
  // ============================================
  useEffect(() => {
    const parseHash = () => {
      const hash = window.location.hash.replace('#', '')
      const parts = hash.split(':')
      const tab = getHashTab()
      setActiveTab(tab)
      if (parts[0] === 'ai-meals' && parts[1]) {
        setReviewPlanId(parts[1])
      }
    }
    
    window.addEventListener('hashchange', parseHash)
    
    // Parse on mount too
    const hash = window.location.hash.replace('#', '')
    const parts = hash.split(':')
    if (parts[0] === 'ai-meals' && parts[1]) {
      setReviewPlanId(parts[1])
    }
    
    if (!window.location.hash) {
      setHashTab(START_TAB)
    }
    
    return () => window.removeEventListener('hashchange', parseHash)
  }, [])

  // ============================================
  // CLOSE DROPDOWN ON OUTSIDE CLICK — VERWIJDERD
  // ============================================
  // De Meer-dropdown is nu een geportaalde bottom-sheet (createPortal naar
  // document.body) MET een eigen backdrop die op klik sluit. Een document-brede
  // mousedown/touchstart-handler die checkte op `moreRef` werkte averechts: de
  // portal valt buiten moreRef, dus elke tik op een menu-item gold als "buiten"
  // en sloot het menu op touchstart — vóórdat de button-click kon navigeren.
  // Daarom weg; de backdrop regelt het sluiten-bij-klik-buiten.

  // ============================================
  // LIFECYCLE
  // ============================================
  useEffect(() => {
    initializeHub()
    loadUser()
  }, [])

  // Geen eigenaar maar wel via #business-os (of het split-paneel) binnen: terug naar Command.
  useEffect(() => {
    if (isEigenaar !== false || isTeamlid !== false) return
    if (activeTab === 'business-os') setHashTab('command')
    if (splitTab === 'business-os') setSplitTab(null)
  }, [isEigenaar, isTeamlid, activeTab, splitTab])

  const loadUser = async () => {
    try {
      const currentUser = await db.getCurrentUser()
      setUser(currentUser)
      const svc = new ProductivityService(db.supabase)
      setTimerService(svc)
      setTimerCoachId(currentUser.id)
      const { data: eigenTeam } = await db.supabase
        .from('coach_teams').select('id').eq('owner_id', currentUser.id).limit(1)
      setIsEigenaar(!!eigenTeam?.length)
      if (TEAMLEDEN_BUSINESS_OS) {
        const { data: stand } = await db.supabase.rpc('business_os_gebruik_stand').then(r => r, () => ({ data: null }))
        setIsTeamlid(!!stand?.lid)
      } else {
        setIsTeamlid(false)
      }
    } catch (error) {
      console.error('Failed to load user:', error)
    }
  }

  const initializeHub = async () => {
    setLoading(true)
    try {
      const [clientsData, schemasData, mealsData] = await Promise.all([
        db.getClients(),
        db.getWorkoutSchemas(),
        db.getMealPlanTemplates()
      ])
      setClients(clientsData || [])
      setWorkoutSchemas(schemasData || [])
      setMealTemplates(mealsData || [])
    } catch (error) {
      console.error('Failed to initialize hub:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleLogout = async () => {
    try {
      await db.signOut()
      window.location.href = inlogPad()
    } catch (error) {
      console.error('Error logging out:', error)
    }
  }

  const handleUpdateClient = async (clientId, updates) => {
    try {
      setLoading(true)
      await db.updateClient(clientId, updates)
      await initializeHub()
    } catch (error) {
      console.error('Update failed:', error)
    } finally {
      setLoading(false)
    }
  }

  // ============================================
  // TIMER HANDLERS
  // ============================================
  const handleStartTask = (task) => setTimerStartModal(task)

  const handleConfirmStart = (minutes) => {
    setTimerTask({ task: timerStartModal, sessionMinutes: minutes })
    setTimerStartModal(null)
  }

  const handleTimerStop = async (minutesSpent) => {
    if (minutesSpent >= 1 && timerService && timerCoachId && timerTask) {
      await timerService.logTime(timerCoachId, timerTask.task.id, timerTask.task.title, timerTask.task.category, minutesSpent)
    }
    setTimerTask(null)
  }

  const handleTimerComplete = async (minutesSpent) => {
    if (minutesSpent >= 1 && timerService && timerCoachId && timerTask) {
      await timerService.logTime(timerCoachId, timerTask.task.id, timerTask.task.title, timerTask.task.category, minutesSpent)
    }
    if (timerService && timerTask) {
      await timerService.completeTask(timerTask.task.id)
    }
    setTimerTask(null)
  }

  // ============================================
  // NAVIGATION
  // ============================================
  const navigateTo = (id) => {
    // Onthoud waar we vandaan kwamen zodat de terug-knop netjes terugkeert
    // (blijft binnen CoachHub, verlaat de app niet).
    if (id !== activeTab) setNavStack(s => [...s, activeTab])
    setHashTab(id)
    setActiveTab(id)
    setMoreOpen(false)
  }

  // Vanuit een modal naar het gereedschap van deze klant springen. De korte
  // vertraging komt uit de bestaande sprongen hierboven: het doel-tabblad
  // leest `selectedClient` bij het monteren, dus die moet eerst staan.
  const gaNaarMetKlant = (tabId, klant) => {
    if (klant) {
      const volledig = clients.find(c => c.id === klant.id) || klant
      setSelectedClient(volledig)
    }
    setTimeout(() => navigateTo(tabId), 50)
  }

  // Vanuit Coach Inzicht naar een builder gesprongen: de terugknop linksboven
  // brengt je dan terug in het inzicht van díe klant (23 nov 2026, Kersten).
  const [terugInzicht, setTerugInzicht] = useState(null) // { id, naam }
  const onthoudInzicht = (clientId) => {
    const c = clients.find(k => k.id === clientId)
    setTerugInzicht({ id: clientId, naam: String(c?.first_name || c?.name || '').split(' ')[0] })
  }
  useEffect(() => { if (activeTab === 'command') setTerugInzicht(null) }, [activeTab])
  const terugNaarInzicht = () => {
    const id = terugInzicht?.id
    setTerugInzicht(null)
    navigateTo('command')
    setTimeout(() => openKlantkaart(id), 60)
  }

  const goBack = () => {
    if (navStack.length === 0) return
    const prev = navStack[navStack.length - 1]
    setNavStack(s => s.slice(0, -1))
    setHashTab(prev)
    setActiveTab(prev)
    setMoreOpen(false)
  }

  const isPrimaryTab = PRIMARY_TABS.some(t => t.id === activeTab)
  const isMoreTab = !isPrimaryTab

  // ============================================
  // RENDER TAB CONTENT
  // ============================================
  // Geen hub-brede spinner meer: het tabblad staat er meteen en laadt zijn
  // eigen blokken (zie src/ui/Skelet.jsx). De lijsten uit initializeHub
  // (klanten, schema's, templates) vullen zich terwijl je al kijkt.
  // Elk tabblad in een vangnet: een fout toont daar een melding i.p.v. een
  // wit scherm, en gaat naar app_fouten.
  foutContext.pagina = `coach:${activeTab}`
  const renderTabContent = (tabId = activeTab) => (
    <PaginaVangnet key={tabId} pagina={`coach:${tabId}`}>{renderTabInhoud(tabId)}</PaginaVangnet>
  )
  const renderTabInhoud = (tabId) => {
    switch (tabId) {
      case 'command':
        return (
          <CoachCommandCenter 
            db={db} 
            clients={clients || []}
            onSelectClient={setSelectedClient}
            setActiveTab={navigateTo}
            onNavigatePlan={(clientId, planId) => {
              onthoudInzicht(clientId)
              const client = clients.find(c => c.id === clientId)
              if (client) setSelectedClient(client)
              setReviewPlanId(planId)
              setTimeout(() => navigateTo('ai-meals'), 50)
            }}
            onNavigateWorkout={(clientId) => {
              onthoudInzicht(clientId)
              const client = clients.find(c => c.id === clientId)
              if (client) setSelectedClient(client)
              setTimeout(() => navigateTo('workout-builder'), 50)
            }}
            onNavigateTab={(tabId, klant) => { if (klant?.id) onthoudInzicht(klant.id); gaNaarMetKlant(tabId, klant) }}
            onOpenMealPanel={(id) => setMealPanelClientId(id)}
            onOpenWorkoutPanel={(id) => setWorkoutPanelClientId(id)}
          />
        )
      case 'leads':
        return (
          <LeadManagement
            db={db}
            isMobile={isMobile}
            coachId={user?.id}
            user={user}
          />
        )
      case 'output':
        return <CoachOutputDashboard db={db} />
      case 'productivity':
        return <ProductivityHub db={db} isMobile={isMobile} onStartTask={handleStartTask} activeTaskId={timerTask?.task?.id} />
      case 'sales':
        return <SalesSection db={db} />
      case 'funnel':
        return <FunnelDashboard isMobile={isMobile} />
      case 'client-view':
        return <ClientViewTab db={db} isMobile={isMobile} />

      case 'client-intelligence':
        return (
          <ClientInfoTab
            client={null}
            onUpdate={handleUpdateClient}
            db={db}
            isMobile={isMobile}
          />
        )
      case 'business-os':
        return isEigenaar || isTeamlid ? <BusinessOS isMobile={isMobile} beperkt={!isEigenaar} /> : null
      case 'week-review':
        return <CoachWeekReview db={db} isMobile={isMobile} />
      case 'checkins':
        return <CoachCheckinDashboard db={db} clients={clients || []} />
      case 'challenge-hub':
        return <CoachChallengeHub db={db} clients={clients || []} />
      case 'client-agenda':
        return (
          <CoachAgendaTab
            db={db}
            clients={clients || []}
            selectedClient={selectedClient}
            onClientSelect={setSelectedClient}
            isMobile={isMobile}
          />
        )
      case 'plan-wizard':
        return <PlanWizardHub db={db} clients={clients || []} />
      case 'ai-meals':
        return (
          <MealPlanGenerator 
            db={db}
            clients={clients || []}
            selectedClient={selectedClient}
            onClientSelect={setSelectedClient}
            conceptPlanId={reviewPlanId}
            coachId={user?.id || null}
          />
        )
      case 'meal-templates':
        return <TemplateManager db={db} isMobile={isMobile} />
      case 'ingredient-photos':
        return <IngredientPhotoManager db={db} isMobile={isMobile} />
      case 'productfotos':
        return <ProductFotoKeuring db={db} isMobile={isMobile} />
      case 'meal-guide':
        return <MealGuideManager db={db} isMobile={isMobile} />
      case 'supplements':
        return (
          <SupplementsTab
            coach={user}
            clients={clients || []}
            db={db}
          />
        )
      case 'workout-builder':
        return <ManualWorkoutBuilder db={db} clients={clients || []} selectedClient={selectedClient} />
      case 'calls':
        return (
          <CallPlanningTab
            db={db}
            clients={clients || []}
            currentUser={user || null}
          />
        )
      case 'coachvids':
        return <CoachVideoTab clients={clients} db={db} />
      case 'workout-analytics':
        return <CoachWorkoutAnalytics db={db} coachId={user?.id} />
      case 'results':
        return <ResultsHub db={db} clients={clients || []} />
      case 'faq':
        return <CoachFAQManager db={db} />
      case 'notifications-hub':
        return <NotificationHub db={db} />
      case 'spots':
        return <SpotsManager db={db} compact={false} />
      case 'app-versies':
        return <AppVersiesPaneel db={db} />
      case 'app-gebruikers':
        return <AppGebruikersTab isMobile={isMobile} />
      case 'lab':
        return <LabHub isMobile={isMobile} />
      default:
        return (
          <CoachCommandCenter 
            db={db} 
            clients={clients || []}
            onSelectClient={setSelectedClient}
            setActiveTab={navigateTo}
            onNavigatePlan={(clientId, planId) => {
              const client = clients.find(c => c.id === clientId)
              if (client) setSelectedClient(client)
              setReviewPlanId(planId)
              setTimeout(() => navigateTo('ai-meals'), 50)
            }}
            onNavigateWorkout={(clientId) => {
              const client = clients.find(c => c.id === clientId)
              if (client) setSelectedClient(client)
              setTimeout(() => navigateTo('workout-builder'), 50)
            }}
            onOpenMealPanel={(id) => setMealPanelClientId(id)}
            onOpenWorkoutPanel={(id) => setWorkoutPanelClientId(id)}
          />
        )
    }
  }

  // ============================================
  // MAIN RENDER
  // ============================================
  return (
    <div style={{
      minHeight: '100vh',
      background: PAGINA_BG,
      // Reserve space for the WeekGoalsBar (fixed, top:0, ~32px + safe-area).
      // Without this the bar floats over the header and covers the
      // logout/switch/notification buttons. The bar hides itself when there
      // are no goals this week, so the reservation follows its visibility.
      paddingTop: (!clientMode && goalsBarVisible)
        ? 'calc(32px + env(safe-area-inset-top, 0px))'
        : 'env(safe-area-inset-top, 0px)'
    }}>
      {/* ═══ NOTIFICATIE BEL — bestuurd door WidgetSidebar (geen eigen tab meer) ═══ */}
      <CoachNotificationBell
        db={db}
        isMobile={isMobile}
        onNavigate={(planId) => { setReviewPlanId(planId); navigateTo('ai-meals') }}
        open={widgetOpen === 'notifications'}
        onOpenChange={(o) => setWidgetOpen(o ? 'notifications' : null)}
        onCountChange={setCount('notifications')}
      />

      {/* ═══ HEADER (verborgen — content verplaatst naar floating bel + bottom-nav) ═══ */}
      <header style={{ display: 'none' }}>

        {/* Top bar: Logo + Notifications + Logout */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: isMobile ? '0.625rem 1rem' : '0.75rem 1.5rem',
          borderBottom: `1px solid rgba(255, 255, 255, 0.03)`
        }}>
          {/* Logo */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}>
            <Crown size={isMobile ? 20 : 24} color={G.primary} style={{
              filter: 'drop-shadow(0 0 6px rgba(255, 215, 0, 0.4))'
            }} />
            <span style={{
              fontSize: isMobile ? '1rem' : '1.2rem',
              fontWeight: '800',
              color: G.primary,
              letterSpacing: '-0.03em'
            }}>
              MY ARC
            </span>
          </div>

          {/* Right: alleen notifications — Wissel + Uitlog zitten in de
              bottom-nav. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {!clientMode && <CoachNotificationBell db={db} isMobile={isMobile} onNavigate={(planId) => {
              setReviewPlanId(planId)
              navigateTo('ai-meals')
            }} />}
          </div>
        </div>

        {/* ═══ MEER DROPDOWN ═══
            Alleen de "Meer"-trigger blijft over in de top — primary tabs
            zitten in de bottom-nav. De dropdown geeft toegang tot alle
            secundaire tabs (sales, funnel, plan-wizard, ai-meals, etc.). */}
        {!clientMode && (
        <div style={{
          display: 'flex',
          alignItems: 'stretch',
          position: 'relative'
        }}>
          <div ref={moreRef} style={{ flex: 1, position: 'relative' }}>
            <button
              onClick={() => setMoreOpen(!moreOpen)}
              style={{
                width: '100%',
                height: '100%',
                padding: isMobile ? '0.625rem 0' : '0.75rem 0',
                background: 'transparent',
                border: 'none',
                borderBottom: isMoreTab 
                  ? `2px solid ${G.primary}` 
                  : '2px solid transparent',
                color: isMoreTab ? G.primary : 'rgba(255, 255, 255, 0.35)',
                fontSize: isMobile ? '0.7rem' : '0.8rem',
                fontWeight: isMoreTab ? '700' : '500',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.35rem',
                touchAction: 'manipulation',
                WebkitTapHighlightColor: 'transparent',
                transition: 'all 0.15s ease'
              }}
            >
              <MoreHorizontal size={isMobile ? 14 : 16} />
              {isMoreTab ? getTabLabel(activeTab) : 'Meer'}
              <ChevronDown 
                size={12} 
                style={{
                  transform: moreOpen ? 'rotate(180deg)' : 'rotate(0)',
                  transition: 'transform 0.2s ease'
                }} 
              />
            </button>

            {/* ═══ OUDE INLINE DROPDOWN — UITGEZET ═══
                De actieve Meer-dropdown is de geportaalde bottom-sheet verderop
                (createPortal → document.body). Deze inline absolute-versie zat
                gevangen in de stacking-context van de header; de portal-backdrop
                (z 2147483646) ving daardoor de kliks op de zichtbare menu-items
                op → "links niet aanklikbaar". Daarom niet renderen. */}
            {SHOW_LEGACY_INLINE_DROPDOWN && (
              <>
                {/* Backdrop */}
                <div style={{
                  position: 'fixed',
                  inset: 0,
                  zIndex: 199
                }} />
                
                {/* Menu */}
                <div style={{
                  position: 'absolute',
                  top: '100%',
                  right: isMobile ? '-1rem' : 0,
                  width: isMobile ? 'calc(100vw - 1rem)' : '280px',
                  maxHeight: '70vh',
                  overflowY: 'auto',
                  WebkitOverflowScrolling: 'touch',
                  background: 'rgba(14, 14, 14, 0.98)',
                  backdropFilter: 'blur(20px)',
                  border: `1px solid ${G.border}`,
                  borderTop: 'none',
                  borderRadius: '0 0 12px 12px',
                  boxShadow: '0 20px 60px rgba(0, 0, 0, 0.6)',
                  // Boven de floating side-widgets (z ~2.1 mld) — anders vangen
                  // die de klikken op dropdown-items rechts in beeld op.
                  zIndex: 2147483647,
                  animation: 'chDropIn 0.15s ease'
                }}>
                  {MORE_CATEGORIES.map((cat, catIdx) => (
                    <div key={cat.label}>
                      {/* Category label */}
                      <div style={{
                        padding: '0.5rem 1rem 0.25rem',
                        fontSize: '0.55rem',
                        fontWeight: '700',
                        color: G.text,
                        textTransform: 'uppercase',
                        letterSpacing: '0.08em',
                        borderTop: catIdx > 0 ? `1px solid rgba(255, 255, 255, 0.04)` : 'none'
                      }}>
                        {cat.label}
                      </div>
                      
                      {/* Items */}
                      {cat.items.map(item => {
                        const Icon = item.icon
                        const isActive = activeTab === item.id
                        return (
                          <button
                            key={item.id}
                            onClick={() => navigateTo(item.id)}
                            style={{
                              width: '100%',
                              padding: '0.625rem 1rem',
                              background: isActive ? G.bgStrong : 'transparent',
                              border: 'none',
                              color: isActive ? G.primary : 'rgba(255, 255, 255, 0.6)',
                              fontSize: '0.825rem',
                              fontWeight: isActive ? '600' : '400',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.625rem',
                              textAlign: 'left',
                              touchAction: 'manipulation',
                              WebkitTapHighlightColor: 'transparent',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <Icon size={15} style={{ opacity: isActive ? 1 : 0.5 }} />
                            {item.label}
                            {isActive && (
                              <div style={{
                                marginLeft: 'auto',
                                width: '5px',
                                height: '5px',
                                borderRadius: '50%',
                                background: G.primary,
                                boxShadow: `0 0 8px ${G.primary}`
                              }} />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  ))}
                  
                  {/* Logout in dropdown */}
                  <div style={{
                    padding: '0.5rem 0.75rem 0.75rem',
                    borderTop: `1px solid rgba(255, 255, 255, 0.04)`
                  }}>
                    <button
                      onClick={handleLogout}
                      style={{
                        width: '100%',
                        padding: '0.625rem',
                        background: 'rgba(239, 68, 68, 0.08)',
                        border: '1px solid rgba(239, 68, 68, 0.15)',
                        borderRadius: '8px',
                        color: '#ef4444',
                        fontSize: '0.8rem',
                        fontWeight: '600',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.4rem',
                        touchAction: 'manipulation'
                      }}
                    >
                      <LogOut size={14} />
                      Uitloggen
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

        </div>
        )}
      </header>

      {/* ═══ MAIN CONTENT ═══ */}
      {/* ═══ TERUG-KNOP ═══ */}
      {/* Zweeft linksboven; keert terug naar de vorige tab. Alleen zichtbaar als
          er iets is om naar terug te gaan (en niet in klantmodus). */}
      {!clientMode && terugInzicht && activeTab !== 'command' && (
        <button
          onClick={terugNaarInzicht}
          title="Terug naar Coach Inzicht"
          aria-label="Terug naar Coach Inzicht"
          style={{
            position: 'fixed',
            top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
            left: 12,
            zIndex: 121,
            height: 40, padding: '0 0.95rem 0 0.7rem',
            display: 'flex', alignItems: 'center', gap: 6,
            background: '#fff', color: '#0a0a0a',
            border: 'none', borderRadius: 999,
            fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 900, letterSpacing: '-0.01em',
            boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
            cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
          }}
        >
          <ArrowLeft size={17} strokeWidth={2.8} />
          Inzicht{terugInzicht.naam ? ` · ${terugInzicht.naam}` : ''}
        </button>
      )}
      {!clientMode && navStack.length > 0 && !(terugInzicht && activeTab !== 'command') && (
        <button
          onClick={goBack}
          title="Terug"
          aria-label="Terug"
          style={{
            position: 'fixed',
            top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
            left: 12,
            zIndex: 120,
            width: 40, height: 40, padding: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'rgba(10,10,10,0.7)',
            backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: '50%',
            color: '#fff',
            cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
          }}
        >
          <ArrowLeft size={18} strokeWidth={2.2} />
        </button>
      )}

      <main data-coach-hoofd="" style={{
        minHeight: 'calc(100vh - 100px)',
        // Ruimte onderaan voor de floating bottom-nav (zelfde pattern als
        // ClientDashboard) — anders verdwijnt content onder de balk.
        paddingBottom: (splitActief || meekijkVol) ? 0 : '90px',
      }}>
        {splitActief ? (
          // Twee tabbladen naast elkaar. De hele strook is schermhoog en elk
          // paneel scrollt apart — anders schuift de rechterkant mee als je
          // links naar beneden gaat, en dat is precies wat je niet wil bij
          // twee dingen die je naast elkaar legt.
          <div ref={splitRef} style={{
            display: 'flex', alignItems: 'stretch',
            height: splitHoogte,
          }}>
            {/* De transform maakt van deze helft een positioneringskader: alles
                wat erbinnen position:fixed gebruikt (coach-insight modal,
                swap-schermen) rekent voortaan tegen deze helft in plaats van
                tegen het hele scherm. Zonder dit dekt één modal je beide
                helften af en heb je niets meer aan de split. */}
            <div style={{
              width: `${splitRatio}%`, minWidth: 0,
              display: 'flex', flexDirection: 'column',
              position: 'relative', transform: 'translateZ(0)',
            }} ref={setHostLinks}>
              <PaneelKop
                tabId={activeTab}
                onKies={(id) => navigateTo(id)}
                kant="links"
                primaireTabs={primaireTabs}
              />
              <div style={{ flex: 1, minWidth: 0, overflow: 'auto', WebkitOverflowScrolling: 'touch',
                '--paneel-hoogte': '100%', '--paneel-afstand': '0px', '--paneel-top': '0px',
                // De strook trok de navbalk-ruimte al van z'n hoogte af.
                '--paneel-navruimte': '0px' }}>
                <ModalHostProvider value={hostLinks}><Suspense fallback={<div style={{ padding: '3rem', display: 'flex', justifyContent: 'center' }}><div style={{ width: 32, height: 32, border: '3px solid rgba(255,255,255,0.15)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.9s linear infinite' }} /></div>}>{renderTabContent(activeTab)}</Suspense></ModalHostProvider>
              </div>
            </div>

            <div
              onPointerDown={startSplitResize}
              title="Sleep om de verdeling te wijzigen"
              style={{
                width: 7, flexShrink: 0, cursor: 'col-resize',
                background: 'rgba(255,255,255,0.06)',
                borderLeft: '1px solid rgba(255,255,255,0.08)',
                borderRight: '1px solid rgba(255,255,255,0.08)',
                touchAction: 'none',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.2)' }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.06)' }}
            />

            <div style={{
              flex: 1, minWidth: 0,
              display: 'flex', flexDirection: 'column',
              position: 'relative', transform: 'translateZ(0)',
            }} ref={setHostRechts}>
              <PaneelKop
                tabId={splitTab}
                onKies={(id) => setSplitTab(id)}
                onSluit={() => setSplitTab(null)}
                kant="rechts"
                primaireTabs={primaireTabs}
              />
              <div style={{ flex: 1, minWidth: 0, overflow: 'auto', WebkitOverflowScrolling: 'touch',
                '--paneel-hoogte': '100%', '--paneel-afstand': '0px', '--paneel-top': '0px',
                // De strook trok de navbalk-ruimte al van z'n hoogte af.
                '--paneel-navruimte': '0px' }}>
                <ModalHostProvider value={hostRechts}><Suspense fallback={<div style={{ padding: '3rem', display: 'flex', justifyContent: 'center' }}><div style={{ width: 32, height: 32, border: '3px solid rgba(255,255,255,0.15)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.9s linear infinite' }} /></div>}>{renderTabContent(splitTab)}</Suspense></ModalHostProvider>
              </div>
            </div>
          </div>
        ) : <Suspense fallback={<div style={{ padding: '3rem', display: 'flex', justifyContent: 'center' }}><div style={{ width: 32, height: 32, border: '3px solid rgba(255,255,255,0.15)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.9s linear infinite' }} /></div>}>{renderTabContent()}</Suspense>}
      </main>

      {/* ═══ FLOATING BOTTOM NAV ═══ */}
      {/* Command / Leads / Business OS / Meer / Split / Uitloggen.
          Output, Productivity en Agenda zitten in Meer. Verborgen in
          klantmodus (terug via de oog-toggle linksonder). */}
      {!clientMode && !meekijkVol && (
        <nav style={{
          position: 'fixed',
          bottom: 'calc(14px + env(safe-area-inset-bottom, 0px))',
          left: isMobile ? 10 : '50%',
          right: isMobile ? 10 : 'auto',
          transform: isMobile ? 'none' : 'translateX(-50%)',
          width: isMobile ? 'auto' : 'min(600px, calc(100vw - 32px))',
          // Zelfde tint als de pagina, en geen zware schaduw: die tekende
          // een donkere band rond de balk.
          background: PAGINA_BG,
          border: '1px solid rgba(255,255,255,0.1)',
          borderRadius: 12,
          padding: '0.2rem 0.25rem',
          zIndex: 100,
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-around', alignItems: 'center', gap: 1 }}>
            {primaireTabs.map(item => (
              <NavKnop
                key={item.id} label={item.label} icon={item.icon} isMobile={isMobile}
                actief={activeTab === item.id}
                onClick={() => navigateTo(item.id)}
              />
            ))}

            {/* Meer — opent een bottom-sheet met alle secundaire tabs */}
            <NavKnop
              label="Meer" icon={MoreHorizontal} isMobile={isMobile}
              actief={moreOpen || isMoreTab}
              onClick={() => setMoreOpen(o => !o)}
            />

            {/* Split — twee tabbladen naast elkaar. Hoort in deze balk en niet
                alleen in de header: die scrollt weg zodra je in een tab werkt,
                en dan is de knop nergens te bekennen. Alleen desktop. */}
            {!isMobile && (
              <NavKnop
                label="Split" icon={Columns2} isMobile={isMobile}
                actief={!!splitTab}
                title={splitTab ? 'Split screen uit' : 'Split screen: tweede tabblad ernaast'}
                onClick={() => setSplitTab(t => t ? null : (activeTab === 'workout-builder' ? 'ai-meals' : 'workout-builder'))}
              />
            )}

            <NavKnop
              label="Uitloggen" icon={LogOut} isMobile={isMobile}
              kleur="#ef4444"
              onClick={handleLogout}
            />
          </div>
        </nav>
      )}

      {/* ═══ MEER BOTTOM-SHEET ═══ */}
      {/* Opent boven de bottom-nav als de coach op "Meer" tikt. Bevat
          alle secundaire tabs (sales, funnel, plan-wizard, ai-meals,
          meal-templates, supplements, workout-builder, calls, coachvids,
          workout-analytics, spots, client-intel, checkins, etc.). */}
      {moreOpen && createPortal((
        <>
          <div
            onClick={() => setMoreOpen(false)}
            style={{
              position: 'fixed', inset: 0,
              background: 'rgba(0,0,0,0.5)',
              // Boven de floating side-widgets (z ~2.1 mld) zodat klikken in het
              // Meer-menu niet 'doorvallen' naar die widgets/pagina eronder.
              zIndex: 2147483646,
            }}
          />
          <div style={{
            position: 'fixed',
            bottom: 'calc(72px + env(safe-area-inset-bottom, 0px))',
            left: isMobile ? 10 : '50%',
            right: isMobile ? 10 : 'auto',
            transform: isMobile ? 'none' : 'translateX(-50%)',
            width: isMobile ? 'auto' : 'min(720px, calc(100vw - 32px))',
            maxHeight: 'calc(100vh - 200px)',
            overflowY: 'auto',
            background: 'rgba(10, 10, 10, 0.96)',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 22,
            boxShadow: '0 -18px 48px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,215,0,0.04)',
            zIndex: 2147483647,
          }}>
            {(() => {
              const alle = MORE_CATEGORIES.flatMap(c => c.items)
              const vind = (id) => alle.find(t => t.id === id)
              const rest = alle.filter(t => ![...MEER_BUSINESS, ...MEER_COACHING, MEER_OOGJE].includes(t.id))
              const kolommen = [
                { titel: 'Business', items: MEER_BUSINESS.map(vind).filter(Boolean) },
                { titel: 'Coaching', items: [...MEER_COACHING.map(vind).filter(Boolean), ...rest], oogje: vind(MEER_OOGJE) },
              ]
              const ga = (id) => { navigateTo(id); setMoreOpen(false) }
              return (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: isMobile ? 6 : 14, padding: isMobile ? '0.9rem 0.6rem 0.5rem' : '1.1rem 1rem 0.6rem' }}>
                  {kolommen.map(kol => (
                    <div key={kol.titel} style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: isMobile ? '0 0.5rem 0.45rem' : '0 0.7rem 0.55rem' }}>
                        <span style={{ flex: 1, fontSize: isMobile ? '1.05rem' : '1.25rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em' }}>{kol.titel}</span>
                        {kol.oogje && (
                          <button onClick={() => ga(kol.oogje.id)} title="Meekijken met een klant" aria-label="Meekijken" style={{
                            width: 34, height: 34, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, border: 'none', cursor: 'pointer',
                            background: activeTab === kol.oogje.id ? '#fff' : 'transparent', color: activeTab === kol.oogje.id ? '#000' : '#fff',
                            touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                          }}>
                            <Eye size={19} strokeWidth={2.4} />
                          </button>
                        )}
                      </div>
                      {/* Grote vakken, twee naast elkaar: icoon met de naam klein
                          eronder (13 nov 2026, Kersten). */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: isMobile ? 6 : 8 }}>
                        {kol.items.map(item => {
                          const Icon = item.icon
                          const isActive = activeTab === item.id
                          return (
                            <button key={item.id} onClick={() => ga(item.id)} title={item.label} aria-label={item.label} style={{
                              height: isMobile ? 64 : 76, borderRadius: 14, cursor: 'pointer',
                              background: isActive ? '#fff' : 'rgba(255,255,255,0.05)', color: isActive ? '#000' : '#fff',
                              border: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5,
                              fontFamily: 'inherit', padding: '0 4px', minWidth: 0,
                              touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                            }}>
                              <Icon size={isMobile ? 22 : 26} strokeWidth={2.2} />
                              <span style={{ maxWidth: '100%', fontSize: isMobile ? '0.6rem' : '0.66rem', fontWeight: 800, letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', opacity: isActive ? 1 : 0.7 }}>{item.label}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )
            })()}

            {/* Wissel naar Kerstens klantaccount (20 nov 2026). Alleen zichtbaar voor zijn
                twee eigen accounts, geen wachtwoord bewaard: zie src/accountWissel.js. */}
            <div style={{ padding: '0.6rem 1.1rem 0.8rem', borderTop: '1px solid rgba(255,255,255,0.04)' }}>
              <AccountWisselKnop style={{ width: '100%' }} />
            </div>
          </div>
        </>
      ), document.body)}

      {/* ═══ FLOATING TASK TIMER ═══ */}
      {timerStartModal && (
        <StartTaskModal
          task={timerStartModal}
          isMobile={isMobile}
          onStart={handleConfirmStart}
          onClose={() => setTimerStartModal(null)}
        />
      )}

      {/* Gino op elke pagina (10 nov 2026): zwevende bol aan de zijkant, klik =
          het chatblok met dezelfde gesprekken. Niet als Business OS zelf al in
          beeld is (hoofdtab of split), anders praten er twee Gino's door elkaar. */}
      {(isEigenaar || isTeamlid) && !clientMode && !isMobile && activeTab !== 'business-os' && splitTab !== 'business-os' && (
        <Suspense fallback={null}>
          <BusinessOS zwevend isMobile={isMobile} beperkt={!isEigenaar} />
        </Suspense>
      )}

      {timerTask && (
        <FloatingTaskTimer
          task={timerTask.task}
          sessionMinutes={timerTask.sessionMinutes}
          isMobile={isMobile}
          onComplete={handleTimerComplete}
          onStop={handleTimerStop}
        />
      )}

      {/* Goals overlay — fixed-top strip + tap to expand. Verbergt zichzelf
          als er deze week geen doelen zijn; verborgen in klantmodus. */}
      {!clientMode && (
        <WeekGoalsBar
          db={db}
          coachId={user?.id}
          isMobile={isMobile}
          onVisibleChange={setGoalsBarVisible}
        />
      )}

      {/* Issues / ideas / klant-pijnpunten — allen bestuurd via WidgetSidebar.
          De widgets zelf renderen alleen nog hun slide-out panel; de quick-
          access knop staat in de sidebar onderaan. */}
      <IssueNotesWidget
        db={db}
        coachId={user?.id}
        open={widgetOpen === 'issues'}
        onOpenChange={(o) => setWidgetOpen(o ? 'issues' : null)}
        onCountChange={setCount('issues')}
        onClaudePendingChange={setIssuesClaudePending}
      />
      <ContentIdeasWidget
        db={db}
        coachId={user?.id}
        open={widgetOpen === 'ideas'}
        onOpenChange={(o) => setWidgetOpen(o ? 'ideas' : null)}
        onCountChange={setCount('ideas')}
      />
      <ClientProblemsWidget
        db={db}
        coachId={user?.id}
        open={widgetOpen === 'problems'}
        onOpenChange={(o) => setWidgetOpen(o ? 'problems' : null)}
        onCountChange={setCount('problems')}
      />

      {/* Klantmodus-toggle — altijd zichtbaar (klein, links onderin) zodat je
          de coach-only balken kunt verbergen als een klant meekijkt. */}
      <button
        onClick={toggleClientMode}
        title={clientMode ? 'Klantmodus uit — toon balken' : 'Klantmodus aan — verberg balken (issues, quick-links, goals)'}
        style={{
          // Mobiel: boven de onderbalk, die zelf op de safe-area staat. Zonder
          // de safe-area hier lag het oog op iPhone boven op de Command-tab.
          position: 'fixed', left: isMobile ? 10 : 14,
          bottom: isMobile ? 'calc(70px + env(safe-area-inset-bottom, 0px))' : 18,
          zIndex: 2147483200,
          width: 40, height: 40, borderRadius: 10,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: clientMode ? 'rgba(16,185,129,0.18)' : 'rgba(0,0,0,0.55)',
          border: `1px solid ${clientMode ? 'rgba(16,185,129,0.5)' : 'rgba(255,255,255,0.12)'}`,
          color: clientMode ? '#34d399' : 'rgba(255,255,255,0.6)',
          backdropFilter: 'blur(8px)', cursor: 'pointer',
          boxShadow: '0 4px 14px rgba(0,0,0,0.4)',
          touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
        }}
      >
        {clientMode ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>

      {/* Eén verticale balk rechts met snel-knoppen voor alle widgets.
          Verborgen in klantmodus. */}
      {/* Business OS op mobiel: als rij naast het oog, boven de onderbalk.
          Verticaal lag hij over de chatbalk en verborg hij de verzendknop. */}
      {!clientMode && <WidgetSidebar
        isMobile={isMobile}
        plek={isMobile && activeTab === 'business-os' ? 'rij' : undefined}
        achtergrond={PAGINA_BG}
        buttons={[
          {
            id: 'notifications', label: 'Meldingen', Icon: Bell, color: G.primary,
            active: widgetOpen === 'notifications', badge: widgetCounts.notifications,
            onClick: () => setWidgetOpen(o => o === 'notifications' ? null : 'notifications'),
          },
          {
            id: 'todo', label: 'To-do', Icon: ListTodo, color: G.primary,
            active: showMatrix || showTodoModal,
            onClick: () => setShowMatrix(v => !v),
          },
          {
            id: 'intake', label: 'Intake', Icon: ClipboardCheck, color: G.primary,
            active: showIntakeLookup,
            onClick: () => setShowIntakeLookup(true),
          },
          {
            id: 'issues', label: 'Issues', Icon: Bug, color: '#fca5a5',
            active: widgetOpen === 'issues', badge: widgetCounts.issues,
            goldBadge: issuesClaudePending,
            onClick: () => setWidgetOpen(o => o === 'issues' ? null : 'issues'),
          },
          {
            id: 'ideas', label: 'Ideeën', Icon: Lightbulb, color: '#c4b5fd',
            active: widgetOpen === 'ideas', badge: widgetCounts.ideas,
            onClick: () => setWidgetOpen(o => o === 'ideas' ? null : 'ideas'),
          },
          {
            // "Problemen" stond hier en werd niet gebruikt. Daarvoor in de
            // plaats: snelle berichten aan klanten. Zelfde scherm als het
            // DM-kopieercentrum bij de leads, maar met een eigen voorraad —
            // een lead-openingszin hoort niet tussen je klantberichten.
            id: 'berichten', label: 'Berichten', Icon: MessageSquare, color: '#7dd3fc',
            active: showBerichten,
            onClick: () => setShowBerichten(true),
          },
        ]}
      />}

      {showBerichten && (
        <DMBibleModal
          db={db}
          coachId={user?.id}
          isMobile={isMobile}
          scope="coach"
          titel="Snelle berichten"
          open={showBerichten}
          onClose={() => setShowBerichten(false)}
        />
      )}

      {showIntakeLookup && (
        <IntakeLookupModal
          db={db}
          clients={clients}
          isMobile={isMobile}
          onClose={() => setShowIntakeLookup(false)}
          onNavigate={gaNaarMetKlant}
        />
      )}

      {showMatrix && (
        <PrioriteitenMatrix coachId={user?.id} isMobile={isMobile} onClose={() => setShowMatrix(false)} />
      )}

      {showTodoModal && (
        <QuickTodoModal
          db={db}
          coachId={user?.id}
          isMobile={isMobile}
          onOpenProductivity={() => navigateTo('productivity')}
          onClose={() => setShowTodoModal(false)}
          onStartTask={handleStartTask}
          activeTaskId={timerTask?.task?.id}
        />
      )}

      {mealPanelClientId && (
        <ClientContextPanel
          db={db}
          isMobile={isMobile}
          clientId={mealPanelClientId}
          isFloating={true}
          onClose={() => setMealPanelClientId(null)}
        />
      )}

      {workoutPanelClientId && (
        <WorkoutContextPanel
          db={db}
          isMobile={isMobile}
          clientId={workoutPanelClientId}
          isFloating={true}
          onClose={() => setWorkoutPanelClientId(null)}
        />
      )}

      {/* ═══ CSS ═══ */}
      <style>{`
        @keyframes chSpin {
          to { transform: rotate(360deg); }
        }
        @keyframes chDropIn {
          from { opacity: 0; transform: translateY(-4px); }
          to { opacity: 1; transform: translateY(0); }
        }
        * { box-sizing: border-box; }
        body { overflow-x: hidden; }
        input, select, textarea { font-size: 16px !important; }
        button { font-family: inherit; }
      `}</style>
    </div>
  )
}


// ── Knop in de onderbalk ────────────────────────────────────────────────────
// Icoon + label. Actief = fel wit, extra vet, op een licht wit vlak; de rest
// iets gedimd en minder vet. Geen geel meer in de balk.
function NavKnop({ label, icon, actief, kleur, onClick, title, isMobile }) {
  const Icon = icon
  const tint = kleur || (actief ? '#fff' : 'rgba(255,255,255,0.62)')
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        flex: 1,
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 2,
        padding: '0.2rem 0.15rem',
        background: actief ? 'rgba(255,255,255,0.1)' : 'transparent',
        border: 'none', borderRadius: 8,
        cursor: 'pointer', fontFamily: 'inherit',
        touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
        minHeight: 40, minWidth: 40,
        transition: 'background 0.15s ease',
      }}
    >
      <Icon size={isMobile ? 18 : 19} color={tint} strokeWidth={actief ? 2.6 : 2} />
      <span style={{
        fontSize: isMobile ? '0.56rem' : '0.6rem',
        fontWeight: actief ? 800 : 600,
        color: tint,
        letterSpacing: '-0.01em', lineHeight: 1,
        whiteSpace: 'nowrap',
      }}>
        {label}
      </span>
    </button>
  )
}

// ── Paneel-kop voor split screen ────────────────────────────────────────────
// Per helft: welk tabblad staat hier, en een keuzelijst om te wisselen. Een
// native select i.p.v. een eigen dropdown: hij past in 26px hoogte, groepeert
// vanzelf per categorie en werkt met het toetsenbord.
function PaneelKop({ tabId, onKies, onSluit, kant, primaireTabs }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0,
      padding: '0.35rem 0.6rem',
      background: '#0d0d0d',
      borderBottom: '1px solid rgba(255,255,255,0.08)',
    }}>
      <span style={{
        fontSize: '0.55rem', fontWeight: 800, letterSpacing: '0.1em',
        textTransform: 'uppercase', color: 'rgba(255,255,255,0.25)', flexShrink: 0,
      }}>
        {kant}
      </span>
      <select
        value={tabId || ''}
        onChange={(e) => onKies(e.target.value)}
        style={{
          flex: 1, minWidth: 0,
          background: 'rgba(255,255,255,0.05)',
          border: '1px solid rgba(255,255,255,0.1)',
          borderRadius: 6, color: '#fff',
          fontSize: '0.78rem', fontWeight: 800, fontFamily: 'inherit',
          padding: '0.25rem 0.4rem', outline: 'none', cursor: 'pointer',
        }}
      >
        {primaireTabs.map(t => (
          <option key={t.id} value={t.id} style={{ background: '#111' }}>{t.label}</option>
        ))}
        {MORE_CATEGORIES.map(cat => (
          <optgroup key={cat.label} label={cat.label} style={{ background: '#111' }}>
            {cat.items.map(i => (
              <option key={i.id} value={i.id} style={{ background: '#111' }}>{i.label}</option>
            ))}
          </optgroup>
        ))}
      </select>
      {onSluit && (
        <button
          onClick={onSluit}
          title="Split sluiten"
          style={{
            width: 24, height: 24, flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)',
            cursor: 'pointer', touchAction: 'manipulation',
          }}
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}

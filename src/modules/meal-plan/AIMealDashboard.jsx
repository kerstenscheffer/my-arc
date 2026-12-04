// src/modules/meal-plan/AIMealDashboard.jsx
// ✅ OPTIMISTIC UPDATES - Instant UI zonder hard refresh
// ✅ v6.1 - Fixed: Zero top padding, MacroOverview flush
// ✅ v6.2 - Added: SupplementPlanPanel integration
// ✅ v6.3 - Fixed: Supplement button styled to match dashboard design
import React, { useState, useEffect } from 'react'
import { createPortal } from '../../client/paginaPortal'
import { MaaltijdSkelet, MEAL_BANNER_URL } from '../../client/PaginaSkeletten'
import usePaginaTerug from '../../client/usePaginaTerug'
import AIMealPlanService from './AIMealPlanService'

// Core Components
import AIDaySchedule from './components/AIDaySchedule'
import DagTemplatePaneel from './components/DagTemplatePaneel'
import ShoppingHub from '../shopping/ShoppingHub'
import { ShoppingCart, X, Eye, EyeOff, BarChart3 } from 'lucide-react'
import AIWeekPlanner from './components/AIWeekPlanner'
import MealSetupWizard from './components/wizard/MealSetupWizard'

// New (overhaul) — header + macro hero + more sheet
import MealDayNavHeader from './components/MealDayNavHeader'
import { zetWaterDatum } from '../../client/components/waterDatum'
import MealDaySummaryModal from './components/MealDaySummaryModal'
import MacroHero from './components/MacroHero'
import { dagVenster } from './utils/dagVenster'
import MealLogFAB from './components/MealLogFAB'
import DonePanel from './components/DonePanel'
import MoreActionsSheet from './components/MoreActionsSheet'
// `RemainingPill` is verwijderd uit de UI (kcal-totaal staat al in MacroHero
// + nieuwe samenvattingsmodal). `resolveMealMode` / `updateMealMode` zijn
// ook weg — Plan/Free toggle is geschrapt; we tonen altijd plan-mode.

// Day-of-week metadata used by both the lifted DaySelector and downstream timeline.
const DAYS_OF_WEEK = [
  { id: 0, name: 'Ma', key: 'monday' },
  { id: 1, name: 'Di', key: 'tuesday' },
  { id: 2, name: 'Wo', key: 'wednesday' },
  { id: 3, name: 'Do', key: 'thursday' },
  { id: 4, name: 'Vr', key: 'friday' },
  { id: 5, name: 'Za', key: 'saturday' },
  { id: 6, name: 'Zo', key: 'sunday' },
]
// Kop van de voedingspagina: foto die onderin dood loopt in het zwart, met de
// titel eroverheen. Zelfde vorm als de kop van de workout-pagina, zodat de
// twee pagina's op elkaar lijken.


const getTodayIndex = () => {
  const day = new Date().getDay()
  return day === 0 ? 6 : day - 1
}
const dayKeyToIndex = (key) => {
  if (key === 'today' || !key) return getTodayIndex()
  const i = DAYS_OF_WEEK.findIndex(d => d.key === key)
  return i >= 0 ? i : getTodayIndex()
}
const indexToDate = (idx, weekOffset = 0) => {
  const todayIdx = getTodayIndex()
  const date = new Date()
  date.setDate(date.getDate() + (idx - todayIdx) + weekOffset * 7)
  return date
}

// Challenge Sidebar
import MealChallengeSidebar from '../../client/components/MealChallengeSidebar'
import ChallengeProgressTab from '../challenge-monitor/ChallengeProgressTab'
import BelangrijkeVideo from '../../client/components/BelangrijkeVideo'

// Modals
import AIAlternativesModal, { voorladenWisselPool } from './components/AIAlternativesModal'
import { resolveFoodImage } from './foodImageFallback'
import DagenKiezer from './components/DagenKiezer'
import WisselStappen from './components/WisselStappen'
import { weekplanVoorWeek } from './DayTemplateService'
import { zetMaaltijdOpDagen, haalMaaltijdWegOpDagen, zetPreWorkoutOpTrainingsdagen, zetMomentOpDagen } from './dagAanpassingen'
import MomentVenster from './components/MomentVenster'
import { isTrainingsdag, preWorkoutUitDag, PRE_WORKOUT_SLOT, doelenMetPreWorkout, preWorkoutVanPlan } from './utils/preWorkoutMeal'
import AIMealInfoModal from './components/AIMealInfoModal'
import AIFavoritesModal from './components/AIFavoritesModal'
import AIMealHistoryModal from './components/AIMealHistoryModal'

// Video Widget

// ✅ NIEUW: Supplement Panel
import SupplementPlanPanel from '../supplements/SupplementPlanPanel'

// Coach meal suggestions slider (issue f57b5a95)

// ✅ NIEUW: Weekly Nutrition Overview
import WeeklyNutritionOverview from './components/food-log/WeeklyNutritionOverview'

// ✅ NIEUW: Client Documents (PDF viewer)
import ClientDocumentsSection from '../coach-command-center/components/insight/ClientDocumentsSection'

export default function AIMealDashboard({ client, onNavigate, db, alleenKijken = false }) {
  const [service] = useState(() => new AIMealPlanService(db))
  const isMobile = window.innerWidth <= 768
  
  const [loading, setLoading] = useState(true)
  const [dashboardData, setDashboardData] = useState(null)
  const [selectedDay, setSelectedDay] = useState('today')
  // Gaat omhoog zodra er een dagtemplate is toegepast. De dagweergave luistert
  // daarnaar en haalt zijn dag opnieuw op, zodat je meteen het nieuwe eten
  // ziet in plaats van het oude tot je de pagina ververst.
  const [dagRefreshKey, setDagRefreshKey] = useState(0)
  // De boodschappenlijst hoort bij je eten, niet in een apart tabblad achter
  // "Meer". Hij opent nu vanaf de kop van deze pagina.
  const [shopOpen, setShopOpen] = useState(false)
  // Het dagen-paneel wordt nu geopend vanaf de dagnaam in de kop, niet meer
  // vanaf een tab tegen de linkerrand van het scherm.
  const [dagenOpen, setDagenOpen] = useState(false)
  const [showWeekPlanner, setShowWeekPlanner] = useState(false)
  const [showWizard, setShowWizard] = useState(false)
  // Counter dat AIDaySchedule's FoodLogModal triggert wanneer de FAB
  // wordt ingedrukt. Increment = open.
  const [foodLogTrigger, setFoodLogTrigger] = useState(0)
  // Tabblad waarop het log-venster opent: 'search' vanaf de ronde knop,
  // 'meals' vanuit "Maaltijd aanmaken" in het wisselvenster.
  const [foodLogTab, setFoodLogTab] = useState('search')
  // Snel loggen openen van buitenaf (het plusje in de agenda op Home). Via een
  // gebeurtenis als deze pagina al open staat, en via een vlaggetje als hij nog
  // moet laden; wie het eerst is ruimt het vlaggetje op.
  useEffect(() => {
    const open = () => {
      let vlag = null
      try { vlag = sessionStorage.getItem('myarc_open_voedingslog'); sessionStorage.removeItem('myarc_open_voedingslog') } catch { /* geen opslag */ }
      if (!vlag) return
      setFoodLogTab('search')
      setFoodLogTrigger(n => n + 1)
      // Laadt de pagina nog, dan bestaat het dagschema (dat het venster opent)
      // nog niet en gaat de eerste tik verloren: daarom nog een keer, iets later.
      if (koud) setTimeout(() => setFoodLogTrigger(n => n + 1), 1200)
    }
    let koud = true
    open()
    koud = false
    window.addEventListener('myarc:open-voedingslog', open)
    return () => window.removeEventListener('myarc:open-voedingslog', open)
  }, [])
  // Weken vooruit of terug, gestuurd door de pijlen in de kop.
  const [weekOffset, setWeekOffset] = useState(0)
  
  const [modals, setModals] = useState({
    alternatives: null,
    info: null,
    history: false,
    summary: false,
    favorites: false,
    supplements: false,
    weekOverview: false,
    more: false,
    documents: false,
  })

  // Incremented when a meal is logged/deleted on a past day; causes MacroHero
  // to clear its day-cache and re-fetch fresh totals for that day.
  const [pastDayRefreshKey, setPastDayRefreshKey] = useState(0)
  // Zie kiesWissel: een halve seconde niets doorlaten na het wisselen.
  const [naWisselSchild, setNaWisselSchild] = useState(false)

  // Meal view mode: standaard 'plan' (toont plan-slots). Als het meal-plan is
  // uitgeschakeld (`clients.meal_plan_visible = false`) valt 'm terug op 'free'
  // — food-logging blijft werken, alleen de geplande slots verdwijnen. De coach
  // kan dit togglen via client-insight; de client zelf via de knop op deze pagina.
  const [mealPlanVisible, setMealPlanVisible] = useState(client?.meal_plan_visible !== false)
  const [savingVisibility, setSavingVisibility] = useState(false)
  useEffect(() => { setMealPlanVisible(client?.meal_plan_visible !== false) }, [client?.meal_plan_visible])

  // De waterfles (in ClientDashboard) volgt de dag die je hier bekijkt, zodat
  // je ook achteraf water bij gisteren kunt zetten.
  useEffect(() => {
    zetWaterDatum(indexToDate(dayKeyToIndex(selectedDay), weekOffset))
  }, [selectedDay, weekOffset])
  useEffect(() => () => zetWaterDatum(null), [])
  // Zonder actief plan altijd de vrije stand: eten loggen, water, macro's
  // uit het profiel. Eerder verving een lege staat de hele pagina ("Geen
  // actief meal plan"); dat is weg (issue 9 okt 2026).
  const heeftPlan = !!dashboardData?.activePlan
  const mealMode = (mealPlanVisible && heeftPlan) ? 'plan' : 'free'

  const toggleMealPlanVisible = async () => {
    if (savingVisibility || !client?.id) return
    const next = !mealPlanVisible
    setMealPlanVisible(next)
    setSavingVisibility(true)
    try {
      const { error } = await db.supabase.from('clients').update({ meal_plan_visible: next }).eq('id', client.id)
      if (error) throw error
      window.dispatchEvent(new CustomEvent('myarc:client-update', { detail: { meal_plan_visible: next } }))
    } catch (e) {
      console.error('meal_plan_visible update failed:', e)
      setMealPlanVisible(!next) // rollback
    }
    setSavingVisibility(false)
  }
  
  useEffect(() => {
    if (client?.id) {
      loadDashboardData()
      // Wisselvenster alvast vullen, dan staat het er direct bij de eerste tik.
      voorladenWisselPool(db?.supabase)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client?.id])

  // Past de coach de macro's aan terwijl dit scherm openstaat, dan hoort dit
  // mee te bewegen. De targets worden hier vers uit de database gehaald, maar
  // alleen bij het laden — zonder dit bleef de ring het oude doel tonen tot
  // iemand de pagina verversde.
  useEffect(() => {
    const opWijziging = (e) => {
      if (!client?.id || e?.detail?.clientId !== client.id) return
      loadDashboardData()
    }
    window.addEventListener('myarc:macros-gewijzigd', opWijziging)
    return () => window.removeEventListener('myarc:macros-gewijzigd', opWijziging)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client?.id])
  // Terug op Voeding: de pagina bleef staan, maar op Home kan intussen een
  // maaltijd zijn afgevinkt. Stil verversen (geen skelet, dashboardData is er al).
  usePaginaTerug('meal', () => { if (client?.id) loadDashboardData() })
  
  const loadDashboardData = async () => {
    console.log('🚀 Loading AI dashboard data')
    // Alleen het volle laadscherm bij de eerste keer. Bij een herlaadbeurt
    // (na een wissel of een log) bleef anders het hele dagoverzicht even weg
    // en werd het daarna opnieuw opgebouwd — met alle bijwerkingen van dien.
    if (!dashboardData) setLoading(true)
    
    try {
      // Dashboard, verse macrodoelen en wat er vandaag gegeten is tegelijk
      // ophalen; die laatste twee wachtten eerst op het dashboard.
      const [data, versDoel, realConsumed] = await Promise.all([
        service.loadAIDashboardData(client.id),
        db.supabase.from('clients')
          .select('target_calories, target_protein, target_carbs, target_fat')
          .eq('id', client.id).single()
          .then(r => r, () => ({ data: null })),
        calculateConsumedFromDB(),
      ])
      
      if (data.dailyTotals) {
        // Fresh targets from DB — not cached client prop
        let planTargets = {
          calories: client.target_calories || 0,
          protein: client.target_protein || 0,
          carbs: client.target_carbs || 0,
          fat: client.target_fat || 0
        }
        const fc = versDoel?.data
        if (fc) {
          planTargets = {
            calories: fc.target_calories || planTargets.calories,
            protein: fc.target_protein || planTargets.protein,
            carbs: fc.target_carbs || planTargets.carbs,
            fat: fc.target_fat || planTargets.fat
          }
        }
        
        data.dailyTotals.targets = planTargets
        data.dailyTotals.consumed = realConsumed
        
        data.dailyTotals.percentages = {
          calories: planTargets.calories > 0 ? Math.round((realConsumed.calories / planTargets.calories) * 100) : 0,
          protein: planTargets.protein > 0 ? Math.round((realConsumed.protein / planTargets.protein) * 100) : 0,
          carbs: planTargets.carbs > 0 ? Math.round((realConsumed.carbs / planTargets.carbs) * 100) : 0,
          fat: planTargets.fat > 0 ? Math.round((realConsumed.fat / planTargets.fat) * 100) : 0
        }
      }
      
      if (!data.nextMeal && data.todayMeals?.length > 0) {
        const unconsumedMeal = data.todayMeals.find(meal => !meal.isConsumed)
        if (unconsumedMeal) {
          data.nextMeal = unconsumedMeal
        }
      }
      
      setDashboardData(data)
      console.log('✅ AI Dashboard loaded')
      console.log('📊 Daily Totals:', data.dailyTotals)
    } catch (error) {
      console.error('Failed to load dashboard:', error)
      setDashboardData({
        activePlan: null,
        todayMeals: [],
        nextMeal: null,
        todayProgress: null,
        dailyTotals: {
          targets: { 
            calories: client.target_calories || 0, 
            protein: client.target_protein || 0, 
            carbs: client.target_carbs || 0, 
            fat: client.target_fat || 0 
          },
          consumed: { calories: 0, protein: 0, carbs: 0, fat: 0 },
          percentages: { calories: 0, protein: 0, carbs: 0, fat: 0 },
          mealsConsumed: 0,
          mealsPlanned: 0
        },
        waterIntake: 0,
        todayMood: null,
        favorites: [],
        customMeals: [],
        recentHistory: []
      })
    } finally {
      setLoading(false)
    }
  }
  
  const calculateConsumedFromDB = async () => {
    // Lokale dag, zelfde venster als de tijdlijn (zie utils/dagVenster).
    const { vanaf, tot } = dagVenster(new Date())
   
    let totalConsumed = {
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0
    }
   
    try {
      // Single source of truth: consumed_meals table
      const { data: consumedData, error: consumedError } = await db.supabase
        .from('consumed_meals')
        .select('calories, protein, carbs, fat')
        .eq('client_id', client.id)
        .gte('consumed_at', vanaf)
        .lt('consumed_at', tot)

      if (!consumedError && consumedData) {
        consumedData.forEach(meal => {
          totalConsumed.calories += meal.calories || 0
          totalConsumed.protein += parseFloat(meal.protein) || 0
          totalConsumed.carbs += parseFloat(meal.carbs) || 0
          totalConsumed.fat += parseFloat(meal.fat) || 0
        })
        console.log('✅ Consumed from DB:', consumedData.length, 'meals, total:', totalConsumed.calories, 'kcal')
      }

      return totalConsumed
   
    } catch (error) {
      console.error('Error calculating consumed:', error)
      return totalConsumed
    }
  }
  
  const handleMealLogged = async (loggedData) => {
    console.log('✅ [OPTIMISTIC] Meal logged:', loggedData)
    // Zonder rij valt er niets bij te tellen (en crashte de pagina, 15 nov 2026).
    if (!loggedData) return

    setDashboardData(prev => {
      if (!prev?.dailyTotals) return prev
      const newConsumed = {
        calories: prev.dailyTotals.consumed.calories + (loggedData.calories || 0),
        protein: prev.dailyTotals.consumed.protein + (loggedData.protein || 0),
        carbs: prev.dailyTotals.consumed.carbs + (loggedData.carbs || 0),
        fat: prev.dailyTotals.consumed.fat + (loggedData.fat || 0)
      }
      
      const targets = prev.dailyTotals.targets
      
      return {
        ...prev,
        dailyTotals: {
          ...prev.dailyTotals,
          consumed: newConsumed,
          percentages: {
            calories: targets.calories > 0 ? Math.round((newConsumed.calories / targets.calories) * 100) : 0,
            protein: targets.protein > 0 ? Math.round((newConsumed.protein / targets.protein) * 100) : 0,
            carbs: targets.carbs > 0 ? Math.round((newConsumed.carbs / targets.carbs) * 100) : 0,
            fat: targets.fat > 0 ? Math.round((newConsumed.fat / targets.fat) * 100) : 0
          }
        }
      }
    })
    
    console.log('✅ [OPTIMISTIC] UI updated instantly')
  }
  
  const handleCheckMeal = async (slot, mealData) => {
    console.log('✅ [OPTIMISTIC] Checking meal:', slot, mealData)

    setDashboardData(prev => {
      if (!prev?.dailyTotals) return prev
      const newConsumed = {
        calories: prev.dailyTotals.consumed.calories + (mealData.calories || 0),
        protein: prev.dailyTotals.consumed.protein + (mealData.protein || 0),
        carbs: prev.dailyTotals.consumed.carbs + (mealData.carbs || 0),
        fat: prev.dailyTotals.consumed.fat + (mealData.fat || 0)
      }
      
      const targets = prev.dailyTotals.targets
      
      const updatedTodayMeals = prev.todayMeals?.map(meal => 
        meal.slot === slot ? { ...meal, isConsumed: true } : meal
      ) || []
      
      const nextUnconsumedMeal = updatedTodayMeals.find(meal => !meal.isConsumed)
      
      return {
        ...prev,
        todayMeals: updatedTodayMeals,
        nextMeal: nextUnconsumedMeal || null,
        dailyTotals: {
          ...prev.dailyTotals,
          consumed: newConsumed,
          percentages: {
            calories: targets.calories > 0 ? Math.round((newConsumed.calories / targets.calories) * 100) : 0,
            protein: targets.protein > 0 ? Math.round((newConsumed.protein / targets.protein) * 100) : 0,
            carbs: targets.carbs > 0 ? Math.round((newConsumed.carbs / targets.carbs) * 100) : 0,
            fat: targets.fat > 0 ? Math.round((newConsumed.fat / targets.fat) * 100) : 0
          },
          mealsConsumed: (prev.dailyTotals.mealsConsumed || 0) + 1
        }
      }
    })
    
    try {
      await service.checkAIMeal(
        client.id,
        dashboardData.activePlan?.id,
        slot,
        mealData
      )
      console.log('✅ [OPTIMISTIC] Meal check saved to DB')
    } catch (error) {
      console.error('❌ [OPTIMISTIC] Meal check failed, reverting...', error)
      await loadDashboardData()
    }
  }
  
  // `mealData` is de maaltijd die de klant aantikte. Die telt af, en niet de
  // maaltijd die toevallig op datzelfde slot in todayMeals staat.
  //
  // Dat was de bug: afvinken telde de aangetikte maaltijd óp, ongedaan maken
  // zocht er zelf een bij het slot. Staat daar iets anders — bijvoorbeeld
  // omdat de dag een dagtemplate kreeg en todayMeals nog het weekplan had —
  // dan trok hij een ander bedrag af en bleef het verschil staan. Vond hij
  // niets, dan gebeurde er helemaal niets en bleven de macro's staan terwijl
  // het vinkje wel uit ging.
  const handleUncheckMeal = async (slot, mealData = null) => {
    console.log('❌ [OPTIMISTIC] Unchecking meal:', slot)

    const mealToUncheck = mealData || dashboardData.todayMeals?.find(m => m.slot === slot)
    if (!mealToUncheck) {
      // Niets om mee te rekenen: dan liever opnieuw ophalen dan de teller
      // laten staan.
      await loadDashboardData()
      return
    }
    
    setDashboardData(prev => {
      if (!prev?.dailyTotals) return prev
      const newConsumed = {
        calories: Math.max(0, prev.dailyTotals.consumed.calories - (mealToUncheck.calories || 0)),
        protein: Math.max(0, prev.dailyTotals.consumed.protein - (mealToUncheck.protein || 0)),
        carbs: Math.max(0, prev.dailyTotals.consumed.carbs - (mealToUncheck.carbs || 0)),
        fat: Math.max(0, prev.dailyTotals.consumed.fat - (mealToUncheck.fat || 0))
      }
      
      const targets = prev.dailyTotals.targets
      
      const updatedTodayMeals = prev.todayMeals?.map(meal => 
        meal.slot === slot ? { ...meal, isConsumed: false } : meal
      ) || []
      
      let newNextMeal = prev.nextMeal
      
      if (!prev.nextMeal || prev.nextMeal.slot === slot) {
        newNextMeal = updatedTodayMeals.find(meal => !meal.isConsumed) || null
      } else if (mealToUncheck.isConsumed) {
        newNextMeal = updatedTodayMeals.find(meal => !meal.isConsumed) || null
      }
      
      return {
        ...prev,
        todayMeals: updatedTodayMeals,
        nextMeal: newNextMeal,
        dailyTotals: {
          ...prev.dailyTotals,
          consumed: newConsumed,
          percentages: {
            calories: targets.calories > 0 ? Math.round((newConsumed.calories / targets.calories) * 100) : 0,
            protein: targets.protein > 0 ? Math.round((newConsumed.protein / targets.protein) * 100) : 0,
            carbs: targets.carbs > 0 ? Math.round((newConsumed.carbs / targets.carbs) * 100) : 0,
            fat: targets.fat > 0 ? Math.round((newConsumed.fat / targets.fat) * 100) : 0
          },
          mealsConsumed: Math.max(0, (prev.dailyTotals.mealsConsumed || 0) - 1)
        }
      }
    })
    
    try {
      await service.uncheckAIMeal(
        client.id,
        dashboardData.activePlan?.id,
        slot
      )
      console.log('✅ [OPTIMISTIC] Meal uncheck saved to DB')
    } catch (error) {
      console.error('❌ [OPTIMISTIC] Meal uncheck failed, reverting...', error)
      await loadDashboardData()
    }
  }
  
  // Wissel uit het alternatieven-venster: eerst kiezen op welke dagen het
  // geldt (DagenKiezer), dan pas opslaan via voerWisselUit.
  const [wisselKeuze, setWisselKeuze] = useState(null) // { meal, nieuw }
  // Pre-workout van de gekozen dag (undefined = nog niet geladen). Zonder
  // pre-workout is het een rustdag: dan ligt het dagdoel lager (18 nov 2026).
  const [dagPre, setDagPre] = useState(undefined)
  const dagDoelen = doelenMetPreWorkout(dashboardData?.dailyTotals?.targets, dagPre, preWorkoutVanPlan(dashboardData?.activePlan))
  const [wisselBezig, setWisselBezig] = useState(false)
  const [wisselFout, setWisselFout] = useState(null)

  // `inline`: vanuit het wisselscherm. Dat blijft open en toont de keuze
  // waar het geldt zelf (27 okt 2026); anders de losse pop-up.
  // `aangepast`: de klant paste in het wisselscherm de grammen aan. Die versie
  // (macro's + ingrediënten) gaat in het plan; ai_meals blijft ongemoeid.
  const kiesWissel = async (originalMeal, newMealId, { inline = false, aangepast = null } = {}) => {
    if (!inline) {
      setModals(prev => ({ ...prev, alternatives: null, favorites: false }))
      setNaWisselSchild(true)
      setTimeout(() => setNaWisselSchild(false), 500)
    }
    const opgehaald = await service.getMealById(newMealId)
    if (!opgehaald) { console.error('Wissel: maaltijd niet gevonden', newMealId); return }
    const nieuw = aangepast ? {
      ...opgehaald,
      calories: Math.round(aangepast.calories || 0),
      protein: Math.round((aangepast.protein || 0) * 10) / 10,
      carbs: Math.round((aangepast.carbs || 0) * 10) / 10,
      fat: Math.round((aangepast.fat || 0) * 10) / 10,
      ingredients_list: aangepast.ingredients_list,
    } : opgehaald
    setWisselFout(null)
    setWisselKeuze({ meal: originalMeal, nieuw, inline })
  }

  const kiesHerhaalVoorWeek = async (meal) => {
    if (!meal?.meal_id) return
    const maaltijd = await service.getMealById(meal.meal_id)
    if (!maaltijd) return
    setWisselFout(null)
    setWisselKeuze({ meal, nieuw: maaltijd, inline: true, herhaal: true })
  }

  // Prullenbakje op een planmaaltijd: zelfde dagkiezer, dan weghalen.
  const [verwijderMeal, setVerwijderMeal] = useState(null)

  // Moment aanpassen (soort + tijd), vanaf de foto van een planmaaltijd.
  const [momentKeuze, setMomentKeuze] = useState(null) // { meal, pos }
  const [momentBezig, setMomentBezig] = useState(false)
  const bewaarMoment = async (label, tijd, bereik) => {
    const meal = momentKeuze?.meal
    if (!meal?.slot || !dashboardData?.activePlan?.id) return
    setMomentBezig(true)
    try {
      const dagKey = DAYS_OF_WEEK[dayKeyToIndex(selectedDay)]?.key
      let dagen = [dagKey]
      if (bereik === 'overal') {
        const waar = await dagenMetMaaltijd(meal)(null)
        if (waar.length) dagen = waar
      }
      const velden = { display_label: label || null }
      if (meal.slot !== PRE_WORKOUT_SLOT && tijd) velden.timing = tijd
      await zetMomentOpDagen(db.supabase, dashboardData.activePlan.id, dagen, meal.slot, velden, { overal: bereik === 'overal' })
      setMomentKeuze(null)
      setPastDayRefreshKey(k => k + 1)
      await loadDashboardData()
    } catch (e) {
      console.error('Moment aanpassen mislukt:', e)
      alert('Opslaan mislukt.')
    } finally {
      setMomentBezig(false)
    }
  }

  // Trainingsdagen vers (komt met elke dashboard-lading mee, ook bij terug
  // naar deze pagina). client.workout_schedule is van bij het openen van de
  // app: training verzet op Workout = pre-workout bleef op de oude dag
  // (Kersten, 27 okt 2026).
  const trainingsSchema = dashboardData?.workoutSchedule ?? client?.workout_schedule

  // Op welke dagen staat deze maaltijd op hetzelfde moment? Voor de stippen in
  // de dagkiezer. maandag = null: het vaste weekplan; anders die week, met de
  // losse dag-aanpassingen erover. Zelfde maaltijd = zelfde id, of bij oude
  // planregels zonder id dezelfde naam.
  const dagenMetMaaltijd = (meal) => async (maandag) => {
    const basis = dashboardData?.activePlan?.week_structure
    if (!meal?.slot || !basis) return []
    const week = maandag ? await weekplanVoorWeek(db.supabase, client.id, basis, maandag) : basis
    const id = meal.meal_id || meal.id
    const naam = (meal.name || meal.meal_name || '').trim().toLowerCase()
    const zelfde = (m) => {
      if (!m || typeof m !== 'object') return false
      const mid = m.meal_id || m.id
      return id && mid ? String(mid) === String(id) : (m.name || '').trim().toLowerCase() === naam
    }
    const planPre = dashboardData?.activePlan?.pre_workout_meal
    return DAYS_OF_WEEK.map(d => d.key).filter(k => {
      const m = week?.[k]?.[meal.slot]
      if (m && typeof m === 'object') return zelfde(m)
      // Pre-workout van het plan: op trainingsdagen zonder eigen slot.
      return meal.slot === PRE_WORKOUT_SLOT && zelfde(planPre) && !preWorkoutUitDag(planPre, k)
        && isTrainingsdag(trainingsSchema, k, week?.[k])
    })
  }

  // Pre-workout hoort bij de training: alleen trainingsdagen zijn te kiezen.
  // Zelfde bron als de tijdlijn en Home (clients.workout_schedule).
  const trainingsdagenVoor = (meal) => meal?.slot === PRE_WORKOUT_SLOT
    ? DAYS_OF_WEEK.map(d => d.key).filter(k => isTrainingsdag(trainingsSchema, k, dashboardData?.activePlan?.week_structure?.[k]))
    : null
  const voerVerwijderUit = async (keuze) => {
    if (!verwijderMeal) return
    const slot = verwijderMeal.slot
    setWisselBezig(true); setWisselFout(null)
    try {
      if (keuze.modus === 'altijd') {
        await haalMaaltijdWegOpDagen(db.supabase, dashboardData.activePlan?.id, keuze.dagen, slot)
      } else {
        for (const d of keuze.datums) await service.verwijderMealOpDatum(client.id, slot, d)
      }
      setVerwijderMeal(null)
      setPastDayRefreshKey(k => k + 1)
      await loadDashboardData()
    } catch (e) {
      console.error('Verwijderen mislukt:', e)
      setWisselFout(e?.message || 'Verwijderen mislukt')
    } finally {
      setWisselBezig(false)
    }
  }

  const voerWisselUit = async (keuze) => {
    if (!wisselKeuze) return
    const { meal, nieuw } = wisselKeuze
    const slot = meal.slot
    setWisselBezig(true); setWisselFout(null)
    try {
      const snap = { ...nieuw, meal_id: nieuw.id, meal_name: nieuw.name || nieuw.meal_name }
      // Porties van de vorige maaltijd horen niet mee (zie swapMealInWeekStructure).
      ;['original_calories', 'original_protein', 'original_carbs', 'original_fat', 'fitScore'].forEach(k => { delete snap[k] })
      if (keuze.modus === 'altijd' && slot === PRE_WORKOUT_SLOT) {
        // Op elke trainingsdag, meeschuivend met de training.
        await zetPreWorkoutOpTrainingsdagen(db.supabase, dashboardData.activePlan?.id, snap)
        if (keuze.dagen.includes(DAYS_OF_WEEK[getTodayIndex()]?.key)) {
          await service.wisDagAanpassing(client.id, slot, null)
        }
      } else if (keuze.modus === 'altijd') {
        await zetMaaltijdOpDagen(db.supabase, dashboardData.activePlan?.id, keuze.dagen, slot, snap)
        // Een oudere eenmalige wissel op vandaag zou de blijvende verbergen.
        if (keuze.dagen.includes(DAYS_OF_WEEK[getTodayIndex()]?.key)) {
          await service.wisDagAanpassing(client.id, slot, null)
        }
      } else {
        for (const d of keuze.datums) await service.overrideMealForDate(client.id, slot, snap, d)
      }
      setWisselKeuze(null)
      setModals(prev => ({ ...prev, alternatives: null }))
      setPastDayRefreshKey(k => k + 1)
      await loadDashboardData()
    } catch (e) {
      console.error('Wissel opslaan mislukt:', e)
      setWisselFout(e?.message || 'Opslaan mislukt')
    } finally {
      setWisselBezig(false)
    }
  }

  // Vanuit Inzicht naar een datum springen (ook volgende weken): de week en
  // de weekdag zetten, en eventueel meteen het wisselvenster voor een
  // geplande maaltijd openen. Het wisselvenster rekent zijn datum uit deze
  // twee standen, dus "alleen deze dag" landt op de goede datum.
  const gaNaarDatum = (datum, wisselMaaltijd = null) => {
    const maandag = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
    const weken = Math.round((maandag(datum) - maandag(new Date())) / (7 * 864e5))
    setWeekOffset(weken)
    setSelectedDay(DAYS_OF_WEEK[(new Date(datum).getDay() + 6) % 7].key)
    if (wisselMaaltijd) {
      // Inzicht blijft nog even staan tot het wisselvenster er is; anders zie je
      // de maaltijdpagina er kort tussendoor (17 nov 2026, Kersten).
      setModals(prev => ({ ...prev, alternatives: wisselMaaltijd }))
      setTimeout(() => setModals(prev => ({ ...prev, summary: false })), 500)
    }
  }

  const handleDayChange = (newDay) => {
    setSelectedDay(newDay)
  }

  const handleWizardComplete = async () => {
    setShowWizard(false)
    await loadDashboardData()
  }

  // Skelet in de vorm van de pagina (kop met foto, macro's, maaltijden)
  // in plaats van één spinner: je ziet de pagina al staan terwijl de
  // maaltijden binnenkomen.
  if (loading) return <MaaltijdSkelet isMobile={isMobile} />
  
  // (lege staat 'Geen actief meal plan' verwijderd: de pagina draait zonder
  // plan in de vrije stand, zie mealMode.)


  return (
    <div style={{
      // Vast scherm in plaats van een lange pagina: de kop (foto, dag, ringen)
      // blijft staan en alleen de maaltijden en supplementen scrollen —
      // hetzelfde als het oefeningen-scherm. Onder de zwevende onderbalk
      // (z-index 101) en onder de log-knop (90), zodat die bereikbaar blijven.
      position: 'fixed', inset: 0, height: '100dvh', zIndex: 1,
      background: '#0a0a0a',
      display: 'flex', flexDirection: 'column',
      // Geen fade-in: het skelet ervoor heeft dezelfde vorm, de inhoud komt
      // er gewoon in te staan (een fade liet de pagina eerst wegflitsen).
      overflowX: 'hidden',
    }}>

      {/* ════ ZWARTE BALK BOVEN DE FOTO ════
          Twee knoppen zonder kader, elk over de volle hoogte van de regel,
          gescheiden door een dun lijntje aan weerszijden van het midden.
          Eerder lagen het als pillen op de foto rechtsboven, onder elkaar —
          dat maakte de kop druk en de tweede knop viel half weg in het beeld. */}
      <div style={{
        flexShrink: 0,
        display: 'flex', alignItems: 'stretch',
        height: isMobile ? 34 : 40,
        paddingTop: isMobile ? 'env(safe-area-inset-top, 0px)' : 0,
        boxSizing: 'content-box',
        background: '#0a0a0a',
      }}>
        {(() => {
          const knop = (aan) => ({
            display: 'inline-flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
            padding: isMobile ? '0 0.9rem' : '0 1.2rem',
            background: 'transparent', border: 'none',
            // Alleen het icoon: geen tekst, geen lijntjes ertussen.
            minWidth: isMobile ? 42 : 48,
            color: aan ? '#fff' : 'rgba(255,255,255,0.55)',
            fontSize: isMobile ? '0.7rem' : '0.76rem', fontWeight: 900, lineHeight: 1,
            letterSpacing: '-0.01em',
            fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap',
            touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
          })
          return (
            <>
              <button onClick={() => setShopOpen(true)} title="Boodschappenlijst" aria-label="Boodschappenlijst" style={knop(true)}>
                <ShoppingCart size={17} strokeWidth={2.6} />
              </button>
              {/* Midden: de challenge-stand, als je meedoet. */}
              <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'stretch' }}>
                <ChallengeProgressTab db={db} client={client} isMobile={isMobile} inline />
              </div>
              {/* Het inzicht van de dag. Zat eerst achter een tik op de datum. */}
              <button
                onClick={() => setModals(prev => ({ ...prev, summary: true }))}
                title="Inzicht van deze dag"
                aria-label="Inzicht van deze dag"
                style={knop(true)}
              >
                <BarChart3 size={17} strokeWidth={2.6} />
              </button>
              <button
                onClick={toggleMealPlanVisible}
                disabled={savingVisibility}
                role="switch"
                aria-checked={mealPlanVisible}
                title={mealPlanVisible ? 'Maaltijdplan verbergen' : 'Maaltijdplan tonen'}
                aria-label={mealPlanVisible ? 'Maaltijdplan verbergen' : 'Maaltijdplan tonen'}
                style={{ ...knop(mealPlanVisible), opacity: savingVisibility ? 0.6 : 1 }}
              >
                {mealPlanVisible
                  ? <Eye size={17} strokeWidth={2.6} />
                  : <EyeOff size={17} strokeWidth={2.6} />}
              </button>
            </>
          )
        })()}
      </div>

      {/* ════ KOP MET FOTO — zelfde vorm als de workout-pagina ════
          De dag met de pijlen ligt op de foto, in plaats van een losse titel
          erboven en een balk eronder. Lager dan voorheen, want de knoppen
          staan nu in de balk erboven. */}
      <div style={{ position: 'relative', width: '100%', height: isMobile ? 100 : 150, flexShrink: 0 }}>
        <div style={{
          position: 'absolute', inset: 0,
          backgroundImage: `url(${MEAL_BANNER_URL})`,
          backgroundSize: 'cover', backgroundPosition: 'center',
        }} />
        {/* Zwart begint hoger dan op de workout-pagina: hier ligt niet alleen
            een titel op de foto maar een hele regel met pijlen en datum. */}
        <div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          // Donkerder dan eerst, zodat de dagregel rustig op de foto ligt.
          background: 'linear-gradient(180deg, rgba(10,10,10,0.7) 0%, rgba(10,10,10,0.45) 25%, rgba(10,10,10,0.7) 50%, rgba(10,10,10,0.92) 75%, #0a0a0a 100%)',
        }} />

        <div style={{
          // Iets hoger in de foto dan eerst.
          position: 'absolute', left: 0, right: 0, bottom: isMobile ? 22 : 30,
        }}>
          <MealDayNavHeader
            selectedDay={selectedDay}
            onDayChange={handleDayChange}
            onOpenSummary={() => setModals(prev => ({ ...prev, summary: true }))}
            isMobile={isMobile}
            opFoto
            weekOffset={weekOffset}
            onWeekOffsetChange={setWeekOffset}
          />
        </div>
      </div>

      {/* ════ NEW MACRO HERO — selected-day aware ════
          flexShrink: 0 — in de flex-kolom van het vaste scherm zou dit blok
          anders indrukken zodra de lijst eronder om ruimte vraagt, en dan
          krimpen de ringen mee. */}
      <div data-rondleiding="meal-macros" style={{ flexShrink: 0 }}>
      {(() => {
        const currentDayIdx = dayKeyToIndex(selectedDay)
        const selectedDate = indexToDate(currentDayIdx, weekOffset)
        const selectedIsToday = weekOffset === 0 && currentDayIdx === getTodayIndex()
        return (
          <MacroHero
            consumed={dashboardData?.dailyTotals?.consumed}
            targets={dagDoelen}
            db={db}
            clientId={client?.id}
            selectedDate={selectedDate}
            selectedIsToday={selectedIsToday}
            isMobile={isMobile}
            variant="boxes"
            zonderKader
            refreshKey={pastDayRefreshKey}
          />
        )
      })()}
      </div>

      {/* Belangrijke video van de coach, onder de macro's. Dit scherm staat
          vast (position: fixed, eigen scrollgebied), dus een blok dat
          ClientDashboard erboven zet valt erachter — hij hoort hier. Zelfde
          formaat als op de workout-pagina; één stijl op alle pagina's. */}
      <div style={{ flexShrink: 0 }}>
        <BelangrijkeVideo client={client} pagina="meal" isMobile={isMobile} />
      </div>

      {/* Alles hieronder scrolt; de kop erboven blijft staan. */}
      <div data-rondleiding="meal-lijst" style={{
        flex: 1, minHeight: 0,
        overflowY: 'auto', WebkitOverflowScrolling: 'touch',
        // Ruimte voor de zwevende onderbalk en de log-knop.
        paddingBottom: 180,
      }}>

      {/* Challenge Sidebar - Floating Widget */}
      <MealChallengeSidebar client={client} db={db} />

      {/* "Klaar voor vandaag" — als alle geplande maaltijden gelogd zijn.
          Toont een rustig groene (of amber bij over-budget) banner zodat
          de dag een afgerond gevoel krijgt. Verschijnt alleen op de dag
          van vandaag, niet bij andere dagen. */}
      {(() => {
        const todayIdx = getTodayIndex()
        const selectedIdx = dayKeyToIndex(selectedDay)
        // "Klaar voor vandaag" hoort alleen bij vandaag, dus ook alleen in
        // deze week.
        if (weekOffset !== 0 || selectedIdx !== todayIdx) return null
        const plan = dashboardData.todayMeals || []
        if (plan.length === 0) return null
        const allDone = plan.every(m => m.isConsumed)
        if (!allDone) return null
        const t = dagDoelen || {}
        const c = dashboardData?.dailyTotals?.consumed || {}
        const remaining = (t.calories || 0) - (c.calories || 0)
        return <DonePanel kcalRemaining={remaining} isMobile={isMobile} />
      })()}

      {/* ════ TIMELINE (overhaul phase 5: direct AIDaySchedule, mode-aware) ════ */}
      <AIDaySchedule
        workoutSchedule={trainingsSchema}
        alleenKijken={alleenKijken}
        mode={mealMode || 'plan'}
        hideTotalsBar
        activePlan={dashboardData.activePlan}
        todayMeals={dashboardData.todayMeals || []}
        todayProgress={dashboardData.todayProgress}
        selectedDay={selectedDay}
        onDayChange={handleDayChange}
        onCheckMeal={handleCheckMeal}
        onUncheckMeal={handleUncheckMeal}
        onOpenInfo={(meal) => setModals(prev => ({ ...prev, info: meal }))}
        onOpenAlternatives={(meal) => setModals(prev => ({ ...prev, alternatives: meal }))}
        onVerwijderMeal={(meal) => { setWisselFout(null); setVerwijderMeal(meal) }}
        onMomentWijzigen={(meal, pos) => setMomentKeuze({ meal, pos })}
        db={db}
        onDagPreWorkout={setDagPre}
        dailyTotals={dashboardData.dailyTotals ? { ...dashboardData.dailyTotals, targets: dagDoelen } : {
          targets: {
            calories: client.target_calories || 0,
            protein: client.target_protein || 0,
            carbs: client.target_carbs || 0,
            fat: client.target_fat || 0,
          },
          consumed: { calories: 0, protein: 0, carbs: 0, fat: 0 },
        }}
        client={client}
        onMealLogged={handleMealLogged}
        targets={dagDoelen}
        foodLogTrigger={foodLogTrigger}
        foodLogTab={foodLogTab}
        weekOffset={weekOffset}
        dagRefreshKey={dagRefreshKey}
        onPastDayUpdate={() => setPastDayRefreshKey(k => k + 1)}
      />

      {/* Boodschappenlijst: schermvullend over de maaltijdpagina heen. */}
      {/* Via een portal: binnen de vaste maaltijdlaag (z-index 1) viel de
          onderbalk over de lijst heen, vooral zichtbaar in de PWA. */}
      {shopOpen && createPortal(
        <div style={{
          position: 'fixed', inset: 0, zIndex: 2147483000,
          background: '#0a0a0a', display: 'flex', flexDirection: 'column',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}>
          <div style={{
            flexShrink: 0, display: 'flex', alignItems: 'center', gap: 10,
            padding: isMobile ? 'calc(0.9rem + env(safe-area-inset-top, 0px)) 1rem 0.8rem' : '1.1rem 1.5rem 0.9rem',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
          }}>
            <ShoppingCart size={19} color="#fff" strokeWidth={2.6} style={{ flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0, fontSize: isMobile ? '1.05rem' : '1.2rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em' }}>
              Boodschappen
            </div>
            <button
              onClick={() => setShopOpen(false)}
              aria-label="Sluiten"
              style={{
                width: 40, height: 40, flexShrink: 0, borderRadius: 12,
                background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)',
                color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}
            >
              <X size={19} strokeWidth={2.8} />
            </button>
          </div>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
            <ShoppingHub client={client} db={db} />
          </div>
        </div>,
        document.body
      )}

      {/* De dagen die je coach klaarzette, achter een tab tegen de linkerrand.
          Staat buiten de dag-tijdlijn: het gaat over je week, niet over deze
          ene maaltijd. */}
      <DagTemplatePaneel
        db={db}
        client={client}
        activePlan={dashboardData.activePlan}
        isMobile={isMobile}
        dagIndex={dayKeyToIndex(selectedDay)}
        weekOffset={weekOffset}
        open={dagenOpen}
        onOpenChange={setDagenOpen}
        onToegepast={() => { setDagRefreshKey(k => k + 1); loadDashboardData() }}
      />

      </div>

      {/* Eén ronde witte log-knop — vervangt alle inline log-knoppen. Niet
          voor een meekijkende coach: die logt niet namens de klant. */}
      {!alleenKijken && <MealLogFAB
        onClick={() => { setFoodLogTab('search'); setFoodLogTrigger(n => n + 1) }}
        isMobile={isMobile}
        // Vrij loggen op een dag die nog moet komen: de knop plant in (13 nov 2026).
        label={mealMode === 'free' && (dayKeyToIndex(selectedDay) - getTodayIndex()) + weekOffset * 7 > 0 ? 'Plan' : 'Log'}
      />}

      {/* Week Planner */}
      {showWeekPlanner && (
        <AIWeekPlanner
          activePlan={dashboardData.activePlan}
          client={client}
          db={db}
          onWeekUpdated={loadDashboardData}
          dailyTotals={dashboardData.dailyTotals}
        />
      )}
      
      {/* Video Widget — gemigreerd naar centrale WidgetSidebar in ClientDashboard.
          Hier weggehaald om dubbele floating-knop te voorkomen. */}

      {/* MODALS */}
      {modals.alternatives && (
        <AIAlternativesModal
          isOpen={!!modals.alternatives}
          onClose={() => { if (wisselBezig) return; setModals(prev => ({ ...prev, alternatives: null })); setWisselKeuze(null) }}
          currentMeal={modals.alternatives}
          onSelectMeal={(newMealId, aangepast) => kiesWissel(modals.alternatives, newMealId, { inline: true, aangepast })}
          onHerhaalMaaltijd={modals.alternatives && !modals.alternatives._leeg ? () => kiesHerhaalVoorWeek(modals.alternatives) : undefined}
          waarInhoud={wisselKeuze?.inline ? (
            <WisselStappen
              knopTekst={wisselKeuze.herhaal ? 'Herhalen' : wisselKeuze.meal._leeg ? 'Toevoegen' : 'Wisselen'}
              datum={indexToDate(dayKeyToIndex(selectedDay), weekOffset)}
              dagKey={DAYS_OF_WEEK[dayKeyToIndex(selectedDay)]?.key}
              slot={wisselKeuze.meal.slot}
              dagenMetMaaltijd={dagenMetMaaltijd(wisselKeuze.meal)}
              trainingsdagen={trainingsdagenVoor(wisselKeuze.meal)}
              vastAltijd
              bezig={wisselBezig}
              fout={wisselFout}
              isMobile={isMobile}
              onKies={voerWisselUit}
              onTerug={() => !wisselBezig && setWisselKeuze(null)}
            />
          ) : null}
          onMaaltijdAanmaken={() => {
            setModals(prev => ({ ...prev, alternatives: null }))
            setFoodLogTab('meals')
            setFoodLogTrigger(v => v + 1)
          }}
          db={db}
          service={service}
          client={client}
        />
      )}
      
      {wisselKeuze && !wisselKeuze.inline && createPortal(
        // Zelfde pop-up als verwijderen: oud -> nieuw, dan waar.
        <div style={{ position: 'fixed', inset: 0, zIndex: 11000 }}>
          <DagenKiezer
            volScherm
            foto={resolveFoodImage(wisselKeuze.meal, { size: 300 })}
            fotoNaar={resolveFoodImage(wisselKeuze.nieuw, { size: 300 })}
            vraag="Wil je deze maaltijd wisselen?"
            titel={`${wisselKeuze.meal.name || wisselKeuze.meal.meal_name} → ${wisselKeuze.nieuw.name || wisselKeuze.nieuw.meal_name}`}
            subtitel={`${Math.round(wisselKeuze.meal.calories || 0)} → ${Math.round(wisselKeuze.nieuw.calories || 0)} kcal`}
            knopTekst="Wisselen"
            datum={indexToDate(dayKeyToIndex(selectedDay), weekOffset)}
            dagKey={DAYS_OF_WEEK[dayKeyToIndex(selectedDay)]?.key}
            slot={wisselKeuze.meal.slot}
            dagenMetMaaltijd={dagenMetMaaltijd(wisselKeuze.meal)}
            trainingsdagen={trainingsdagenVoor(wisselKeuze.meal)}
            vastAltijd
            bezig={wisselBezig}
            fout={wisselFout}
            isMobile={isMobile}
            onKies={voerWisselUit}
            onClose={() => !wisselBezig && setWisselKeuze(null)}
          />
        </div>,
        document.body
      )}

      {momentKeuze && createPortal(
        <MomentVenster
          label={momentKeuze.meal.display_label || momentKeuze.meal.timeSlot || ''}
          tijd={typeof momentKeuze.meal.timing === 'string' ? momentKeuze.meal.timing : ''}
          metTijd={momentKeuze.meal.slot !== PRE_WORKOUT_SLOT}
          pos={momentKeuze.pos}
          isMobile={isMobile}
          bezig={momentBezig}
          onClose={() => setMomentKeuze(null)}
          onSave={bewaarMoment}
        />,
        document.body
      )}

      {verwijderMeal && createPortal(
        // Pop-up van onder over een geblurde pagina, met de stappen van
        // wisselen: welke dag -> hoe vaak -> klopt dit? (27 okt 2026).
        <div onClick={() => !wisselBezig && setVerwijderMeal(null)} style={{
          position: 'fixed', inset: 0, zIndex: 11000,
          background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
          display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
        }}>
          <div onClick={e => e.stopPropagation()} style={{
            position: 'relative', width: '100%', maxWidth: 560, margin: '0 auto', maxHeight: '92vh', overflowY: 'auto',
            background: '#0a0a0a', borderTop: '1px solid rgba(255,255,255,0.1)', borderTopLeftRadius: 22, borderTopRightRadius: 22,
            padding: isMobile ? '0 1rem calc(1rem + env(safe-area-inset-bottom, 0px))' : '0 1.4rem 1.4rem',
          }}>
            <div style={{ width: 38, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.18)', margin: '8px auto 0' }} />
            <button onClick={() => !wisselBezig && setVerwijderMeal(null)} aria-label="Sluiten" style={{
              position: 'absolute', top: 12, right: 12, width: 36, height: 36, padding: 0, background: 'none', border: 'none',
              color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            }}><X size={22} strokeWidth={2.4} /></button>
            <div style={{ textAlign: 'center', padding: '0.9rem 0 1rem' }}>
              <img src={resolveFoodImage(verwijderMeal, { size: 300 })} alt="" style={{
                width: 72, height: 72, borderRadius: '50%', objectFit: 'cover', border: '1px solid rgba(255,255,255,0.12)',
              }} />
              <div style={{ fontSize: '0.9rem', fontWeight: 900, color: '#fff', marginTop: '0.55rem', padding: '0 2rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {verwijderMeal.name || verwijderMeal.meal_name}
              </div>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>
                {Math.round(verwijderMeal.calories || 0)} kcal · {Math.round(verwijderMeal.protein || 0)}g eiwit
              </div>
            </div>
            <WisselStappen
              gevaar
              knopTekst="Verwijderen"
              datum={indexToDate(dayKeyToIndex(selectedDay), weekOffset)}
              dagKey={DAYS_OF_WEEK[dayKeyToIndex(selectedDay)]?.key}
              slot={verwijderMeal.slot}
              dagenMetMaaltijd={dagenMetMaaltijd(verwijderMeal)}
              trainingsdagen={trainingsdagenVoor(verwijderMeal)}
              bezig={wisselBezig}
              fout={wisselFout}
              onKies={voerVerwijderUit}
            />
          </div>
        </div>,
        document.body
      )}

      {naWisselSchild && (
        <div
          onClick={(e) => { e.preventDefault(); e.stopPropagation() }}
          style={{ position: 'fixed', inset: 0, zIndex: 99998, background: 'transparent' }}
        />
      )}

      {modals.info && (
        <AIMealInfoModal
          key={modals.info?.id || modals.info?.meal_id || Date.now()}
          isOpen={!!modals.info}
          onClose={() => setModals(prev => ({ ...prev, info: null }))}
          meal={modals.info}
          db={db}
          service={service}
          client={client}
          planId={dashboardData.activePlan?.id}
          dayName={DAYS_OF_WEEK[dayKeyToIndex(selectedDay)]?.key}
          // Ook de week telt: dezelfde weekdag volgende week is niet vandaag.
          isToday={weekOffset === 0 && dayKeyToIndex(selectedDay) === getTodayIndex()}
          datum={indexToDate(dayKeyToIndex(selectedDay), weekOffset)}
          dagenMetMaaltijd={modals.info ? dagenMetMaaltijd(modals.info) : null}
          trainingsdagen={trainingsdagenVoor(modals.info)}
          // Ook de ringen van een andere dag verversen: een aanpassing achteraf
          // werkt de log van die dag bij, en MacroHero hield de oude som vast.
          onSaved={() => { setModals(prev => ({ ...prev, info: null })); setPastDayRefreshKey(k => k + 1); loadDashboardData() }}
        />
      )}
      
      {modals.favorites && (
        <AIFavoritesModal
          isOpen={modals.favorites}
          onClose={() => setModals(prev => ({ ...prev, favorites: false }))}
          onSelectMeal={(mealId) => {
            if (dashboardData.nextMeal) {
              kiesWissel(dashboardData.nextMeal, mealId)
            }
          }}
          currentMeal={dashboardData.nextMeal}
          db={db}
          service={service}
          client={client}
        />
      )}
      
      {modals.history && (
        <AIMealHistoryModal
          isOpen={modals.history}
          onClose={() => setModals(prev => ({ ...prev, history: false }))}
          db={db}
          clientId={client.id}
          service={service}
        />
      )}

      {/* Geconsolideerde dag-/agenda-modal die opent vanuit MealDayNavHeader. */}
      {modals.summary && (
        <MealDaySummaryModal
          isOpen={modals.summary}
          onClose={() => setModals(prev => ({ ...prev, summary: false }))}
          db={db}
          clientId={client.id}
          selectedDay={selectedDay}
          onDayChange={handleDayChange}
          onOpenFullHistory={() => setModals(prev => ({ ...prev, summary: false, history: true }))}
          activePlan={dashboardData?.activePlan || null}
          workoutSchedule={trainingsSchema || null}
          onOpenDag={(d) => gaNaarDatum(d)}
          onWisselMaaltijd={(d, m) => gaNaarDatum(d, m)}
          targets={dashboardData?.dailyTotals?.targets || {
            calories: client.target_calories || 0,
            protein:  client.target_protein  || 0,
            carbs:    client.target_carbs    || 0,
            fat:      client.target_fat      || 0,
          }}
          isMobile={isMobile}
        />
      )}

      {/* ✅ NIEUW: Supplement Panel */}
      {modals.supplements && (
        <SupplementPlanPanel
          clientId={client.id}
          clientWeight={client.weight}
          trainingFreq={client.training_frequency}
          isOpen={modals.supplements}
          onClose={() => setModals(prev => ({ ...prev, supplements: false }))}
        />
      )}

      {/* ✅ NIEUW: Weekly Nutrition Overview */}
      {modals.weekOverview && (
        <WeeklyNutritionOverview
          isOpen={modals.weekOverview}
          onClose={() => setModals(prev => ({ ...prev, weekOverview: false }))}
          client={client}
          db={db}
          targets={dashboardData.dailyTotals?.targets || {
            calories: client.target_calories || 0,
            protein: client.target_protein || 0,
            carbs: client.target_carbs || 0,
            fat: client.target_fat || 0
          }}
        />
      )}
      
      {/* ✅ OVERHAUL: Meer-sheet (bottom sheet) */}
      <MoreActionsSheet
        isOpen={modals.more}
        onClose={() => setModals(prev => ({ ...prev, more: false }))}
        isPlanMode={(mealMode || 'plan') === 'plan'}
        onOpenSupplements={() => setModals(prev => ({ ...prev, more: false, supplements: true }))}
        onOpenDocuments={() => setModals(prev => ({ ...prev, more: false, documents: true }))}
        onOpenPlanEdit={() => {
          setModals(prev => ({ ...prev, more: false }))
          setShowWeekPlanner(true)
        }}
        onOpenCoachWizard={() => {
          setModals(prev => ({ ...prev, more: false }))
          setShowWizard(true)
        }}
        isMobile={isMobile}
      />

      {/* ✅ OVERHAUL: Documents fullscreen modal */}
      {modals.documents && (
        <div
          onClick={() => setModals(prev => ({ ...prev, documents: false }))}
          style={{
            position: 'fixed', inset: 0,
            background: 'rgba(0,0,0,0.92)',
            backdropFilter: 'blur(8px)',
            zIndex: 2050,
            display: 'flex',
            flexDirection: 'column',
            paddingTop: 'env(safe-area-inset-top, 0)',
            paddingBottom: 'env(safe-area-inset-bottom, 0)',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              flex: 1,
              maxWidth: '900px',
              width: '100%',
              margin: '0 auto',
              background: '#0a0a0a',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '0.75rem 1rem',
              borderBottom: '1px solid rgba(255, 215, 0, 0.18)',
            }}>
              <span style={{
                fontSize: '0.75rem', fontWeight: 800, color: '#FFD700',
                letterSpacing: '0.06em', textTransform: 'uppercase',
              }}>
                Documenten
              </span>
              <button
                onClick={() => setModals(prev => ({ ...prev, documents: false }))}
                aria-label="Sluiten"
                style={{
                  width: '30px', height: '30px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: 'rgba(255, 215, 0, 0.06)',
                  border: '1px solid rgba(255, 215, 0, 0.18)',
                  borderRadius: '8px',
                  color: '#FFD700',
                  cursor: 'pointer',
                  fontSize: '1.1rem',
                  fontWeight: 700,
                }}
              >
                ✕
              </button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: isMobile ? '0.75rem' : '1.5rem' }}>
              <ClientDocumentsSection
                db={db} clientId={client.id} coachId={null}
                isMobile={isMobile} isClientView={true}
              />
            </div>
          </div>
        </div>
      )}

      {/* Coach Strategy Wizard */}
      {showWizard && (
        <MealSetupWizard
          isOpen={showWizard}
          onClose={() => setShowWizard(false)}
          onComplete={handleWizardComplete}
          client={client}
          db={db}
          isMobile={isMobile}
        />
      )}
      
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes slideDown {
          from {
            opacity: 0;
            transform: translateY(-20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </div>
  )
}

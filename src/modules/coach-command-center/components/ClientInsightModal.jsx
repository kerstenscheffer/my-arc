// src/modules/coach-command-center/components/ClientInsightModal.jsx
// ClientInsightModal.jsx - v8.3
// + onOpenMealPanel prop toegevoegd voor Meal Plan SOP widget
import React, { useState, useRef, useEffect } from 'react'
import { X, Scale, Dumbbell, UtensilsCrossed, ChevronLeft, ChevronRight, ChevronDown, TrendingUp, User, BookOpen, ClipboardCheck, Bell, Download, ExternalLink, CalendarDays, Circle, CheckCircle2, Eye, MessageCircle } from 'lucide-react'
import { openCoachInzicht } from '../../../lib/huidigePagina'
import WeightColumn from './insight/WeightColumn'
import WorkoutColumn from './insight/WorkoutColumn'
import MealsColumn from './insight/MealsColumn'
import ClientDataColumn from './insight/ClientDataColumn'
import CheckinsColumn from './insight/CheckinsColumn'
import DoelVenster from './insight/DoelVenster'
import ConceptenWachten from './insight/ConceptenWachten'
import ClientJourneyTimeline from '../../client-journey/ClientJourneyTimeline'
import CoachingLogModal from './CoachingLogModal'
import CoachingPeriodPanel from './CoachingPeriodPanel'
import VolgendeCallBalk from './VolgendeCallBalk'
import LooptijdKort from './LooptijdKort'
import BijsturingBalk from './BijsturingBalk'
import { isOnbeperkt } from './trajectPeriode'
import { KolomKop } from './insight/KolomKop'
import TrajectModal from './TrajectModal'
import DoorstapKeuze from './DoorstapKeuze'
import ChallengeEisenRegel from '../../challenge-monitor/ChallengeEisenRegel'
import SendNotificationModal from '../../notifications/SendNotificationModal'
import IntakeSummaryModal from '../../../coach/tabs/client-info/IntakeSummaryModal'
import AgendaVenster, { MaaltijdVenster } from './AgendaVenster'
import { PRIVE, PRIVE_FOTO } from '../utils/privacyModus'
import { fotoWeergaveUrl } from '../../progress/fotoWeergave'
import PhotoCompareModal from '../../progress/components/PhotoCompareModal'

// Kopknop: kaal icoon, geen vak eromheen. Vier omkaderde knoppen met tekst
// namen de halve kopregel in; als icoon met tooltip is het even duidelijk en
// veel rustiger. Raakvlak blijft 32px zodat het op een telefoon te tikken is.
// Afkorting onder het icoon (4 dec 2026, Kersten): "LOG", "INT"… zodat je ziet
// welke knop wat is, zoals SOP op het leadbord.
const KopAfk = ({ t }) => (
  <span aria-hidden="true" style={{ fontSize: 8.5, fontWeight: 900, letterSpacing: '0.04em', lineHeight: 1, marginTop: 2, color: 'inherit', whiteSpace: 'nowrap' }}>{t}</span>
)
const kopKnop = (primair = false) => ({
  display: 'inline-flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
  width: 34, height: 40, padding: 0,
  background: 'none', border: 'none',
  color: primair ? '#fff' : 'rgba(255,255,255,0.55)',
  cursor: 'pointer', flexShrink: 0,
  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
})


// Groepeer de foto's per MAAND (relatief vanaf de eerste foto) en binnen elke
// maand per DAG, zodat foto's van dezelfde dag (voor/zij/achter) bij elkaar
// staan. Elke item houdt z'n originele index in de `photos`-array vast, zodat
// klikken de juiste foto in de zoom opent.
function groupPhotosByMonthAndDay(photos) {
  if (!photos?.length) return []
  const items = photos
    .map((p, idx) => ({ p, idx, d: p.photo_date ? new Date(p.photo_date) : null }))
    .filter(x => x.d && !isNaN(x.d))
    .sort((a, b) => a.d - b.d) // oud → nieuw
  if (!items.length) return []
  const first = items[0].d
  const monthOf = (d) =>
    (d.getFullYear() - first.getFullYear()) * 12 + (d.getMonth() - first.getMonth())
    - (d.getDate() < first.getDate() ? 1 : 0) + 1
  const months = []
  const byMonth = new Map()
  for (const x of items) {
    const m = monthOf(x.d)
    if (!byMonth.has(m)) { const mo = { month: m, days: [], _map: new Map() }; byMonth.set(m, mo); months.push(mo) }
    const mo = byMonth.get(m)
    const dayKey = x.p.photo_date.slice(0, 10)
    if (!mo._map.has(dayKey)) { const day = { date: dayKey, items: [] }; mo._map.set(dayKey, day); mo.days.push(day) }
    mo._map.get(dayKey).items.push(x)
  }
  return months
}

export default function ClientInsightModal({ isOpen, onClose, client, isMobile, onNavigatePlan, onNavigateWorkout, onNavigateTab, db, coachId, onOpenMealPanel, onOpenWorkoutPanel, onSwitchToClientView, dagCheck = null, doorstap, onDoorstap }) {
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(0)
  const [photoZoom, setPhotoZoom] = useState(false)
  const [showGallery, setShowGallery] = useState(false)
  // Vergelijken gaat via hetzelfde venster als op de tracking-pagina van de
  // klant: hoek naast hoek, datums kiezen, downloaden.
  const [showCompare, setShowCompare] = useState(false)
  const [mobileTab, setMobileTab] = useState('weight')
  // Desktop: welke secties naast elkaar staan. De kopregel vinkt ze aan en uit,
  // dus dit is een lijst en geen enkele keuze. Minimaal één blijft staan —
  // een leeg paneel is geen bruikbare toestand.
  // Gewicht staat niet meer als kaart op de pagina: de wekenstrook zit in de
  // bovenbalk en de rest opent als venster (17 nov 2026).
  // Ook het logboek is geen kaart meer: het opent als sleepbaar venster dat
  // open kan blijven staan boven de week.
  const [openSecties, setOpenSecties] = useState(['workout', 'meals'])
  const [showLogboek, setShowLogboek] = useState(false)
  const [gewichtSlot, setGewichtSlot] = useState(null) // plek in de bovenbalk voor de wekenstrook
  const [showGewicht, setShowGewicht] = useState(false)
  // Foto's openklappen binnen het Gewicht-venster in plaats van een los venster eronder.
  const [gewichtFotos, setGewichtFotos] = useState(false)
  // De looptijd stond altijd open als balkenrij onder de kop. Dat is een blok
  // dat je één keer per maand nodig hebt en de rest van de tijd meekijkt, dus
  // nu dicht tenzij je erom vraagt.
  const [looptijdOpen, setLooptijdOpen] = useState(false)
  const toggleSectie = (id) => {
    setOpenSecties(prev => (
      prev.includes(id)
        ? (prev.length === 1 ? prev : prev.filter(x => x !== id))
        : [...prev, id]
    ))
  }
  const [showNotify, setShowNotify] = useState(false)
  const [showIntake, setShowIntake] = useState(false)
  const [showAgenda, setShowAgenda] = useState(false)
  // Check-ins staan niet meer als vak in beeld (17 nov 2026, Kersten): een knop in de
  // kopregel opent ze in een venster, met een bolletje zolang er een ongeziene ligt.
  const [showCheckins, setShowCheckins] = useState(false)
  const [showDoel, setShowDoel] = useState(false)
  // Gegevens en Journey openen als venster in plaats van als kaart op de pagina (17 nov 2026).
  const [popSectie, setPopSectie] = useState(null) // 'data' | 'journey' | null
  const [checkinNieuw, setCheckinNieuw] = useState(0)
  // Ongeziene check-ins van deze klant, voor het bolletje op de knop. Het venster
  // zet ze op gezien (CheckinsColumn) en meldt dat met 'myarc:checkin-gezien'.
  const checkinClientId = client?.id || null
  useEffect(() => {
    if (!checkinClientId || !db?.supabase) { setCheckinNieuw(0); return undefined }
    let weg = false
    db.supabase.from('client_checkins').select('id', { count: 'exact', head: true })
      .eq('client_id', checkinClientId).eq('status', 'submitted').is('coach_gezien_at', null)
      .then(({ count }) => { if (!weg) setCheckinNieuw(count || 0) }, () => {})
    const gezien = (e) => { if (e.detail?.clientId === checkinClientId) setCheckinNieuw(0) }
    window.addEventListener('myarc:checkin-gezien', gezien)
    return () => { weg = true; window.removeEventListener('myarc:checkin-gezien', gezien) }
  }, [checkinClientId, db])
  const [showMaaltijden, setShowMaaltijden] = useState(false)

  const [localClient, setLocalClient] = useState(null)
  const containerRef = useRef(null)
  // Looptijd-blad: 'start' (nog geen looptijd) of 'verleng'. Een klant zonder
  // startdatum krijgt de vraag vanzelf, één keer per sessie.
  const [trajectModus, setTrajectModus] = useState(null)
  const [trajectBetaald, setTrajectBetaald] = useState(true) // startwaarde "Betaald?" in het verlengvenster
  const gevraagdRef = useRef(new Set())
  useEffect(() => {
    if (!isOpen || !client?.id || gevraagdRef.current.has(client.id)) return
    const c = localClient ? { ...client, ...localClient } : client
    if ((c.coaching_start_date && c.coaching_total_weeks) || c.coaching_status === 'ended' || isOnbeperkt(c)) return
    gevraagdRef.current.add(client.id)
    setTrajectModus('start')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, client?.id])

  // Gino boven dit venster houden en hem vertellen welke klant openstaat.
  const ginoKlantNaam = [client?.first_name, client?.last_name].filter(Boolean).join(' ')
  useEffect(() => {
    if (!isOpen || !checkinClientId) return undefined
    return openCoachInzicht(checkinClientId, ginoKlantNaam)
  }, [isOpen, checkinClientId, ginoKlantNaam])

  if (!isOpen || !client) return null

  const effectiveClient = localClient ? { ...client, ...localClient } : client

  const handleClientUpdate = (updatedFields) => {
    setLocalClient(prev => ({ ...(prev || {}), ...updatedFields }))
  }

  const weightData       = effectiveClient.weightData
  const photoData        = effectiveClient.photoData
  const workoutData      = effectiveClient.workoutData
  const exerciseProgress = effectiveClient.exerciseProgress || {}
  const circumData       = effectiveClient.circumferenceData || { entries: [], latest: null, previous: null }
  const mealData         = effectiveClient.mealData || { plan: null, targets: null, todayMeals: [], todayTotals: { calories: 0, protein: 0, carbs: 0, fat: 0 }, dailyLog: {}, loggingDays: 0, avgCalories: 0 }
  const photos           = photoData?.photos?.filter(p => (p.metadata?.category || 'progress') === 'progress') || []

  // Download een foto naar het apparaat. Via blob (i.p.v. <a download> op een
  // externe URL) omdat Supabase-storage-URLs anders in een tab openen i.p.v.
  // downloaden. Valt bij een fout terug op openen in een nieuw tabblad.
  const downloadPhoto = async (photo, index = 0) => {
    if (!photo?.photo_url) return
    const base = `${(effectiveClient.first_name || 'client')}_${(photo.photo_date || '').slice(0,10) || (index + 1)}`.replace(/[^\w.-]+/g, '-').toLowerCase()
    const ext = (photo.photo_url.split('?')[0].match(/\.(jpg|jpeg|png|webp)$/i)?.[1] || 'jpg').toLowerCase()
    try {
      const res = await fetch(photo.photo_url)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = `myarc-${base}.${ext}`
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (e) {
      console.error('Download mislukt, open in tab:', e)
      window.open(photo.photo_url, '_blank')
    }
  }

  const formatDate = (d) => {
    if (!d) return '-'
    const dt = new Date(d)
    return dt.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: dt.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined })
  }


  // Eén lijst voor de kopregel (desktop) én de tabbalk (mobiel), zodat ze niet
  // uit elkaar kunnen lopen. Journey is nu een gewone sectie i.p.v. een
  // aparte lade onderaan.
  // De inhoud in het midden houden. Volle breedte leest bij één kolom als een
  // heel scherm vol losse cijfers; een kolom met marges eromheen is rustiger.
  // Gewicht + Training staan gestapeld in één kolom en tellen dus als één.
  // Per stapel de vakken van boven naar beneden; een vak kan meerdere
  // secties naast elkaar bevatten.
  const VAK_RUIMTE = 10
  const VAK_KAART = { background: '#0e0e0e', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 18, boxShadow: '0 14px 40px rgba(0,0,0,0.55)' }
  const STAPELS = [[['workout'], ['weight']], [['meals'], ['logboek', 'checkin']]]
  const aantalKolommen = (() => {
    const isOpen = (id) => openSecties.includes(id)
    const gestapeld = STAPELS.filter(st => st.every(vak => vak.some(isOpen)))
    const inStapel = gestapeld.flat(2).filter(isOpen).length
    return openSecties.length - inStapel + gestapeld.length
  })()
  // De gecombineerde week (Training + Voeding open) krijgt de volle breedte.
  const middenBreedte = !isMobile && openSecties.includes('workout') && openSecties.includes('meals') ? 1900 : aantalKolommen > 1 ? 1500 : 980
  // Staan alle vier de vaste vakken open, dan is de onderste rij ongelijk verdeeld:
  // Gewicht breed (met de progressiefoto's ernaast), Logboek smaller (17 nov 2026).
  const breedGewicht = STAPELS.every(st => st.every(vak => vak.some(id => openSecties.includes(id)))) && openSecties.every(id => STAPELS.flat(2).includes(id))

  // Het huidige gewicht stond als eerste cel in de cijferregel. Die regel is nu
  // dicht, en dit getal wil je bij de naam zien — het is wie je voor je hebt,
  // geen statistiek. Komt uit de laatste weging; valt terug op het veld in de
  // klantrij als er nog niet gewogen is.
  const laatsteWeging = effectiveClient?.weightData?.latest || null
  const huidigGewicht = laatsteWeging?.weight != null
    ? Number(laatsteWeging.weight)
    : (effectiveClient?.current_weight ? Number(effectiveClient.current_weight) : null)
  const huidigDatum = laatsteWeging?.date
    ? new Date(`${String(laatsteWeging.date).slice(0, 10)}T00:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
    : null

  const VENSTER_SECTIES = ['logboek', 'data', 'checkin', 'journey']
  const SECTIES = [
    { id: 'logboek', label: 'Logboek',  icon: BookOpen, afk: 'LOG' },
    { id: 'weight',  label: 'Gewicht',  icon: Scale, afk: 'GEW' },
    { id: 'workout', label: 'Training', icon: Dumbbell, afk: 'TRN' },
    { id: 'meals',   label: 'Voeding',  icon: UtensilsCrossed, afk: 'VOED' },
    { id: 'data',    label: 'Gegevens', icon: User, afk: 'GEG' },
    { id: 'checkin', label: 'Check-in', icon: ClipboardCheck, afk: 'CHK' },
    { id: 'journey', label: 'Journey',  icon: TrendingUp, afk: 'JRN' },
  ]

  // Eén definitie per sectie voor desktop én mobiel. Stond eerder twee keer
  // in het bestand (één blok per weergave), waardoor een prop-wijziging in de
  // ene helft stilletjes langs de andere ging.
  // Het foto-overzicht: los venster, en ín het Gewicht-venster (20 nov 2026, Kersten:
  // het losse venster opende ónder Gewicht).
  const fotoGrid = () => (
            <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
              {groupPhotosByMonthAndDay(photos).map(mo => (
                <div key={mo.month} style={{ marginBottom: '1.5rem' }}>
                  {/* Maand-kop */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 0.75rem', position: 'sticky', top: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(6px)', padding: '0.35rem 0', zIndex: 1 }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 900, color: '#fff' }}>Maand {mo.month}</span>
                    <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.12)' }} />
                  </div>
                  {/* Dag-clusters */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                    {mo.days.map(day => (
                      <div key={day.date}>
                        <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'rgba(255,255,255,0.55)', marginBottom: '0.4rem' }}>{formatDate(day.date)}</div>
                        <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${isMobile ? 100 : 140}px, 1fr))`, gap: isMobile ? '0.5rem' : '0.75rem' }}>
                          {day.items.map(({ p, idx }) => (
                            <div key={p.id} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
                              <div onClick={() => { setSelectedPhotoIndex(idx); setPhotoZoom(true) }} style={{ aspectRatio: '3 / 4', cursor: 'pointer' }}>
                                <img className={PRIVE_FOTO} src={fotoWeergaveUrl(p.photo_url, { breedte: 400 })} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: '0.35rem 0.45rem' }}>
                                <span style={{ fontSize: '0.6rem', color: 'rgba(255,255,255,0.5)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.photo_type || 'foto'}</span>
                                <button onClick={(e) => { e.stopPropagation(); downloadPhoto(p, idx) }} title="Download foto" style={{ width: 28, height: 28, flexShrink: 0, borderRadius: 7, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, touchAction: 'manipulation' }}>
                                  <Download size={13} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
  )

  // `extra`: bij 'workout' de voeding voor de gecombineerde week (functie),
  // bij 'meals' de gedeelde week ({ gekozen, setGekozen, meldWeek }).
  const renderSectie = (id, klein, extra = null) => {
    if (id === 'weight') return (
      <WeightColumn
        client={effectiveClient} weightData={weightData} circumData={circumData}
        photos={photos} coachingPlan={effectiveClient.coachingPlan} isMobile={klein}
        onOpenGallery={() => setShowGallery(true)}
        fotosNaast={breedGewicht && !klein}
        fotoGrid={breedGewicht && !klein ? fotoGrid() : null} onVergelijk={() => setShowCompare(true)}
        db={db} onClientUpdate={handleClientUpdate}
      />
    )
    if (id === 'workout') return (
      <WorkoutColumn
        db={db} workoutData={workoutData} exerciseProgress={exerciseProgress}
        isMobile={klein} onNavigateWorkout={onNavigateWorkout}
        client={effectiveClient} onClose={onClose}
        voeding={extra}
      />
    )
    if (id === 'meals') return (
      <MealsColumn
        client={effectiveClient} mealData={mealData} isMobile={klein}
        onNavigatePlan={onNavigatePlan} onClose={onClose}
        db={db} coachId={coachId}
        gedeeld={extra}
        onGeneratePlan={(planId) => { onNavigatePlan && onNavigatePlan(effectiveClient.id, planId); onClose() }}
      />
    )
    if (id === 'data') return (
      <ClientDataColumn
        client={effectiveClient} db={db} isMobile={klein}
        onClientUpdate={handleClientUpdate}
      />
    )
    if (id === 'checkin') return (
      <CheckinsColumn client={effectiveClient} db={db} isMobile={klein} />
    )
    if (id === 'logboek') return (
      <CoachingLogModal inline client={effectiveClient} db={db} coachId={coachId} isMobile={klein} />
    )
    if (id === 'journey') return db ? (
      <ClientJourneyTimeline
        db={db}
        clients={[effectiveClient]}
        selectedClient={effectiveClient}
        onSelectClient={() => {}}
        coachId={coachId}
        isMobile={klein}
        onOpenMealPanel={onOpenMealPanel}
        onOpenWorkoutPanel={onOpenWorkoutPanel}
      />
    ) : null
    return null
  }
  return (
    <>
      <div onClick={onClose} style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.95)',
        zIndex: 10000, display: 'flex', flexDirection: 'column',
        animation: 'insightFadeIn 0.2s ease'
      }}>
        <div onClick={e => e.stopPropagation()} ref={containerRef} style={{
          flex: 1, display: 'flex', flexDirection: 'column',
          // Volle breedte. Stond op max 1600px omdat er vijf kolommen naast
          // elkaar pasten. De inhoud zelf staat nu gecentreerd met een
          // maximumbreedte; de container blijft vol zodat de achtergrond dat is.
          width: '100%',
          // Donkerder dan de vakken: die zweven er als kaarten boven (17 nov 2026).
          background: '#050505', overflow: 'hidden', position: 'relative',
          // iPhone Dynamic Island / notch beschermt anders de header met
          // de X-knop → onbereikbaar voor jou. Safe-area-inset op de
          // container voorkomt dit zonder UI te verschuiven op desktop.
          paddingTop: 'env(safe-area-inset-top, 0px)',
        }}>

          {/* ═══ DESKTOP HEADER — altijd zichtbaar ═══ */}
          {/* Zat verstopt achter een 6px hover-strip bovenaan: je moest weten
              dát 'ie er was. Nu gewoon een vaste balk in de flow. */}
          {!isMobile && (
            <div
              style={{
                flexShrink: 0,
                background: 'transparent',
                zIndex: 15,
              }}
            >
              <div style={{
                maxWidth: middenBreedte, margin: '0 auto',
                padding: '0.5rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem',
              }}>
                  {/* Klik op de naam: het doel uit de intake, het waarom en de aangeklikte lichamen. */}
                  <button type="button" onClick={() => setShowDoel(true)} title="Doel en waarom bekijken" className={PRIVE}
                    style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.9rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em', flexShrink: 0 }}>
                    {effectiveClient.first_name} {effectiveClient.last_name}
                  </button>
                  {huidigGewicht != null && (
                    <span className={PRIVE} style={{
                      flexShrink: 0, fontSize: '0.72rem', fontWeight: 800,
                      color: 'rgba(255,255,255,0.5)', whiteSpace: 'nowrap',
                    }}>
                      {huidigGewicht} kg{huidigDatum ? ` · ${huidigDatum}` : ''}
                    </span>
                  )}

                  {/* De secties stonden in een rail van 78px langs de linkerrand.
                      Als tekst in de kopregel kost het geen kolom én leest het als
                      één rij keuzes; de streepjes ertussen houden ze uit elkaar
                      zonder dat er vakjes omheen hoeven. Aan/uit blijft: elke
                      aangezette sectie komt er als kolom bij. */}
                  {/* Als iconen: korter dan de woorden, de naam staat in de
                      tooltip. Aan = wit op een licht vlak, uit = gedimd. */}
                  {/* De wekenstrook van Gewicht, met de knop naar het venster
                      (gevuld vanuit WeightColumn, zie het venster onderaan). */}
                  <div ref={setGewichtSlot} style={{ flex: '0 1 300px', minWidth: 0 }} />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                    {/* Logboek, Gewicht, Training en Voeding staan vast op de pagina en
                        hebben geen schakelaar meer; wat overblijft opent een venster. */}
                    {SECTIES.filter(sec => VENSTER_SECTIES.includes(sec.id)).map((sec) => {
                      const isCheckin = sec.id === 'checkin'
                      const isLogboek = sec.id === 'logboek'
                      const aan = isCheckin ? showCheckins : isLogboek ? showLogboek : popSectie === sec.id
                      const Icoon = sec.icon
                      return (
                        <button
                          key={sec.id}
                          onClick={() => (isCheckin ? setShowCheckins(true) : isLogboek ? setShowLogboek(v => !v) : setPopSectie(sec.id))}
                          title={isCheckin ? (checkinNieuw ? `Check-ins: ${checkinNieuw} nieuw` : 'Check-ins bekijken') : isLogboek ? (showLogboek ? 'Logboek sluiten' : 'Logboek openen (sleepbaar venster)') : `${sec.label} bekijken`}
                          aria-label={sec.label}
                          aria-pressed={aan}
                          style={{
                            position: 'relative',
                            width: 38, height: 42, padding: 0, borderRadius: 10,
                            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                            background: aan ? 'rgba(255,255,255,0.1)' : 'transparent',
                            border: 'none',
                            color: aan ? '#fff' : 'rgba(255,255,255,0.4)',
                            cursor: 'pointer',
                            touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                          }}
                        >
                          <Icoon size={18} strokeWidth={aan ? 2.6 : 2.2} />
                          <KopAfk t={sec.afk} />
                          {isCheckin && checkinNieuw > 0 && (
                            <span aria-hidden="true" style={{ position: 'absolute', top: 6, right: 6, width: 8, height: 8, borderRadius: '50%', background: '#10b981', boxShadow: '0 0 0 2px #0a0a0a' }} />
                          )}
                        </button>
                      )
                    })}
                  </div>

                  {/* Bijsturing deze week: punt → bijsturing, wordt het label op de klantkaart. */}
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center', padding: '0 6px' }}>
                    <BijsturingBalk client={effectiveClient} db={db} coachId={coachId} />
                  </div>

                  {/* Looptijd: lijn altijd zichtbaar, knoppen in een dropdown. */}
                  <div style={{ position: 'relative', flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                    {/* Volgende call boven de trajectlijn (4 dec 2026) */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <VolgendeCallBalk client={effectiveClient} />
                      {/* Laatste contact, met icoon, op de regel van de volgende call (4 dec 2026). */}
                      {dagCheck && (() => {
                        const d = dagCheck.dagenGeleden
                        const tekst = dagCheck.gehad ? 'vandaag'
                          : !dagCheck.laatste ? 'geen contact'
                          : d === 1 ? 'gisteren'
                          : new Date(`${dagCheck.laatste}T00:00:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })
                        return (
                          <span title={dagCheck.laatste || dagCheck.gehad ? 'Laatste contactmoment' : 'In de laatste twee weken niet afgevinkt'}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.72rem', fontWeight: 900, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: dagCheck.gehad ? '#10b981' : (!dagCheck.laatste || d >= 3) ? '#f59e0b' : '#fff' }}>
                            <MessageCircle size={12} strokeWidth={2.8} style={{ flexShrink: 0 }} />{tekst}{!dagCheck.gehad && d >= 2 ? ` · ${d}d` : ''}
                          </span>
                        )
                      })()}
                    </div>
                    <div style={{ marginTop: -7 }}>
                      <LooptijdKort client={effectiveClient} open={looptijdOpen} onClick={() => setLooptijdOpen(v => !v)} />
                    </div>
                    {looptijdOpen && (
                      <>
                        {/* Klik ernaast = dicht. Een vlak i.p.v. een document-
                            listener: het pauze-venster is een portal en telt
                            anders als "ernaast", waardoor het meteen verdween. */}
                        <div onClick={() => setLooptijdOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                        <div style={{
                          position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 41,
                          width: 340, maxHeight: '70vh', overflowY: 'auto',
                          background: '#111', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12,
                          boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
                        }}>
                          <CoachingPeriodPanel
                            client={effectiveClient}
                            coachId={coachId}
                            isMobile={false}
                            menu
                            onClientUpdate={handleClientUpdate}
                            onTraject={(m) => { setLooptijdOpen(false); setTrajectModus(m) }}
                          />
                          <div style={{ padding: '0 14px 8px' }}><ChallengeEisenRegel client={effectiveClient} /></div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Doorstap, agenda, voedingsplan, logboek en notificatie stonden hier ook (17 nov 2026,
                      Kersten: weg uit de kop op de computer). Op de telefoon staan ze er nog. */}
                  {dagCheck && (
                    <button onClick={dagCheck.onWissel} disabled={dagCheck.bezig}
                      title={dagCheck.gehad ? 'Vandaag afgevinkt — klik om terug te draaien' : 'Vandaag afvinken'}
                      style={{ ...kopKnop(), color: dagCheck.gehad ? '#10b981' : 'rgba(255,255,255,0.45)', opacity: dagCheck.bezig ? 0.5 : 1 }}>
                      {dagCheck.gehad ? <CheckCircle2 size={17} /> : <Circle size={17} />}<KopAfk t="VINK" />
                    </button>
                  )}
                  <button onClick={() => setShowIntake(true)} title="Bekijk intake" style={kopKnop()}>
                    <ClipboardCheck size={17} /><KopAfk t="INT" />
                  </button>
                  {onSwitchToClientView && (
                    <button onClick={() => { onClose(); onSwitchToClientView(effectiveClient) }} title="Meekijken op de pagina van de klant" style={kopKnop()}>
                      <Eye size={17} /><KopAfk t="KIJK" />
                    </button>
                  )}
                  <button onClick={onClose} title="Sluiten" style={kopKnop()}>
                    <X size={17} />
                  </button>
              </div>
            </div>
          )}

          {/* ═══ MOBILE HEADER ═══ */}
          {isMobile && (
            <>
              {/* Vijf knoppen van 36-40px plus 0,5rem tussenruimte vraten op een
                  telefoon van 360px de hele regel op; de naam bleef als drie
                  letters met puntjes over. Nu 34px met minimale tussenruimte,
                  zodat de naam zelf ook nog leesbaar is. */}
              <div style={{
                padding: '0.4rem 0.6rem', borderBottom: '1px solid rgba(255,255,255,0.06)',
                display: 'flex', alignItems: 'center', gap: '0.1rem', flexShrink: 0
              }}>
                <span className={PRIVE} style={{ fontSize: '0.95rem', fontWeight: 900, color: '#fff', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', paddingRight: '0.3rem' }}>
                  {effectiveClient.first_name} {effectiveClient.last_name}
                </span>
                {huidigGewicht != null && (
                  <span className={PRIVE} style={{
                    fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)',
                    whiteSpace: 'nowrap', paddingRight: '0.3rem',
                  }}>
                    {huidigGewicht} kg
                  </span>
                )}
                <span style={{ flex: 1 }} />
                <DoorstapKeuze client={effectiveClient} coachId={coachId}
                  waarde={doorstap} zelfLaden={doorstap === undefined}
                  onGewijzigd={onDoorstap} onBetaald={(b) => { setTrajectBetaald(b !== false); setTrajectModus('verleng') }} />
                {dagCheck && (
                  <button onClick={dagCheck.onWissel} disabled={dagCheck.bezig}
                    title={dagCheck.gehad ? 'Vandaag afgevinkt — tik om terug te draaien' : 'Vandaag afvinken'}
                    style={{ ...kopKnop(), width: 34, height: 40, color: dagCheck.gehad ? '#10b981' : 'rgba(255,255,255,0.45)', opacity: dagCheck.bezig ? 0.5 : 1 }}>
                    {dagCheck.gehad ? <CheckCircle2 size={17} /> : <Circle size={17} />}<KopAfk t="VINK" />
                  </button>
                )}
                <button onClick={() => setShowIntake(true)} title="Bekijk intake" style={{ ...kopKnop(), width: 34, height: 40 }}>
                  <ClipboardCheck size={17} /><KopAfk t="INT" />
                </button>
                <button onClick={() => setShowAgenda(v => !v)} title="Agenda" style={{ ...kopKnop(), width: 34, height: 40 }}>
                  <CalendarDays size={17} /><KopAfk t="AGE" />
                </button>
                <button onClick={() => setShowMaaltijden(v => !v)} title="Voedingsplan van de klant" style={{ ...kopKnop(), width: 34, height: 40 }}>
                  <UtensilsCrossed size={17} /><KopAfk t="VOED" />
                </button>
                <button onClick={() => toggleSectie('logboek')} title="Logboek" style={{ ...kopKnop(), width: 34, height: 40 }}>
                  <BookOpen size={17} /><KopAfk t="LOG" />
                </button>
                <button onClick={() => setShowNotify(true)} title="Stuur notificatie" style={{ ...kopKnop(true), width: 34, height: 40 }}>
                  <Bell size={17} strokeWidth={2.4} /><KopAfk t="MELD" />
                </button>
                {onSwitchToClientView && (
                  <button onClick={() => { onClose(); onSwitchToClientView(effectiveClient) }} title="Meekijken op de pagina van de klant" style={{ ...kopKnop(), width: 34, height: 40 }}>
                    <Eye size={17} /><KopAfk t="KIJK" />
                  </button>
                )}
                <button onClick={onClose} title="Sluiten" style={{ ...kopKnop(), width: 36, height: 36 }}>
                  <X size={19} strokeWidth={2.4} />
                </button>
              </div>
              {/* ═══ LOOPTIJD — achter één regel, niet standaard open ═══ */}
              {/* Dicht is dit één regel van 30px in plaats van een blok met
                  balken; op een telefoon scheelt dat het halve eerste scherm. */}
              <div style={{ flexShrink: 0, display: 'flex', padding: '0.15rem 0.25rem 0' }}>
                <VolgendeCallBalk client={effectiveClient} isMobile />
              </div>
              <div style={{ flexShrink: 0, display: 'flex', padding: '0 0.25rem 0.1rem', marginTop: -6, borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                <LooptijdKort client={effectiveClient} open={looptijdOpen} onClick={() => setLooptijdOpen(v => !v)} isMobile />
              </div>
              {looptijdOpen && (
                <div style={{ flexShrink: 0, borderBottom: '1px solid rgba(255,255,255,0.06)', background: '#111' }}>
                  <CoachingPeriodPanel
                    client={effectiveClient}
                    coachId={coachId}
                    isMobile={isMobile}
                    menu
                    onClientUpdate={handleClientUpdate}
                    onTraject={(m) => { setLooptijdOpen(false); setTrajectModus(m) }}
                  />
                  <div style={{ padding: '0 14px 8px' }}><ChallengeEisenRegel client={effectiveClient} /></div>
                </div>
              )}
              <div style={{
                display: 'flex', borderBottom: '1px solid rgba(255,255,255,0.06)',
                flexShrink: 0, overflowX: 'auto', scrollbarWidth: 'none'
              }}>
                {SECTIES.map(tab => {
                  const TabIcon = tab.icon
                  const isActive = mobileTab === tab.id
                  return (
                    <button key={tab.id} onClick={() => setMobileTab(tab.id)} style={{
                      flexShrink: 0, flex: 1, padding: '0.6rem 0', minWidth: '56px',
                      background: 'transparent', border: 'none',
                      borderBottom: isActive ? '2px solid #fff' : '2px solid transparent',
                      color: isActive ? '#fff' : 'rgba(255,255,255,0.4)',
                      fontSize: '0.68rem', fontWeight: isActive ? 900 : 700,
                      cursor: 'pointer', display: 'flex', alignItems: 'center',
                      justifyContent: 'center', gap: '0.15rem',
                      touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent'
                    }}>
                      <TabIcon size={13} />{tab.label}
                    </button>
                  )
                })}
              </div>
            </>
          )}


          {/* Concepten uit de intake die nog nagekeken moeten worden (18 nov 2026). */}
          <ConceptenWachten client={effectiveClient} db={db} isMobile={isMobile}
            onNavigatePlan={onNavigatePlan} onNavigateWorkout={onNavigateWorkout} onClose={onClose} />

          {/* ═══ DESKTOP CONTENT — gekozen secties naast elkaar, gecentreerd ═══ */}
          {/* De rail van 78px langs de rand is weg; die keuzes staan nu als
              tekst in de kopregel. Wat overblijft is de inhoud zelf, met marge
              links en rechts zodat het oog niet over de volle schermbreedte
              hoeft. Aanzetten blijft optellen: elke sectie die aanstaat komt er
              als kolom bij. */}
          {!isMobile && (
            <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden', justifyContent: 'center' }}>
              <div style={{
                flex: 1, minWidth: 0, maxWidth: middenBreedte,
                display: 'flex', overflowX: 'auto', overflowY: 'hidden',
                // Eén geheel van zwevende kaarten: overal dezelfde tussenruimte,
                // geen scheidslijnen meer tussen de vakken.
                gap: VAK_RUIMTE, padding: `2px ${VAK_RUIMTE}px ${VAK_RUIMTE}px`, boxSizing: 'border-box',
              }}>
              {openSecties.length === 0 ? (
                <div style={{
                  flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'rgba(255,255,255,0.35)', fontSize: '0.85rem', fontWeight: 700,
                }}>
                  Kies hierboven wat je wil zien.
                </div>
              ) : (() => {
                // Vaste indeling in vakken (13 nov 2026, Kersten): links
                // Training boven Gewicht, rechts Voeding boven een vak met
                // Check-in en Logboek naast elkaar. Een stapel geldt zodra in
                // elk vak iets open staat; anders is elke sectie een eigen kolom.
                const open = SECTIES.filter(sec => openSecties.includes(sec.id))
                const isOpen = (id) => openSecties.includes(id)
                const gestapeld = STAPELS.filter(st => st.every(vak => vak.some(isOpen)))
                const kolommen = [] // kolom = lijst vakken, vak = lijst secties naast elkaar
                open.forEach(sec => {
                  const st = gestapeld.find(x => x.some(vak => vak.includes(sec.id)))
                  if (!st) { kolommen.push([[sec]]); return }
                  if (sec.id !== st[0].find(isOpen)) return
                  kolommen.push(st.map(vak => vak.filter(isOpen).map(id => SECTIES.find(x => x.id === id))))
                })
                const kaart = (sec, groei = 1) => (
                  <div key={sec.id} style={{ flex: `${groei} 1 0`, minWidth: 0, overflow: 'hidden', ...VAK_KAART }}>
                    <KolomKop icon={sec.icon} titel={sec.label} zonderBalk={sec.id === 'meals'}
                      onVerberg={null}>
                      {renderSectie(sec.id, false)}
                    </KolomKop>
                  </div>
                )
                // Training en Voeding samen = één brede kaart 'Week' bovenaan
                // (17 nov 2026, Kersten): één week, één gekozen dag, links de
                // oefeningen en rechts wat er gelogd is. De rest eronder.
                if (isOpen('workout') && isOpen('meals')) {
                  const rest = open.filter(sec => sec.id !== 'workout' && sec.id !== 'meals')
                  const weekSec = SECTIES.find(x => x.id === 'workout')
                  return (
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: VAK_RUIMTE }}>
                      {/* Geen kaart eromheen: de week staat los op de pagina (17 nov 2026). */}
                      <div style={{ flex: rest.length ? '1.6 1 0' : '1 1 0', minHeight: 0, overflow: 'hidden' }}>
                        <KolomKop icon={weekSec.icon} titel="Week" onVerberg={null} zonderBalk>
                          {renderSectie('workout', false, (gedeeld) => renderSectie('meals', false, gedeeld))}
                        </KolomKop>
                      </div>
                      {rest.length > 0 && (
                        <div style={{ flex: '1 1 0', minHeight: 0, display: 'flex', gap: VAK_RUIMTE }}>
                          {rest.map(sec => kaart(sec, sec.id === 'weight' ? 1.9 : 1))}
                        </div>
                      )}
                    </div>
                  )
                }
                // Vier vaste vakken: twee rijen, zodat de onderste rij een eigen verdeling krijgt.
                if (breedGewicht && kolommen.length === 2) return (
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: VAK_RUIMTE }}>
                    {[0, 1].map(rij => (
                      <div key={rij} style={{ flex: '1 1 0', minHeight: 0, display: 'flex', gap: VAK_RUIMTE }}>
                        {kolommen.map(kolom => kolom[rij]).flat().map(sec => kaart(sec, rij === 1 && sec.id === 'weight' ? 1.9 : 1))}
                      </div>
                    ))}
                  </div>
                )
                return kolommen.map((kolom) => (
                  <div key={kolom[0][0].id} style={{
                    flex: '1 1 0',
                    minWidth: kolommen.length > 1 ? 300 : 0,
                    overflow: 'hidden',
                    display: 'flex', flexDirection: 'column', gap: VAK_RUIMTE,
                  }}>
                    {kolom.map((vak) => (
                      <div key={vak[0].id} style={{
                        flex: '1 1 0', minHeight: 0, display: 'flex', gap: VAK_RUIMTE,
                      }}>
                        {vak.map((sec) => (
                          <div key={sec.id} style={{
                            flex: '1 1 0', minWidth: 0, overflow: 'hidden', ...VAK_KAART,
                          }}>
                            {/* Elk vak dezelfde kopbalk; de sectie zet er zijn
                                belangrijkste info en knoppen in (KolomKopInhoud). */}
                            <KolomKop icon={sec.icon} titel={sec.label} zonderBalk={sec.id === 'meals'}
                              onVerberg={null}>
                              {renderSectie(sec.id, false)}
                            </KolomKop>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ))
              })()}
              </div>
            </div>
          )}

          {/* ═══ MOBILE CONTENT ═══ */}
          {/* Op een telefoon blijft het één sectie tegelijk: twee kolommen
              naast elkaar is daar onleesbaar. */}
          {isMobile && (
            // Home-indicator van de iPhone dekte anders de onderste regel af.
            <div style={{ flex: 1, overflow: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
              {renderSectie(mobileTab, true)}
            </div>
          )}
        </div>
      </div>

      {/* ═══ PHOTO ZOOM ═══ */}
      {/* ═══ FOTO-GALERIJ (volledig overzicht) ═══ */}
      {showGallery && photos.length > 0 && (
        <div onClick={() => setShowGallery(false)} style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.95)', backdropFilter: 'blur(8px)',
          zIndex: 10450, display: 'flex', flexDirection: 'column', padding: isMobile ? '0.75rem' : '1.5rem'
        }}>
          <div onClick={e => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', width: '100%', maxWidth: 1000, margin: '0 auto', flex: 1, minHeight: 0 }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.9rem' }}>
              <div>
                <div style={{ fontSize: isMobile ? '1rem' : '1.15rem', fontWeight: 800, color: '#fff' }}>Alle foto's</div>
                <div style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.5)' }}><span className={PRIVE}>{effectiveClient.first_name}</span> · {photos.length} foto's</div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  onClick={() => setShowCompare(true)}
                  style={{ height: 44, padding: '0 0.9rem', borderRadius: 12, background: '#fff', border: '1px solid #fff', color: '#0a0a0a', fontSize: '0.8rem', fontWeight: 900, fontFamily: 'inherit', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, touchAction: 'manipulation', whiteSpace: 'nowrap' }}
                >
                  Vergelijken
                </button>
                <button onClick={() => setShowGallery(false)} aria-label="Sluiten" style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', touchAction: 'manipulation' }}>
                  <X size={20} />
                </button>
              </div>
            </div>
            {/* Grid — per maand (vanaf eerste foto), binnen maand per dag gegroepeerd */}
            {fotoGrid()}
          </div>
        </div>
      )}

      {showCompare && (
        // Wrapper zet vergelijken boven het Gewicht-venster (zIndex 11000).
        <div style={{ position: 'relative', zIndex: 11600 }}>
          <PhotoCompareModal db={db} client={effectiveClient} isMobile={isMobile} zIndex={11600} onClose={() => setShowCompare(false)} />
        </div>
      )}

      {photoZoom && photos.length > 0 && (
        <div onClick={() => setPhotoZoom(false)} style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.97)',
          zIndex: 11600, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', padding: isMobile ? '1rem' : '2rem'
        }}>
          <button onClick={() => setPhotoZoom(false)} style={{
            position: 'absolute', top: isMobile ? '0.75rem' : '1.5rem', right: isMobile ? '0.75rem' : '1.5rem',
            width: '36px', height: '36px', borderRadius: '50%',
            background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)',
            color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 11601, touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent'
          }}>
            <X size={18} />
          </button>
          <img className={PRIVE_FOTO} onClick={e => e.stopPropagation()} src={fotoWeergaveUrl(photos[selectedPhotoIndex]?.photo_url, { breedte: 1400, kwaliteit: 85 })} alt=""
            style={{ maxWidth: '90vw', maxHeight: '75vh', borderRadius: '8px', objectFit: 'contain' }} />
          {photos.length > 1 && (
            <>
              <button onClick={e => { e.stopPropagation(); setSelectedPhotoIndex(p => (p - 1 + photos.length) % photos.length) }} style={{ position: 'absolute', left: isMobile ? '0.5rem' : '2rem', top: '50%', transform: 'translateY(-50%)', width: '40px', height: '40px', borderRadius: '50%', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
                <ChevronLeft size={22} />
              </button>
              <button onClick={e => { e.stopPropagation(); setSelectedPhotoIndex(p => (p + 1) % photos.length) }} style={{ position: 'absolute', right: isMobile ? '0.5rem' : '2rem', top: '50%', transform: 'translateY(-50%)', width: '40px', height: '40px', borderRadius: '50%', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
                <ChevronRight size={22} />
              </button>
            </>
          )}
          <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: '600', color: 'rgba(255,255,255,0.7)' }}>{formatDate(photos[selectedPhotoIndex]?.photo_date)}</div>
              <div style={{ fontSize: '0.65rem', color: 'rgba(255,255,255,0.3)', marginTop: '0.15rem' }}>{selectedPhotoIndex + 1} / {photos.length}</div>
            </div>
            {/* Downloadknop voor de huidige foto */}
            <button
              onClick={(e) => { e.stopPropagation(); downloadPhoto(photos[selectedPhotoIndex], selectedPhotoIndex) }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', minHeight: 44, padding: '0 1.1rem', borderRadius: 12, background: '#fff', color: '#000', border: 'none', fontSize: '0.85rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}
            >
              <Download size={16} /> Download foto
            </button>
          </div>

          {/* Thumbnail-strip — ALLE foto's, klik om te bekijken */}
          {photos.length > 1 && (
            <div onClick={e => e.stopPropagation()} style={{ display: 'flex', gap: '0.4rem', marginTop: '0.75rem', overflowX: 'auto', maxWidth: '92vw', padding: '0.25rem', WebkitOverflowScrolling: 'touch' }}>
              {photos.map((p, idx) => (
                <div key={p.id} onClick={() => setSelectedPhotoIndex(idx)} style={{ width: 52, height: 52, flexShrink: 0, borderRadius: 8, overflow: 'hidden', cursor: 'pointer', border: idx === selectedPhotoIndex ? '2px solid #fff' : '2px solid rgba(255,255,255,0.15)', opacity: idx === selectedPhotoIndex ? 1 : 0.6 }}>
                  <img className={PRIVE_FOTO} src={fotoWeergaveUrl(p.photo_url, { breedte: 400 })} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showDoel && effectiveClient && (
        <DoelVenster client={effectiveClient} db={db} onSluit={() => setShowDoel(false)} />
      )}

      {/* ═══ CHECK-INS (venster) ═══ */}
      {showCheckins && effectiveClient && !isMobile && (
        <div onClick={(e) => { if (e.target === e.currentTarget) setShowCheckins(false) }}
          style={{ position: 'fixed', inset: 0, zIndex: 11000, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div role="dialog" aria-label="Check-ins" style={{ width: '100%', maxWidth: 520, height: 'min(82vh, 760px)', display: 'flex', flexDirection: 'column', background: '#0e0e0e', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 18, boxShadow: '0 20px 60px rgba(0,0,0,0.7)', overflow: 'hidden' }}>
            <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, padding: '0.7rem 0.7rem 0.4rem 1rem' }}>
              <ClipboardCheck size={15} color="#fff" strokeWidth={2.4} />
              <span style={{ flex: 1, fontSize: '0.9rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.015em' }}>Check-ins</span>
              <button onClick={() => setShowCheckins(false)} aria-label="Sluiten" style={{ width: 30, height: 30, padding: 0, borderRadius: 8, background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0 }}>
              <CheckinsColumn client={effectiveClient} db={db} isMobile={false} />
            </div>
          </div>
        </div>
      )}

      {/* ═══ GEGEVENS / JOURNEY (venster) ═══ */}
      {popSectie && effectiveClient && !isMobile && (() => {
        const sec = SECTIES.find(x => x.id === popSectie)
        const Icoon = sec.icon
        return (
          <div onClick={(e) => { if (e.target === e.currentTarget) setPopSectie(null) }}
            style={{ position: 'fixed', inset: 0, zIndex: 11000, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
            <div role="dialog" aria-label={sec.label} style={{ width: '100%', maxWidth: popSectie === 'journey' ? 900 : 620, height: 'min(86vh, 860px)', display: 'flex', flexDirection: 'column', background: '#0e0e0e', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 18, boxShadow: '0 24px 60px rgba(0,0,0,0.6)', overflow: 'hidden' }}>
              <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, padding: '0.7rem 0.7rem 0.4rem 1rem' }}>
                <Icoon size={15} color="#fff" strokeWidth={2.4} />
                <span style={{ flex: 1, fontSize: '0.9rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.015em' }}>{sec.label}</span>
                <button onClick={() => setPopSectie(null)} aria-label="Sluiten" style={{ width: 30, height: 30, padding: 0, borderRadius: 8, background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <X size={16} />
                </button>
              </div>
              <div style={{ flex: 1, minHeight: 0, overflow: 'auto', WebkitOverflowScrolling: 'touch' }}>
                {renderSectie(popSectie, false)}
              </div>
            </div>
          </div>
        )
      })()}

      {/* ═══ LOGBOEK (sleepbaar venster, blijft open boven de week) ═══ */}
      {showLogboek && effectiveClient && !isMobile && (
        <CoachingLogModal client={effectiveClient} db={db} coachId={coachId} isMobile={false} onClose={() => setShowLogboek(false)} />
      )}

      {/* ═══ GEWICHT (venster) ═══ */}
      {/* Blijft altijd gemonteerd, ook dicht: van hieruit komt de wekenstrook
          in de bovenbalk, en de fase hoeft dan maar één keer te laden. */}
      {effectiveClient && !isMobile && (
        <div onClick={(e) => { if (e.target === e.currentTarget) { setShowGewicht(false); setGewichtFotos(false) } }}
          style={{ position: 'fixed', inset: 0, zIndex: 11000, background: 'rgba(0,0,0,0.7)', display: showGewicht ? 'flex' : 'none', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div role="dialog" aria-label="Gewicht" style={{ position: 'relative', width: '100%', maxWidth: 1200, height: 'min(90vh, 900px)', display: 'flex', flexDirection: 'column', background: '#0e0e0e', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 18, boxShadow: '0 24px 60px rgba(0,0,0,0.6)', overflow: 'hidden' }}>
            <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, padding: '0.7rem 0.7rem 0.2rem 1rem' }}>
              {gewichtFotos ? (
                <button onClick={() => setGewichtFotos(false)} aria-label="Terug naar gewicht" style={{ width: 30, height: 30, padding: 0, borderRadius: 8, background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <ChevronLeft size={18} strokeWidth={2.6} />
                </button>
              ) : <Scale size={15} color="#fff" strokeWidth={2.4} />}
              <span style={{ flex: 1, fontSize: '0.9rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.015em' }}>
                {gewichtFotos ? <>Foto's <span style={{ fontWeight: 700, color: 'rgba(255,255,255,0.5)' }}>{photos.length}</span></> : 'Gewicht'}
              </span>
              {gewichtFotos && (
                <button onClick={() => setShowCompare(true)} style={{ height: 32, padding: '0 0.8rem', borderRadius: 9, background: '#fff', border: 'none', color: '#0a0a0a', fontSize: '0.78rem', fontWeight: 900, fontFamily: 'inherit', cursor: 'pointer' }}>
                  Vergelijken
                </button>
              )}
              <button onClick={() => { setShowGewicht(false); setGewichtFotos(false) }} aria-label="Sluiten" style={{ width: 30, height: 30, padding: 0, borderRadius: 8, background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <X size={16} />
              </button>
            </div>
            {gewichtFotos && photos.length > 0 && (
              <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '0.4rem 1rem 1rem' }}>
                {fotoGrid()}
              </div>
            )}
            {/* WeightColumn blijft gemonteerd (vult de wekenstrook), alleen verborgen. */}
            <div style={{ flex: 1, minHeight: 0, display: gewichtFotos && photos.length > 0 ? 'none' : 'block' }}>
              <WeightColumn
                client={effectiveClient} weightData={weightData} circumData={circumData}
                photos={photos} coachingPlan={effectiveClient.coachingPlan} isMobile={false}
                fotosNaast fotoGrid={fotoGrid()} onVergelijk={() => setShowCompare(true)}
                db={db} onClientUpdate={handleClientUpdate}
                strookSlot={gewichtSlot} onOpenVenster={() => setShowGewicht(true)}
              />
            </div>
          </div>
        </div>
      )}

      {/* ═══ AGENDA (zwevend venster) ═══ */}
      {showAgenda && effectiveClient && (
        <AgendaVenster db={db} client={effectiveClient} isMobile={isMobile} onClose={() => setShowAgenda(false)} />
      )}

      {showMaaltijden && effectiveClient && (
        <MaaltijdVenster db={db} client={effectiveClient} isMobile={isMobile} onClose={() => setShowMaaltijden(false)} />
      )}

      {/* ═══ INTAKE SUMMARY MODAL ═══ */}
      {showIntake && effectiveClient && (
        <IntakeSummaryModal
          db={db}
          client={effectiveClient}
          isMobile={isMobile}
          onClose={() => setShowIntake(false)}
          // Vanaf de klantkaart bestaan er al doorsteken naar plan en workout;
          // die hergebruiken we zodat er één route naar elk tabblad is.
          onNavigate={(naar, c) => {
            setShowIntake(false)
            onClose()
            if (naar === 'ai-meals') onNavigatePlan?.(c.id, null)
            else if (naar === 'workout-builder') onNavigateWorkout?.(c.id)
            else onNavigateTab?.(naar, c)
          }}
        />
      )}

      <TrajectModal
        open={!!trajectModus}
        modus={trajectModus || 'verleng'}
        client={effectiveClient}
        coachId={coachId}
        onClose={() => { setTrajectModus(null); setTrajectBetaald(true) }}
        onClientUpdate={handleClientUpdate}
        betaald={trajectBetaald}
        onGeboekt={(_, rij) => { if (rij) onDoorstap?.(rij) }}
      />

      <SendNotificationModal
        open={showNotify}
        onClose={() => setShowNotify(false)}
        client={effectiveClient}
        db={db}
        coachId={coachId}
        isMobile={isMobile}
      />

      <style>{`@keyframes insightFadeIn { from { opacity: 0 } to { opacity: 1 } }`}</style>
    </>
  )
}

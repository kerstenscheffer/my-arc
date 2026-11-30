// Client Agenda View — fase 1 (read-only).
//
// Toont één weekraster (ma-zo) met alle blokken van de geselecteerde
// client uit ClientAgendaService. Geen edit, geen drag-drop — alleen
// lezen, zodat de coach in één blik ziet hoe de week eruit ziet.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Calendar, Utensils, Dumbbell, Moon, Briefcase, Pill, AlertCircle, Plus, Trash2, Check, X, ChevronLeft, ChevronRight, Repeat, Scale, ClipboardCheck, HeartPulse, Footprints, CircleCheck } from 'lucide-react'
import { ClientAgendaService, DAYS, DAY_LABELS_NL, DAY_LABELS_NL_LONG, getMondayOf, dateForDay, toIsoDate, recurringIdFor } from './ClientAgendaService'
import { meldMaaltijdTijd, luisterMaaltijdTijd, luisterPlanGewijzigd, meldPlanGewijzigd } from '../meal-plan/utils/mealSync'
import WeekBudgetPaneel from './WeekBudgetPaneel'
import usePaginaTerug from '../../client/usePaginaTerug'
import { LijstSkelet } from '../../client/PaginaSkeletten'
import RealiteitBlad from './RealiteitBlad'
import { resolveFoodImage, foodImageFallback } from '../meal-plan/foodImageFallback'
import { balkVak, balkVakActief, balkIconKnop, balkScheiding } from './werkbalkStijl'
import { getWorkoutImage } from '../workout/components/week-schedule/workoutImage'
import { cardioFoto } from '../workout/utils/workoutFoto'
import StappenService, { STANDAARD_DOEL } from '../steps/StappenService'
import { STAPPEN_EVENT } from '../steps/stappenSync'
import { kcalKleur } from '../meal-plan/utils/kcalKleur'
import { useMacroHistorie } from '../meal-plan/utils/macroHistorie'

const COLORS = {
  bg: '#0a0a0a',
  panel: 'rgba(255,255,255,0.04)',
  border: 'rgba(255,255,255,0.08)',
  borderItem: 'rgba(255,255,255,0.09)',
  text: '#fff',
  text50: 'rgba(255,255,255,0.6)',
  text25: 'rgba(255,255,255,0.45)',
  gold: '#ffffff',  // 6 cijfers: elders wordt hier een alfa-suffix achter geplakt
  // Alleen wat dit bestand zelf gebruikt. De kleur per bloktype komt uit
  // ClientAgendaService en wordt met het blok meegegeven — die hier ook
  // bijhouden gaf twee lijsten die uit elkaar konden lopen.
  amber: '#f59e0b',
}

// Tijdas: 6:00 → 24:00 (slaap wordt apart als block aan rand getoond)
const HOUR_START = 6
// Tot middernacht. Stond op 23, waardoor een slaapblok dat om 22:00 begint
// op 23:00 werd afgeknipt en dus korter leek dan het is.
const HOUR_END = 24
const HOURS = Array.from({ length: HOUR_END - HOUR_START + 1 }, (_, i) => HOUR_START + i)

// Hoogte van het weekrooster. Stond als los getal in zowel DayColumn als
// TimeAxis; die moeten gelijk blijven of de uurlabels sluiten niet meer aan
// op de lijntjes. Verlaagd van 850/680 zodat de hele agenda — kop, weekbalk,
// selectiebalk en rooster — op één scherm past zonder scrollen.

// Stappen waarmee je een selectie verzet. Beide richtingen gebruiken
// dezelfde lijst, zodat "vier uur eerder" niet kan ontbreken omdat
// iemand alleen de vooruit-kant heeft bijgewerkt.
const VERZET_STAPPEN = [
  { min: 10,  label: '10 min' },
  { min: 30,  label: '30 min' },
  { min: 45,  label: '45 min' },
  { min: 60,  label: '1 uur'  },
  { min: 120, label: '2 uur'  },
  { min: 240, label: '4 uur'  },
]
// Ondergrens, geen vaste maat. Het rooster vult de ruimte die het krijgt:
// past het hele venster (6:00-23:00) er ruim in, dan wordt het hoger; is er
// weinig ruimte, dan drukt het samen tot dit minimum en scrollt de omhullende.
// Eerder was dit een harde 600px binnen een overflow:hidden — dan verdwenen
// de laatste uren gewoon, en dat is precies wat je niet wil zien in een agenda.
// Ruimer dan voorheen (520/430). Met 18 uur op 520 pixels is een uur nog
// geen 30 pixels; een maaltijd van een half uur werd dan een streepje waar
// niets in past. Google Agenda houdt ongeveer 60 pixels per uur aan, en
// daar is dit de benadering van binnen de ruimte die deze pagina heeft.
// Ongeveer 60 pixels per uur over een venster van 18 uur, net als Google
// Agenda. Dit past niet meer op één scherm — de omhullende scrollt, en dat
// is hier de bedoeling: met alles samengeperst op 520 pixels stonden vier
// maaltijden in de ochtend als streepjes op elkaar.
// Desktop van 1080 naar 900 (13 nov 2026, Kersten: wat minder groot): 50
// pixels per uur. Het rooster scrollt binnen zijn eigen vlak, de dagkoppen
// blijven bovenaan staan.
const GRID_MIN_HOOGTE = { desktop: 900, mobiel: 900 }
// De kop is drie regels, dezelfde opbouw als de workout-week: dag (vandaag
// als witte pil), stappen van de dag, voeding van de dag (16 nov 2026).
const KOP_DAG = { desktop: 26, mobiel: 24 }
const KOP_STAPPEN = 18
const KOP_VOEDING = 28
const KOP_LIJF = 18 // slaap en gewicht van de dag (17 nov 2026)
const kopDag = (isMobile) => (isMobile ? KOP_DAG.mobiel : KOP_DAG.desktop)
const kopHoogte = (isMobile) => kopDag(isMobile) + KOP_STAPPEN + KOP_LIJF + KOP_VOEDING + 1
const gridMinHoogte = (isMobile) => (isMobile ? GRID_MIN_HOOGTE.mobiel : GRID_MIN_HOOGTE.desktop)
const MINUTES_VISIBLE = (HOUR_END - HOUR_START) * 60

const minToTop = (min) => {
  // Map min (sinds middernacht) op grid (0–100%).
  // Buiten venster wordt geclampt aan rand voor visuele indicatie.
  const startMin = HOUR_START * 60
  const endMin = HOUR_END * 60
  const clamped = Math.max(startMin, Math.min(endMin, min))
  return ((clamped - startMin) / MINUTES_VISIBLE) * 100
}

const formatTime = (min) => {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

const TYPE_ICON = {
  meal: Utensils,
  training: Dumbbell,
  sleep: Moon,
  work: Briefcase,
  supplement: Pill,
  // Realiteit: gelogde dingen.
  weging: Scale,
  checkin: ClipboardCheck,
  cardio: HeartPulse,
}

// Geen foto's meer in de agenda.
//
// Elk blok had een plaatje: een bord eten, een sportschool, een slaapkamer.
// Zeven kolommen naast elkaar met elk acht van die miniaturen werd een
// lappendeken waarin je juist niet meer zag hoe je dag loopt. De kleur van
// het blok zegt wat voor soort het is en de tekst zegt de rest; dat is
// genoeg, en het scheelt ook nog zeven keer acht netwerkverzoeken.

// Agenda blok: gekleurde rand, slot-label + naam + tijd
// rechts. Zelfde visuele taal als day-schedule/MealCard.jsx.
// Render-order voor overlap: langste blok eerst in DOM (komt onder te liggen),
// kortere blokken later (komen er bovenop). Beide volle breedte, beide 100%
// opaque. Tekst in elke card staat bovenaan zodat de onderliggende titel
// boven de overlay zichtbaar blijft.
// Overlappende blokken naast elkaar in plaats van op elkaar.
//
// Hiervoor werden ze simpelweg gestapeld: langste achter, kortste ervoor. Bij
// iemand die van 09:00 tot 18:00 in de winkel staat verdween daarmee de héle
// werkdag achter de maaltijden en de training — precies het blok waar je naar
// zoekt. Nu krijgt elke groep overlappende blokken evenveel breedte.
//
// Werkwijze: blokken op starttijd, dan groeperen zolang ze elkaar raken
// (transitief — A overlapt B, B overlapt C ⇒ één groep). Binnen een groep
// komt een blok in de eerste kolom die op dat moment vrij is.
//
// Werk doet niet mee aan die kolomverdeling. Dat blok is de achtergrond van
// de dag — de uren dat je bezet bent — en niet iets waar een maaltijd naast
// hoort te staan. Kreeg het wel een kolom, dan werd een werkdag van acht uur
// een halve strook zodra er één maaltijd in viel. Nu vult het de kolom en
// liggen de maaltijden erbovenop, zoals in Google Agenda.
function layoutBlocks(blocks) {
  if (!blocks?.length) return []

  const achtergrond = blocks.filter(b => b.type === 'work').map(b => ({ ...b, _achter: true }))
  const voorgrond = blocks.filter(b => b.type !== 'work')
  if (!voorgrond.length) return achtergrond

  const gesorteerd = [...voorgrond].sort((a, b) => (a.start - b.start) || (b.end - a.end))

  const uit = []
  let groep = []
  let groepEind = -Infinity

  const sluitGroep = () => {
    if (!groep.length) return
    // Kolommen: elk blok in de eerste kolom waarvan het laatste blok al klaar is.
    const kolomEind = []
    groep.forEach(b => {
      let k = kolomEind.findIndex(eind => eind <= b.start)
      if (k === -1) { k = kolomEind.length; kolomEind.push(b.end) }
      else kolomEind[k] = b.end
      b._kolom = k
    })
    groep.forEach(b => { b._kolommen = kolomEind.length })
    uit.push(...groep)
    groep = []
    groepEind = -Infinity
  }

  gesorteerd.forEach(b => {
    if (groep.length && b.start >= groepEind) sluitGroep()
    groep.push(b)
    groepEind = Math.max(groepEind, b.end)
  })
  sluitGroep()
  // Werk eerst in de DOM: bij gelijke z-index wint wat later komt, en de
  // maaltijden horen bovenop te liggen.
  return [...achtergrond, ...uit]
}

// Dezelfde kaarten als in de dagagenda van de klant (client/components/
// DagAgenda.jsx): maaltijd met de foto links en de naam ernaast, training met
// de foto als achtergrond, de rest één rustige regel. Eén kleur voor alles:
// wit. Werk is de achtergrond van de dag, niet een rood vlak.
const kaartKnopStijl = {
  flexShrink: 0, fontSize: '0.58rem', fontWeight: 800,
  color: 'rgba(255,255,255,0.35)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
}

function AgendaBlock({ block, isMobile, onClick, onPointerDownDrag, draggable, isGhost, isDragSource, isSelected, selectieModus, klikDoor = false }) {
  const top = minToTop(block.start)
  const heightPct = Math.max(0.1, minToTop(block.end) - top)
  const isPlaceholder = block.meta?.placeholder
  const isPlaceholderTime = block.meta?.placeholder_time
  // Realiteit-blokken zijn niet te bewerken, maar wel te openen (inzien).
  const clickable = (block.editable || selectieModus || block.meta?.echt) && onClick
  const sleepbaar = draggable && (!selectieModus || isSelected)
  const isMaaltijd = block.type === 'meal'
  const isTraining = block.type === 'training'
  const isAchter = !!block._achter && !isGhost
  const Icon = TYPE_ICON[block.type] || Calendar

  // Ondergrens per soort, in pixels. Een maaltijd van een kwartier is op
  // ware grootte een streepje; hij krijgt de ruimte van een half uur.
  const pxPerMin = gridMinHoogte(isMobile) / MINUTES_VISIBLE
  const isCardio = block.type === 'cardio' || (block.type === 'custom' && /^Cardio\s*·\s*/.test(String(block.label || '')))
  const minHoogte = isMaaltijd ? 30 : isTraining ? 46 : isCardio ? 40 : 22
  const hoogte = Math.max(minHoogte, (block.end - block.start) * pxPerMin)
  const ruim = hoogte >= 30
  const slotOpFoto = hoogte >= 52
  const metMacros = hoogte >= 74

  // Gepland cardioblok (custom, label 'Cardio · <sport>'): toon '<sport> ·
  // <soort training>' in plaats van alleen de sublabel.
  const cardioSport = block.type === 'custom' && /^Cardio\s*·\s*/.test(String(block.label || ''))
    ? String(block.label).replace(/^Cardio\s*·\s*/, '') : null
  const soort = cardioSport ? 'Cardio'
    : isMaaltijd ? (block.label || 'Maaltijd')
    : isTraining ? 'Training'
    : block.type === 'sleep' ? 'Slaap'
    : block.type === 'work' ? (block.label || 'Werk')
    : block.type === 'supplement' ? (block.meta?.emojis || 'Supplementen')
    : block.type === 'weging' ? 'Weging'
    : block.type === 'checkin' ? 'Check-in'
    : block.type === 'cardio' ? 'Cardio'
    : (block.label || 'Blok')
  const naam = cardioSport ? (block.sublabel ? `${cardioSport} · ${block.sublabel}` : cardioSport)
    : block.sublabel || (isMaaltijd ? null : block.label)
  const tijdTekst = `${formatTime(block.start)}${isPlaceholderTime ? ' *' : ''}`

  const buiten = {
    position: 'absolute',
    top: `${top}%`,
    height: `${heightPct}%`,
    minHeight: minHoogte,
    left: isAchter ? 1 : `calc(${((block._kolom || 0) / (block._kolommen || 1)) * 100}% + 3px)`,
    width: isAchter ? 'calc(100% - 2px)' : `calc(${100 / (block._kolommen || 1)}% - 6px)`,
    background: isSelected ? 'rgba(255,255,255,0.14)'
      : isGhost ? 'rgba(255,255,255,0.08)'
      : isAchter ? 'rgba(255,255,255,0.05)'
      : '#141414',
    border: isSelected ? '1px solid #fff'
      : isGhost ? '1px dashed rgba(255,255,255,0.6)'
      : `1px solid ${isAchter ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.07)'}`,
    borderLeft: isSelected ? '3px solid #fff' : '3px solid rgba(255,255,255,0.85)',
    borderRadius: 10,
    boxShadow: isSelected ? '0 0 0 1px #fff inset' : undefined,
    overflow: 'hidden',
    opacity: isDragSource ? 0.25 : isGhost ? 0.85 : (isPlaceholder ? 0.6 : 1),
    cursor: sleepbaar ? 'grab' : (clickable ? 'pointer' : 'default'),
    transition: isGhost ? 'none' : 'opacity 0.15s ease',
    userSelect: 'none',
    touchAction: sleepbaar ? 'none' : 'auto',
    // In plaatsmodus ("tik een plek") moet een klik op een blok gewoon het
    // rooster eronder raken: anders opent een klik op 'Kantoor' het blok in
    // plaats van een maaltijd op die tijd te zetten.
    pointerEvents: (isGhost || klikDoor) ? 'none' : 'auto',
    zIndex: isGhost ? 5 : isSelected ? 4 : isAchter ? 0 : 2,
    boxSizing: 'border-box',
  }

  const gedrag = {
    title: `${soort}${naam ? ` — ${naam}` : ''}\n${formatTime(block.start)}–${formatTime(block.end)}${clickable ? '\n(tik om te bewerken · sleep voor 10-min verzet of andere dag)' : ''}`,
    // In selectiemodus mag je een aangevinkt blok slepen; niet-aangevinkte
    // blokken blijven op aantikken reageren. Nooit allebei tegelijk: bij een
    // tik zonder beweging roept de sleep-afhandeling de klik al aan.
    onPointerDown: sleepbaar ? (e) => onPointerDownDrag?.(e, block) : undefined,
    onClick: (!sleepbaar && clickable) ? () => onClick(block) : undefined,
  }

  // ── Maaltijd: foto links, naam en macro's ernaast ──
  if (isMaaltijd && ruim) {
    const foto = resolveFoodImage({ image_url: block.meta?.image_url, name: naam })
      || foodImageFallback(naam, block.meta?.slot, 200)
    const macros = [
      { val: block.meta?.kcal, label: 'kcal' },
      { val: block.meta?.protein, label: 'E' },
      { val: block.meta?.carbs, label: 'K' },
      { val: block.meta?.fat, label: 'V' },
    ].filter(x => Number(x.val) > 0)
    return (
      <div {...gedrag} style={{ ...buiten, display: 'flex', alignItems: 'stretch' }}>
        <div style={{
          width: Math.min(isMobile ? 48 : 64, Math.max(40, hoogte)), flexShrink: 0, alignSelf: 'stretch',
          background: foto ? `url(${foto}) center/cover` : 'rgba(255,255,255,0.05)',
          position: 'relative',
        }}>
          <div style={{
            position: 'absolute', inset: 0,
            background: 'linear-gradient(180deg, rgba(0,0,0,0.3) 0%, rgba(0,0,0,0.45) 60%, rgba(0,0,0,0.75) 100%)',
          }} />
          {slotOpFoto && (
            <span style={{
              position: 'absolute', left: 5, right: 3, bottom: 4,
              fontSize: '0.56rem', fontWeight: 900, color: '#fff',
              textShadow: '0 1px 6px rgba(0,0,0,0.9)',
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {soort}
            </span>
          )}
        </div>
        <div style={{
          flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center',
          padding: metMacros ? (isMobile ? '5px 7px' : '6px 8px') : '2px 7px', gap: 3,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{
              flex: 1, minWidth: 0,
              fontSize: isMobile ? '0.74rem' : '0.8rem', fontWeight: 900, color: '#fff',
              letterSpacing: '-0.015em', lineHeight: 1.2,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {naam || soort}
            </span>
            <span style={kaartKnopStijl}>{tijdTekst}</span>
          </div>
          {metMacros && macros.length > 0 && (
            <div style={{ display: 'flex', gap: isMobile ? '0.45rem' : '0.6rem', overflow: 'hidden' }}>
              {macros.map(x => (
                <span key={x.label} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 2 }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.7)' }}>{Math.round(x.val)}</span>
                  <span style={{ fontSize: '0.52rem', fontWeight: 700, color: 'rgba(255,255,255,0.3)', textTransform: 'uppercase' }}>{x.label}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  // ── Training en cardio: dezelfde fototegel als in de workout-week ──
  if ((isTraining || isCardio) && ruim) {
    // Realiteit: een sessie met gelogde sets telt als gedaan, net als in de
    // workout-week (is_completed staat lang niet altijd aan).
    const klaar = isTraining ? (!!block.meta?.afgerond || (!!block.meta?.echt && Number(block.meta?.exercise_count) > 0)) : !!block.meta?.echt
    const titel = isTraining ? (naam || 'Training') : (cardioSport || block.meta?.soort || naam || 'Cardio')
    const soortTraining = isCardio && cardioSport ? (block.sublabel || null) : null
    const details = isTraining ? [
      block.meta?.exercise_count > 0 ? `${block.meta.exercise_count} oefeningen` : null,
      block.meta?.estimated_time || null,
    ].filter(Boolean) : [`${block.end - block.start} min`]
    const foto = isTraining ? getWorkoutImage({ name: titel }) : cardioFoto(titel)
    const Soort = isTraining ? Dumbbell : HeartPulse
    const vrij = !isSelected && !isGhost
    return (
      <div {...gedrag} style={{
        ...buiten, display: 'block',
        ...(vrij ? { border: '1px solid rgba(255,255,255,0.08)', borderLeft: '1px solid rgba(255,255,255,0.08)', boxShadow: klaar ? 'inset 0 -2px 0 rgba(16,185,129,0.8)' : undefined } : {}),
      }}>
        <div style={{ position: 'absolute', inset: 0, backgroundImage: `url(${foto})`, backgroundSize: 'cover', backgroundPosition: 'center', opacity: klaar ? 0.45 : 1 }} />
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0.1) 0%, rgba(0,0,0,0.5) 55%, rgba(0,0,0,0.88) 100%)' }} />
        {klaar && (
          <div aria-label="Gedaan" style={hoogte >= 64
            ? { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }
            : { position: 'absolute', top: 4, right: 5, display: 'flex', pointerEvents: 'none' }}>
            <CircleCheck size={hoogte >= 64 ? (isMobile ? 24 : 28) : 15} strokeWidth={2.4} color="#10b981" style={{ filter: 'drop-shadow(0 1px 6px rgba(0,0,0,0.8))' }} />
          </div>
        )}
        <div style={{ position: 'absolute', left: 6, right: 6, bottom: 4, textAlign: 'left' }}>
          {hoogte >= 40 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: isMobile ? '0.46rem' : '0.52rem', fontWeight: 900, color: klaar ? '#10b981' : 'rgba(255,255,255,0.75)', textTransform: 'uppercase', letterSpacing: '0.1em', textShadow: '0 1px 6px rgba(0,0,0,0.9)' }}>
              <Soort size={9} strokeWidth={2.8} />{isTraining ? 'Training' : 'Cardio'}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: isMobile ? '0.74rem' : '0.82rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.015em', lineHeight: 1.15, textShadow: '0 1px 6px rgba(0,0,0,0.9)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {titel}
            </span>
            {hoogte < 60 && <span style={{ ...kaartKnopStijl, color: 'rgba(255,255,255,0.7)' }}>{tijdTekst}</span>}
          </div>
          {soortTraining && hoogte >= 72 && (
            <div style={{ fontSize: isMobile ? '0.54rem' : '0.58rem', fontWeight: 800, color: '#06b6d4', textShadow: '0 1px 6px rgba(0,0,0,0.9)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {soortTraining}
            </div>
          )}
          {hoogte >= 60 && (
            <div style={{ fontSize: isMobile ? '0.54rem' : '0.58rem', fontWeight: 800, color: 'rgba(255,255,255,0.7)', textShadow: '0 1px 6px rgba(0,0,0,0.9)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {[tijdTekst, ...details].join(' · ')}
            </div>
          )}
        </div>
      </div>
    )
  }

  // ── De rest: één rustige regel ──
  return (
    <div {...gedrag} style={{
      ...buiten,
      display: 'flex', alignItems: isAchter ? 'flex-start' : 'center', gap: 5,
      padding: isMobile ? '3px 7px' : '4px 9px',
    }}>
      <Icon size={11} color="rgba(255,255,255,0.45)" style={{ flexShrink: 0 }} />
      <span style={{
        flex: 1, minWidth: 0,
        fontSize: isMobile ? '0.7rem' : '0.76rem', fontWeight: 900, color: '#fff',
        letterSpacing: '-0.015em',
        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
      }}>
        {naam || soort}
      </span>
      <span style={kaartKnopStijl}>{tijdTekst}</span>
    </div>
  )
}

// Stappen van de dag: dezelfde band als op de tegels van de workout-week,
// van grijs naar groen naarmate er meer stappen staan.
function StappenRegel({ stappen, doel }) {
  const n = Number(stappen?.steps) || 0
  const kort = (x) => (x >= 10000 ? `${Math.round(x / 1000)}k` : x >= 1000 ? `${(x / 1000).toFixed(1).replace('.', ',').replace(',0', '')}k` : String(x))
  const tekst = !stappen ? '' : n === 0 ? (stappen.toekomst ? '' : '0') : kort(n)
  const deel = Math.min(1, n / Math.max(1, doel))
  const groen = Math.min(1, n / 10000)
  const meng = (van, naar) => Math.round(van + (naar - van) * groen)
  const kleur = n > 0 ? `rgb(${meng(255, 16)},${meng(255, 185)},${meng(255, 129)})` : 'rgba(255,255,255,0.4)'
  const vulling = `rgba(${meng(200, 16)},${meng(200, 185)},${meng(200, 129)},${(0.22 + 0.23 * groen).toFixed(2)})`
  return (
    <div title={stappen ? `${n.toLocaleString('nl-NL')} stappen · doel ${doel.toLocaleString('nl-NL')}` : undefined}
      style={{ position: 'relative', height: KOP_STAPPEN, flexShrink: 0, overflow: 'hidden', background: 'rgba(255,255,255,0.05)' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.round(deel * 100)}%`, background: vulling, transition: 'width 0.4s cubic-bezier(0.4,0,0.2,1)' }} />
      <div style={{ position: 'relative', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3, fontSize: '0.66rem', fontWeight: 900, color: kleur, lineHeight: 1, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
        <Footprints size={10} strokeWidth={2.6} style={{ opacity: 0.8 }} />
        <span>{tekst || '·'}{stappen?.isVandaag && doel > 0 && <span style={{ opacity: 0.6 }}> / {kort(doel)}</span>}</span>
      </div>
    </div>
  )
}

// Slaap en gewicht van de dag, naast elkaar: uren van de nacht waaruit je die
// dag wakker werd en de weging van die dag. Alleen wat gelogd is; anders een punt.
function LijfRegel({ slaap, gewicht }) {
  const nl = (x, d) => Number(x).toFixed(d).replace('.', ',').replace(/,0$/, '')
  const stuk = (Icoon, tekst, titel) => (
    <span title={titel} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3, color: tekst ? '#fff' : 'rgba(255,255,255,0.3)' }}>
      <Icoon size={10} strokeWidth={2.6} style={{ opacity: 0.7 }} />{tekst || '·'}
    </span>
  )
  return (
    <div style={{ height: KOP_LIJF, flexShrink: 0, display: 'flex', alignItems: 'center', fontSize: '0.66rem', fontWeight: 900, lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', fontVariantNumeric: 'tabular-nums', borderBottom: '1px solid rgba(255,255,255,0.04)', boxSizing: 'border-box' }}>
      {stuk(Moon, slaap != null ? `${nl(slaap, 1)}u` : '', slaap != null ? `${nl(slaap, 1)} uur geslapen` : 'Geen slaap gelogd')}
      {stuk(Scale, gewicht != null ? nl(gewicht, 1) : '', gewicht != null ? `${nl(gewicht, 1)} kg gewogen` : 'Niet gewogen')}
    </div>
  )
}

// Voeding van de dag: kcal en eiwit van de maaltijden in deze kolom (gepland,
// of gegeten in Realiteit), met een balkje tegen het dagdoel. Zelfde kleur
// als de weekstrook in Coach Inzicht.
function VoedingRegel({ blocks, doel, isMobile, echt }) {
  const maaltijden = (blocks || []).filter(b => b.type === 'meal' && !b.meta?.placeholder)
  const kcal = Math.round(maaltijden.reduce((t, b) => t + (Number(b.meta?.kcal) || 0), 0))
  const eiwit = Math.round(maaltijden.reduce((t, b) => t + (Number(b.meta?.protein) || 0), 0))
  const kleur = kcal > 0 ? kcalKleur(kcal, doel, '#fff') : 'rgba(255,255,255,0.3)'
  const deel = doel > 0 ? Math.min(1, kcal / doel) : 0
  return (
    <div title={kcal > 0 ? `${echt ? 'Gegeten' : 'Gepland'}: ${kcal.toLocaleString('nl-NL')} kcal, ${eiwit} g eiwit${doel > 0 ? ` · doel ${doel.toLocaleString('nl-NL')}` : ''}` : undefined}
      style={{ position: 'relative', height: KOP_VOEDING, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: '0 4px 3px', boxSizing: 'border-box', whiteSpace: 'nowrap', overflow: 'hidden' }}>
      <span style={{ fontSize: isMobile ? '0.7rem' : '0.78rem', fontWeight: 900, color: kleur, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' }}>
        {kcal > 0 ? kcal.toLocaleString('nl-NL') : '–'}
      </span>
      {kcal > 0 && (
        <span style={{ fontSize: isMobile ? '0.58rem' : '0.62rem', fontWeight: 800, color: 'rgba(255,255,255,0.5)', fontVariantNumeric: 'tabular-nums' }}>E {eiwit}g</span>
      )}
      {doel > 0 && (
        <span style={{ position: 'absolute', left: 4, right: 4, bottom: 3, height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
          <span style={{ display: 'block', height: '100%', width: `${Math.round(deel * 100)}%`, background: kleur, opacity: 0.85 }} />
        </span>
      )}
    </div>
  )
}

const dagPijl = {
  width: 22, height: 22, padding: 0, flexShrink: 0,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'transparent', border: 'none',
  color: 'rgba(255,255,255,0.45)', cursor: 'pointer',
  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
}

function DayColumn({
  day, blocks, isMobile, onBlockClick, onAddClick,
  onBlockPointerDownDrag, isDropTarget, ghostBlock, sourceBlockId, groepSleep, gridRef,
  dateForHeader, isToday, geselecteerd, selectieModus, onGridClick, plaatsModus,
  // Alleen gevuld als er één dag in beeld staat: dan bladeren de pijltjes
  // naast de datum naar de vorige of volgende dag. Met zeven kolommen naast
  // elkaar heeft dat geen betekenis.
  onVorigeDag, onVolgendeDag,
  stappen = null, stappenDoel = STANDAARD_DOEL, kcalDoel = 0, echt = false, slaap = null, gewicht = null,
}) {
  return (
    <div
      style={{
        flex: 1, minWidth: 0,
        borderRight: `1px solid ${COLORS.border}`,
        position: 'relative',
        display: 'flex', flexDirection: 'column',
        background: isDropTarget ? 'rgba(255,255,255,0.04)' : 'transparent',
        transition: 'background 0.12s ease',
      }}>
      {/* Kop: dag, stappen, voeding. Blijft staan terwijl het rooster scrollt. */}
      <div style={{
        height: kopHoogte(isMobile),
        borderBottom: `1px solid ${COLORS.border}`,
        background: '#070707',
        position: 'sticky', top: 0, zIndex: 6, flexShrink: 0, boxSizing: 'border-box',
        display: 'flex', flexDirection: 'column',
      }}>
        <div style={{ height: kopDag(isMobile), flexShrink: 0, padding: 2, boxSizing: 'border-box', position: 'relative' }}>
          <div style={{
            height: '100%', borderRadius: 7,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, whiteSpace: 'nowrap', overflow: 'hidden',
            background: isToday ? '#fff' : 'transparent',
            color: isToday ? '#000' : 'rgba(255,255,255,0.7)',
            fontSize: isMobile ? '0.62rem' : '0.68rem', fontWeight: 900, letterSpacing: '0.08em', textTransform: 'uppercase',
          }}>
            {onVorigeDag && (
              <button onClick={(e) => { e.stopPropagation(); onVorigeDag() }} title="Vorige dag"
                style={{ ...dagPijl, color: 'inherit' }}>
                <ChevronLeft size={13} strokeWidth={2.6} />
              </button>
            )}
            <span>{onVorigeDag ? DAY_LABELS_NL_LONG[day] : DAY_LABELS_NL[day]}</span>
            {dateForHeader && (
              <span style={{ fontWeight: 800, opacity: isToday ? 0.75 : 0.6, letterSpacing: 0 }}>
                {dateForHeader.getDate()}{onVorigeDag ? ` ${dateForHeader.toLocaleDateString('nl-NL', { month: 'short' }).replace('.', '')}` : ''}
              </span>
            )}
            {/* Sterretje: een blok wijkt deze dag af van het vaste weekpatroon. */}
            {blocks.some(b => b.meta?.isOverridden) && <span style={{ fontWeight: 900 }}>★</span>}
            {onVolgendeDag && (
              <button onClick={(e) => { e.stopPropagation(); onVolgendeDag() }} title="Volgende dag"
                style={{ ...dagPijl, color: 'inherit' }}>
                <ChevronRight size={13} strokeWidth={2.6} />
              </button>
            )}
          </div>
          {onAddClick && (
            <button
              onClick={(e) => { e.stopPropagation(); onAddClick(day) }}
              title="Voeg blok toe"
              style={{
                position: 'absolute', top: '50%', right: 4, transform: 'translateY(-50%)',
                width: 18, height: 18, padding: 0,
                background: 'transparent', border: 'none',
                color: isToday ? '#000' : 'rgba(255,255,255,0.55)',
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <Plus size={12} strokeWidth={3} />
            </button>
          )}
        </div>
        <StappenRegel stappen={stappen} doel={stappenDoel} />
        <LijfRegel slaap={slaap} gewicht={gewicht} />
        <VoedingRegel blocks={blocks} doel={kcalDoel} isMobile={isMobile} echt={echt} />
      </div>
      {/* Block-area */}
      <div
        ref={gridRef}
        data-day={day}
        // In plaats-modus is de héle kolom een doelwit: waar je tikt, komt
        // het item. De tijd volgt uit de verticale positie van de klik.
        onClick={plaatsModus ? (e) => {
          if (e.target !== e.currentTarget) return  // klik op een blok telt niet
          const r = e.currentTarget.getBoundingClientRect()
          onGridClick?.(day, (e.clientY - r.top) / r.height)
        } : undefined}
        style={{
          position: 'relative',
          flex: 1, minHeight: gridMinHoogte(isMobile),
          cursor: plaatsModus ? 'copy' : undefined,
          // Grid-lijntjes elke uur. HOURS heeft 18 labels (6 t/m 23) maar
          // het venster zelf is 17 uur breed (6:00 → 23:00). Pattern moet
          // ook 17-step zijn anders sluiten label en lijntjes niet aan.
          backgroundImage: `repeating-linear-gradient(
            to bottom,
            transparent 0,
            transparent calc(${100 / (HOURS.length - 1)}% - 1px),
            rgba(255,255,255,0.05) calc(${100 / (HOURS.length - 1)}% - 1px),
            rgba(255,255,255,0.05) ${100 / (HOURS.length - 1)}%
          )`,
          outline: isDropTarget ? `2px dashed ${COLORS.gold}` : 'none',
          outlineOffset: -2,
        }}
      >
        {layoutBlocks(blocks).map(b => (
          <AgendaBlock
            key={b.id}
            block={b}
            isMobile={isMobile}
            onClick={onBlockClick}
            draggable={b.editable && !!onBlockPointerDownDrag && !b.meta?.wrapHalf}
            onPointerDownDrag={onBlockPointerDownDrag}
            isDragSource={sourceBlockId === b.id || (groepSleep && !!geselecteerd?.has(b.id))}
            isSelected={!!geselecteerd?.has(b.id)}
            selectieModus={selectieModus}
            klikDoor={!!plaatsModus}
          />
        ))}
        {/* Bij een groepsverplaatsing staat hier de hele selectie in
            schaduw, niet alleen het blok dat je vasthoudt — anders zie je
            pas na het loslaten wat er met de andere vier gebeurde. */}
        {(ghostBlock || []).map(g => (
          <AgendaBlock
            key={g.id}
            block={g}
            isMobile={isMobile}
            isGhost
          />
        ))}
      </div>
    </div>
  )
}

function TimeAxis({ isMobile }) {
  return (
    <div style={{
      // Breder: hier past "06:00" in plaats van alleen "06". Op 36 pixels
      // stond het label tegen de eerste kolom aan geplakt.
      width: isMobile ? 38 : 54, flexShrink: 0,
      borderRight: `1px solid ${COLORS.border}`,
      display: 'flex', flexDirection: 'column',
    }}>
      <div style={{
        borderBottom: `1px solid ${COLORS.border}`,
        background: '#070707',
        height: kopHoogte(isMobile),
        position: 'sticky', top: 0, zIndex: 6, flexShrink: 0, boxSizing: 'border-box',
        display: 'flex', flexDirection: 'column', alignItems: 'flex-end', paddingRight: 7,
        color: 'rgba(255,255,255,0.4)',
      }}>
        <div style={{ height: kopDag(isMobile), flexShrink: 0 }} />
        <div style={{ height: KOP_STAPPEN, flexShrink: 0, display: 'flex', alignItems: 'center' }}><Footprints size={11} strokeWidth={2.6} /></div>
        <div style={{ height: KOP_LIJF, flexShrink: 0, display: 'flex', alignItems: 'center' }}><Moon size={11} strokeWidth={2.6} /></div>
        <div style={{ height: KOP_VOEDING, flexShrink: 0, display: 'flex', alignItems: 'center' }}><Utensils size={11} strokeWidth={2.6} /></div>
      </div>
      <div style={{
        position: 'relative',
        flex: 1, minHeight: gridMinHoogte(isMobile),
      }}>
        {HOURS.map((h, idx) => (
          <div key={h} style={{
            position: 'absolute',
            // Zelfde schaal als blocks (minToTop): label-N op
            // ((N - HOUR_START) / (HOUR_END - HOUR_START)) van de hoogte.
            // De oude `idx / HOURS.length` rekende met 18 stappen voor
            // een 17-uur venster — alles schoof daardoor ~30 min op.
            top: `${(idx / (HOURS.length - 1)) * 100}%`,
            left: 0, right: 0,
            fontSize: isMobile ? '0.58rem' : '0.66rem',
            color: 'rgba(255,255,255,0.5)',
            textAlign: 'right',
            paddingRight: 7,
            // Het label hangt onder de lijn die het aanduidt; met de tekst
            // erop gecentreerd zou 06:00 half boven het venster vallen.
            paddingTop: 2,
            fontWeight: 800,
            letterSpacing: '-0.01em',
            fontVariantNumeric: 'tabular-nums',
          }}>
            {String(h % 24).padStart(2, '0')}{isMobile ? '' : ':00'}
          </div>
        ))}
      </div>
    </div>
  )
}

// Vraag bij elke wijziging of het sjabloon óf alleen deze datum
// aangepast moet worden. Vier paden:
//   only-this  → override op die ene datum (client_agenda_overrides)
//   always     → sjabloon op die ene weekdag (bestaande update-pad)
//   all-days   → sjabloon op alle 7 weekdagen (bulk via applyBulkShift)
//   selected   → toont multi-day-picker; daarna bulk op die selectie
function ScopePromptModal({
  title, dateStr, dayNameLong, originDay, blockType,
  onChoose, onCancel, isMobile,
}) {
  const [picking, setPicking] = useState(false)
  const [selected, setSelected] = useState(() => new Set([originDay]))
  const toggle = (d) => {
    setSelected(prev => {
      const n = new Set(prev)
      if (n.has(d)) n.delete(d); else n.add(d)
      return n
    })
  }
  // Sleep is "per dag" van nature, dus default-suggestie is "alle dagen".
  // Andere types blijven op weekdag-specifiek.
  const allDaysSuggested = blockType === 'sleep'

  const btnBase = {
    width: '100%', padding: '0.65rem 0.9rem',
    border: 'none', borderRadius: 0,
    fontSize: '0.78rem', fontWeight: 700,
    cursor: 'pointer',
  }
  const btnPrimary = {
    ...btnBase, fontSize: '0.82rem', fontWeight: 800,
    background: '#fff',
    color: '#000',
  }
  const btnSecondary = {
    ...btnBase,
    background: 'rgba(255,255,255,0.04)',
    border: `1px solid ${COLORS.border}`,
    color: '#fff',
  }

  return (
    <div
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)',
        zIndex: 1100, display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        padding: '1rem',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 420,
          background: 'linear-gradient(135deg, #1a1a1a 0%, #0d0d0d 100%)',
          borderRadius: 0, border: `1px solid ${COLORS.border}`,
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: isMobile ? '1rem' : '1.2rem' }}>
          <h3 style={{
            margin: 0, fontSize: '0.95rem', fontWeight: 800,
            color: '#fff', marginBottom: 6,
          }}>
            {title}
          </h3>
          <p style={{
            margin: 0, fontSize: '0.72rem',
            color: COLORS.text50, lineHeight: 1.5,
          }}>
            {picking
              ? 'Kies op welke dagen je de wijziging wilt toepassen.'
              : `Wijziging toepassen op…`}
          </p>
        </div>

        {!picking && (
          <div style={{
            padding: '0.6rem 0.85rem 0.85rem',
            borderTop: `1px solid ${COLORS.border}`,
            background: 'rgba(0,0,0,0.3)',
            display: 'flex', flexDirection: 'column', gap: 8,
          }}>
            <button onClick={() => onChoose({ scope: 'only-this' })}
              style={allDaysSuggested ? btnSecondary : btnPrimary}>
              Alleen voor {dateStr}
            </button>
            <button onClick={() => onChoose({ scope: 'always' })}
              style={btnSecondary}>
              Voor elke {dayNameLong}
            </button>
            <button onClick={() => onChoose({ scope: 'all-days' })}
              style={allDaysSuggested ? btnPrimary : btnSecondary}>
              Voor alle dagen
            </button>
            <button onClick={() => setPicking(true)}
              style={btnSecondary}>
              Voor specifieke dagen…
            </button>
            <button onClick={onCancel}
              style={{
                ...btnBase, background: 'transparent',
                color: COLORS.text25, fontSize: '0.7rem',
              }}>
              Annuleer
            </button>
          </div>
        )}

        {picking && (
          <div style={{
            padding: '0.6rem 0.85rem 0.85rem',
            borderTop: `1px solid ${COLORS.border}`,
            background: 'rgba(0,0,0,0.3)',
            display: 'flex', flexDirection: 'column', gap: 10,
          }}>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 6,
            }}>
              {DAYS.map(d => {
                const isOn = selected.has(d)
                return (
                  <button key={d} onClick={() => toggle(d)}
                    style={{
                      padding: '0.55rem 0.4rem',
                      background: isOn ? `${COLORS.gold}20` : 'rgba(255,255,255,0.04)',
                      border: `1px solid ${isOn ? COLORS.gold : COLORS.border}`,
                      borderRadius: 0,
                      color: isOn ? COLORS.gold : COLORS.text50,
                      fontSize: '0.7rem', fontWeight: 800,
                      cursor: 'pointer',
                      textTransform: 'uppercase', letterSpacing: '0.04em',
                    }}>
                    {DAY_LABELS_NL[d]}
                  </button>
                )
              })}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setPicking(false)}
                style={{ ...btnSecondary, flex: 1 }}>
                Terug
              </button>
              <button
                disabled={selected.size === 0}
                onClick={() => onChoose({ scope: 'selected', days: Array.from(selected) })}
                style={{
                  ...btnPrimary,
                  flex: 2,
                  opacity: selected.size === 0 ? 0.45 : 1,
                  cursor: selected.size === 0 ? 'not-allowed' : 'pointer',
                }}>
                Toepassen ({selected.size})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// Modal om een blok te bewerken. Drie-pad-logica:
//  • type=meal → schrijft nieuwe `timing` naar week_structure (geen delete)
//  • type=training|sleep|work|custom + bestaande dbId → update row
//  • placeholder of nieuw → insert nieuwe row in client_agenda_blocks
// `onMealSelect` / `onMealDelete` worden alleen meegegeven door de Plan
// Analyzer. Daar leven de maaltijden (client_meal_plans.week_structure) en
// staat de logica die totalen herberekent en wegschrijft — dat willen we hier
// niet dupliceren. Zonder die props verschijnen de knoppen niet, zodat de
// klant-agenda en het coach-agenda-tabblad onveranderd blijven.
function BlockEditModal({ block, client, service, isMobile, onClose, onSaved, onTimeSaveRequest, onMealSelect, onMealDelete }) {
  const isMeal = block.type === 'meal'
  const isPlaceholder = block.source === 'placeholder'
  const isNew = !!block.isNew
  const hasDbId = !!block.dbId

  // HTML `<input type="time">` accepteert max "23:59" — een opgeslagen
  // 24:00 (zoals het slaap-tot-middernacht placeholder) moeten we
  // cappen of de browser stuurt 00:00 terug.
  const clampDisplay = (min) => formatTime(Math.min(min, 23 * 60 + 59))
  // Voor blokken die over middernacht lopen splits de view ze in twee
  // halves. fullStart/fullEnd uit meta is de échte window — gebruik die
  // zodat de coach één edit doet en niet per helft hoeft te knippen.
  const initialStart = block.meta?.fullStart != null ? block.meta.fullStart : block.start
  const initialEnd   = block.meta?.fullEnd   != null ? block.meta.fullEnd   : block.end
  const [label, setLabel] = useState(block.label || '')
  const [type, setType] = useState(block.type)
  const [startStr, setStartStr] = useState(clampDisplay(initialStart))
  const [endStr, setEndStr] = useState(clampDisplay(initialEnd))
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState(null)

  const TYPE_LABEL_NL = { training: 'Training', sleep: 'Slaap', work: 'Werk', custom: 'Custom', meal: 'Maaltijd' }
  const TYPE_OPTIONS = ['training', 'sleep', 'work', 'custom']

  const parse = (s) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(s)
    if (!m) return null
    const h = parseInt(m[1], 10), mm = parseInt(m[2], 10)
    if (h < 0 || h > 24 || mm < 0 || mm > 59) return null
    return h * 60 + mm
  }

  const handleSave = async () => {
    setErr(null)
    const startMin = parse(startStr)
    const endMin = parse(endStr)
    if (startMin == null || endMin == null) { setErr('Tijd-formaat moet HH:MM zijn'); return }
    if (startMin === endMin) { setErr('Start- en eindtijd mogen niet gelijk zijn'); return }
    // Bewust géén strikte end > start check meer: een blok dat over
    // middernacht loopt (werk-nachtdienst, slaap, custom feest, …) is
    // legaal. Bij end < start gaat het systeem ervan uit dat het blok
    // doorgaat tot na 00:00.

    setSaving(true)
    try {
      // Time changed? Dan via parent → scope-prompt (alleen deze datum /
      // dit specifieke weekdag / alle dagen / specifieke dagen). Voor
      // pure label/type-wijzigingen behouden we het directe pad — die
      // raken het row-zelf en zijn dus altijd "voor altijd op deze dag".
      const timeChanged = startMin !== initialStart || endMin !== initialEnd
      const otherChanged = (label.trim() !== (block.label || '').trim()) || type !== block.type
      if (timeChanged && onTimeSaveRequest) {
        // Parent handelt scope-prompt + save af. We sluiten de modal
        // direct zodat de scope-prompt op de voorgrond komt. Label /
        // type-veranderingen schrijven we hier eerst nog snel weg als
        // ze ook wijzigden — die mogen altijd op één dag.
        if (!isMeal && otherChanged && hasDbId) {
          await service.upsertBlock({
            id: block.dbId,
            clientId: client.id,
            day: block.day,
            type,
            label: label.trim() || TYPE_LABEL_NL[type],
            sublabel: block.sublabel,
            startMin: initialStart, endMin: initialEnd,
            color: block.color,
          })
        }
        await onTimeSaveRequest({ block, newStartMin: startMin, newEndMin: endMin })
        return // parent roept onSaved zelf
      }
      // Geen tijd-wijziging → direct pad
      if (isMeal) {
        await service.updateMealTiming({
          mealPlanId: block.meta?.mealPlanId,
          day: block.day,
          slot: block.meta?.slot,
          newStartMin: startMin,
        })
      } else {
        await service.upsertBlock({
          id: hasDbId ? block.dbId : null,
          clientId: client.id,
          day: block.day,
          type,
          label: label.trim() || TYPE_LABEL_NL[type],
          sublabel: block.sublabel,
          startMin, endMin,
          color: block.color,
        })
      }
      await onSaved()
    } catch (e) {
      console.error(e)
      setErr(e.message || 'Opslaan mislukt')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!hasDbId) return
    if (!confirm('Dit blok verwijderen?')) return
    setSaving(true)
    try {
      await service.deleteBlock(block.dbId)
      await onSaved()
    } catch (e) {
      console.error(e)
      setErr(e.message || 'Verwijderen mislukt')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      onClick={() => !saving && onClose()}
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)',
        zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '1rem',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 460,
          background: 'linear-gradient(135deg, #1a1a1a 0%, #0d0d0d 100%)',
          borderRadius: 0, border: `1px solid ${COLORS.border}`,
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{
          padding: isMobile ? '1rem' : '1.25rem',
          borderBottom: `1px solid ${COLORS.border}`,
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: `${block.color || COLORS.gold}10`,
        }}>
          <div>
            <h3 style={{
              margin: 0, fontSize: isMobile ? '0.95rem' : '1.05rem',
              fontWeight: 800, color: block.color || COLORS.gold,
            }}>
              {isNew ? 'Nieuw blok' : `Bewerk ${TYPE_LABEL_NL[block.type] || block.type}`}
            </h3>
            <div style={{
              fontSize: '0.72rem', color: COLORS.text50, marginTop: 2,
              textTransform: 'uppercase', letterSpacing: '0.05em',
            }}>
              {DAY_LABELS_NL_LONG[block.day]}
              {isMeal && ` · ${block.meta?.slot || ''}`}
              {isPlaceholder && ' · placeholder (wordt opgeslagen)'}
            </div>
          </div>
          <button onClick={() => !saving && onClose()} disabled={saving} style={{
            width: 32, height: 32, padding: 0,
            background: 'rgba(255,255,255,0.05)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 0, color: COLORS.text50,
            cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: isMobile ? '0.75rem 1rem' : '1rem 1.25rem' }}>
          {/* Type-keuze (alleen voor niet-meal én nieuw of custom) */}
          {!isMeal && isNew && (
            <div style={{ marginBottom: 12 }}>
              <label style={{
                display: 'block', fontSize: '0.72rem',
                color: COLORS.text50, fontWeight: 700,
                textTransform: 'uppercase', letterSpacing: '0.05em',
                marginBottom: 6,
              }}>Type</label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {TYPE_OPTIONS.map(t => (
                  <button key={t}
                    onClick={() => setType(t)}
                    style={{
                      padding: '0.4rem 0.7rem',
                      background: type === t ? `${COLORS.gold}20` : 'rgba(255,255,255,0.04)',
                      border: `1px solid ${type === t ? COLORS.gold : COLORS.border}`,
                      borderRadius: 0,
                      color: type === t ? COLORS.gold : COLORS.text50,
                      fontSize: '0.75rem', fontWeight: 700,
                      cursor: 'pointer',
                    }}>
                    {TYPE_LABEL_NL[t]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Label */}
          {!isMeal && (
            <div style={{ marginBottom: 12 }}>
              <label style={{
                display: 'block', fontSize: '0.72rem',
                color: COLORS.text50, fontWeight: 700,
                textTransform: 'uppercase', letterSpacing: '0.05em',
                marginBottom: 6,
              }}>Label</label>
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={TYPE_LABEL_NL[type]}
                style={{
                  width: '100%', boxSizing: 'border-box',
                  padding: '0.55rem 0.7rem',
                  background: 'rgba(0,0,0,0.4)',
                  border: `1px solid ${COLORS.border}`,
                  borderRadius: 0, color: '#fff',
                  fontSize: '0.85rem', fontFamily: 'inherit',
                  outline: 'none',
                }}
              />
            </div>
          )}

          {/* Tijden */}
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <label style={{
                display: 'block', fontSize: '0.72rem',
                color: COLORS.text50, fontWeight: 700,
                textTransform: 'uppercase', letterSpacing: '0.05em',
                marginBottom: 6,
              }}>Start</label>
              <input
                type="time"
                value={startStr}
                onChange={(e) => setStartStr(e.target.value)}
                style={{
                  width: '100%', boxSizing: 'border-box',
                  padding: '0.55rem 0.7rem',
                  background: 'rgba(0,0,0,0.4)',
                  border: `1px solid ${COLORS.border}`,
                  borderRadius: 0, color: '#fff',
                  fontSize: '0.9rem', fontFamily: 'inherit',
                  fontWeight: 700,
                  outline: 'none',
                }}
              />
            </div>
            {!isMeal && (
              <div style={{ flex: 1 }}>
                <label style={{
                  display: 'block', fontSize: '0.72rem',
                  color: COLORS.text50, fontWeight: 700,
                  textTransform: 'uppercase', letterSpacing: '0.05em',
                  marginBottom: 6,
                }}>Eind</label>
                <input
                  type="time"
                  value={endStr}
                  onChange={(e) => setEndStr(e.target.value)}
                  style={{
                    width: '100%', boxSizing: 'border-box',
                    padding: '0.55rem 0.7rem',
                    background: 'rgba(0,0,0,0.4)',
                    border: `1px solid ${COLORS.border}`,
                    borderRadius: 0, color: '#fff',
                    fontSize: '0.9rem', fontFamily: 'inherit',
                    fontWeight: 700,
                    outline: 'none',
                  }}
                />
              </div>
            )}
          </div>

          {isMeal && (
            <div style={{
              marginTop: 10, padding: '0.5rem 0.7rem',
              background: 'rgba(245,158,11,0.08)',
              border: '1px solid rgba(245,158,11,0.25)',
              borderRadius: 0,
              fontSize: '0.72rem', color: COLORS.text50,
              lineHeight: 1.5,
            }}>
              Tijd-aanpassing schrijft direct naar het meal-plan
              ({block.meta?.slot}) — zichtbaar in plan-analyzer én client-app.
            </div>
          )}

          {err && (
            <div style={{
              marginTop: 10, padding: '0.5rem 0.7rem',
              background: 'rgba(239,68,68,0.1)',
              border: '1px solid rgba(239,68,68,0.3)',
              borderRadius: 0,
              fontSize: '0.7rem', color: '#fca5a5',
            }}>
              {err}
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: isMobile ? '0.75rem 1rem' : '0.75rem 1.25rem',
          borderTop: `1px solid ${COLORS.border}`,
          background: 'rgba(0,0,0,0.3)',
          display: 'flex', gap: 8,
        }}>
          {/* Maaltijd: kiezen en verwijderen gaat via de Plan Analyzer.
              De gewone blok-verwijderknop kan hier niet: een maaltijd is geen
              agenda-blok met een dbId maar een slot in het weekplan. */}
          {isMeal && onMealSelect && (
            <button
              onClick={() => { onMealSelect({ day: block.day, slot: block.meta?.slot, meal: block.meta?.meal || null }); onClose() }}
              disabled={saving || !block.meta?.slot}
              style={{
                padding: '0.55rem 0.8rem',
                background: 'transparent',
                border: '1px solid rgba(255,255,255,0.25)',
                borderRadius: 0, color: '#fff',
                fontSize: '0.75rem', fontWeight: 800,
                cursor: saving ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', gap: 5,
              }}
            >
              <Repeat size={13} /> Andere maaltijd
            </button>
          )}
          {isMeal && onMealDelete && (
            <button
              onClick={async () => {
                if (!block.meta?.slot) return
                if (!confirm(`"${block.label || 'Deze maaltijd'}" uit het plan verwijderen?`)) return
                setSaving(true)
                try { await onMealDelete({ day: block.day, slot: block.meta.slot }); onClose() }
                catch (e) { setErr(e.message || 'Verwijderen mislukt') }
                finally { setSaving(false) }
              }}
              disabled={saving || !block.meta?.slot}
              style={{
                padding: '0.55rem 0.8rem',
                background: 'transparent',
                border: '1px solid rgba(239,68,68,0.35)',
                borderRadius: 0, color: '#ef4444',
                fontSize: '0.75rem', fontWeight: 800,
                cursor: saving ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', gap: 5,
              }}
            >
              <Trash2 size={13} /> Verwijder
            </button>
          )}
          {hasDbId && !isMeal && (
            <button
              onClick={handleDelete}
              disabled={saving}
              style={{
                padding: '0.55rem 0.8rem',
                background: 'transparent',
                border: '1px solid rgba(239,68,68,0.35)',
                borderRadius: 0, color: '#ef4444',
                fontSize: '0.75rem', fontWeight: 700,
                cursor: saving ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', gap: 5,
              }}
            >
              <Trash2 size={13} /> Verwijder
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button
            onClick={() => !saving && onClose()}
            disabled={saving}
            style={{
              padding: '0.55rem 0.9rem',
              background: 'transparent',
              border: `1px solid ${COLORS.border}`,
              borderRadius: 0, color: COLORS.text50,
              fontSize: '0.75rem', fontWeight: 700,
              cursor: saving ? 'not-allowed' : 'pointer',
            }}
          >
            Annuleer
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            style={{
              padding: '0.55rem 1rem',
              background: saving ? 'rgba(255,255,255,0.25)' : '#fff',
              border: 'none', borderRadius: 0,
              color: saving ? COLORS.text50 : '#000',
              fontSize: '0.8rem', fontWeight: 800,
              cursor: saving ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', gap: 5,
            }}
          >
            <Check size={14} /> {saving ? 'Opslaan…' : 'Opslaan'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function ClientAgendaView({
  client, db, isMobile: isMobileProp,
  viewerRole = 'coach',
  // Wat de ouder vooraan in de werkbalk wil zetten — CoachAgendaTab schuift
  // hier zijn klantkiezer in, zodat die geen eigen regel meer kost.
  werkbalkExtra = null,
  // Als ingevuld (bv. 'monday') toont de view alleen die ene dag-kolom.
  // Handig voor embedded gebruik (plan-analyzer day view) waar maar 1
  // dag relevant is. Week-navigator + datum-headers blijven werken.
  singleDay = null,
  // Externe trigger om de agenda te herladen — bv. wanneer plan-analyzer
  // een meal swapt of verwijdert. Elke verandering aan deze waarde
  // triggert een fresh fetch van week_structure + blocks.
  refreshKey = 0,
  // Coach: maaltijd toevoegen op een dag en tijd via "Inplannen… → Maaltijd"
  // en dan een plek in het rooster tikken. Krijgt { day, timing: 'HH:MM' };
  // de ouder (plan-analyzer) opent daarop zijn wisselvenster.
  onMealAdd = null,
  // Callback wanneer een meal-blok wordt verschoven (timing edit). De
  // parent (plan-analyzer) gebruikt dit om z'n lokale week_structure
  // te herladen zodat de meal-card meteen de nieuwe tijd toont.
  onMealUpdate,
  // Synchronous optimistic-update callback. Vuurt direct bij drag-commit
  // (vóór de DB-save) zodat plan-analyzer's MealCard meteen kan updaten
  // i.p.v. wachten op de async reload.
  onMealTimingChange,
  // Alleen gevuld vanuit de Plan Analyzer — zie BlockEditModal.
  onMealSelect,
  onMealDelete,
  // Meerdere maaltijden in één keer wissen. Bestaat omdat de aanroeper zijn
  // weekdata in één kopie moet bewerken; los per maaltijd aanroepen laat drie
  // van de vier verdwijnen (elke ronde schrijft dezelfde momentopname terug).
  onMealDeleteMany,
  // Forceer een specifiek meal-plan (i.p.v. de actieve). Plan-analyzer
  // werkt vaak met een concept-plan dat NIET is_active=true is. Zonder
  // deze prop laadde de agenda het verkeerde plan en gingen edits in
  // de agenda naar 't actieve plan i.p.v. de concept dat coach bewerkt.
  mealPlanId: forcedMealPlanId = null,
}) {
  // Kcal-doel per datum: een eerdere dag telt tegen de macro's van toen (30 nov 2026).
  const doelOp = useMacroHistorie(db, client?.id)
  const isMobile = typeof isMobileProp === 'boolean' ? isMobileProp : (typeof window !== 'undefined' && window.innerWidth <= 768)
  const isClient = viewerRole === 'client'
  // Op een telefoon één dag tegelijk.
  //
  // Zeven kolommen in ~360px gaf ongeveer 50px per dag: labels afgekapt tot
  // "SLAA" en "ONTBI", datumkoppen die over elkaar heen liepen, blokken die
  // je niet kon raken. Met één dag over de volle breedte is elk blok leesbaar
  // en aantikbaar. De week blijft bereikbaar via de dagkiezer erboven.
  //
  // Een expliciete singleDay (de Plan Analyzer geeft die mee) wint altijd.
  const [mobieleDag, setMobieleDag] = useState(() => DAYS[(new Date().getDay() + 6) % 7])
  // Bladeren binnen een vaste singleDay: de ouder geeft de startdag mee, maar
  // met de pijltjes in de kop mag je verder kijken.
  const [dagOverride, setDagOverride] = useState(null)
  const vasteDag = dagOverride || (singleDay && DAYS.includes(singleDay) ? singleDay : null)
  const visibleDays = vasteDag
    ? [vasteDag]
    : (isMobile ? [mobieleDag] : DAYS)
  const eenDag = visibleDays.length === 1
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [editingBlock, setEditingBlock] = useState(null)
  const [drag, setDrag] = useState(null)  // { block, pointerId, startX, startY, originStart, originDay, newStart, targetDay, moved, cursorX, cursorY }
  const [moveError, setMoveError] = useState(null)
  // Refs per dag-column zodat we tijdens drag de px-naar-min schaal én
  // de target-dag (welke kolom is de pointer over) kunnen bepalen.
  const gridRefs = useRef({})
  // Week-anker (maandag) — door pijltjes verschuif je weken.
  const [weekAnchor, setWeekAnchor] = useState(() => getMondayOf(new Date()))
  // Prompt voor recurring scope ("alleen deze datum" vs "voor altijd").
  const [scopePrompt, setScopePrompt] = useState(null)
  // Meerdere blokken tegelijk verzetten of verwijderen. Bewust een aparte
  // modus: buiten die modus opent een tik het bewerkvenster en werkt slepen,
  // en dat botst met aantikken om te selecteren.
  const [selectieModus, setSelectieModus] = useState(false)
  const [geselecteerd, setGeselecteerd] = useState(() => new Set())
  const [bulkBezig, setBulkBezig] = useState(false)
  // Iets inplannen: eerst een soort aanklikken, dan een plek in de agenda.
  // Zelfde patroon als de takenagenda — geen sleepwerk nodig, en het werkt
  // net zo goed op een telefoon.
  const [teplaatsen, setTeplaatsen] = useState(null)

  const service = useMemo(() => db?.supabase ? new ClientAgendaService(db.supabase) : null, [db])

  // Elke agenda krijgt zijn eigen naam. Eerder heette elke instantie 'agenda',
  // en omdat een luisteraar zijn eigen bron overslaat negeerden twee agenda's
  // naast elkaar juist elkáár — precies het geval in split screen, waar de
  // Plan Analyzer ook een agenda toont.
  const instantieRef = useRef(null)
  if (!instantieRef.current) instantieRef.current = `agenda-${Math.random().toString(36).slice(2, 9)}`

  // De andere helft van het scherm laten weten dat het plan is veranderd.
  // Alleen na een geslaagde schrijfactie: het bericht betekent "haal opnieuw
  // op", en dan moet er ook iets nieuws te halen zijn.
  const meldWijziging = (reden) => meldPlanGewijzigd({
    clientId: client?.id,
    mealPlanId: forcedMealPlanId || data?.mealPlan?.id || null,
    reden,
    bron: instantieRef.current,
  })

  // Plan of realiteit. Realiteit = wat er echt gelogd is deze week; niets
  // daarvan is te verslepen of te bewerken.
  const [weergave, setWeergave] = useState('plan')
  const [realiteit, setRealiteit] = useState(null)
  const [realiteitLaden, setRealiteitLaden] = useState(false)
  const [realiteitBlok, setRealiteitBlok] = useState(null)
  useEffect(() => {
    if (weergave !== 'realiteit' || !service || !client?.id) return
    let weg = false
    setRealiteitLaden(true)
    service.loadRealiteit(client.id, weekAnchor)
      .then(res => { if (!weg) setRealiteit(res) })
      .catch(e => { console.error('realiteit laden mislukt:', e); if (!weg) setRealiteit(null) })
      .finally(() => { if (!weg) setRealiteitLaden(false) })
    return () => { weg = true }
  }, [weergave, service, client?.id, weekAnchor, refreshKey])
  const isRealiteit = weergave === 'realiteit'
  // Stappen van de getoonde week, voor de regel in de kop van elke dag.
  const [stappenWeek, setStappenWeek] = useState([])
  const [stappenDoel, setStappenDoel] = useState(STANDAARD_DOEL)
  const [lijfWeek, setLijfWeek] = useState([]) // per dag { slaap, gewicht }
  const weekIso = toIsoDate(weekAnchor)
  useEffect(() => {
    if (!client?.id || !db?.supabase) return
    let weg = false
    const laad = async () => {
      try {
        const [dagen, doel] = await Promise.all([StappenService.haalWeek(db, client.id, new Date(weekAnchor)), StappenService.haalDoel(db, client.id)])
        if (weg) return
        setStappenWeek(dagen || []); setStappenDoel(doel || STANDAARD_DOEL)
      } catch (e) { console.error('stappen voor agenda laden mislukt:', e) }
      // Slaap en gewicht van dezelfde week. Lukt het niet, dan blijft de regel leeg.
      try {
        const ma = new Date(weekAnchor); ma.setDate(ma.getDate() - ((ma.getDay() + 6) % 7)); ma.setHours(12, 0, 0, 0)
        const isoVan = (i) => { const d = new Date(ma); d.setDate(d.getDate() + i); return toIsoDate(d) }
        const leeg = () => ({ data: [] })
        const [sl, gw] = await Promise.all([
          db.supabase.from('sleep_logs').select('log_date, hours_slept').eq('client_id', client.id).gte('log_date', isoVan(0)).lte('log_date', isoVan(6)).then(r => r, leeg),
          db.supabase.from('weight_challenge_logs').select('date, weight, created_at').eq('client_id', client.id).gte('date', isoVan(0)).lte('date', isoVan(6)).order('created_at', { ascending: true }).then(r => r, leeg),
        ])
        if (weg) return
        const slaapOp = new Map((sl.data || []).filter(r => Number(r.hours_slept) > 0).map(r => [String(r.log_date).slice(0, 10), Number(r.hours_slept)]))
        const gewichtOp = new Map((gw.data || []).filter(r => Number(r.weight) > 0).map(r => [String(r.date).slice(0, 10), Number(r.weight)]))
        setLijfWeek(Array.from({ length: 7 }, (_, i) => ({ slaap: slaapOp.get(isoVan(i)) ?? null, gewicht: gewichtOp.get(isoVan(i)) ?? null })))
      } catch (e) { console.error('slaap en gewicht voor agenda laden mislukt:', e) }
    }
    laad()
    window.addEventListener(STAPPEN_EVENT, laad)
    return () => { weg = true; window.removeEventListener(STAPPEN_EVENT, laad) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client?.id, db, weekIso])

  const reload = async () => {
    if (!service || !client?.id) return
    try {
      const res = await service.loadWeek(client.id, weekAnchor, forcedMealPlanId)
      setData(res)
    } catch (e) { console.error(e); setError(e) }
  }

  // Verandert de opbouw van het plan elders — een maaltijd erbij, eruit of
  // vervangen — dan halen we opnieuw op. Anders dan bij een tijdwijziging:
  // daar weet je precies welk blok waarheen gaat, hier niet. Raden wat er
  // veranderd is levert een agenda op die net iets anders zegt dan het plan.
  //
  // Alleen als het over dezelfde klant gaat. In split screen kun je links een
  // andere klant open hebben dan rechts, en dan is een herlaad hier verspilde
  // moeite.
  useEffect(() => luisterPlanGewijzigd(({ clientId, mealPlanId }) => {
    if (clientId && client?.id && clientId !== client.id) return
    if (mealPlanId && forcedMealPlanId && mealPlanId !== forcedMealPlanId) return
    reload()
  }, instantieRef.current), [client?.id, forcedMealPlanId, service, weekAnchor])

  // Verschuift een ander scherm een maaltijd, dan schuiven we het blok hier
  // meteen mee. Bewust geen herlaad: het bericht vertrekt zodra de gebruiker
  // loslaat, en de database-opslag loopt daar async achteraan. Een herlaad op
  // dat moment haalt de óude tijd op. Lokaal verschuiven is bovendien direct.
  useEffect(() => luisterMaaltijdTijd(({ day, slot, newTiming }) => {
    if (!day || !slot || !newTiming) return
    const mm = /^(\d{1,2}):(\d{2})/.exec(newTiming)
    if (!mm) return
    const nieuwStart = parseInt(mm[1], 10) * 60 + parseInt(mm[2], 10)
    setData(prev => {
      if (!prev?.blocksByDay?.[day]) return prev
      let geraakt = false
      const blokken = prev.blocksByDay[day].map(b => {
        if (b.type !== 'meal' || b.meta?.slot !== slot) return b
        geraakt = true
        return { ...b, start: nieuwStart, end: nieuwStart + (b.end - b.start), meta: { ...b.meta, isOverridden: false } }
      })
      if (!geraakt) return prev
      return { ...prev, blocksByDay: { ...prev.blocksByDay, [day]: blokken } }
    })
  }, instantieRef.current), [])

  // Een herlaad via refreshKey (maaltijd erbij of gewisseld in de analyzer)
  // gaat stil: de view blijft staan en de data wisselt eronder. Met de
  // laadtekst ertussen werd de hele agenda even weggehaald, en daarmee ook
  // het weekbudget-venster dat je juist open had om het effect te zien.
  const eerderGeladen = useRef(null)
  // Terug op de agenda in de klantapp (de pagina bleef staan): stil herladen,
  // op Home of Voeding kan het plan intussen veranderd zijn.
  const [terug, setTerug] = useState(0)
  usePaginaTerug('agenda', () => setTerug(t => t + 1))
  useEffect(() => {
    if (!service || !client?.id) return
    let cancelled = false
    const sleutel = `${client.id}|${toIsoDate(weekAnchor)}|${forcedMealPlanId || ''}`
    const stil = eerderGeladen.current === sleutel
    if (!stil) setLoading(true)
    setError(null)
    service.loadWeek(client.id, weekAnchor, forcedMealPlanId)
      .then(res => { if (!cancelled) { setData(res); setLoading(false); eerderGeladen.current = sleutel } })
      .catch(e => { if (!cancelled) { console.error(e); setError(e); setLoading(false) } })
    return () => { cancelled = true }
  }, [service, client?.id, weekAnchor, refreshKey, forcedMealPlanId, terug])

  // Datums voor de week (ma..zo) — voor headers + override-prompts
  const weekDates = useMemo(() => {
    const map = {}
    DAYS.forEach(d => { map[d] = dateForDay(weekAnchor, d) })
    return map
  }, [weekAnchor])
  const isThisWeek = useMemo(() => {
    return toIsoDate(weekAnchor) === toIsoDate(getMondayOf(new Date()))
  }, [weekAnchor])
  const shiftWeek = (n) => setWeekAnchor(prev => {
    const d = new Date(prev); d.setDate(d.getDate() + 7 * n); return d
  })

  // Client mag meal-blokken niet aanraken (eigendomsgebied van coach).
  // Andere blokken (training/sleep/work/custom) mag client editen.
  const handleBlockClick = (block) => {
    if (selectieModus) {
      setGeselecteerd(prev => {
        const next = new Set(prev)
        next.has(block.id) ? next.delete(block.id) : next.add(block.id)
        return next
      })
      return
    }
    if (block.meta?.echt) { setRealiteitBlok(block); return }
    if (isClient && block.type === 'meal') return
    setEditingBlock(block)
  }

  // Alle blokken van de zichtbare dagen, om van een id terug naar het blok te
  // komen bij de bulk-acties.
  const blokPerId = useMemo(() => {
    const m = new Map()
    Object.values(data?.blocksByDay || {}).forEach(lijst => (lijst || []).forEach(b => m.set(b.id, b)))
    return m
  }, [data])

  const stopSelectie = () => { setSelectieModus(false); setGeselecteerd(new Set()) }

  // Alles in beeld aanvinken. Twee smaken, want "alles" betekent hier twee
  // dingen: een plan leeghalen gaat over de maaltijden, maar soms wil je de
  // hele week wissen inclusief slaap-, werk- en trainingsblokken.
  //
  // Staat alles al aan, dan zet dezelfde knop de selectie weer leeg — anders
  // moet je 'm per stuk uitvinken.
  // Wat niet in de database staat kun je ook niet verwijderen: de slaap- en
  // werkblokken die het rooster zelf tekent hebben geen `dbId`, en een
  // maaltijd zonder slot hoort bij geen enkel plan. Die laten we buiten de
  // selectie — anders vink je zeven dingen aan die daarna als "overgeslagen"
  // terugkomen, en dan lijkt het alsof er iets stuk is.
  const kanWeg = (b) => (b.type === 'meal' ? !!b.meta?.slot : !!b.dbId)

  const selecteerAlles = (alleenMaaltijden) => {
    const ids = [...blokPerId.values()]
      .filter(b => !alleenMaaltijden || b.type === 'meal')
      .filter(kanWeg)
      .map(b => b.id)
    setGeselecteerd(prev => {
      const alAan = ids.length > 0 && ids.every(id => prev.has(id))
      return alAan ? new Set() : new Set(ids)
    })
  }

  const aantalMaaltijden = useMemo(
    () => [...blokPerId.values()].filter(b => b.type === 'meal' && kanWeg(b)).length,
    [blokPerId],
  )
  const aantalTeVerwijderen = useMemo(
    () => [...blokPerId.values()].filter(kanWeg).length,
    [blokPerId],
  )

  // Vaste keuzes voor wat je snel wil inplannen. Duur in minuten, want die
  // verschilt sterk: boodschappen doe je in een uur, meal prep kost er twee.
  const SNELKEUZES = [
    // Een maaltijd is geen agendablok maar een slot in het weekplan: die
    // gaat via onMealAdd naar de analyzer, zodat het dagtotaal en het
    // weekbudget meteen meebewegen.
    ...(onMealAdd ? [{ id: 'maaltijd', label: 'Maaltijd', duur: 30, kleur: '#fff', maaltijd: true }] : []),
    { id: 'boodschappen', label: 'Boodschappen', duur: 60,  kleur: '#22c55e' },
    { id: 'mealprep',     label: 'Meal prep',    duur: 120, kleur: '#f59e0b' },
    { id: 'cardio',       label: 'Cardio',       duur: 45,  kleur: '#06b6d4' },
    { id: 'wandelen',     label: 'Wandelen',     duur: 45,  kleur: '#84cc16' },
    { id: 'werk',         label: 'Werk',         duur: 480, kleur: '#64748b' },
    { id: 'afspraak',     label: 'Afspraak',     duur: 60,  kleur: '#a855f7' },
  ]

  // Klik in het rooster → tijd. `fractie` is de verticale positie (0 = bovenaan
  // = HOUR_START). Afronden op kwartieren: preciezer aanklikken lukt toch niet
  // en dit leest netter terug.
  const plaatsOpGrid = async (day, fractie) => {
    if (!teplaatsen || bulkBezig) return
    const minuut = HOUR_START * 60 + Math.max(0, Math.min(1, fractie)) * MINUTES_VISIBLE
    const start = Math.round(minuut / 15) * 15
    if (teplaatsen.maaltijd) {
      // Eén maaltijd per keer: het wisselvenster gaat open, dus plaatsmodus uit.
      setTeplaatsen(null)
      onMealAdd?.({ day, timing: formatTime(Math.min(start, 23 * 60 + 45)) })
      return
    }
    const eind = Math.min(24 * 60, start + teplaatsen.duur)
    setBulkBezig(true)
    try {
      await service.upsertBlock({
        id: null,
        clientId: client.id,
        day,
        type: 'custom',
        label: teplaatsen.label,
        sublabel: null,
        startMin: start,
        endMin: eind,
        color: teplaatsen.kleur,
      })
      await reload()
      // Bewust niet uitzetten: meestal plan je er meteen nog een paar in.
      // Klaar ben je met Escape of de knop 'Stop'.
    } catch (e) {
      console.error('inplannen mislukt:', e)
      setMoveError(e.message || 'Inplannen mislukt')
      setTimeout(() => setMoveError(null), 3500)
    } finally { setBulkBezig(false) }
  }

  // Escape stopt het plaatsen — anders blijf je per ongeluk blokken zetten.
  useEffect(() => {
    if (!teplaatsen) return
    const onKey = (e) => { if (e.key === 'Escape') setTeplaatsen(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [teplaatsen])

  // De hele selectie verzetten: zoveel minuten, en eventueel zoveel dagen
  // opzij. Eén functie voor twee ingangen — de dropdown in de balk (dagen
  // blijven gelijk) en het slepen van een geselecteerd blok (dagen kunnen
  // meeschuiven). Zo kan het gedrag van die twee niet uit elkaar lopen.
  //
  // Placeholders en niet-bewerkbare blokken slaan we over: die bestaan nog
  // niet in de database, er valt niets aan te verzetten.
  const verschuifSelectie = async ({ deltaMin = 0, dagDelta = 0 }) => {
    if (bulkBezig || !geselecteerd.size) return
    if (!deltaMin && !dagDelta) return
    setBulkBezig(true)
    const overgeslagen = []
    try {
      for (const id of geselecteerd) {
        const b = blokPerId.get(id)
        if (!b || !b.editable) { overgeslagen.push(b?.label || id); continue }

        // Buiten de week valt niets te verplaatsen — dan sla ik het blok
        // liever over dan het stilletjes op maandag te laten landen.
        const dagIdx = DAYS.indexOf(b.day)
        const nieuweDagIdx = dagIdx + dagDelta
        if (dagIdx < 0 || nieuweDagIdx < 0 || nieuweDagIdx >= DAYS.length) {
          overgeslagen.push(b.label || id); continue
        }

        const nieuw = Math.max(0, Math.min(24 * 60 - 10, (b.start || 0) + deltaMin))
        await service.shiftBlock({
          block: { ...b, clientId: client.id },
          newStartMin: nieuw,
          toDay: dagDelta === 0 ? null : DAYS[nieuweDagIdx],
          mealPlanId: data?.mealPlan?.id,
        })
      }
      await reload()
      meldWijziging('selectie verzet')
      if (overgeslagen.length) {
        setMoveError(`${overgeslagen.length} blok(ken) overgeslagen — niet verplaatsbaar`)
        setTimeout(() => setMoveError(null), 3500)
      }
      stopSelectie()
    } catch (e) {
      console.error('selectie verschuiven mislukt:', e)
      setMoveError(e.message || 'Verplaatsen mislukt')
      setTimeout(() => setMoveError(null), 3500)
    } finally { setBulkBezig(false) }
  }

  const bulkVerschuif = (delta) => verschuifSelectie({ deltaMin: delta })

  // Verwijderen. Maaltijden zijn geen agenda-blok maar een slot in het
  // weekplan — die gaan via de Plan Analyzer (onMealDelete). Zonder die
  // callback slaan we ze over in plaats van iets verkeerds te wissen.
  const bulkVerwijder = async () => {
    if (bulkBezig || !geselecteerd.size) return
    const blokken = [...geselecteerd].map(id => blokPerId.get(id)).filter(Boolean)
    if (!confirm(`${blokken.length} item(s) verwijderen?`)) return
    setBulkBezig(true)
    const overgeslagen = []
    try {
      // Maaltijden eerst, in één keer. De aanroeper bewerkt zijn weekdata in
      // één kopie; los per maaltijd aanroepen schreef elke ronde dezelfde
      // momentopname terug en dan blijft alleen de laatste over.
      const maaltijden = blokken.filter(b => b.type === 'meal' && b.meta?.slot)
      if (maaltijden.length && onMealDeleteMany) {
        console.log('[agenda] maaltijden verwijderen (samen)', maaltijden.map(b => `${b.day}/${b.meta.slot}`))
        await onMealDeleteMany(maaltijden.map(b => ({ day: b.day, slot: b.meta.slot })))
      }

      for (const b of blokken) {
        if (b.type === 'meal') {
          // Al meegenomen in de bulk hierboven.
          if (maaltijden.includes(b) && onMealDeleteMany) continue
          if (onMealDelete && b.meta?.slot) {
            console.log('[agenda] maaltijd verwijderen', { dag: b.day, slot: b.meta.slot, label: b.label })
            await onMealDelete({ day: b.day, slot: b.meta.slot })
          } else {
            // Waaróm hij wordt overgeslagen is het enige wat je hier wilt
            // weten, en dat stond nergens: de melding zei alleen "overgeslagen".
            console.warn('[agenda] maaltijd overgeslagen', {
              dag: b.day, label: b.label,
              reden: !onMealDelete ? 'geen onMealDelete-callback op dit scherm' : 'blok heeft geen meta.slot',
              slot: b.meta?.slot ?? null,
            })
            overgeslagen.push(b.label)
          }
          continue
        }
        if (!b.dbId) {
          console.warn('[agenda] blok overgeslagen', {
            dag: b.day, label: b.label, type: b.type,
            reden: 'staat niet in de database (placeholder)',
          })
          overgeslagen.push(b.label); continue
        }
        console.log('[agenda] blok verwijderen', { dag: b.day, type: b.type, dbId: b.dbId })
        await service.deleteBlock(b.dbId)
      }
      await reload()
      meldWijziging('items verwijderd')
      if (overgeslagen.length) {
        setMoveError(`${overgeslagen.length} overgeslagen — hier niet te verwijderen`)
        setTimeout(() => setMoveError(null), 4000)
      }
      stopSelectie()
    } catch (e) {
      console.error('bulk verwijderen mislukt:', e)
      setMoveError(e.message || 'Verwijderen mislukt')
      setTimeout(() => setMoveError(null), 3500)
    } finally { setBulkBezig(false) }
  }
  const handleAddClick = (day) => setEditingBlock({
    isNew: true, day, type: 'custom',
    label: '', sublabel: null,
    start: 12 * 60, end: 13 * 60,
    editable: true, meta: {},
  })

  // ── Pointer-drag handlers ──
  // Productivity-style: pointerdown op blok, window-pointermove voor live
  // delta-berekening, pointerup om weg te schrijven of klik te triggeren.
  const SNAP_MINUTES = 10
  const DRAG_THRESHOLD_PX = 5

  const handleBlockPointerDown = (e, block) => {
    if (isClient && block.type === 'meal') return
    if (!block.editable || block.meta?.wrapHalf) return
    if (e.button === 2) return
    e.preventDefault()
    setMoveError(null)
    setDrag({
      block,
      pointerId: e.pointerId,
      startX: e.clientX, startY: e.clientY,
      cursorX: e.clientX, cursorY: e.clientY,
      originStart: block.start,
      originDay: block.day,
      newStart: block.start,
      targetDay: block.day,
      moved: false,
      // Sleep je een aangevinkt blok in selectiemodus, dan verplaatst de
      // hele selectie mee. Nu vastleggen en niet bij het loslaten opnieuw
      // bepalen: de selectie kan tussentijds veranderen.
      groep: selectieModus && geselecteerd.has(block.id),
    })
  }

  useEffect(() => {
    if (!drag) return

    const dayDuration = (drag.block.meta?.fullEnd ?? drag.block.end) - (drag.block.meta?.fullStart ?? drag.block.start)
    // Block-positionering gebruikt MINUTES_VISIBLE = (HOUR_END-HOUR_START)*60
    // = 1020 (17 uur). Drag moet exact dezelfde schaal gebruiken anders
    // klopt de mapping pixel→minuut niet.
    const MINUTES_VISIBLE_LOCAL = MINUTES_VISIBLE

    const onMove = (e) => {
      if (e.pointerId !== drag.pointerId) return
      const dy = e.clientY - drag.startY
      const dx = e.clientX - drag.startX
      const distance = Math.hypot(dx, dy)
      const moved = drag.moved || distance > DRAG_THRESHOLD_PX

      // Px → minuten via de hoogte van de source-column
      let pxPerMin = 1
      const sourceEl = gridRefs.current[drag.originDay]
      if (sourceEl) {
        const rect = sourceEl.getBoundingClientRect()
        pxPerMin = rect.height / MINUTES_VISIBLE_LOCAL
      }
      const rawDelta = pxPerMin > 0 ? dy / pxPerMin : 0
      const snapped = Math.round(rawDelta / SNAP_MINUTES) * SNAP_MINUTES
      let newStart = drag.originStart + snapped
      // Clamp binnen 0..24*60-duration
      newStart = Math.max(0, Math.min(24 * 60 - dayDuration, newStart))

      // Target-dag op basis van pointer-X
      let targetDay = drag.originDay
      for (const [d, el] of Object.entries(gridRefs.current)) {
        if (!el) continue
        const r = el.getBoundingClientRect()
        if (e.clientX >= r.left && e.clientX <= r.right) { targetDay = d; break }
      }

      setDrag(prev => prev ? {
        ...prev,
        newStart, targetDay, moved,
        cursorX: e.clientX, cursorY: e.clientY,
      } : prev)
    }

    const onUp = async (e) => {
      if (e.pointerId !== drag.pointerId) return
      const d = drag
      setDrag(null)
      if (!d.moved) {
        handleBlockClick(d.block)
        return
      }
      const sameSpot = d.newStart === d.originStart && d.targetDay === d.originDay
      if (sameSpot) return
      if (isClient && d.block.type === 'meal') return

      // Groepsverplaatsing: iedereen schuift hetzelfde aantal minuten en
      // dagen op als het blok dat je vasthield. Geen scope-vraag hier — bij
      // een selectie heb je al aangewezen wat er mee moet, en die vraag per
      // blok stellen zou vijf keer achter elkaar poppen.
      if (d.groep) {
        await verschuifSelectie({
          deltaMin: d.newStart - d.originStart,
          dagDelta: DAYS.indexOf(d.targetDay) - DAYS.indexOf(d.originDay),
        })
        return
      }

      // Recurring scope-prompt — vraag eerst of het 1× of altijd is.
      // Cross-day drag = altijd (anders zou je per datum nieuwe overrides
      // krijgen die de basis-week niet aanpassen). Same-day tijdverschuiving
      // krijgt de keuze.
      const targetDate = weekDates[d.targetDay]
      const targetIso = targetDate ? toIsoDate(targetDate) : null
      const dayNameLong = DAY_LABELS_NL_LONG[d.targetDay] || d.targetDay
      const dateStr = targetDate
        ? targetDate.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
        : ''
      const isSameDay = d.targetDay === d.originDay

      if (isSameDay && targetIso) {
        const duration = (d.block.meta?.fullEnd ?? d.block.end) - (d.block.meta?.fullStart ?? d.block.start)

        // Meal-blokken: skip scope-prompt en sla direct het sjabloon op.
        // Optimistische update — verschuif het blok lokaal eerst zodat
        // de UI direct reageert. DB-save loopt async; bij fout draaien
        // we de lokale state terug.
        if (d.block.type === 'meal') {
          const duration = d.block.end - d.block.start
          const newEnd = d.newStart + duration
          const prevData = data
          const newTimingStr = `${String(Math.floor(d.newStart / 60)).padStart(2, '0')}:${String(d.newStart % 60).padStart(2, '0')}`

          // 1. Agenda lokaal verschuiven
          setData(prev => {
            if (!prev) return prev
            const day = d.block.day
            return {
              ...prev,
              blocksByDay: {
                ...prev.blocksByDay,
                [day]: (prev.blocksByDay[day] || []).map(b => (
                  b.id === d.block.id
                    ? { ...b, start: d.newStart, end: newEnd, meta: { ...b.meta, isOverridden: false } }
                    : b
                )),
              },
            }
          })

          // 2. Plan-analyzer (parent) DIRECT laten weten — MealCard updatet
          //    zonder te wachten op DB-roundtrip.
          onMealTimingChange?.({
            day: d.block.day,
            slot: d.block.meta?.slot,
            newTiming: newTimingStr,
          })

          // En naar de andere helft van het scherm. onMealTimingChange bereikt
          // alleen een ouder die de agenda zelf rendert; in split screen staat
          // de Plan Analyzer in een eigen boom en hoort die er niets van.
          meldMaaltijdTijd({
            mealPlanId: d.block.meta?.mealPlanId || forcedMealPlanId || null,
            day: d.block.day,
            slot: d.block.meta?.slot,
            newTiming: newTimingStr,
            bron: instantieRef.current,
          })

          ;(async () => {
            try {
              if (targetIso) {
                await service.deleteOverride({
                  clientId: client.id,
                  dateIso: targetIso,
                  recurringId: recurringIdFor(d.block),
                })
              }
              await service.shiftBlock({
                block: { ...d.block, clientId: client.id },
                newStartMin: d.newStart,
                toDay: null,
                mealPlanId: data?.mealPlan?.id,
              })
              onMealUpdate?.()
            } catch (err) {
              console.error('shiftBlock meal failed:', err)
              setData(prevData)  // revert
              setMoveError(err.message || 'Verplaatsen mislukt')
              setTimeout(() => setMoveError(null), 3500)
            }
          })()
          return
        }

        setScopePrompt({
          title: 'Aanpassing toepassen op…',
          dateStr, dayNameLong,
          originDay: d.block.day,
          blockType: d.block.type,
          onChoose: async (result) => {
            setScopePrompt(null)
            try {
              const { scope, days } = result || {}
              if (scope === 'only-this') {
                await service.upsertOverride({
                  clientId: client.id,
                  dateIso: targetIso,
                  recurringId: recurringIdFor(d.block),
                  startMin: d.newStart,
                  endMin: d.newStart + duration,
                })
              } else if (scope === 'always') {
                await service.shiftBlock({
                  block: { ...d.block, clientId: client.id },
                  newStartMin: d.newStart,
                  toDay: null,
                  mealPlanId: data?.mealPlan?.id,
                })
              } else if (scope === 'all-days') {
                await service.applyBulkShift({
                  block: { ...d.block, clientId: client.id },
                  newStartMin: d.newStart,
                  days: DAYS,
                  mealPlanId: data?.mealPlan?.id,
                  clientId: client.id,
                })
              } else if (scope === 'selected' && Array.isArray(days) && days.length > 0) {
                await service.applyBulkShift({
                  block: { ...d.block, clientId: client.id },
                  newStartMin: d.newStart,
                  days,
                  mealPlanId: data?.mealPlan?.id,
                  clientId: client.id,
                })
              }
              await reload()
              if (d.block.type === 'meal') onMealUpdate?.()
            } catch (err) {
              console.error(err); setMoveError(err.message || 'Verplaatsen mislukt')
              setTimeout(() => setMoveError(null), 3500)
            }
          },
          onCancel: () => setScopePrompt(null),
        })
        return
      }

      // Cross-day → altijd het sjabloon zelf aanpassen
      try {
        await service.shiftBlock({
          block: { ...d.block, clientId: client.id },
          newStartMin: d.newStart,
          toDay: d.targetDay,
          mealPlanId: data?.mealPlan?.id,
        })
        await reload()
        if (d.block.type === 'meal') onMealUpdate?.()
      } catch (err) {
        console.error('shiftBlock', err)
        setMoveError(err.message || 'Verplaatsen mislukt')
        setTimeout(() => setMoveError(null), 3500)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [drag, isClient, service, client?.id, data?.mealPlan?.id])

  // Modal-tijd-edit → zelfde scope-prompt als drag, gebruikt het
  // weekDates-anker voor de juiste kalenderdatum.
  const handleTimeSaveFromModal = async ({ block, newStartMin, newEndMin }) => {
    const targetDate = weekDates[block.day]
    const targetIso = targetDate ? toIsoDate(targetDate) : null
    const dateStr = targetDate
      ? targetDate.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
      : ''
    const dayNameLong = DAY_LABELS_NL_LONG[block.day] || block.day

    // Sluit modal zodat scope-prompt op de voorgrond komt
    setEditingBlock(null)

    return new Promise(resolve => {
      setScopePrompt({
        title: 'Tijd-wijziging toepassen op…',
        dateStr, dayNameLong,
        originDay: block.day,
        blockType: block.type,
        onChoose: async (result) => {
          setScopePrompt(null)
          try {
            const { scope, days } = result || {}
            if (scope === 'only-this' && targetIso) {
              await service.upsertOverride({
                clientId: client.id,
                dateIso: targetIso,
                recurringId: recurringIdFor(block),
                startMin: newStartMin,
                endMin: newEndMin,
              })
            } else if (scope === 'always') {
              await service.shiftBlock({
                block: { ...block, clientId: client.id },
                newStartMin,
                newEndMin, // expliciet meegegeven — gebruiker bepaalde end-tijd
                toDay: null,
                mealPlanId: data?.mealPlan?.id,
              })
            } else if (scope === 'all-days') {
              await service.applyBulkShift({
                block: { ...block, clientId: client.id },
                newStartMin,
                newEndMin,
                days: DAYS,
                mealPlanId: data?.mealPlan?.id,
                clientId: client.id,
              })
            } else if (scope === 'selected' && Array.isArray(days) && days.length > 0) {
              await service.applyBulkShift({
                block: { ...block, clientId: client.id },
                newStartMin,
                newEndMin,
                days,
                mealPlanId: data?.mealPlan?.id,
                clientId: client.id,
              })
            }
            await reload()
            if (block.type === 'meal') onMealUpdate?.()
          } catch (err) {
            console.error(err)
            setMoveError(err.message || 'Opslaan mislukt')
            setTimeout(() => setMoveError(null), 3500)
          }
          resolve()
        },
        onCancel: () => { setScopePrompt(null); resolve() },
      })
    })
  }

  // Het ghost-blok zoals het tijdens drag in de target-kolom zou landen.
  const ghostByDay = useMemo(() => {
    if (!drag || !drag.moved) return {}
    const duurVan = (b) => (b.meta?.fullEnd ?? b.end) - (b.meta?.fullStart ?? b.start)

    const zet = (uit, blok) => {
      if (!uit[blok.day]) uit[blok.day] = []
      uit[blok.day].push(blok)
      return uit
    }

    if (!drag.groep) {
      return zet({}, {
        ...drag.block,
        day: drag.targetDay,
        id: `ghost-${drag.block.id}`,
        start: drag.newStart,
        end: drag.newStart + duurVan(drag.block),
      })
    }

    // Groep: dezelfde verschuiving op elk aangevinkt blok, zodat het
    // voorbeeld precies laat zien wat het loslaten gaat doen.
    const deltaMin = drag.newStart - drag.originStart
    const dagDelta = DAYS.indexOf(drag.targetDay) - DAYS.indexOf(drag.originDay)
    const uit = {}
    for (const id of geselecteerd) {
      const b = blokPerId.get(id)
      if (!b || !b.editable) continue
      const dagIdx = DAYS.indexOf(b.day)
      const nieuweDagIdx = dagIdx + dagDelta
      if (dagIdx < 0 || nieuweDagIdx < 0 || nieuweDagIdx >= DAYS.length) continue
      const start = Math.max(0, Math.min(24 * 60 - 10, (b.start || 0) + deltaMin))
      zet(uit, {
        ...b,
        day: DAYS[nieuweDagIdx],
        id: `ghost-${b.id}`,
        start,
        end: start + duurVan(b),
      })
    }
    return uit
  }, [drag, geselecteerd, blokPerId])

  // Voor een client-viewer: maak meal-blokken read-only (cursor + click).
  // Belangrijk: dit useMemo moet ÓNCONDITIONEEL vóór elke early-return,
  // anders verandert de hook-volgorde tussen renders en gooit React een
  // "Rendered more hooks than during the previous render"-fout.
  const blocksByDay = useMemo(() => {
    if (isRealiteit) return realiteit?.blocksByDay || Object.fromEntries(DAYS.map(d => [d, []]))
    const raw = data?.blocksByDay
    if (!raw) return null
    if (!isClient) return raw
    const out = {}
    Object.entries(raw).forEach(([day, blocks]) => {
      out[day] = blocks.map(b => b.type === 'meal' ? { ...b, editable: false } : b)
    })
    return out
  }, [data, isClient, isRealiteit, realiteit])

  if (!client?.id) {
    return (
      <div style={{ padding: '2rem', color: COLORS.text50, textAlign: 'center' }}>
        Selecteer een client.
      </div>
    )
  }

  if (loading) return <LijstSkelet isMobile={isMobile} />

  if (error) {
    return (
      <div style={{ padding: '2rem', color: '#ef4444' }}>
        Fout bij laden agenda: {error.message}
      </div>
    )
  }

  const { hasMealPlan, hasSchema, mealPlan, schema, schemaZonderWeekindeling, schemaDagen } = data

  // Een dag vooruit of terug. Loop je voorbij zondag of vóór maandag, dan
  // schuift de week mee; anders liep je vast op de rand van de week.
  const verzetDag = (richting) => {
    const huidig = visibleDays[0]
    const i = DAYS.indexOf(huidig)
    if (i < 0) return
    const n = i + richting
    const zetten = (d) => { if (vasteDag) setDagOverride(d); else setMobieleDag(d) }
    if (n < 0) { shiftWeek(-1); zetten(DAYS[DAYS.length - 1]); return }
    if (n > DAYS.length - 1) { shiftWeek(1); zetten(DAYS[0]); return }
    zetten(DAYS[n])
  }

  return (
    <div style={{
      padding: isClient ? 0 : (isMobile ? '0.3rem 0.4rem' : '0.4rem 0.5rem'),
      display: 'flex', flexDirection: 'column',
      gap: isMobile ? '0.3rem' : '0.4rem',
      height: '100%', overflow: 'hidden',
    }}>
      {/* Eén werkbalk. Week-navigatie, waarschuwingen, snelkeuzes,
          selecteren en het weekbudget stonden als vijf blokken onder elkaar
          en aten samen bijna een derde van het scherm op. Ze zijn nu flex-
          items in dezelfde rij; op een smal scherm mag hij afbreken. */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 6, rowGap: 6, flexWrap: 'wrap',
        flexShrink: 0, paddingBottom: 2,
        // Coach: een kopbalk met een lijn eronder, net als de workout-builder.
        ...(!isClient && !isMobile ? { minHeight: 46, paddingBottom: 0, borderBottom: '1px solid rgba(255,255,255,0.12)' } : null),
        // Bij de klant staat de weekkeuze onder de agenda: hij komt hier om
        // zijn dag te zien, niet om weken te kiezen. `order` in plaats van
        // het blok verplaatsen, zodat de coach-kant ongemoeid blijft.
        ...(isClient ? { order: 3, paddingTop: 4, paddingBottom: 0, justifyContent: 'center' } : null),
      }}>
      {werkbalkExtra}
      {werkbalkExtra && <div style={balkScheiding(isMobile)} />}

      {/* Week-navigatie als één segment: pijl, label, pijl tegen elkaar aan.
          Losse knopjes met een zwevend label ertussen lazen als drie dingen. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 0, flexShrink: 0 }}>
        <button onClick={() => shiftWeek(-1)} title="Vorige week"
          style={balkIconKnop(isMobile)}>
          <ChevronLeft size={13} />
        </button>
        <div style={balkVak(isMobile, {
          borderLeftWidth: 0, borderRightWidth: 0,
          color: isThisWeek ? COLORS.gold : '#fff',
          minWidth: isMobile ? 78 : 96, justifyContent: 'center',
        })}>
          {isThisWeek ? 'Deze week' : weekAnchor.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}
        </div>
        <button onClick={() => shiftWeek(1)} title="Volgende week"
          style={balkIconKnop(isMobile)}>
          <ChevronRight size={13} />
        </button>
        {!isClient && (
          <div style={{ display: 'flex', alignItems: 'center', marginLeft: 6, flexShrink: 0 }} title="Plan = wat er gepland staat. Realiteit = wat er deze week echt gelogd is.">
            {[['plan', 'Plan'], ['realiteit', 'Realiteit']].map(([k, label]) => (
              <button key={k} onClick={() => setWeergave(k)} style={(weergave === k ? balkVakActief : balkVak)(isMobile, { cursor: 'pointer', borderRightWidth: k === 'plan' ? 0 : undefined })}>
                {label}{k === 'realiteit' && realiteitLaden && isRealiteit ? '…' : ''}
              </button>
            ))}
          </div>
        )}
        {!isThisWeek && (
          <button onClick={() => setWeekAnchor(getMondayOf(new Date()))} title="Naar deze week"
            style={balkVak(isMobile, {
              marginLeft: 4, cursor: 'pointer', color: COLORS.gold,
              borderTopColor: `${COLORS.gold}55`, borderBottomColor: `${COLORS.gold}55`,
              borderLeftColor: `${COLORS.gold}55`, borderRightColor: `${COLORS.gold}55`,
            })}>
            Vandaag
          </button>
        )}
      </div>

      {/* Ontbrekende gegevens. Stond als blok van drie regels boven de
          agenda; dat kostte meer hoogte dan het rooster eronder waard was.
          Nu één icoon met de melding in de tooltip — je ziet dat er iets is,
          en de tekst is er nog als je hem nodig hebt. */}
      {(!hasMealPlan || !hasSchema || schemaZonderWeekindeling) && (
        <span
          title={[
            !hasMealPlan && 'Geen actief meal-plan voor deze client — maaltijden ontbreken in de agenda.',
            !hasSchema && 'Geen workout-schema toegewezen — training-dagen worden niet bepaald.',
            schemaZonderWeekindeling && `Het schema is toegewezen${schemaDagen ? ` (${schemaDagen} dagen)` : ''}, maar er staat niet vast op welke weekdagen het valt. De agenda toont daarom de trainingsdagen uit het voedingsplan, en die kunnen verouderd zijn.`,
            'Placeholders (transparant) kun je gewoon aanklikken — ze worden bij opslaan een echt blok.',
          ].filter(Boolean).join('\n')}
          style={balkVak(isMobile, {
            background: 'rgba(245,158,11,0.1)',
            borderTopColor: 'rgba(245,158,11,0.3)', borderBottomColor: 'rgba(245,158,11,0.3)',
            borderLeftColor: 'rgba(245,158,11,0.3)', borderRightColor: 'rgba(245,158,11,0.3)',
            color: COLORS.amber, cursor: 'help', flexShrink: 0,
          })}
        >
          <AlertCircle size={12} />
          {[!hasMealPlan, !hasSchema, schemaZonderWeekindeling].filter(Boolean).length}
        </span>
      )}

      {/* ── Snel inplannen ────────────────────────────────────────────
          Kies een soort, tik dan een plek in de agenda. Bewust geen slepen:
          dat werkt slecht op een telefoon en botst met het verzetten van
          bestaande blokken. */}
      {!isClient && !selectieModus && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <div style={balkScheiding(isMobile)} />
          {/* Zes chips naast elkaar waren de breedste post in de balk. Eén
              lijst doet hetzelfde. Het kleurblokje zit binnen hetzelfde vak
              als de lijst; los ernaast zag het eruit als een foutje. */}
          <div style={(teplaatsen ? balkVakActief : balkVak)(isMobile, { padding: '0 0 0 0.5rem' })}>
            <span style={{
              width: 8, height: 8, flexShrink: 0,
              background: teplaatsen?.kleur || 'rgba(255,255,255,0.2)',
            }} />
            <select
              value={teplaatsen?.id || ''}
              onChange={(e) => setTeplaatsen(SNELKEUZES.find(x => x.id === e.target.value) || null)}
              aria-label="Blok inplannen"
              style={{
                height: '100%', background: 'transparent',
                // Ook hier losse randen: deze keuzelijst deelt zijn plek in de
                // balk met elementen die balkVak gebruiken.
                borderTop: 'none', borderRight: 'none',
                borderBottom: 'none', borderLeft: 'none',
                color: 'inherit', font: 'inherit', cursor: 'pointer',
                outline: 'none', padding: '0 0.5rem 0 0.35rem',
              }}
            >
              <option value="" style={{ background: '#1a1a1a', color: '#ccc' }}>Inplannen…</option>
              {SNELKEUZES.map(k => (
                <option key={k.id} value={k.id} style={{ background: '#1a1a1a', color: '#fff' }}>
                  {k.maaltijd ? k.label : `${k.label} · ${k.duur} min`}
                </option>
              ))}
            </select>
          </div>

          {teplaatsen && (
            <span style={{ fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.45)', whiteSpace: 'nowrap' }}>
              {bulkBezig ? 'Bezig…' : 'tik een plek'}
            </span>
          )}
        </div>
      )}

      {/* ── Meerdere tegelijk ─────────────────────────────────────────── */}
      {!isClient && !selectieModus && <div style={balkScheiding(isMobile)} />}
      {!isClient && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
          flexShrink: 0,
        }}>
          {!selectieModus ? (
            <button
              onClick={() => setSelectieModus(true)}
              style={balkVak(isMobile, {
                cursor: 'pointer',
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              })}
            >
              <Check size={12} /> Selecteren
            </button>
          ) : (
            <>
              <span style={{ fontSize: '0.8rem', fontWeight: 900, color: '#fff' }}>
                {geselecteerd.size} geselecteerd
              </span>

              {/* Alles aanvinken. Zonder dit moest je voor het leeghalen van een
                  weekplan achtentwintig kaartjes los aantikken. */}
              <button
                onClick={() => selecteerAlles(true)}
                disabled={bulkBezig || !aantalMaaltijden}
                style={balkVak(isMobile, {
                  cursor: (bulkBezig || !aantalMaaltijden) ? 'not-allowed' : 'pointer',
                  opacity: (bulkBezig || !aantalMaaltijden) ? 0.35 : 1,
                })}
              >
                Alle maaltijden ({aantalMaaltijden})
              </button>
              <button
                onClick={() => selecteerAlles(false)}
                disabled={bulkBezig || !aantalTeVerwijderen}
                style={balkVak(isMobile, {
                  cursor: (bulkBezig || !aantalTeVerwijderen) ? 'not-allowed' : 'pointer',
                  opacity: (bulkBezig || !aantalTeVerwijderen) ? 0.35 : 1,
                })}
              >
                Alles ({aantalTeVerwijderen})
              </button>

              {/* Vier vaste knoppen (-60/-30/+30/+60) dekten te weinig. Nu
                  één lijst met beide richtingen: kiezen voert direct uit en
                  de lijst springt terug naar de kop, zodat je 'm meteen
                  opnieuw kunt gebruiken. */}
              <select
                value=""
                aria-label="Selectie verzetten"
                disabled={!geselecteerd.size || bulkBezig}
                onChange={(e) => {
                  const minuten = parseInt(e.target.value, 10)
                  e.target.value = ''
                  if (!Number.isNaN(minuten)) bulkVerschuif(minuten)
                }}
                style={balkVak(isMobile, {
                  cursor: (!geselecteerd.size || bulkBezig) ? 'not-allowed' : 'pointer',
                  opacity: (!geselecteerd.size || bulkBezig) ? 0.35 : 1,
                })}
              >
                <option value="">Verzetten…</option>
                <optgroup label="Later">
                  {VERZET_STAPPEN.map(o => (
                    <option key={`later-${o.min}`} value={o.min}>+ {o.label}</option>
                  ))}
                </optgroup>
                <optgroup label="Eerder">
                  {VERZET_STAPPEN.map(o => (
                    <option key={`eerder-${o.min}`} value={-o.min}>− {o.label}</option>
                  ))}
                </optgroup>
              </select>

              <button
                onClick={bulkVerwijder}
                disabled={!geselecteerd.size || bulkBezig}
                style={balkVak(isMobile, {
                  background: 'rgba(239,68,68,0.08)',
                  borderTopColor: 'rgba(239,68,68,0.4)', borderBottomColor: 'rgba(239,68,68,0.4)',
                  borderLeftColor: 'rgba(239,68,68,0.4)', borderRightColor: 'rgba(239,68,68,0.4)',
                  color: '#ef4444',
                  cursor: (!geselecteerd.size || bulkBezig) ? 'not-allowed' : 'pointer',
                  opacity: (!geselecteerd.size || bulkBezig) ? 0.35 : 1,
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                })}
              >
                <Trash2 size={12} /> Verwijder
              </button>

              <div style={{ flex: 1 }} />
              <button
                onClick={stopSelectie}
                disabled={bulkBezig}
                style={{
                  padding: '0.35rem 0.6rem', borderRadius: 0,
                  background: 'none',
                  // Losse randen in plaats van `border: 'none'`: deze knop
                  // staat op dezelfde plek als knoppen met balkVak-stijl, en
                  // React hergebruikt dan hetzelfde DOM-element. Shorthand en
                  // longhand door elkaar geeft daar een stijlwaarschuwing.
                  borderTop: 'none', borderRight: 'none',
                  borderBottom: 'none', borderLeft: 'none',
                  color: 'rgba(255,255,255,0.5)', fontFamily: 'inherit',
                  fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer',
                }}
              >
                {bulkBezig ? 'Bezig…' : 'Klaar'}
              </button>
            </>
          )}
        </div>
      )}

      {/* Weekbudget — uitklapbaar. Alleen voor de coach: het is zijn
          rekenwerk, en een kilo-voorspelling bij de klant neerleggen is een
          andere beslissing dan deze. */}
      {!isClient && (
        <div style={{ marginLeft: 'auto', flexShrink: 0 }}>
        <WeekBudgetPaneel
          db={db}
          clientId={client?.id}
          mealPlan={data?.mealPlan}
          isMobile={isMobile}
          // Cardio opgeslagen in het weekbudget: meteen in plaatsmodus, zodat
          // de coach de dagen tikt waarop het moet gebeuren.
          onPlanCardio={({ label, duur }) => setTeplaatsen({ id: 'cardio', label, duur, kleur: '#06b6d4' })}
          blokkenVan={(label) => Object.values(data?.blocksByDay || {}).flat()
            .filter(b => b.type === 'custom' && b.label === label)
            .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day))
            .map(b => ({ day: b.day, start: b.start }))}
          onPlanCardioDagen={async ({ label, duur, dagen, tijdMin, vervangLabels = [], sync = null }) => {
            // Aangepast zonder dagen: de agenda bijtrekken. Meer blokken dan
            // keer per week → de laatste gaan weg (de eerste dagen blijven).
            // Alle overgebleven blokken krijgen de nieuwe duur en het nieuwe label.
            if (sync) {
              const labels = [sync.label, ...(sync.oudLabel ? [sync.oudLabel] : [])]
              const { data: rijen } = await db.supabase.from('client_agenda_blocks')
                .select('id, day, start_time, end_time, label')
                .eq('client_id', client.id).eq('type', 'custom').in('label', labels)
                .then(r => r, () => ({ data: [] }))
              const volgorde = (d) => DAYS.indexOf(d)
              const gesorteerd = (rijen || []).sort((a, b) => volgorde(a.day) - volgorde(b.day) || String(a.start_time).localeCompare(String(b.start_time)))
              const blijven = gesorteerd.slice(0, sync.keer)
              const weg = gesorteerd.slice(sync.keer)
              if (weg.length > 0) await db.supabase.from('client_agenda_blocks').delete().in('id', weg.map(b => b.id)).then(r => r, () => null)
              for (const b of blijven) {
                const [h, m] = String(b.start_time || '18:00').split(':').map(Number)
                const start = (h || 0) * 60 + (m || 0)
                await service.upsertBlock({ id: b.id, clientId: client.id, day: b.day, type: 'custom', label: sync.label, sublabel: null, startMin: start, endMin: Math.min(24 * 60, start + sync.duur), color: '#06b6d4' })
              }
              await reload()
              return
            }
            // Bij aanpassen of verwijderen eerst de oude blokken van die sport weg.
            if (vervangLabels.length > 0) {
              await db.supabase.from('client_agenda_blocks').delete()
                .eq('client_id', client.id).eq('type', 'custom').in('label', vervangLabels)
                .then(r => r, (e) => console.warn('oude cardio-blokken weghalen mislukt:', e?.message))
            }
            for (const day of (dagen || [])) {
              await service.upsertBlock({
                id: null, clientId: client.id, day, type: 'custom', label, sublabel: null,
                startMin: tijdMin, endMin: Math.min(24 * 60, tijdMin + duur), color: '#06b6d4',
              })
            }
            await reload()
          }}
          realiteit={realiteit}
        />
        </div>
      )}
      </div>

      {/* Dagkiezer — alleen op de telefoon, en alleen als de dag niet van
          buitenaf is opgelegd. Toont de datum eronder zodat je niet hoeft te
          gokken welke week je bekijkt. */}
      {isMobile && !singleDay && (
        <div style={{
          display: 'flex', gap: 4, flexShrink: 0,
          padding: '0.4rem 0', marginBottom: '0.35rem',
          overflowX: 'auto', WebkitOverflowScrolling: 'touch',
        }}>
          {DAYS.map(d => {
            const datum = weekDates[d]
            const isVandaag = datum && toIsoDate(datum) === toIsoDate(new Date())
            const actief = d === mobieleDag
            return (
              <button key={d} onClick={() => setMobieleDag(d)} style={{
                flex: 1, minWidth: 42,
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
                padding: '0.35rem 0.2rem',
                background: actief ? '#fff' : 'rgba(255,255,255,0.03)',
                borderTop: `1px solid ${actief ? '#fff' : COLORS.border}`,
                borderBottom: `1px solid ${actief ? '#fff' : COLORS.border}`,
                borderLeft: `1px solid ${actief ? '#fff' : COLORS.border}`,
                borderRight: `1px solid ${actief ? '#fff' : COLORS.border}`,
                borderRadius: 0, cursor: 'pointer', fontFamily: 'inherit',
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}>
                <span style={{
                  fontSize: '0.62rem', fontWeight: 900,
                  color: actief ? '#0a0a0a' : (isVandaag ? '#FFD700' : 'rgba(255,255,255,0.7)'),
                }}>{DAY_LABELS_NL[d]}</span>
                <span style={{
                  fontSize: '0.55rem', fontWeight: 700,
                  color: actief ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.35)',
                }}>{datum ? datum.getDate() : ''}</span>
              </button>
            )
          })}
        </div>
      )}

      {/* Week grid */}
      <div style={{
        flex: 1, minHeight: 0,
        display: 'flex',
        border: `1px solid ${COLORS.border}`,
        borderRadius: 0,
        // Verticaal scrollen i.p.v. verbergen: raakt de ruimte onder het
        // minimum, dan scroll je naar de late uren in plaats van ze kwijt
        // te raken. Horizontaal blijft dicht: op een breed scherm passen de
        // zeven dagen, op een telefoon staat er maar één kolom.
        overflowY: 'auto', overflowX: 'hidden',
        background: COLORS.bg,
      }}>
        <RealiteitBlad blok={realiteitBlok} db={db} isMobile={isMobile} onClose={() => setRealiteitBlok(null)} />
        <TimeAxis isMobile={isMobile} />
        {visibleDays.map(day => {
          const dForHeader = weekDates[day]
          const todayIso = toIsoDate(new Date())
          const isToday = dForHeader && toIsoDate(dForHeader) === todayIso
          return (
            <DayColumn
              key={day}
              day={day}
              blocks={blocksByDay[day]}
              isMobile={isMobile}
              onBlockClick={handleBlockClick}
              // Een klant plant niets bij; die knop hoort bij het gereedschap
              // van de coach.
              onAddClick={(isClient || isRealiteit) ? null : handleAddClick}
              onVorigeDag={eenDag ? () => verzetDag(-1) : null}
              onVolgendeDag={eenDag ? () => verzetDag(1) : null}
              geselecteerd={geselecteerd}
              selectieModus={selectieModus}
              plaatsModus={!isRealiteit && !!teplaatsen}
              onGridClick={plaatsOpGrid}
              onBlockPointerDownDrag={isRealiteit ? null : handleBlockPointerDown}
              isDropTarget={drag && drag.moved && drag.targetDay === day && drag.originDay !== day}
              ghostBlock={ghostByDay[day]}
              sourceBlockId={drag?.block?.id}
              groepSleep={!!drag?.groep && !!drag?.moved}
              gridRef={(el) => { gridRefs.current[day] = el }}
              dateForHeader={dForHeader}
              isToday={isToday}
              stappen={stappenWeek.length === 7 ? stappenWeek[DAYS.indexOf(day)] : null}
              stappenDoel={stappenDoel}
              slaap={lijfWeek[DAYS.indexOf(day)]?.slaap ?? null}
              gewicht={lijfWeek[DAYS.indexOf(day)]?.gewicht ?? null}
              kcalDoel={Math.round(Number(doelOp(dForHeader ? toIsoDate(dForHeader) : null, { calories: client?.target_calories }).calories) || 0)}
              echt={isRealiteit}
            />
          )
        })}
      </div>

      {/* Floating tijd-bubble — volgt de cursor tijdens drag, toont de
          snapped start-tijd van het blok. Hoofdfeedback voor de coach. */}
      {drag && drag.moved && (
        <div style={{
          position: 'fixed',
          left: drag.cursorX + 16,
          top: drag.cursorY - 30,
          zIndex: 9999,
          pointerEvents: 'none',
          background: 'rgba(0,0,0,0.85)',
          backdropFilter: 'blur(8px)',
          border: '1px solid rgba(255,255,255,0.35)',
          borderRadius: 0,
          padding: '0.4rem 0.7rem',
          color: '#fff',
          fontSize: '1.5rem',
          fontWeight: 900,
          letterSpacing: '-0.02em',
          lineHeight: 1,
          fontVariantNumeric: 'tabular-nums',
          boxShadow: '0 8px 24px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.08)',
        }}>
          {formatTime(drag.newStart)}
        </div>
      )}

      {moveError && (
        <div style={{
          position: 'fixed',
          // Hoger dan de floating bottom-nav (op bottom:30 + ~60px) zodat
          // de toast altijd zichtbaar is, ook in plan-analyzer.
          bottom: 130, left: '50%',
          transform: 'translateX(-50%)',
          padding: '0.7rem 1.1rem',
          background: 'rgba(239,68,68,0.96)', color: '#fff',
          fontSize: '0.82rem', fontWeight: 800,
          borderRadius: 0, zIndex: 9999,
          boxShadow: '0 8px 28px rgba(0,0,0,0.55), 0 0 0 1px rgba(239,68,68,0.4)',
          maxWidth: '92vw',
          textAlign: 'center',
        }}>
          {moveError}
        </div>
      )}

      {scopePrompt && <ScopePromptModal {...scopePrompt} isMobile={isMobile} />}

      {editingBlock && (
        <BlockEditModal
          block={editingBlock}
          client={client}
          service={service}
          isMobile={isMobile}
          onMealSelect={onMealSelect}
          onMealDelete={onMealDelete}
          onClose={() => setEditingBlock(null)}
          onSaved={async () => { setEditingBlock(null); await reload() }}
          onTimeSaveRequest={handleTimeSaveFromModal}
        />
      )}

      {/* Footer — waar de blokken vandaan komen. Voor de coach nuttig bij
          het nakijken; voor de klant is het de naam van een sjabloon waar hij
          niets mee kan. */}
      {!isClient && (
        <div style={{
          fontSize: '0.72rem', color: COLORS.text25,
          textAlign: 'right', fontStyle: 'italic',
        }}>
          Bron: {mealPlan?.template_name ? `meal-plan "${mealPlan.template_name}"` : 'geen meal-plan'}
          {schema?.name && ` · workout "${schema.name}"`}
        </div>
      )}
    </div>
  )
}

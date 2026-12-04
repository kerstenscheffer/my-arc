// src/modules/workout/components/todays-workout/components/ExerciseLogModal.jsx
import { bibNaam } from '../../../utils/variatie'
import { useState, useEffect, useRef, Suspense } from 'react'
import lazy from '../../../../../lazyMetHerlaad'
import { vanKg, naarKg, eenheidLabel, haalGyms } from '../../../gym/GymService'
import { createPortal } from '../../../../../client/paginaPortal'
import { X, Plus, Check, MoreVertical, MessageSquare, History, Play, Timer, Minimize2, Maximize2, TrendingUp, Gauge, Zap, ArrowDown, Pencil, Trash2, ChevronDown } from 'lucide-react'
import ExerciseHistory from './ExerciseHistory'
// Grafiek (recharts, ~300 KB) pas laden als het logscherm opengaat, niet
// met de hele workoutpagina mee.
const ExerciseProgressChart = lazy(() => import('./ExerciseProgressChart'))
import AttachmentSelector from './AttachmentSelector'
import MachineSettings from './MachineSettings'
import BladModal from './BladModal'
import RustTimer from './RustTimer'
import { RustKlokPil } from './RustKlokBalk'
import { useRustKlokLoopt, startRustKlok, stopRustKlok } from '../rustKlok'
import { rusttijdVoor, timerStaatAan, bewaarTimerAan, bewaarRusttijd } from '../rusttijd'
import ExerciseService from '../../../../../services/ExerciseService'
import OpwarmPoort from './OpwarmPoort'
// Bouwfase-tracking (9 nov 2026): feedback per oefening en herstelvraag, alleen
// als de coach het voor deze klant aanzette.
import useBouwfase from '../../../bouwfase/useBouwfase'
import { isPower, POWER_UITLEG, POWER_PCT, SNELHEDEN, snelheidVan, schat1RM, basisNaam } from '../../../utils/power'
import FeedbackBlad from '../../../bouwfase/FeedbackBlad'
import { rirDoel as rirDoelVan, rirTekst, rirVoorstelSets, rirLabel, repBereik, besteSet, RIR_KEUZES } from '../../../bouwfase/rir'
import { leesFeedbackVanDag, spiergroepVan, vandaagIso, bewaarFeedback } from '../../../bouwfase/bouwfaseData'
import { plannedSetCount } from '../../../utils/exerciseCompletion'
import { isOpgewarmd, zetOpgewarmd, isOpwarmPromptAan } from '../opwarmen'
import VideoPlayerModal from '../../../../videos/VideoPlayerModal'
import { appSafeEmbedUrl } from '../../../../videos/utils/youtubeHelpers'
import OefeningThumb from '../../OefeningThumb'
import { fotoKandidaten, bruikbareFotos } from '../../../utils/oefeningFoto'

// ========== SCROLL NUMBER PICKER ==========
function NumberPicker({ value, onChange, min = 0, max = 300, step = 1, unit = 'kg', onConfirm, halfStep = null, smallStep = null, uitloop = 0 }) {
  const isMobile = window.innerWidth <= 768
  const scrollRef = useRef(null)
  const [localValue, setLocalValue] = useState(value)

  const options = []
  for (let i = min; i <= max; i += step) options.push(Math.round(i * 10) / 10)

  useEffect(() => {
    if (scrollRef.current) {
      const closest = options.reduce((prev, curr) => Math.abs(curr - localValue) < Math.abs(prev - localValue) ? curr : prev, options[0])
      const index = options.indexOf(closest)
      if (index >= 0) {
        const itemHeight = 48
        scrollRef.current.scrollTop = index * itemHeight - (scrollRef.current.clientHeight / 2) + (itemHeight / 2)
      }
    }
  }, [])

  const handleSelect = (val) => {
    const clamped = Math.max(min, Math.min(max, Math.round(val * 10) / 10))
    setLocalValue(clamped)
    onChange(clamped)
    if (navigator.vibrate) navigator.vibrate(10)
  }

  const displayValue = localValue % 1 === 0 ? localValue.toString() : localValue.toFixed(1)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
      {/* De waarde waar het om gaat: dik wit en groot, midden op het scherm.
          Stond in goud, net als de knoppen en de gekozen regel eronder — dan
          trekt niets meer de aandacht. */}
      <div style={{ fontSize: isMobile ? '3rem' : '3.5rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.04em', lineHeight: 1, textAlign: 'center' }}>
        {displayValue}<span style={{ fontSize: '0.35em', color: 'rgba(255,255,255,0.4)', marginLeft: '0.25rem', fontWeight: 800 }}>{unit}</span>
      </div>

      <div ref={scrollRef} style={{ width: uitloop ? `calc(100% + 2 * ${uitloop})` : '100%', flexShrink: 0, height: isMobile ? '200px' : '240px', overflowY: 'auto', WebkitOverflowScrolling: 'touch', borderTop: '1px solid rgba(255,255,255,0.06)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        {options.map((opt) => (
          <div key={opt} onClick={() => handleSelect(opt)} style={{ height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: opt === localValue ? (isMobile ? '1.3rem' : '1.5rem') : (isMobile ? '0.9rem' : '1rem'), fontWeight: opt === localValue ? 900 : 700, color: opt === localValue ? '#fff' : 'rgba(255,255,255,0.3)', cursor: 'pointer', transition: 'all 0.15s ease', background: opt === localValue ? 'rgba(255,255,255,0.07)' : 'transparent', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
            {opt} {unit}
          </div>
        ))}
      </div>

      {/* Eén regel, zonder kaders: alleen de getallen (18 nov 2026). De stap van 5 is weg; daarvoor is de lijst erboven. */}
      <div style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between' }}>
        <AdjustBtn label={`-${step}`} onClick={() => handleSelect(localValue - step)} isMobile={isMobile} />
        {halfStep && <AdjustBtn label={`-${halfStep}`} onClick={() => handleSelect(localValue - halfStep)} isMobile={isMobile} />}
        {smallStep && <AdjustBtn label={`-${smallStep}`} onClick={() => handleSelect(Math.round((localValue - smallStep) * 10) / 10)} isMobile={isMobile} />}
        {smallStep && <AdjustBtn label={`+${smallStep}`} onClick={() => handleSelect(Math.round((localValue + smallStep) * 10) / 10)} isMobile={isMobile} />}
        {halfStep && <AdjustBtn label={`+${halfStep}`} onClick={() => handleSelect(localValue + halfStep)} isMobile={isMobile} />}
        <AdjustBtn label={`+${step}`} onClick={() => handleSelect(localValue + step)} isMobile={isMobile} />
      </div>

      <button onClick={onConfirm} style={{ width: '100%', padding: isMobile ? '0.9rem' : '1rem', background: '#fff', border: '1px solid #fff', borderRadius: 14, color: '#0a0a0a', fontSize: isMobile ? '0.9rem' : '0.95rem', fontWeight: 900, letterSpacing: '-0.01em', cursor: 'pointer', minHeight: 52, fontFamily: 'inherit', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
        Volgende
      </button>
    </div>
  )
}

// Alle stapknoppen zien er hetzelfde uit. Ze verschilden in kleur naar
// richting (+ goud, − grijs) en naar halve stap, wat drie tinten opleverde
// voor zes knoppen die alle zes hetzelfde doen.
function AdjustBtn({ label, onClick, isMobile }) {
  return (
    <button onClick={onClick} style={{ flex: 1, minWidth: 0, padding: '0.5rem 0', background: 'transparent', border: 'none', color: '#fff', fontSize: isMobile ? '1.05rem' : '1.15rem', fontWeight: 900, letterSpacing: '-0.02em', whiteSpace: 'nowrap', cursor: 'pointer', minHeight: 44, fontFamily: 'inherit', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
      {label}
    </button>
  )
}


// Aantal geplande sets kiezen. Leunt op dezelfde NumberPicker als de kilo's
// en de reps: één manier om in dit scherm een getal te kiezen.
function SetsKiezer({ waarde, gelogd, onKies }) {
  const [n, setN] = useState(waarde)
  const teWeinig = n < gelogd
  return (
    <div>
      <NumberPicker
        value={n}
        onChange={setN}
        min={1}
        max={10}
        step={1}
        unit="sets"
        onConfirm={() => !teWeinig && onKies(n)}
      />
      {teWeinig && (
        <div style={{ marginTop: '0.6rem', fontSize: '0.8rem', fontWeight: 700, color: '#f59e0b', textAlign: 'center' }}>
          Je hebt er al {gelogd} gelogd. Verwijder eerst een set als je lager wilt.
        </div>
      )}
    </div>
  )
}

// ========== SET INPUT WIZARD ==========
// `snel` = met de rusttimer aan: alleen kilo's en reps, dan klaar. Partials
// en dropsets blijven bestaan, maar niet als vier schermen tussen elke set
// door — dan is de timer zijn doel voorbij. Wie er een dropset bij wil, voegt
// die na afloop toe via het menu op de set.
// De wizard rekent in de eenheid van de sportschool waar je staat: je draait
// aan het wiel in lb en er gaan kilo's naar buiten. Alles wat deze component
// verlaat via onComplete is kilo, zodat er nooit een pond in de database komt.
function SetInputWizard({ onComplete, onCancel, previousWeight = 20, previousReps = 10, isMobile, editMode = false, snel = false, eenheid = 'kg', power = false, rirDoel = null }) {
  const EH = eenheidLabel(eenheid)
  const toon = (kilo) => vanKg(kilo, eenheid)
  const [step, setStep] = useState(1)
  const [weight, setWeight] = useState(toon(previousWeight))
  const [reps, setReps] = useState(previousReps)
  const [hasPartials, setHasPartials] = useState(false)
  const [partialReps, setPartialReps] = useState(1)
  const [hasDropset, setHasDropset] = useState(false)
  const [dropWeight, setDropWeight] = useState(Math.max(0, toon(previousWeight) - (eenheid === 'lb' ? 20 : 10)))
  const [dropReps, setDropReps] = useState(0)
  const [dropStep, setDropStep] = useState(1)
  // RIR-progressie: na de herhalingen één tik "hoeveel had je nog over" per set.
  const metRir = rirDoel != null && !power && !editMode
  const [rir, setRir] = useState(null)
  const rirVeld = rir != null ? { rir } : {}

  const stepTitles = {
    rir: 'Hoeveel had je nog over?',
    1: editMode ? 'Gewicht aanpassen' : (eenheid === 'lb' ? 'Hoeveel pond?' : 'Hoeveel kilo?'),
    2: editMode ? 'Reps aanpassen' : 'Hoeveel reps?',
    3: power ? 'Hoe snel ging het?' : 'Partials?',
    4: 'Dropset?',
    5: dropStep === 1 ? 'Dropset — Gewicht?' : `Dropset ${dropWeight}${EH} — Reps?`
  }

  // Power: gewicht, herhalingen, en dan hoe snel het ging. Geen partials of
  // dropsets: die horen bij uitputting, niet bij explosief werk.
  const totalSteps = (power ? 3 : snel ? 2 : (hasDropset ? 5 : 4)) + (metRir ? 1 : 0)
  const stapNr = step === 'rir' ? 3 : step >= 3 && metRir ? step + 1 : step
  const displayStep = Math.min(stapNr, totalSteps)

  const handleFinish = () => {
    onComplete({ weight: naarKg(weight, eenheid), reps, partials: hasPartials ? partialReps : 0, dropsets: hasDropset ? [{ weight: naarKg(dropWeight, eenheid), reps: dropReps }] : [], ...rirVeld })
  }

  function handleFinishWithoutDrop() {
    onComplete({ weight: naarKg(weight, eenheid), reps, partials: hasPartials ? partialReps : 0, dropsets: [], ...rirVeld })
  }

  const InfoTip = ({ text }) => (
    <div style={{ fontSize: isMobile ? '0.76rem' : '0.8rem', color: 'rgba(255,255,255,0.45)', fontWeight: 600, textAlign: 'center', lineHeight: 1.5, padding: '0.5rem 0.75rem', marginTop: '0.25rem' }}>
      {text}
    </div>
  )

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, background: '#0a0a0a', zIndex: 10001, display: 'flex', flexDirection: 'column', animation: 'fadeIn 0.2s ease' }}>
      <div style={{ padding: isMobile ? '1rem' : '1.25rem', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ fontSize: isMobile ? '0.62rem' : '0.68rem', color: 'rgba(255,255,255,0.5)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          {editMode ? 'SET AANPASSEN' : `STAP ${displayStep}/${totalSteps}`}
        </div>
        <button onClick={onCancel} style={{ background: 'none', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '6px', color: 'rgba(255,255,255,0.35)', fontSize: isMobile ? '0.7rem' : '0.75rem', fontWeight: '600', cursor: 'pointer', padding: '0.35rem 0.75rem', touchAction: 'manipulation' }}>
          Annuleren
        </button>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: isMobile ? '1.5rem 1rem' : '2rem 1.5rem', overflowY: 'auto' }}>
        <h3 style={{ fontSize: isMobile ? '1.35rem' : '1.5rem', fontWeight: 900, color: '#fff', margin: '0 0 1.5rem 0', letterSpacing: '-0.03em', textAlign: 'center' }}>
          {stepTitles[step]}
        </h3>

        {step === 1 && <NumberPicker uitloop={isMobile ? '1rem' : '1.5rem'} value={weight} onChange={setWeight} min={0} max={eenheid === 'lb' ? 660 : 300} step={eenheid === 'lb' ? 5 : 1} unit={EH} onConfirm={() => setStep(2)} halfStep={eenheid === 'lb' ? 2.5 : 0.5} smallStep={eenheid === 'lb' ? null : 0.1} />}
        {step === 2 && <NumberPicker uitloop={isMobile ? '1rem' : '1.5rem'} value={reps} onChange={setReps} min={1} max={50} step={1} unit="reps" onConfirm={() => editMode ? handleFinishWithoutDrop() : power ? setStep(3) : metRir ? setStep('rir') : snel ? handleFinishWithoutDrop() : setStep(3)} />}

        {step === 'rir' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ fontSize: isMobile ? '1.8rem' : '2.1rem', fontWeight: 900, color: '#fff', textAlign: 'center', letterSpacing: '-0.03em' }}>{weight}<span style={{ fontSize: '0.5em', color: 'rgba(255,255,255,0.4)' }}>{EH}</span> × {reps}</div>
            <InfoTip text={`Nette herhalingen die je nog had kunnen doen. Doel deze week: ${rirDoel >= 4 ? '4+' : rirDoel} over.`} />
            <div style={{ display: 'flex', gap: '0.5rem', width: '100%' }}>
              {RIR_KEUZES.map(n => (
                <button key={n} onClick={() => {
                  setRir(n)
                  // Met de rusttimer aan is dit de laatste stap; anders door naar partials.
                  if (snel) onComplete({ weight: naarKg(weight, eenheid), reps, partials: 0, dropsets: [], rir: n })
                  else setStep(3)
                }} style={{
                  flex: 1, minHeight: 64, borderRadius: 14, fontFamily: 'inherit', fontSize: isMobile ? '1.25rem' : '1.35rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation',
                  background: n === rirDoel ? '#fff' : 'transparent', color: n === rirDoel ? '#0a0a0a' : '#fff', border: `1px solid ${n === rirDoel ? '#fff' : 'rgba(255,255,255,0.2)'}`,
                }}>{rirLabel(n)}</button>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: '0.68rem', fontWeight: 800, color: 'rgba(255,255,255,0.35)' }}>
              <span>0 = er kon er geen meer bij</span><span>4+ = makkelijk</span>
            </div>
          </div>
        )}

        {step === 3 && !editMode && power && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ fontSize: isMobile ? '1.8rem' : '2.1rem', fontWeight: 900, color: '#fff', textAlign: 'center', letterSpacing: '-0.03em' }}>{weight}<span style={{ fontSize: '0.5em', color: 'rgba(255,255,255,0.4)' }}>{EH}</span> × {reps}</div>
            <InfoTip text="Kijk naar je laatste herhaling. Was die nog net zo snel als de eerste?" />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', width: '100%' }}>
              {SNELHEDEN.map((s, i) => (
                <button key={s.id} onClick={() => onComplete({ weight: naarKg(weight, eenheid), reps, partials: 0, dropsets: [], snelheid: s.id })} style={{ padding: isMobile ? '0.9rem' : '1rem', background: i === 0 ? '#fff' : 'transparent', border: `1px solid ${i === 0 ? '#fff' : 'rgba(255,255,255,0.2)'}`, borderRadius: 14, color: i === 0 ? '#0a0a0a' : '#fff', fontSize: isMobile ? '0.92rem' : '0.96rem', fontWeight: 900, cursor: 'pointer', minHeight: 52, fontFamily: 'inherit', touchAction: 'manipulation' }}>{s.label}</button>
              ))}
            </div>
          </div>
        )}

        {step === 3 && !editMode && !power && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ fontSize: isMobile ? '1.8rem' : '2.1rem', fontWeight: 900, color: '#fff', textAlign: 'center', letterSpacing: '-0.03em' }}>{weight}<span style={{ fontSize: '0.5em', color: 'rgba(255,255,255,0.4)' }}>{EH}</span> × {reps}</div>
            <InfoTip text="Partials zijn onvolledige herhalingen aan het einde van je set, wanneer je de volle beweging niet meer kunt maken maar nog wél een stukje." />
            <div style={{ display: 'flex', gap: '0.75rem', width: '100%' }}>
              <button onClick={() => { setHasPartials(false); setStep(4) }} style={{ flex: 1, padding: isMobile ? '0.9rem' : '1rem', background: '#fff', border: '1px solid #fff', borderRadius: 14, color: '#0a0a0a', fontSize: isMobile ? '0.88rem' : '0.92rem', fontWeight: 900, cursor: 'pointer', minHeight: 52, fontFamily: 'inherit', touchAction: 'manipulation' }}>Nee</button>
              <button onClick={() => setHasPartials(true)} style={{ flex: 1, padding: isMobile ? '0.9rem' : '1rem', background: 'transparent', border: `1px solid ${hasPartials ? '#fff' : 'rgba(255,255,255,0.2)'}`, borderRadius: 14, color: '#fff', fontSize: isMobile ? '0.88rem' : '0.92rem', fontWeight: 900, cursor: 'pointer', minHeight: 52, fontFamily: 'inherit', touchAction: 'manipulation' }}>Ja</button>
            </div>
            {hasPartials && <div style={{ width: '100%' }}><NumberPicker value={partialReps} onChange={setPartialReps} min={1} max={20} step={1} unit="partials" onConfirm={() => setStep(4)} /></div>}
          </div>
        )}

        {step === 4 && !editMode && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ fontSize: isMobile ? '1.8rem' : '2.1rem', fontWeight: 900, color: '#fff', textAlign: 'center', letterSpacing: '-0.03em' }}>{weight}<span style={{ fontSize: '0.5em', color: 'rgba(255,255,255,0.4)' }}>{EH}</span> × {reps}{hasPartials ? ` +${partialReps}p` : ''}</div>
            <InfoTip text="Een dropset is wanneer je direct na je set het gewicht verlaagt en zonder rust nog een set doet." />
            <div style={{ display: 'flex', gap: '0.75rem', width: '100%' }}>
              <button onClick={handleFinishWithoutDrop} style={{ flex: 1, padding: isMobile ? '0.9rem' : '1rem', background: '#fff', border: '1px solid #fff', borderRadius: 14, color: '#0a0a0a', fontSize: isMobile ? '0.88rem' : '0.92rem', fontWeight: 900, cursor: 'pointer', minHeight: 52, fontFamily: 'inherit', touchAction: 'manipulation' }}>Nee</button>
              <button onClick={() => { setHasDropset(true); setStep(5); setDropStep(1) }} style={{ flex: 1, padding: isMobile ? '0.9rem' : '1rem', background: 'transparent', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 14, color: '#fff', fontSize: isMobile ? '0.88rem' : '0.92rem', fontWeight: 900, cursor: 'pointer', minHeight: 52, fontFamily: 'inherit', touchAction: 'manipulation' }}>Ja, dropset</button>
            </div>
          </div>
        )}

        {step === 5 && !editMode && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
            {dropStep === 1
              ? <NumberPicker value={dropWeight} onChange={setDropWeight} min={0} max={eenheid === 'lb' ? 440 : 200} step={eenheid === 'lb' ? 5 : 1} unit={EH} onConfirm={() => setDropStep(2)} halfStep={eenheid === 'lb' ? 2.5 : 0.5} />
              : <NumberPicker value={dropReps} onChange={setDropReps} min={1} max={50} step={1} unit="reps" onConfirm={handleFinish} />}
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}

// ========== SET-TABEL ==========
// Setnummer en Vandaag plakken links, het verschil plakt rechts; daartussen
// staan de eerdere trainingen naast elkaar en veeg je zijwaarts terug in de
// tijd. De kolom direct naast Vandaag is de vergelijking: daar rekent het
// verschil mee (Kersten, 27 okt 2026). Vaste pixelbreedtes, zodat koprij en
// rijen precies onder elkaar staan en het vastklikken per kolom klopt.
const TABEL = { set: 52, vandaag: 92, eerder: 78, rechts: 84 }
const tabelZij = (isMobile) => (isMobile ? 16 : 20)

// Eén rij. `links` = [setnummer, vandaag], `eerder` = een cel per eerdere
// training, `rechts` = verschil + menu.
function TabelRij({ links, eerder, rechts, isMobile, actief, onClick, kop = false, breedte = 0 }) {
  const zij = tabelZij(isMobile)
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} style={{
      display: 'flex', alignItems: 'center', width: 'max-content', minWidth: '100%',
      padding: kop ? (isMobile ? '1.5rem 0 0.35rem' : '1.7rem 0 0.4rem') : (isMobile ? '0.42rem 0' : '0.48rem 0'),
      borderBottom: `1px solid rgba(255,255,255,${kop ? 0.08 : 0.06})`,
      ...(onClick ? {
        background: 'transparent', border: 'none', borderBottomStyle: 'solid', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.06)',
        cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', color: 'inherit',
        touchAction: 'pan-x pan-y', WebkitTapHighlightColor: 'transparent',
      } : null),
    }}>
      <div style={{
        position: 'sticky', left: 0, zIndex: 2, background: '#0a0a0a', alignSelf: 'stretch',
        display: 'flex', alignItems: 'center', paddingLeft: zij, flexShrink: 0,
      }}>
        <div style={{ width: TABEL.set, flexShrink: 0 }}>{links[0]}</div>
        <div style={{ width: TABEL.vandaag, flexShrink: 0, minWidth: 0 }}>{links[1]}</div>
      </div>
      {eerder.map((cel, k) => (
        <div key={k} style={{
          width: TABEL.eerder, flexShrink: 0, scrollSnapAlign: 'start',
          opacity: k === actief ? 1 : 0.55, transition: 'opacity 0.2s ease',
        }}>{cel}</div>
      ))}
      {/* Ruimte na de laatste kolom, zodat ook de oudste training naast
          Vandaag kan vastklikken. */}
      <div style={{ flex: 1, minWidth: Math.max(0, breedte - zij - TABEL.set - TABEL.vandaag - TABEL.eerder - TABEL.rechts) }} />
      <div style={{
        position: 'sticky', right: 0, zIndex: 2, background: '#0a0a0a', alignSelf: 'stretch',
        width: TABEL.rechts, flexShrink: 0, paddingRight: zij,
        display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 2,
      }}>{rechts}</div>
    </Tag>
  )
}

// Een eerdere set in een cel: "79kg × 8", of een streepje.
function EerdereSet({ set, eenheid, actief }) {
  const EH = eenheidLabel(eenheid)
  return (
    <span style={{
      fontSize: '0.85rem', fontWeight: 800,
      color: actief ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.38)',
      fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
    }}>
      {set
        ? <>{vanKg(set.weight, eenheid)}<span style={{ fontSize: '0.8em' }}>{EH}</span> × {set.reps}</>
        : <span style={{ color: 'rgba(255,255,255,0.18)' }}>—</span>}
    </span>
  )
}

const SET_LABEL = (kleur) => ({
  fontSize: '0.66rem', fontWeight: 800, color: kleur,
  textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap',
})

// ========== LOGGED SET ROW ==========
// `eerder` = deze set bij elke eerdere training, `actief` = welke daarvan de
// vergelijking is.
function LoggedSetRow({ set, index, eerder = [], actief = 0, onAddDropset, onEdit, onDelete, isMobile, eenheid = 'kg', breedte }) {
  const EH = eenheidLabel(eenheid)
  const toon = (kilo) => vanKg(kilo, eenheid)
  const [showMenu, setShowMenu] = useState(false)
  const vorige = eerder[actief] || null

  // Vergelijking met dezelfde set bij de training in de vergelijkkolom.
  // Eerst het gewicht, en bij gelijk gewicht de reps.
  let delta = null
  if (vorige) {
    const dKg = (set.weight || 0) - (vorige.weight || 0)
    const dReps = (set.reps || 0) - (vorige.reps || 0)
    const dTonen = toon(dKg)
    if (dKg !== 0) delta = { tekst: `${dKg > 0 ? '+' : ''}${Number(dTonen.toFixed(1))} ${EH}`, op: dKg > 0 }
    else if (dReps !== 0) delta = { tekst: `${dReps > 0 ? '+' : ''}${dReps} rep${Math.abs(dReps) === 1 ? '' : 's'}`, op: dReps > 0 }
    else delta = { tekst: 'gelijk', op: null }
  }

  return (
    <div>
      <TabelRij
        isMobile={isMobile}
        actief={actief}
        breedte={breedte}
        links={[
          <span style={SET_LABEL('rgba(255,255,255,0.4)')}>Set {index + 1}</span>,
          <div style={{ minWidth: 0 }}>
            <div style={{
              fontSize: isMobile ? '0.95rem' : '1rem', fontWeight: 900, color: '#fff',
              fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
            }}>
              {toon(set.weight)}<span style={{ color: 'rgba(255,255,255,0.35)', fontSize: '0.72em', fontWeight: 800 }}>{EH}</span>
              <span style={{ color: 'rgba(255,255,255,0.25)', fontSize: '0.8em', margin: '0 0.18em' }}>×</span>
              {set.reps}
              {set.partials > 0 && <span style={{ color: 'rgba(255,215,0,0.7)', fontSize: '0.72em', fontWeight: 800 }}> +{set.partials}p</span>}
            </div>
            {snelheidVan(set.snelheid) && (
              <div style={{ fontSize: '0.72rem', color: snelheidVan(set.snelheid).kleur, fontWeight: 800, marginTop: 1 }}>
                {snelheidVan(set.snelheid).label}
              </div>
            )}
            {set.rir != null && (
              <div style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.5)', fontWeight: 800, marginTop: 1 }}>{rirLabel(set.rir)} over</div>
            )}
            {set.dropsets?.length > 0 && (
              <div style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.45)', fontWeight: 700, marginTop: 1, fontVariantNumeric: 'tabular-nums' }}>
                {set.dropsets.map((ds, i) => (
                  <span key={i}>↓ {toon(ds.weight)}{EH} × {ds.reps}{i < set.dropsets.length - 1 ? ', ' : ''}</span>
                ))}
              </div>
            )}
          </div>,
        ]}
        eerder={eerder.map((v, k) => <EerdereSet set={v} eenheid={eenheid} actief={k === actief} />)}
        rechts={<>
          {delta && (
            <span key={actief} style={{
              fontSize: '0.7rem', fontWeight: 900,
              color: delta.op === null ? 'rgba(255,255,255,0.28)' : delta.op ? '#10b981' : 'rgba(255,255,255,0.42)',
              whiteSpace: 'nowrap', animation: 'fadeIn 0.2s ease',
            }}>
              {delta.tekst}
            </span>
          )}
          <button onClick={() => setShowMenu(!showMenu)} aria-label="Meer" style={{
            width: 26, height: 26, flexShrink: 0,
            background: showMenu ? 'rgba(255,255,255,0.08)' : 'transparent',
            border: 'none', borderRadius: 7,
            color: showMenu ? '#fff' : 'rgba(255,255,255,0.3)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
          }}>
            <MoreVertical size={14} />
          </button>
        </>}
      />

      {showMenu && (
        // Plakt links en is zo breed als het scherm: de tabel eromheen
        // scrolt zijwaarts, het menu hoort stil te staan.
        <div style={{ position: 'sticky', left: 0, width: breedte || '100%', boxSizing: 'border-box', display: 'flex', gap: isMobile ? '1.4rem' : '1.8rem', padding: isMobile ? '0.15rem 1rem' : '0.2rem 1.25rem', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
          <MenuBtn label="Dropset" Icoon={ArrowDown} onClick={() => { onAddDropset(index); setShowMenu(false) }} isMobile={isMobile} />
          <MenuBtn label="Aanpassen" Icoon={Pencil} onClick={() => { onEdit(index); setShowMenu(false) }} isMobile={isMobile} />
          <MenuBtn label="Verwijder" Icoon={Trash2} onClick={() => { onDelete(index); setShowMenu(false) }} isMobile={isMobile} />
        </div>
      )}
    </div>
  )
}

// Een set die nog moet. Staat er meteen in zodra je de oefening opent, met
// wat je eerder deed als richtpunt. Zo zie je in één blik hoeveel sets er nog
// liggen en wat je moet halen, in plaats van "Nog geen sets gelogd".
function LegeSetRow({ index, eerder = [], actief = 0, onClick, isMobile, eenheid = 'kg', breedte }) {
  return (
    <TabelRij
      isMobile={isMobile}
      actief={actief}
      breedte={breedte}
      onClick={onClick}
      links={[
        <span style={SET_LABEL('rgba(255,255,255,0.3)')}>Set {index + 1}</span>,
        <span style={{ fontSize: isMobile ? '0.95rem' : '1rem', fontWeight: 900, color: 'rgba(255,255,255,0.22)' }}>—</span>,
      ]}
      eerder={eerder.map((v, k) => <EerdereSet set={v} eenheid={eenheid} actief={k === actief} />)}
      rechts={null}
    />
  )
}

// Alleen dik witte tekst, geen kaders of kleuren (18 nov 2026).
function MenuBtn({ label, Icoon, onClick, isMobile }) {
  return (
    <button onClick={onClick} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: 0, background: 'transparent', border: 'none', color: '#fff', fontSize: isMobile ? '0.86rem' : '0.9rem', fontWeight: 900, letterSpacing: '-0.01em', fontFamily: 'inherit', cursor: 'pointer', minHeight: 40, touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
      {Icoon && <Icoon size={15} strokeWidth={2.8} />}
      {label}
    </button>
  )
}

// ========== DROPSET INPUT ==========
function DropsetInput({ onSave, onCancel, isMobile, eenheid = 'kg' }) {
  const EH = eenheidLabel(eenheid)
  const [weight, setWeight] = useState(0)
  const [reps, setReps] = useState(0)
  const [step, setStep] = useState(1)

  return (
    <div style={{ padding: isMobile ? '1rem' : '1.25rem', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
      <div style={{ fontSize: isMobile ? '0.65rem' : '0.7rem', color: 'rgba(255,215,0,0.5)', fontWeight: '700', textTransform: 'uppercase', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span>↓ Dropset — {step === 1 ? 'Gewicht?' : `${weight}${EH} — Reps?`}</span>
        <button onClick={onCancel} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.25)', fontSize: isMobile ? '0.65rem' : '0.7rem', cursor: 'pointer', touchAction: 'manipulation' }}>Annuleren</button>
      </div>
      {step === 1
        ? <NumberPicker value={weight} onChange={setWeight} min={0} max={eenheid === 'lb' ? 440 : 200} step={eenheid === 'lb' ? 5 : 1} unit={EH} onConfirm={() => setStep(2)} halfStep={eenheid === 'lb' ? 2.5 : 0.5} smallStep={eenheid === 'lb' ? null : 0.1} />
        : <NumberPicker value={reps} onChange={setReps} min={1} max={50} step={1} unit="reps" onConfirm={() => onSave({ weight: naarKg(weight, eenheid), reps })} />}
    </div>
  )
}

// YouTube-link naar een embed-URL. Shorts, watch-links en youtu.be komen
// allemaal voor in `exercises.video_url`; alleen een embed-URL speelt in een
// iframe.
function embedUrl(url) {
  if (!url) return null
  if (url.includes('/embed/')) return appSafeEmbedUrl(url)
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([^&\s?/]+)/)
  // playsinline: zonder dit gooit iOS de video in de systeemspeler op volledig
  // scherm zodra je op play drukt.
  // fs=0 zet de volledig-scherm-knop van YouTube uit. Bij een Short levert die
  // een zwarte speler met alleen knoppen op; we bieden er zelf een aan die het
  // wél doet.
  return m ? appSafeEmbedUrl(`https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0&playsinline=1&fs=0`) : null
}

// De voorvertoning van een YouTube-video. Een coach die een filmpje aan een
// oefening hangt hoeft er zo geen los plaatje bij te zoeken: de thumbnail komt
// uit de link zelf. Werkt ook voor shorts en youtu.be-links.
function youtubeThumb(url) {
  if (!url) return null
  const m = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{6,})/)
  return m ? `https://img.youtube.com/vi/${m[1]}/hqdefault.jpg` : null
}

// ========== MAIN MODAL ==========
// `datum` (YYYY-MM-DD): het logscherm voor een andere dag dan vandaag, bv.
// een afgeronde training uit het weekrooster of de historie. Alles wat
// 'vandaag' was, is dan die dag: de gelogde sets, 'vorige keer' (de keer
// ervóór) en waar een nieuwe set naartoe gaat.
export default function ExerciseLogModal({ db, client, exercise, onClose, onSetsWijzigen, onVolgendeOefening, isMobile = window.innerWidth <= 768, datum = null, laatsteVanSpier = false }) {
  const vandaag = datum || new Date().toISOString().split('T')[0]
  const [loggedSets, setLoggedSets] = useState([])
  // In welke eenheid je invoert, komt van de sportschool waar je nu staat.
  // Zelf ophalen in plaats van als prop: dit scherm wordt vanuit vier plekken
  // geopend en bij doorgeven vergeet je er altijd één. Opslaan blijft kilo.
  const [gymInfo, setGymInfo] = useState({ gyms: [], actiefId: null, geladen: false })
  useEffect(() => {
    if (!db?.supabase || !client?.id) return undefined
    let weg = false
    haalGyms(db, client.id).then(
      info => { if (!weg) setGymInfo({ ...info, geladen: true }) },
      () => { if (!weg) setGymInfo(g => ({ ...g, geladen: true })) })
    return () => { weg = true }
  }, [db, client?.id])
  const actieveGym = gymInfo.gyms.find(g => g.id === gymInfo.actiefId) || null
  const eenheid = actieveGym?.eenheid === 'lb' ? 'lb' : 'kg'

  const [showWizard, setShowWizard] = useState(false)
  // De opwarmvraag komt vóór je eerste set van deze oefening, en alleen als je
  // 'm vandaag nog niet beantwoord hebt.
  const [poortOpen, setPoortOpen] = useState(false)

  // ── Bouwfase: feedback van vandaag voor deze oefening en zijn spiergroep ──
  const bouwfase = useBouwfase(client, db)
  const spier = spiergroepVan(exercise)
  // Alleen voor vandaag; een oude dag naloggen vraagt niets.
  const power = isPower(exercise)
  // Mesocyclus: gehalveerde oefening in de deload, of een nieuwe om te proberen.
  // Beide zonder "je kan omhoog" en zonder de bouwfase-vragen: het gaat om herstel.
  const rustig = !!exercise?.deload || !!exercise?.probeer
  const [probeerKeuze, setProbeerKeuze] = useState(null) // 'probeer_ja' | 'probeer_nee'
  // Power: geschatte 1RM van deze klant op deze oefening, voor het adviesgewicht.
  const [max1RM, setMax1RM] = useState(null)
  useEffect(() => {
    if (!power || !client?.id || !db) return undefined
    let weg = false
    ;(async () => {
      try {
        const { data: sessies } = await db.supabase.from('workout_sessions').select('id')
          .eq('client_id', client.id).order('workout_date', { ascending: false }).limit(120)
        if (!sessies?.length) return
        const namen = [...new Set([exercise.name, basisNaam(exercise.name)].filter(Boolean))]
        const { data: rijen } = await db.supabase.from('workout_progress').select('sets')
          .in('session_id', sessies.map(s => s.id)).in('exercise_name', namen)
        if (!weg) setMax1RM(schat1RM(rijen || []))
      } catch (e) { console.warn('1RM voor power niet geladen:', e?.message) }
    })()
    return () => { weg = true }
  }, [power, client?.id, db, exercise.name])
  const bfAan = bouwfase.aan && !power && !rustig && (!datum || datum === vandaagIso())
  const [fbDag, setFbDag] = useState({ oefening: {}, herstel: {}, spier: {}, workout: null })
  // RIR-progressie (16 nov 2026): het weekdoel "herhalingen over" en hoeveel
  // de klant de vorige keer op deze oefening over had (voor het voorstel).
  const rirDoel = bfAan ? rirDoelVan(bouwfase.fase, bouwfase.stand) : null
  const [rirVorige, setRirVorige] = useState(null) // { rir, datum } | null
  useEffect(() => {
    if (rirDoel == null || !client?.id || !exercise?.name) { setRirVorige(null); return undefined }
    let weg = false
    db.supabase.from('training_feedback').select('rir, datum')
      .eq('client_id', client.id).eq('soort', 'oefening').eq('oefening', exercise.name)
      .not('rir', 'is', null).lt('datum', vandaagIso()).order('datum', { ascending: false }).limit(1)
      .then(({ data }) => { if (!weg) setRirVorige(data?.[0] || null) }, () => {})
    return () => { weg = true }
  }, [rirDoel, client?.id, exercise?.name, db])
  const [fbOpen, setFbOpen] = useState(null) // null | 'oefening' | 'herstel' | 'spier'
  const herstelGehad = useRef(false)
  const naFeedbackVerder = useRef(false)
  useEffect(() => {
    if (!bfAan) return undefined
    let weg = false
    leesFeedbackVanDag(db.supabase, client.id).then(d => { if (!weg) setFbDag(d) }, () => {})
    return () => { weg = true }
  }, [bfAan, db, client?.id])
  const oefFeedback = fbDag.oefening[String(exercise.name || '').toLowerCase()] || null
  const fbOpgeslagen = (rij) => {
    if (!rij) return
    setFbDag(d => rij.soort === 'herstel'
      ? { ...d, herstel: { ...d.herstel, [rij.spiergroep]: rij } }
      : rij.soort === 'spier' ? { ...d, spier: { ...d.spier, [rij.spiergroep]: rij } }
      : { ...d, oefening: { ...d.oefening, [String(rij.oefening || '').toLowerCase()]: rij } })
  }
  const [opwarmVideo, setOpwarmVideo] = useState(null)
  const [editingIndex, setEditingIndex] = useState(null) // ✅ Nieuw: track welke set wordt bewerkt
  const [dropsetIndex, setDropsetIndex] = useState(null)
  const [exerciseNote, setExerciseNote] = useState('')
  const [showExerciseNote, setShowExerciseNote] = useState(false)
  const [nieuweNotitie, setNieuweNotitie] = useState('')
  const [eerdereNotities, setEerdereNotities] = useState([])
  const [showHistory, setShowHistory] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  // Gaat één omhoog na elke geslaagde opslag. De krachtgrafiek hieronder heeft
  // dit in zijn dependencies staan en haalt zijn punten dan opnieuw op, zodat
  // je de set die je net logde er meteen in ziet staan zonder de pagina te
  // verversen.
  const [grafiekVersie, setGrafiekVersie] = useState(0)
  const [previousPerformance, setPreviousPerformance] = useState(null)
  // Alle eerdere keren van deze oefening (nieuw → oud), naast elkaar in de
  // settabel. `vergelijkIdx` is de kolom die naast Vandaag staat en waar het
  // verschil mee rekent; standaard dezelfde als previousPerformance. Alleen
  // de tabel gebruikt dit — werkgewicht en invoer blijven op de vorige keer.
  const [eerdereKeren, setEerdereKeren] = useState([])
  const [vergelijkIdx, setVergelijkIdx] = useState(0)
  const tabelRef = useRef(null)
  const [tabelBreedte, setTabelBreedte] = useState(0)
  // Breedte van de tabel voor het menu onder een set (dat plakt en moet
  // precies het scherm vullen terwijl de tabel zijwaarts scrolt).
  useEffect(() => {
    const el = tabelRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setTabelBreedte(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [loading])
  // Zodra de eerdere trainingen binnen zijn: de vergelijkkolom naast Vandaag
  // zetten (de laatste keer in deze sportschool, niet per se de allerlaatste).
  useEffect(() => {
    if (!eerdereKeren.length || !tabelRef.current) return
    tabelRef.current.scrollLeft = vergelijkIdx * TABEL.eerder
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eerdereKeren, loading])
  const [attachmentUsed, setAttachmentUsed] = useState(null)
  const [machineSettings, setMachineSettings] = useState({})
  const [previousMachineSettings, setPreviousMachineSettings] = useState(null)

  // Foto en video van de oefening. Staan in de tabel `exercises`; 243 van de
  // 249 oefeningen hebben een foto, video's zijn er maar een handvol — dus de
  // foto is de basis en de play-knop verschijnt alleen als er iets te spelen is.
  const [media, setMedia] = useState(null)
  const [toonVideo, setToonVideo] = useState(false)
  const [videoGroot, setVideoGroot] = useState(false)
  // Aantal geplande sets aanpassen. Zat als − en + op de oefeningkaart; daar
  // moest je uit dit scherm voor terug terwijl je hier bezig bent.
  const [setsKiezer, setSetsKiezer] = useState(false)

  // Rusttimer: na een gelogde set loopt je rusttijd, en daarna staat het
  // invoerscherm er weer. Zo hoef je tussen de sets niets aan te raken.
  //
  // De stand wordt onthouden: wie met een timer traint doet dat de hele
  // workout, niet per oefening opnieuw aanzetten.
  const [rustTimerAan, setRustTimerAan] = useState(() => timerStaatAan())
  // De klok zelf staat los van dit scherm (rustKlok.js): hij loopt door als je
  // naar een andere oefening gaat en is daar dan ook te zien.
  const rust = useRustKlokLoopt()

  // De rusttijd komt uit het schema van de coach (het veld `rust` bij de
  // oefening), tenzij de klant hem zelf heeft aangepast. Per oefening, dus
  // opnieuw bepalen als je naar een andere oefening gaat.
  const [, setRustVersie] = useState(0)   // her-render na zelf instellen (rusttijd staat in localStorage)
  const rusttijd = rusttijdVoor(exercise)

  useEffect(() => { loadExistingLogs(); laadEerdereNotities() }, [])

  // "Vorige keer" en de machine-instellingen pas als de sportschool bekend is:
  // elke sportschool heeft per oefening een eigen sheet (6 nov 2026). Wissel
  // je van zaak, dan begin je daar leeg, zodat de progressie niet mengt.
  useEffect(() => {
    if (!gymInfo.geladen) return
    loadPreviousPerformance()
    loadExercisePreference()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gymInfo.geladen, gymInfo.actiefId])

  useEffect(() => {
    let weg = false
    ExerciseService.getExerciseDetails(bibNaam(exercise))
      .then(d => { if (!weg) setMedia(d || {}) })
      .catch(e => console.error('Oefening-media laden mislukt:', e))
    return () => { weg = true }
  }, [exercise.name])

  const loadPreviousPerformance = async () => {
    if (!client?.id || !db) return
    try {
      const today = vandaag
      // Met een sportschool: alleen trainingen van díe zaak. Zonder
      // sportschool (nooit ingesteld) alles, zoals altijd.
      let vraag = db.supabase
        .from('workout_sessions').select('id, workout_date, gym_id')
        .eq('client_id', client.id).lt('workout_date', today)
      if (gymInfo.actiefId) vraag = vraag.eq('gym_id', gymInfo.actiefId)
      const { data: sessions } = await vraag
        .order('workout_date', { ascending: false }).limit(30)
      // Eerst leegmaken: na een wissel mag de sheet van de vorige zaak niet blijven staan.
      setPreviousPerformance(null)
      setEerdereKeren([])
      setPreviousMachineSettings(null)
      if (!sessions?.length) return
      const { data: progress } = await db.supabase
        .from('workout_progress').select('sets, session_id, created_at, attachment_used, machine_settings')
        .in('session_id', sessions.map(s => s.id))
        .eq('exercise_name', exercise.name)
        .order('created_at', { ascending: false }).limit(12)
      if (!progress?.length) return

      // Alleen deze sportschool (zie de vraag hierboven): 60 kg op de ene
      // legpress is niet 60 kg op de andere. Een nieuwe zaak begint leeg.
      const bijSessie = (r) => sessions.find(x => x.id === r.session_id) || null
      const bruikbaar = progress.filter(r => r.sets?.length)
      if (!bruikbaar.length) return
      const gekozen = bruikbaar[0]
      const session = bijSessie(gekozen)
      const anderGym = null

      setPreviousPerformance({
        sets: gekozen.sets,
        date: session?.workout_date || null,
        anderGym,
      })
      // Alle keren op datum, met de zaak erbij als die anders is dan nu.
      const keren = bruikbaar.map(r => {
        const sessie = bijSessie(r)
        const gymId = sessie?.gym_id || null
        const elders = gymInfo.actiefId && gymId && gymId !== gymInfo.actiefId
        return {
          sets: r.sets,
          date: sessie?.workout_date || null,
          anderGym: elders ? (gymInfo.gyms.find(g => g.id === gymId)?.naam || null) : null,
        }
      })
      setEerdereKeren(keren)
      setVergelijkIdx(Math.max(0, bruikbaar.indexOf(gekozen)))
      if (gekozen.machine_settings) setPreviousMachineSettings(gekozen.machine_settings)
    } catch (e) { console.error('Previous performance load failed:', e) }
  }

  // Wat je bij deze oefening eerder opschreef. Handig precies op het moment
  // dat je een nieuwe notitie typt: "volgende keer smallere grip" heeft geen
  // zin als je 'm pas leest nadat je klaar bent.
  const laadEerdereNotities = async () => {
    if (!client?.id || !db) return
    try {
      const today = vandaag
      const { data: sessions } = await db.supabase
        .from('workout_sessions').select('id, workout_date')
        .eq('client_id', client.id).lt('workout_date', today)
        .order('workout_date', { ascending: false }).limit(20)
      if (!sessions?.length) return

      const { data: progress } = await db.supabase
        .from('workout_progress').select('session_id, notes')
        .in('session_id', sessions.map(s => s.id))
        .eq('exercise_name', exercise.name)
        .not('notes', 'is', null)
      if (!progress?.length) return

      const datumVan = new Map(sessions.map(s => [s.id, s.workout_date]))
      // Elke sessie kan meerdere notitieregels bevatten (één per regel, zoals
      // hierboven opgeslagen). Uitsplitsen, zodat de lijst per notitie leest
      // en niet per sessie.
      const uit = []
      progress.forEach(r => {
        const datum = datumVan.get(r.session_id)
        String(r.notes).split('\n').map(t => t.trim()).filter(Boolean).forEach(tekst => {
          uit.push({ datum, tekst })
        })
      })
      uit.sort((a, b) => (b.datum || '').localeCompare(a.datum || ''))
      setEerdereNotities(uit.slice(0, 12))
    } catch (e) { console.error('Eerdere notities laden mislukt:', e) }
  }

  const loadExercisePreference = async () => {
    if (!client?.id || !db) return
    try {
      const { data } = await db.supabase
        .from('clients')
        .select('exercise_preferences')
        .eq('id', client.id)
        .single()
      const prefs = data?.exercise_preferences || {}
      const pref = prefs[exercise.name]
      if (pref?.attachment) setAttachmentUsed(pref.attachment)
      // Machine-instellingen horen bij de machine, dus bij de sportschool.
      // Bij één sportschool geldt de oude, algemene instelling nog.
      const perGym = gymInfo.actiefId ? pref?.per_gym?.[gymInfo.actiefId]?.machine_settings : null
      const algemeen = !gymInfo.actiefId || gymInfo.gyms.length <= 1 ? pref?.machine_settings : null
      setMachineSettings(perGym || algemeen || {})
    } catch (e) { console.error('Exercise preference load failed:', e) }
  }

  const saveAttachmentPreference = async (attachmentId) => {
    if (!client?.id || !db) return
    try {
      const { data } = await db.supabase
        .from('clients').select('exercise_preferences').eq('id', client.id).single()
      const prefs = data?.exercise_preferences || {}
      prefs[exercise.name] = { ...prefs[exercise.name], attachment: attachmentId }
      await db.supabase.from('clients')
        .update({ exercise_preferences: prefs })
        .eq('id', client.id)
    } catch (e) { console.error('Save attachment preference failed:', e) }
  }

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = 'auto' }
  }, [])

  useEffect(() => {
    const handleEscape = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [])

  const loadExistingLogs = async () => {
    if (!client?.id || !db) { setLoading(false); return }
    try {
      const today = vandaag
      const { data: sessions } = await db.supabase.from('workout_sessions').select('id').eq('client_id', client.id).eq('workout_date', today)
      if (sessions?.length > 0) {
        const { data: progress } = await db.supabase.from('workout_progress').select('*').in('session_id', sessions.map(s => s.id)).eq('exercise_name', exercise.name).order('created_at', { ascending: true })
        if (progress?.length > 0) {
          const existingSets = []
          progress.forEach(p => { if (p.sets && Array.isArray(p.sets)) p.sets.forEach(s => existingSets.push({ weight: s.weight || 0, reps: s.reps || 0, partials: s.partials || 0, dropsets: s.dropsets || [], ...(s.snelheid ? { snelheid: s.snelheid } : {}), ...(s.rir != null ? { rir: s.rir } : {}) })) })
          setLoggedSets(existingSets)
          const lastNote = progress[progress.length - 1]?.notes
          if (lastNote) setExerciseNote(lastNote)
        }
      }
    } catch (e) { console.error('Error loading logs:', e) }
    finally { setLoading(false) }
  }

  const handleSetComplete = async (setData) => {
    // Bij het aanpassen van een set wordt de snelheid niet opnieuw gevraagd: die blijft staan.
    const snelheid = setData.snelheid || (editingIndex !== null ? loggedSets[editingIndex]?.snelheid : null)
    // Hoeveel er over was: bij een correctie blijft het eerdere antwoord staan.
    const rirSet = setData.rir ?? (editingIndex !== null ? loggedSets[editingIndex]?.rir : null)
    const newSet = { weight: setData.weight, reps: setData.reps, partials: setData.partials || 0, dropsets: setData.dropsets || [], ...(snelheid ? { snelheid } : {}), ...(rirSet != null ? { rir: rirSet } : {}) }
    let newSets

    if (editingIndex !== null) {
      // ✅ Bestaande set updaten
      newSets = loggedSets.map((s, i) => i === editingIndex ? newSet : s)
      setEditingIndex(null)
    } else {
      // Nieuwe set toevoegen
      newSets = [...loggedSets, newSet]
    }

    setLoggedSets(newSets)
    setShowWizard(false)
    // Rusttimer starten vóór het opslaan: dat is een netwerkrondje, en die
    // seconden horen bij je rust en niet bij het wachten op de server.
    // Niet na een correctie van een bestaande set — dan rust je niet.
    if (rustTimerAan && editingIndex === null) startRustKlok({ oefening: exercise.name, sec: rusttijd.sec, bron: rusttijd.bron, exercise })
    await saveToDatabase(newSets)
    if (navigator.vibrate) navigator.vibrate([30, 50, 30])
    // Bouwfase: laatste geplande set gelogd → hoe zwaar voelde deze oefening?
    const vraagFeedback = bfAan && editingIndex === null && !oefFeedback && newSets.length >= plannedSetCount(exercise)
    if (vraagFeedback) setFbOpen('oefening')
    // Laatste geplande set gelogd: door naar de volgende oefening (9 nov 2026).
    // Werkt ook zonder rusttimer (12 nov 2026). Precies gelijk, zodat een extra
    // set je niet wegstuurt. Met een feedbackvraag open wachten we tot die dicht is.
    if (onVolgendeOefening && editingIndex === null && newSets.length === plannedSetCount(exercise)) {
      if (vraagFeedback) naFeedbackVerder.current = true
      else onVolgendeOefening()
    }
  }

  // De lus: timer op nul → invoerscherm voor de volgende set. Stopt vanzelf
  // zodra het geplande aantal sets erin staat; doorgaan kan altijd met de
  // knop, maar de app moet niet blijven duwen.
  const volgendeSet = () => {
    stopRustKlok()
    // Doorgestuurd naar deze oefening en de rust is om: de eerste set loopt
    // via startSet, zodat de herstel- en opwarmvraag niet wegvallen.
    if (loggedSets.length === 0) { startSet(); return }
    const gepland = parseInt(exercise.sets, 10)
    // De schakelaar blijft aan: die geldt voor de hele workout, en anders is de
    // timer bij de volgende oefening weg.
    if (Number.isFinite(gepland) && loggedSets.length >= gepland) return
    setEditingIndex(null)
    setShowWizard(true)
  }

  // Puur een aan/uit-schakelaar. Aanzetten opende eerst meteen het
  // invoerscherm; dan kun je hem niet vooraf aanzetten zonder ook direct te
  // moeten loggen. Nu bepaalt de stand alleen of de klok na een set gaat
  // lopen — loggen doe je met de knop ernaast.
  const wisselRustTimer = () => {
    const nieuw = !rustTimerAan
    setRustTimerAan(nieuw)
    bewaarTimerAan(nieuw)
    if (!nieuw) stopRustKlok()   // uitzetten stopt ook een lopende rust
  }

  // ✅ Nieuwe handler: start edit mode voor bestaande set
  const handleEditSet = (index) => {
    setEditingIndex(index)
    setShowWizard(true)
  }

  const handleDropsetSave = async (dropsetData) => {
    const newSets = [...loggedSets]
    if (!newSets[dropsetIndex].dropsets) newSets[dropsetIndex].dropsets = []
    newSets[dropsetIndex].dropsets.push(dropsetData)
    setLoggedSets(newSets)
    setDropsetIndex(null)
    await saveToDatabase(newSets)
    if (navigator.vibrate) navigator.vibrate([30, 50, 30])
  }

  const handleDeleteSet = async (index) => {
    const newSets = loggedSets.filter((_, i) => i !== index)
    setLoggedSets(newSets)
    await saveToDatabase(newSets)
  }

  // `notitie` expliciet meegeven waar het om de notitie gaat: setState is
  // asynchroon, dus vlak na een setExerciseNote staat de oude tekst nog in de
  // state en zou die worden opgeslagen.
  // Een nieuwe set beginnen. Is dit je eerste set van deze oefening vandaag,
  // dan komt eerst de opwarmvraag ertussen. Twee knoppen leiden hierheen (de
  // lege setregel en de grote knop eronder), dus dat moet op één plek staan —
  // anders is de ene ingang wel beveiligd en de andere niet.
  const startSet = () => {
    setEditingIndex(null)
    // Bouwfase: eerste set van de eerste oefening van deze spiergroep vandaag →
    // eerst "Voel je je borst nog van vorige workout?". Eén keer per scherm.
    if (bfAan && loggedSets.length === 0 && spier && !fbDag.herstel[spier] && !herstelGehad.current) {
      herstelGehad.current = true
      setFbOpen('herstel')
      return
    }
    if (loggedSets.length === 0 && isOpwarmPromptAan() && !isOpgewarmd(exercise.name)) {
      setPoortOpen(true)
      return
    }
    setShowWizard(true)
  }

  const saveToDatabase = async (sets, notitie = exerciseNote) => {
    if (!client?.id || !db) return
    setSaving(true)
    try {
      const setsData = sets.map(s => ({ weight: s.weight, reps: s.reps, partials: s.partials || 0, dropsets: s.dropsets || [], ...(s.snelheid ? { snelheid: s.snelheid } : {}), ...(s.rir != null ? { rir: s.rir } : {}) }))
      const progress = await db.saveQuickWorkoutLog(client.id, exercise.name, setsData, notitie || null, vandaag)

      console.log('💾 progress id:', progress?.id, '| attachment:', attachmentUsed, '| settings:', machineSettings)

      // Sla attachment en machine settings op via het progress id
      if (progress?.id && (attachmentUsed || Object.values(machineSettings).some(v => v))) {
        const { error } = await db.supabase.from('workout_progress')
          .update({
            attachment_used: attachmentUsed || null,
            machine_settings: Object.values(machineSettings).some(v => v) ? machineSettings : null
          })
          .eq('id', progress.id)
        if (error) console.error('❌ Attachment/settings save failed:', error)
        else console.log('✅ Attachment + settings opgeslagen')
      } else {
        console.log('⚠️ Geen attachment/settings om op te slaan — attachment:', attachmentUsed, '| progress.id:', progress?.id)
      }

      // Pas hier, na een geslaagde schrijfactie: bij een fout heeft de grafiek
      // niets nieuws op te halen en zou hij alleen maar knipperen.
      setGrafiekVersie(v => v + 1)
    } catch (e) { console.error('❌ Save failed:', e) }
    finally { setSaving(false) }
  }

  // Notities stapelen in plaats van overschrijven. Ze staan in één tekstveld
  // (workout_progress.notes), één per regel met de datum ervoor. Geen JSON:
  // dan leest de coach er straks accolades in plaats van zinnen.
  const bewaarNotitie = async () => {
    const tekst = nieuweNotitie.trim()
    if (!tekst || saving) return
    const datum = new Date().toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
    const regel = `${datum} · ${tekst}`
    const nieuw = exerciseNote ? `${exerciseNote}\n${regel}` : regel
    setExerciseNote(nieuw)
    setNieuweNotitie('')
    await saveToDatabase(loggedSets, nieuw)
  }

  // Elke regel is een notitie. Oude notities van vóór deze wijziging staan er
  // zonder datum in; die tonen we gewoon zoals ze zijn.
  const notities = (exerciseNote || '')
    .split('\n')
    .map(r => r.trim())
    .filter(Boolean)
    .reverse()

  const saveMachineSettings = async (settings) => {
    if (!client?.id || !db) return
    try {
      // Sla altijd op in exercise_preferences (persistent, ook zonder workout_progress)
      const { data } = await db.supabase
        .from('clients').select('exercise_preferences').eq('id', client.id).single()
      const prefs = data?.exercise_preferences || {}
      // machine_settings blijft ook algemeen staan: oudere app-versies lezen die.
      const huidig = prefs[exercise.name] || {}
      prefs[exercise.name] = {
        ...huidig,
        machine_settings: settings,
        ...(gymInfo.actiefId ? { per_gym: { ...(huidig.per_gym || {}), [gymInfo.actiefId]: { machine_settings: settings } } } : {}),
      }
      await db.supabase.from('clients').update({ exercise_preferences: prefs }).eq('id', client.id)

      // Ook opslaan in workout_progress als die al bestaat vandaag
      const today = vandaag
      const { data: sessions } = await db.supabase
        .from('workout_sessions').select('id').eq('client_id', client.id).eq('workout_date', today)
      if (sessions?.length) {
        await db.supabase.from('workout_progress')
          .update({ machine_settings: Object.values(settings).some(v => v) ? settings : null })
          .in('session_id', sessions.map(s => s.id))
          .eq('exercise_name', exercise.name)
      }
    } catch (e) { console.error('❌ Machine settings save failed:', e) }
  }


  // Twee sets van twaalf of meer: dan is het gewicht te licht geworden. De
  // vraag naar de uitvoering staat er bewust bij — twaalf slordige reps zijn
  // geen reden om te verzwaren.
  const krap = isMobile && bfAan // drie pillen onder Set toevoegen op een telefoon
  const tipZwaarder = !power && !rustig && loggedSets.filter(s => (Number(s?.reps) || 0) >= 12).length >= 2

  const lastSet = loggedSets.length > 0 ? loggedSets[loggedSets.length - 1] : null
  const editingSet = editingIndex !== null ? loggedSets[editingIndex] : null
  // RIR-progressie: voorstel per set vanuit de vorige keer. Staat vooringevuld
  // in het invoerscherm; wijkt de klant af van het gewicht, dan volgt de rest
  // zijn eigen laatste set.
  const rirVorigeWaarde = besteSet(previousPerformance?.sets)?.rir ?? rirVorige?.rir ?? null
  // Wat vandaag per set is ingevuld, als één getal voor de coach (gemiddelde).
  const rirVandaag = (() => {
    const l = loggedSets.map(x => x?.rir).filter(x => x != null)
    return l.length ? Math.round(l.reduce((a, b) => a + Number(b), 0) / l.length) : null
  })()
  const rirPlan = rirDoel != null
    ? rirVoorstelSets({ sets: previousPerformance?.sets, rirVorige: rirVorigeWaarde, doel: rirDoel, bereik: repBereik(exercise.reps), stap: eenheid === 'lb' ? 2.26796 : 2.5 })
    : null
  const planSet = (i) => (rirPlan?.sets?.length ? rirPlan.sets[Math.min(i, rirPlan.sets.length - 1)] : null)
  const volgendePlan = (() => {
    const nu = planSet(loggedSets.length)
    if (!nu || editingIndex !== null) return null
    const vorigePlan = loggedSets.length ? planSet(loggedSets.length - 1) : null
    return !lastSet || !vorigePlan || Number(lastSet.weight) === Number(vorigePlan.weight) ? nu : null
  })()

  // Alleen een play-knop bij een video die ook echt speelt. In `exercises`
  // staat bij 241 van de 249 oefeningen alleen een YouTube-zóéklink als
  // fallback ("results?search_query=..."); die is niet embedbaar en levert een
  // scherm met een externe knop op. Een grote play-knop op de foto belooft dan
  // iets wat er niet is. De zoeklink blijft bereikbaar via de info-knop op de
  // oefeningkaart.
  // De coachvideo gaat vóór; anders de fallback. Bij 241 van de 249 oefeningen
  // is die fallback een YouTube-zóéklink en geen filmpje — die kan niet in een
  // iframe, dus daar opent de knop YouTube meteen in een nieuw tabblad.
  // De video van het schema-item gaat voor: dat is wat de coach bij déze
  // oefening in dit plan heeft gezet.
  const videoBron = exercise.video_url || media?.video_url || media?.fallback_video_url || null
  // Shorts zijn staand (9:16). In de liggende fotostrook werd zo'n video tot
  // een streepje geperst — dat is wat je zag toen je op play drukte.
  const isShort = !!videoBron && /youtube\.com\/shorts\//.test(videoBron)
  const videoEmbed = embedUrl(videoBron)
  const heeftVideo = !!videoBron
  // Het beeld boven het scherm. Een eigen thumbnail van de coach gaat voor,
  // dan de foto uit de oefeningtabel, en anders leiden we 'm af uit de
  // YouTube-link. Een thumbnail invullen is dus nergens verplicht — vroeger
  // verdween bij een oefening zonder foto het hele blok, play-knop en al.
  // Volgorde en ibb-filter uit oefeningFoto; OefeningThumb schuift bij een
  // laadfout door en toont anders een halter.
  const posters = bruikbareFotos([...fotoKandidaten(exercise, media), youtubeThumb(videoBron)])
  const poster = posters[0] || null

  // Spiergroep uit het schema (week_structure noemt het primairSpieren),
  // anders uit de oefeningtabel (daar heet de kolom primair_spieren).
  const spiergroep = exercise.primairSpieren || media?.primair_spieren || null

  // Hoeveel sets er op het programma staan. Uit het schema; anders evenveel
  // als vorige keer, en anders één — dan staat er tenminste één regel klaar.
  const geplandeSets = (() => {
    const uitPlan = parseInt(exercise.sets, 10)
    if (Number.isFinite(uitPlan) && uitPlan > 0) return uitPlan
    return previousPerformance?.sets?.length || 1
  })()

  const speelVideo = () => {
    if (videoEmbed) { setToonVideo(true); return }
    // Geen tussenscherm dat uitlegt dat je naar een externe maker gaat: je
    // tikt op play omdat je een filmpje wilt zien, niet om dat te lezen.
    window.open(videoBron, '_blank', 'noopener,noreferrer')
  }
  const wizardActive = showWizard && dropsetIndex === null
  const dropsetActive = dropsetIndex !== null && !showWizard

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, height: '100dvh', background: '#0a0a0a', zIndex: 10000, display: 'flex', flexDirection: 'column', animation: 'fadeIn 0.25s ease' }}>
      {/* Gouden top streep */}
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '2px', background: 'linear-gradient(90deg, transparent 0%, rgba(255,215,0,0.55) 50%, transparent 100%)', zIndex: 1 }} />

      {/* HEADER — foto van de oefening, titel eronder.
          Een naam als "Cable Rear Delt Flies" zegt niet iedereen iets; een
          foto wel. De sluit-knop en de video liggen op de foto, zodat de
          titelregel alleen tekst is. */}
      <div style={{ flexShrink: 0, borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        {(poster || heeftVideo) && (
          <div style={{
            position: 'relative', width: '100%',
            // Tijdens het afspelen krijgt het vak de vorm van de video: staand
            // voor een short, breedbeeld voor een gewone. Anders blijft het de
            // fotostrook.
            height: toonVideo ? undefined : (isMobile ? 168 : 210),
            aspectRatio: toonVideo ? (isShort ? '9 / 16' : '16 / 9') : undefined,
            maxHeight: toonVideo ? '62vh' : undefined,
            background: '#000',
            marginTop: 'env(safe-area-inset-top, 0px)',
            display: toonVideo ? 'flex' : 'block',
            alignItems: 'center', justifyContent: 'center',
          }}>
            {/* De video speelt in de foto zelf. Voorheen opende dit een apart
                infoscherm bovenop het log-scherm; dat had drie tabbladen
                waarvan er één generieke tips toonde die voor elke oefening
                gelijk waren. Alles wat je hier nodig hebt staat nu in dit
                scherm. */}
            {toonVideo && videoEmbed ? (
              <iframe
                referrerPolicy="strict-origin-when-cross-origin"
                src={videoEmbed}
                title={exercise.name}
                allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="oefening-video"
                // Geen eigen verhouding op de iframe: die zit op het vak
                // eromheen. Stond hij hier ook, dan bleven aspect-ratio en
                // max-height gelden zodra YouTube volledig scherm vraagt —
                // inline stijl wint van de browserstijl voor :fullscreen — en
                // kreeg je een zwarte speler met alleen de knoppen.
                style={{ width: '100%', height: '100%', border: 'none', display: 'block', background: '#000' }}
              />
            ) : poster ? (
              <OefeningThumb bronnen={posters} naam={exercise.name} style={{ width: '100%', height: '100%', background: '#000' }} />
            ) : (
              // Geen plaatje, wel een filmpje: een rustig vlak waar de
              // play-knop op staat. Beter dan niets tonen.
              <div style={{
                width: '100%', height: '100%',
                background: 'linear-gradient(135deg, #171717 0%, #0a0a0a 100%)',
              }} />
            )}
            {/* Verloop naar beneden zodat de titel eronder niet tegen een
                harde rand aan komt te staan. */}
            {!toonVideo && <div style={{
              position: 'absolute', inset: 0, pointerEvents: 'none',
              background: 'linear-gradient(180deg, rgba(10,10,10,0.18) 0%, rgba(10,10,10,0) 30%, rgba(10,10,10,0.55) 100%)',
            }} />}
            {heeftVideo && !toonVideo && (
              <button
                onClick={speelVideo}
                aria-label="Bekijk de video"
                // Alleen het gouden driehoekje, geen cirkel eromheen (Kersten,
                // 3 okt 2026). De knop zelf blijft 64px groot voor de duim; de
                // schaduw houdt 'm leesbaar op een lichte foto.
                style={{
                  position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)',
                  width: 64, height: 64, padding: 0,
                  background: 'transparent', border: 'none', color: '#FFD700',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                  filter: 'drop-shadow(0 2px 10px rgba(0,0,0,0.6))',
                }}
              >
                <Play size={40} strokeWidth={0} fill="#FFD700" style={{ marginLeft: 4 }} />
              </button>
            )}
            {/* Twee knoppen tijdens het afspelen: terug naar de foto, of het
                hele scherm dicht. Eén kruisje deed allebei en dan weet je niet
                wat er gebeurt als je 'm indrukt. */}
            {/* Verkleinen staat rechtsonder in het beeld en niet bovenin: daar
                zit de eigen knoppenrij van YouTube, en twee pijltjes naast
                elkaar die het tegenovergestelde doen leest niet. */}
            {toonVideo && <RustKlokPil style={{ bottom: 12, left: '50%', transform: 'translateX(-50%)' }} />}

            {toonVideo && (
              <button
                onClick={() => setToonVideo(false)}
                aria-label="Video verkleinen"
                title="Terug naar de foto"
                style={{
                  position: 'absolute', bottom: 12, right: 12,
                  display: 'flex', alignItems: 'center', gap: 6,
                  height: 38, padding: '0 0.75rem', borderRadius: 12,
                  background: '#fff', border: '1px solid #fff', color: '#0a0a0a',
                  fontSize: '0.78rem', fontWeight: 900, fontFamily: 'inherit',
                  cursor: 'pointer', boxShadow: '0 6px 18px rgba(0,0,0,0.5)',
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                }}
              >
                <Minimize2 size={15} strokeWidth={2.8} />
                Verklein
              </button>
            )}

            {toonVideo && (
              <button
                onClick={() => setVideoGroot(true)}
                aria-label="Video op volledig scherm"
                title="Volledig scherm"
                style={{
                  position: 'absolute', bottom: 12, left: 12,
                  display: 'flex', alignItems: 'center', gap: 6,
                  height: 38, padding: '0 0.75rem', borderRadius: 12,
                  background: '#fff', border: '1px solid #fff', color: '#0a0a0a',
                  fontSize: '0.78rem', fontWeight: 900, fontFamily: 'inherit',
                  cursor: 'pointer', boxShadow: '0 6px 18px rgba(0,0,0,0.5)',
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                }}
              >
                <Maximize2 size={15} strokeWidth={2.8} />
                Groot
              </button>
            )}

            <div style={{ position: 'absolute', top: 10, right: 10, display: 'flex', gap: 8 }}>
              <button onClick={onClose} aria-label="Sluit" title="Oefening sluiten" style={{
                width: 40, height: 40, borderRadius: 12,
                background: 'rgba(10,10,10,0.7)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
                border: '1px solid rgba(255,255,255,0.15)', color: '#fff',
                display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}>
                <X size={18} strokeWidth={2.4} />
              </button>
            </div>
          </div>
        )}

        {/* Eén blok in plaats van twee kolommen met een haarlijn: titel, de
            cijfers, en daaronder waarmee je traint. De 60/40-indeling kostte
            de rechterkolom breedte terwijl er onder de cijfers ruimte over
            was. */}
        <div style={{
          padding: isMobile ? '1.4rem 1rem 1.5rem' : '1.6rem 1.5rem 1.7rem',
          paddingTop: media?.image_url
            ? (isMobile ? '1.4rem' : '1.6rem')
            : `calc(env(safe-area-inset-top, 0px) + ${isMobile ? '1.4rem' : '1.6rem'})`,
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              {/* Naam met de spiergroep erachter. Bij "Machine Row" of "Pec
                  Deck" is dat niet vanzelfsprekend, en het staat al in het
                  schema — alleen nergens waar je het tijdens het loggen ziet. */}
              <h2 style={{
                fontSize: isMobile ? '1.1rem' : '1.3rem', fontWeight: 900, color: '#fff', margin: 0,
                letterSpacing: '-0.025em', lineHeight: 1.2, wordBreak: 'break-word',
              }}>
                {exercise.name}
                {spiergroep && (
                  <span style={{
                    display: 'inline-block', verticalAlign: 'middle',
                    marginLeft: 8, padding: '3px 8px', borderRadius: 6,
                    background: '#FFD700', color: '#0a0a0a',
                    fontSize: '0.56rem', fontWeight: 900,
                    textTransform: 'uppercase', letterSpacing: '0.06em',
                    whiteSpace: 'nowrap',
                  }}>
                    {spiergroep}
                  </span>
                )}
              </h2>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.35rem', fontSize: isMobile ? '0.95rem' : '1.05rem', fontWeight: 900 }}>
                <span style={{ color: '#fff' }}>
                  {/* Het geplande aantal is aanklikbaar: doe je er vandaag een
                      minder of meer, dan zet je dat hier bij en klopt
                      "voltooid" weer. */}
                  <button
                    onClick={() => onSetsWijzigen && setSetsKiezer(true)}
                    disabled={!onSetsWijzigen}
                    title={onSetsWijzigen ? 'Aantal sets aanpassen' : undefined}
                    style={{
                      background: 'transparent', border: 'none', padding: 0, margin: 0,
                      color: 'inherit', font: 'inherit', letterSpacing: 'inherit',
                      cursor: onSetsWijzigen ? 'pointer' : 'default',
                      borderBottom: onSetsWijzigen ? '1.5px dotted rgba(255,255,255,0.35)' : 'none',
                      touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                    }}
                  >
                    {loggedSets.length}/{exercise.sets}
                  </button>
                  <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.78em', fontWeight: 800 }}> sets</span>
                  <span style={{ color: 'rgba(255,255,255,0.25)' }}> · </span>
                  {exercise.reps}<span style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.78em', fontWeight: 800 }}> reps</span>
                  <span style={{ color: 'rgba(255,255,255,0.25)' }}> · </span>
                  {Math.floor(rusttijd.sec / 60)}:{String(rusttijd.sec % 60).padStart(2, '0')}
                  <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.78em', fontWeight: 800 }}> rust</span>
                </span>
                {saving && <span style={{ color: '#FFD700', fontSize: '0.62em', fontWeight: 800 }}>opslaan…</span>}
                {!saving && loggedSets.length > 0 && <Check size={13} strokeWidth={3.2} color="#10b981" />}
                {editingIndex !== null && <span style={{ color: '#FFD700', fontSize: '0.62em', fontWeight: 800 }}>set {editingIndex + 1}</span>}
              </div>
            </div>
            {/* Zonder beeld staat de sluit-knop hier, anders ligt hij op de foto. */}
            {!(poster || heeftVideo) && (
              <button onClick={onClose} aria-label="Sluit" style={{ width: 44, height: 44, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0, touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
                <X size={isMobile ? 18 : 20} strokeWidth={2.4} />
              </button>
            )}
          </div>

          {/* Materiaal en instellingen naast elkaar onder de cijfers, elk de
              helft van de breedte. */}
          <div style={{ display: 'flex', gap: isMobile ? '0.8rem' : '1.2rem', marginTop: '0.7rem' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <AttachmentSelector
                compact
                suggested={exercise.suggested_attachment}
                value={attachmentUsed}
                onChange={(id) => { setAttachmentUsed(id); saveAttachmentPreference(id) }}
                isMobile={isMobile}
                exerciseName={exercise.name}
              />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <MachineSettings
                compact
                value={machineSettings}
                onChange={(v) => { setMachineSettings(v); saveMachineSettings(v) }}
                previousSettings={previousMachineSettings}
                isMobile={isMobile}
                onSave={saveMachineSettings}
              />
            </div>
          </div>
        </div>
      </div>

      {/* CONTENT */}
      <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4rem 0' }}>
            <div style={{ width: '16px', height: '16px', border: '2px solid rgba(255,255,255,0.15)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
          </div>
        ) : (
          <>
            {/* Deload of proberen: wat de bedoeling is, bovenaan. */}
            {rustig && (
              <div style={{ margin: isMobile ? '0.8rem 0.9rem 0.2rem' : '1rem 1.25rem 0.3rem', padding: isMobile ? '0.75rem 0.85rem' : '0.85rem 1rem', background: 'rgba(255,255,255,0.05)', borderRadius: 12 }}>
                <div style={{ fontSize: isMobile ? '0.66rem' : '0.7rem', fontWeight: 900, color: exercise.probeer ? '#fff' : '#f59e0b', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 6 }}>
                  {exercise.probeer ? 'Nieuw om te proberen' : 'Deload week'}
                </div>
                <div style={{ fontSize: isMobile ? '0.86rem' : '0.9rem', fontWeight: 700, color: '#fff', lineHeight: 1.45 }}>
                  {exercise.probeer
                    ? (String(exercise.notes || '').trim() || 'Test deze oefening rustig met licht gewicht. Het gaat om het gevoel, niet om de prestatie.')
                    : 'Helft van je normale gewicht. Moet makkelijk voelen.'}
                </div>
                {exercise.probeer && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    {[['probeer_ja', 'Wil ik in mijn volgende fase'], ['probeer_nee', 'Liever niet']].map(([id, label]) => (
                      <button key={id} type="button" onClick={async () => {
                        setProbeerKeuze(id)
                        try {
                          await bewaarFeedback(db.supabase, { client_id: client.id, soort: 'oefening', fase_id: bouwfase.fase?.id || null, oefening: exercise.name, spiergroep: spier || null, score: null, gevoel: id, opmerking: null })
                        } catch (e) { console.warn('Keuze niet bewaard:', e?.message); setProbeerKeuze(null) }
                      }} style={{
                        flex: 1, minHeight: 40, padding: '0 0.5rem', borderRadius: 10, fontFamily: 'inherit', fontSize: isMobile ? '0.76rem' : '0.8rem', fontWeight: 900, cursor: 'pointer',
                        background: probeerKeuze === id ? '#fff' : 'transparent', color: probeerKeuze === id ? '#000' : '#fff',
                        border: `1px solid ${probeerKeuze === id ? '#fff' : 'rgba(255,255,255,0.2)'}`, touchAction: 'manipulation',
                      }}>{label}</button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {/* Power: uitleg bovenaan, elke keer dat je de oefening opent. */}
            {power && (
              <div style={{ margin: isMobile ? '0.8rem 0.9rem 0.2rem' : '1rem 1.25rem 0.3rem', padding: isMobile ? '0.75rem 0.85rem' : '0.85rem 1rem', background: 'rgba(255,255,255,0.05)', borderRadius: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: isMobile ? '0.66rem' : '0.7rem', fontWeight: 900, color: '#fff', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 6 }}>
                  <Zap size={13} strokeWidth={2.8} /> Power
                </div>
                {String(exercise.notes || '').trim() && (
                  <div style={{ fontSize: isMobile ? '0.86rem' : '0.9rem', fontWeight: 800, color: '#fff', lineHeight: 1.45, marginBottom: 6, whiteSpace: 'pre-wrap' }}>{String(exercise.notes).trim()}</div>
                )}
                {/* Adviesgewicht: 30 tot 50% van de geschatte 1RM, afgerond op een schijf. */}
                {(() => {
                  const stap = eenheid === 'lb' ? 5 : 2.5
                  const rond = (kg) => Math.max(stap, Math.round(vanKg(kg, eenheid) / stap) * stap)
                  const EHP = eenheidLabel(eenheid)
                  return (
                    <div style={{ fontSize: isMobile ? '0.86rem' : '0.9rem', fontWeight: 800, color: '#fff', lineHeight: 1.45, marginBottom: 6 }}>
                      {max1RM
                        ? <>Pak {rond(max1RM * POWER_PCT[0])} tot {rond(max1RM * POWER_PCT[1])}{EHP}<span style={{ fontWeight: 600, color: 'rgba(255,255,255,0.6)' }}> · 30 tot 50% van je geschatte max van {Math.round(vanKg(max1RM, eenheid))}{EHP}</span></>
                        : <>Pak 30 tot 50% van je max<span style={{ fontWeight: 600, color: 'rgba(255,255,255,0.6)' }}> · nog geen max bekend voor deze oefening: kies een gewicht dat je 2 tot 4 keer echt snel kan bewegen</span></>}
                    </div>
                  )
                })()}
                {POWER_UITLEG.map(regel => (
                  <div key={regel} style={{ display: 'flex', gap: 7, fontSize: isMobile ? '0.78rem' : '0.82rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', lineHeight: 1.45 }}>
                    <span aria-hidden style={{ color: '#10b981', fontWeight: 900, flexShrink: 0 }}>→</span><span>{regel}</span>
                  </div>
                ))}
              </div>
            )}
            {/* RIR-progressie: het doel van deze week en een voorstel om het te halen. */}
            {rirDoel != null && (() => {
              const v = rirPlan
              const vorigeSet = rirPlan?.beste
              const zelfdeGewicht = v && v.sets.every(x => x.weight === v.sets[0].weight)
              const EHP = eenheidLabel(eenheid)
              const toonKg = (kg) => String(Math.round(vanKg(kg, eenheid) * 10) / 10).replace('.', ',')
              return (
                <div style={{ margin: isMobile ? '0.8rem 0.9rem 0.2rem' : '1rem 1.25rem 0.3rem', padding: isMobile ? '0.75rem 0.85rem' : '0.85rem 1rem', background: 'rgba(255,255,255,0.05)', borderRadius: 12 }}>
                  <div style={{ fontSize: isMobile ? '0.66rem' : '0.7rem', fontWeight: 900, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>
                    Week {bouwfase.stand.week} van {bouwfase.stand.weken} · RIR {rirLabel(rirDoel)}
                  </div>
                  <div style={{ fontSize: isMobile ? '1.05rem' : '1.15rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em', lineHeight: 1.25 }}>{rirTekst(rirDoel)}</div>
                  {v ? (
                    <div style={{ fontSize: isMobile ? '0.84rem' : '0.88rem', fontWeight: 800, color: '#10b981', lineHeight: 1.45, marginTop: 4 }}>
                      Voorstel: {zelfdeGewicht
                        ? (v.sets[0].weight ? `${toonKg(v.sets[0].weight)}${EHP} × ${v.sets.map(x => x.reps).join(' · ')}` : `${v.sets.map(x => x.reps).join(' · ')} herhalingen`)
                        : v.sets.map(x => `${toonKg(x.weight)} × ${x.reps}`).join(' · ')}
                      <span style={{ fontWeight: 600, color: 'rgba(255,255,255,0.55)' }}>
                        {' '}· vorige keer {vorigeSet.weight ? `${toonKg(vorigeSet.weight)} × ${vorigeSet.reps}` : `${vorigeSet.reps}`} met {rirLabel(rirVorigeWaarde)} over
                      </span>
                    </div>
                  ) : (
                    <div style={{ fontSize: isMobile ? '0.78rem' : '0.82rem', fontWeight: 600, color: 'rgba(255,255,255,0.6)', lineHeight: 1.45, marginTop: 4 }}>
                      Kies een gewicht waarmee je dat haalt. Na elke set vraag ik hoeveel je over had; vanaf de volgende keer staat hier een voorstel per set, al ingevuld.
                    </div>
                  )}
                  <div style={{ fontSize: isMobile ? '0.72rem' : '0.76rem', fontWeight: 600, color: 'rgba(255,255,255,0.4)', lineHeight: 1.4, marginTop: 4 }}>
                    RIR = reps in reserve: nette herhalingen die je nog had kunnen doen.
                  </div>
                </div>
              )
            })()}
            {/* ── VORIGE PRESTATIES ── */}

            {/* Zwevende actieknoppen, direct onder de vorige sessie. Stonden
                onderaan het scherm; met een paar sets erin scrolde je heen en
                weer tussen wat je net logde en de knop om verder te gaan. */}


            {/* Wat je vandaag logde staat bovenaan, direct onder je vorige
                sessie: daar kijk je naar terwijl je bezig bent. De knop om
                te loggen staat eronder, en wat je af en toe opzoekt weer
                daaronder. */}
            {/* Tabel: links het setnummer, dan wat je vandaag deed en wat je
                vorige keer deed op precies dezelfde set. De datum staat als
                kolomkop, zodat het losse "vorige sessie"-blok in de kop weg
                kon — dezelfde cijfers stonden er twee keer. */}
            {/* De set-tabel: één zijwaarts scrollende strook (zie TabelRij).
                Vastklikken per kolom; de kolom die naast Vandaag staat is de
                vergelijking. scroll-padding = de vastgeplakte linkerkant,
                anders klikt een kolom vast ónder Set + Vandaag. */}
            {(() => {
              const kolommen = eerdereKeren.length ? eerdereKeren : [{ sets: [], date: null }]
              const zij = tabelZij(isMobile)
              return (
            <div
              ref={tabelRef}
              className="set-tabel"
              onScroll={(e) => {
                const i = Math.round(e.currentTarget.scrollLeft / TABEL.eerder)
                const nieuw = Math.max(0, Math.min(kolommen.length - 1, i))
                if (nieuw !== vergelijkIdx) setVergelijkIdx(nieuw)
              }}
              style={{
                overflowX: 'auto', overflowY: 'hidden', WebkitOverflowScrolling: 'touch',
                scrollSnapType: 'x mandatory', scrollPaddingLeft: zij + TABEL.set + TABEL.vandaag,
                scrollbarWidth: 'none', overscrollBehaviorX: 'contain',
              }}
            >
              <TabelRij
                kop
                isMobile={isMobile}
                actief={vergelijkIdx}
                breedte={tabelBreedte}
                links={[
                  <span />,
                  <span style={{ fontSize: '0.62rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#FFD700' }}>Vandaag</span>,
                ]}
                eerder={kolommen.map((k, i) => (
                  <span style={{
                    display: 'block', fontSize: '0.62rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.07em',
                    color: i === vergelijkIdx ? 'rgba(255,215,0,0.85)' : 'rgba(255,215,0,0.45)', whiteSpace: 'nowrap',
                  }}>
                    {k.date
                      ? new Date(`${String(k.date).slice(0, 10)}T00:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
                      : 'vorige'}
                    {/* Komt een training van een andere zaak, dan hoort dat
                        erbij te staan: een ander apparaat weegt anders. */}
                    {k.anderGym && (
                      <span style={{ display: 'block', marginTop: 1, fontSize: '0.88em', fontWeight: 800, color: 'rgba(255,255,255,0.35)', textTransform: 'none', letterSpacing: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {k.anderGym}
                      </span>
                    )}
                  </span>
                ))}
                rechts={kolommen.length > 1 ? (
                  <span style={{ fontSize: '0.58rem', fontWeight: 800, color: 'rgba(255,255,255,0.3)', whiteSpace: 'nowrap' }}>
                    {vergelijkIdx + 1}/{kolommen.length}
                  </span>
                ) : null}
              />

            {/* Eén regel tussen de kop en set 1 (12 nov 2026, Kersten: het gele
                vak onder de tabel was lelijk). Sticky links, zodat hij blijft
                staan als de tabel zijwaarts schuift; begint onder Vandaag. */}
            {tipZwaarder && (
              <div style={{
                position: 'sticky', left: 0, width: 'max-content', maxWidth: '100%',
                display: 'flex', alignItems: 'center', gap: 6,
                padding: `0.3rem 0.5rem 0 ${zij + TABEL.set}px`, marginBottom: -3,
                fontSize: isMobile ? '0.72rem' : '0.76rem', fontWeight: 800,
                color: '#FFD700', letterSpacing: '-0.01em', whiteSpace: 'nowrap',
              }}>
                <TrendingUp size={13} strokeWidth={2.6} style={{ flexShrink: 0 }} />
                Je kan omhoog in gewicht
              </div>
            )}

            {Array.from({ length: Math.max(loggedSets.length, geplandeSets) }, (_, i) => {
              const set = loggedSets[i]
              const eerder = kolommen.map(k => k.sets?.[i] || null)
              return set ? (
                <LoggedSetRow key={i} set={set} index={i}
                  eerder={eerder} actief={vergelijkIdx} breedte={tabelBreedte}
                  onAddDropset={(idx) => { setDropsetIndex(idx); setShowWizard(false) }}
                  onEdit={handleEditSet}
                  onDelete={handleDeleteSet}
                  isMobile={isMobile}
                  eenheid={eenheid}
                />
              ) : (
                <LegeSetRow key={i} index={i} eerder={eerder} actief={vergelijkIdx} breedte={tabelBreedte} isMobile={isMobile} eenheid={eenheid}
                  onClick={startSet}
                />
              )
            })}
            </div>
              )
            })()}

            {/* Tijdens de rust staat de timer op de plek van de knoppen, dus
                direct onder de vorige sessie en direct bóven je gelogde sets.
                Stond onderaan het scherm; dan kijk je naar de klok terwijl de
                set die je net logde ergens erboven verschijnt. */}
            {rust && (
              <div style={{ padding: isMobile ? '0.8rem 1rem 0.2rem' : '0.9rem 1.25rem 0.3rem' }}>
                <RustTimer
                  huidigeOefening={exercise.name}
                  onStop={volgendeSet}
                  isMobile={isMobile}
                />
              </div>
            )}

            {!rust && (
              <div style={{
                display: 'flex', gap: '0.5rem',
                // En lucht tussen de tabel en de logknop.
                padding: isMobile ? '1.4rem 1rem 0.8rem' : '1.6rem 1.25rem 0.9rem',
              }}>
                <button
                  onClick={startSet}
                  style={{
                    flex: 1, minHeight: 52, padding: '0 1rem',
                    background: '#fff', border: '1px solid #fff', borderRadius: 14,
                    color: '#0a0a0a', fontSize: isMobile ? '0.88rem' : '0.95rem',
                    fontWeight: 900, letterSpacing: '-0.01em',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                    cursor: 'pointer', fontFamily: 'inherit',
                    boxShadow: '0 10px 24px rgba(0,0,0,0.45)',
                    touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                  }}
                >
                  <Plus size={isMobile ? 19 : 21} strokeWidth={2.8} />
                  Set toevoegen
                </button>

                {/* Rusttimer als schuifknop, even hoog als de knop ernaast en
                    met het label in de baan zelf. Het klokje schuift naar de
                    kant waar hij staat; de tekst gaat naar de andere kant. */}
                <button
                  onClick={wisselRustTimer}
                  role="switch"
                  aria-checked={rustTimerAan}
                  title={rustTimerAan ? 'Rusttimer staat aan' : 'Rusttimer staat uit'}
                  style={{
                    position: 'relative', flexShrink: 0,
                    width: isMobile ? 128 : 148, height: 52, padding: 0,
                    borderRadius: 999,
                    background: rustTimerAan ? '#fff' : 'transparent',
                    border: `1.5px solid ${rustTimerAan ? '#fff' : 'rgba(255,255,255,0.35)'}`,
                    cursor: 'pointer', fontFamily: 'inherit', overflow: 'hidden',
                    touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                    transition: 'background 0.18s ease, border-color 0.18s ease',
                  }}
                >
                  <span style={{
                    position: 'absolute', inset: 0,
                    display: 'flex', alignItems: 'center',
                    justifyContent: rustTimerAan ? 'flex-start' : 'flex-end',
                    paddingLeft: rustTimerAan ? 14 : 52,
                    paddingRight: rustTimerAan ? 52 : 14,
                    fontSize: isMobile ? '0.66rem' : '0.7rem', fontWeight: 900,
                    letterSpacing: '0.05em', textTransform: 'uppercase',
                    lineHeight: 1.15, textAlign: 'center',
                    color: rustTimerAan ? '#0a0a0a' : 'rgba(255,255,255,0.6)',
                  }}>
                    Rust timer
                  </span>
                  <span style={{
                    position: 'absolute', top: 4,
                    left: rustTimerAan ? (isMobile ? 128 : 148) - 4 - 42 - 3 : 4,
                    width: 42, height: 42, borderRadius: '50%',
                    background: rustTimerAan ? '#0a0a0a' : 'rgba(255,255,255,0.75)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    transition: 'left 0.2s cubic-bezier(0.4,0,0.2,1), background 0.18s ease',
                  }}>
                    <Timer size={20} strokeWidth={2.4} color={rustTimerAan ? '#fff' : '#0a0a0a'} />
                  </span>
                </button>
              </div>
            )}

            {/* Rusttijd vooraf kiezen (4 dec 2026, app-issues 46ec5b79/dda813b9): kon
                alleen tijdens het rusten met − en +, dat vonden klanten niet. Geldt
                voor deze oefening en blijft staan, net als − en +. */}
            {!rust && rustTimerAan && (
              <label style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                padding: isMobile ? '0 1rem 0.6rem' : '0 1.25rem 0.7rem',
                fontSize: '0.88rem', fontWeight: 900, color: '#fff', cursor: 'pointer',
              }}>
                <Timer size={16} strokeWidth={2.6} />
                Rust
                <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 4, padding: '0.35rem 0.7rem', border: '1px solid rgba(255,255,255,0.25)', borderRadius: 10 }}>
                  {Math.floor(rusttijd.sec / 60)}:{String(rusttijd.sec % 60).padStart(2, '0')}
                  <ChevronDown size={15} strokeWidth={2.8} />
                  <select
                    aria-label="Rusttijd voor deze oefening"
                    value={rusttijd.sec}
                    onChange={(e) => { bewaarRusttijd(exercise.name, Number(e.target.value)); setRustVersie(v => v + 1) }}
                    style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', cursor: 'pointer', fontSize: 16 }}
                  >
                    {[...new Set([30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300, rusttijd.sec])].sort((a, b) => a - b).map(sec => (
                      <option key={sec} value={sec}>{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</option>
                    ))}
                  </select>
                </span>
                <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'rgba(255,255,255,0.55)' }}>
                  {rusttijd.bron === 'eigen' ? 'door jou ingesteld' : rusttijd.bron === 'coach' ? 'uit je schema' : 'standaard'}
                </span>
              </label>
            )}

            {/* Notitie en historie hier, waar de vorige sessie stond: het zijn
                dingen die je opzoekt vlak voor of na het loggen, niet terwijl
                je naar je cijfers kijkt. */}
            {/* Zelfde indeling als de knoppenrij erboven: links het vak van
                Set toevoegen, rechts een even brede lege plek als de
                timer-knop. Zo staan de pillen midden onder Set toevoegen en
                niet midden op het scherm. */}
            <div style={{
              display: 'flex', gap: '0.5rem',
              padding: isMobile ? '0.1rem 1rem 0' : '0.15rem 1.25rem 0',
            }}>
              <div style={{ flex: 1, minWidth: 0, display: 'flex', gap: krap ? 4 : 8, flexWrap: bfAan ? 'nowrap' : 'wrap', justifyContent: 'center' }}>
                <Pil krap={krap} actief={showExerciseNote} onClick={() => setShowExerciseNote(!showExerciseNote)} icoon={<MessageSquare size={12} strokeWidth={2.4} />} label="Notitie" stip={!!exerciseNote} />
                <Pil krap={krap} actief={showHistory} onClick={() => setShowHistory(!showHistory)} icoon={<History size={12} strokeWidth={2.4} />} label="Historie" />
                {bfAan && (
                  <Pil krap={krap} actief={fbOpen === 'oefening'} onClick={() => setFbOpen('oefening')} icoon={<Gauge size={12} strokeWidth={2.4} />}
                    label={oefFeedback?.score ? `Gevoel ${oefFeedback.score}` : 'Gevoel'} stip={!!oefFeedback} />
                )}
              </div>
              {/* Met Gevoel erbij zijn het drie pillen op één regel, midden
                  onder Set toevoegen. Op een telefoon is dat vak smal: daar
                  zijn de pillen dan iets kleiner (krap). */}
              <div aria-hidden style={{ flexShrink: 0, width: isMobile ? 128 : 148 }} />
            </div>

            {/* Krachtverloop van deze oefening: de beste set per training.
                Staat onder de pillen, want het is context bij het loggen —
                je ziet meteen of het zwaarder mag. */}
            {/* Pas tekenen als de sportschool bekend is: de grafiek hoort bij
                de zaak waar je nu staat, net als "vorige keer". */}
            <Suspense fallback={<div style={{ minHeight: 160 }} />}>
              {gymInfo.geladen && (
                <ExerciseProgressChart
                  db={db}
                  client={client}
                  exerciseName={exercise.name}
                  isMobile={isMobile}
                  herlaadSleutel={grafiekVersie}
                  gymId={gymInfo.actiefId}
                />
              )}
            </Suspense>

            {dropsetActive && <DropsetInput onSave={handleDropsetSave} onCancel={() => setDropsetIndex(null)} isMobile={isMobile} eenheid={eenheid} />}

            {poortOpen && (
              <OpwarmPoort
                  oefeningNaam={exercise.name}
                  werkgewicht={lastSet?.weight ?? previousPerformance?.sets?.[previousPerformance.sets.length - 1]?.weight ?? 0}
                  eenheid={eenheid}
                  isMobile={isMobile}
                  db={db}
                  onVideo={(v) => setOpwarmVideo(v)}
                  onKlaar={() => {
                    zetOpgewarmd(exercise.name)
                    setPoortOpen(false)
                    setShowWizard(true)
                  }}
              />
            )}

            {opwarmVideo && (
              <VideoPlayerModal
                item={{ id: null, video: opwarmVideo }}
                onClose={() => setOpwarmVideo(null)}
              />
            )}

            {wizardActive && (
              <SetInputWizard
                onComplete={handleSetComplete}
                onCancel={() => { setShowWizard(false); setEditingIndex(null) }}
                previousWeight={editingSet?.weight ?? volgendePlan?.weight ?? lastSet?.weight ?? previousPerformance?.sets?.[previousPerformance.sets.length - 1]?.weight ?? (power && max1RM ? Math.round(max1RM * 0.4 / 2.5) * 2.5 : 20)}
                previousReps={editingSet?.reps ?? volgendePlan?.reps ?? lastSet?.reps ?? previousPerformance?.sets?.[previousPerformance.sets.length - 1]?.reps ?? (parseInt(exercise.reps) || (power ? 3 : 10))}
                isMobile={isMobile}
                editMode={editingIndex !== null}
                snel={rustTimerAan && editingIndex === null}
                eenheid={eenheid}
                power={power}
                rirDoel={rirDoel}
              />
            )}

          </>
        )}
      </div>

      {/* Eigen volledig scherm. De knop van YouTube zelf staat uit (fs=0):
          bij een Short gaf die een zwarte speler met alleen de knoppen. Hier
          houdt de video zijn verhouding en past hij binnen het scherm. */}
      {videoGroot && videoEmbed && createPortal(
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setVideoGroot(false) }}
          style={{
            position: 'fixed', inset: 0, height: '100dvh', zIndex: 10003,
            background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <iframe
            referrerPolicy="strict-origin-when-cross-origin"
            src={videoEmbed}
            title={exercise.name}
            allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
            style={{
              border: 'none', background: '#000',
              aspectRatio: isShort ? '9 / 16' : '16 / 9',
              height: isShort ? '100dvh' : 'auto',
              width: isShort ? 'auto' : '100vw',
              maxWidth: '100vw', maxHeight: '100dvh',
            }}
          />
          <RustKlokPil style={{ top: 'calc(env(safe-area-inset-top, 0px) + 13px)', left: 12 }} />
          <button
            onClick={() => setVideoGroot(false)}
            aria-label="Sluit volledig scherm"
            style={{
              position: 'absolute',
              top: 'calc(env(safe-area-inset-top, 0px) + 12px)', right: 12,
              display: 'flex', alignItems: 'center', gap: 6,
              height: 40, padding: '0 0.8rem', borderRadius: 12,
              background: '#fff', border: '1px solid #fff', color: '#0a0a0a',
              fontSize: '0.8rem', fontWeight: 900, fontFamily: 'inherit',
              cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            }}
          >
            <Minimize2 size={15} strokeWidth={2.8} />
            Sluit
          </button>
        </div>,
        document.body
      )}

      {bfAan && (
        <FeedbackBlad
          open={!!fbOpen} soort={fbOpen || 'oefening'} client={client} db={db} fase={bouwfase.fase}
          oefening={exercise.name} spiergroep={spier} rirDoel={rirDoel} rirGelogd={rirVandaag}
          bestaand={fbOpen === 'oefening' ? oefFeedback : null}
          onOpgeslagen={fbOpgeslagen}
          onClose={() => {
            const wasHerstel = fbOpen === 'herstel'
            const wasOefening = fbOpen === 'oefening'
            setFbOpen(null)
            // Na de herstelvraag gewoon door naar de set (of de opwarmvraag).
            if (wasHerstel) startSet()
            // Laatste oefening van deze spiergroep: nog twee vragen over pomp en zwaarte.
            else if (wasOefening && rirDoel != null && laatsteVanSpier && spier && !fbDag.spier?.[spier]) setFbOpen('spier')
            else if (naFeedbackVerder.current) { naFeedbackVerder.current = false; onVolgendeOefening?.() }
          }}
        />
      )}

      {/* Aantal sets kiezen — dezelfde verticale schuiflijst als bij kilo's
          en reps, zodat het overal hetzelfde werkt. */}
      <BladModal open={setsKiezer} titel="Hoeveel sets doe je?" onClose={() => setSetsKiezer(false)}>
        <SetsKiezer
          waarde={parseInt(exercise.sets, 10) || 1}
          gelogd={loggedSets.length}
          onKies={async (n) => {
            setSetsKiezer(false)
            await onSetsWijzigen?.(n)
          }}
        />
      </BladModal>

      {/* Notitie en historie als blad, net als de machine-instellingen. Ze
          stonden als paneel tussen de gelogde sets; dan duwt het openklappen
          precies weg waar je naar kijkt. */}
      <BladModal open={showExerciseNote} titel="Notities bij deze oefening" onClose={() => setShowExerciseNote(false)}>
        {/* Typen, rechts opslaan, en de notitie zakt naar de lijst eronder.
            Het veld is dan weer leeg voor de volgende. Eén tekstveld dat je
            elke keer overschrijft wist wat je vorige week opschreef. */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
          <textarea
            value={nieuweNotitie}
            onChange={(e) => setNieuweNotitie(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) bewaarNotitie() }}
            placeholder="Bv. schouder voelde stijf, volgende keer smallere grip…"
            autoFocus
            rows={3}
            style={{
              flex: 1, minWidth: 0, padding: '0.7rem',
              background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: 10, color: '#fff', fontSize: '0.9rem', fontWeight: 600,
              resize: 'vertical', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box',
              lineHeight: 1.5,
            }}
          />
          <button
            onClick={bewaarNotitie}
            disabled={!nieuweNotitie.trim() || saving}
            style={{
              flexShrink: 0, width: 88,
              background: nieuweNotitie.trim() ? '#fff' : 'rgba(255,255,255,0.06)',
              border: `1px solid ${nieuweNotitie.trim() ? '#fff' : 'rgba(255,255,255,0.12)'}`,
              borderRadius: 10,
              color: nieuweNotitie.trim() ? '#0a0a0a' : 'rgba(255,255,255,0.3)',
              fontSize: '0.82rem', fontWeight: 900, fontFamily: 'inherit',
              cursor: nieuweNotitie.trim() && !saving ? 'pointer' : 'not-allowed',
              touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            }}
          >
            {saving ? '…' : 'Opslaan'}
          </button>
        </div>

        {notities.length > 0 && (
          <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column' }}>
            {notities.map((n, i) => (
              <div key={i} style={{
                padding: '0.6rem 0',
                borderTop: i === 0 ? 'none' : '1px solid rgba(255,255,255,0.07)',
                fontSize: '0.88rem', fontWeight: 600, color: 'rgba(255,255,255,0.8)',
                lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              }}>
                {n}
              </div>
            ))}
          </div>
        )}

        {eerdereNotities.length > 0 && (
          <div style={{ marginTop: '1.1rem', paddingTop: '0.9rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
            <div style={{
              fontSize: '0.66rem', fontWeight: 900, color: '#fff',
              textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.5rem',
            }}>
              Eerdere trainingen
            </div>
            {eerdereNotities.map((n, i) => (
              <div key={i} style={{ padding: '0.5rem 0', borderTop: i === 0 ? 'none' : '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ fontSize: '0.66rem', fontWeight: 800, color: 'rgba(255,255,255,0.35)' }}>
                  {n.datum ? new Date(`${n.datum}T00:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) : ''}
                </div>
                <div style={{
                  fontSize: '0.86rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)',
                  lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word', marginTop: 1,
                }}>
                  {n.tekst}
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: '0.8rem', fontSize: '0.7rem', fontWeight: 600, color: 'rgba(255,255,255,0.4)' }}>
          Je coach ziet deze notities bij deze oefening.
        </div>
      </BladModal>

      <BladModal open={showHistory} titel={`Historie · ${exercise.name}`} onClose={() => setShowHistory(false)}>
        <ExerciseHistory
          exerciseName={exercise.name}
          previousLog={null}
          loading={false}
          client={client}
          db={db}
          forceLoad={true}
        />
      </BladModal>

      <style>{`
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes spin { to { transform: rotate(360deg); } }
        .set-tabel::-webkit-scrollbar { display: none; }
        /* Volledig scherm: alles wat wij op de speler zetten los laten, zodat
           hij het hele scherm mag vullen. */
        .oefening-video:fullscreen,
        .oefening-video:-webkit-full-screen {
          width: 100% !important;
          height: 100% !important;
          max-width: none !important;
          max-height: none !important;
          aspect-ratio: auto !important;
        }
      `}</style>
    </div>,
    document.body
  )
}

// Klein pilletje onder de cijfers. Vervangt de knoppenrij onderaan het
// scherm: die nam een hele band in beslag voor twee dingen die je af en toe
// opentikt.
function Pil({ actief, onClick, icoon, label, stip = false, krap = false }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={actief}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: krap ? 4 : 5,
        padding: krap ? '0.3rem 0.45rem 0.3rem 0.4rem' : '0.3rem 0.6rem 0.3rem 0.5rem',
        background: actief ? 'rgba(255,255,255,0.1)' : 'transparent',
        border: `1px solid ${actief ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.15)'}`,
        borderRadius: 999, color: '#fff',
        fontSize: krap ? '0.66rem' : '0.7rem', fontWeight: 800, letterSpacing: krap ? 0 : '0.02em',
        cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
        touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
      }}
    >
      {icoon}
      {label}
      {stip && <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#FFD700', flexShrink: 0 }} />}
    </button>
  )
}

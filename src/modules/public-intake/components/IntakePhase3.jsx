// src/modules/public-intake/components/IntakePhase3.jsx
import React, { useState } from 'react'
import ExperienceFlow from './phase3/ExperienceFlow'
import CurrentTrainingFlow from './phase3/CurrentTrainingFlow'
import PracticalFlow from './phase3/PracticalFlow'
import CardioFlow from './phase3/CardioFlow'
import SpierFocusFlow from './phase3/SpierFocusFlow'
import LimitationsFlow from './phase3/LimitationsFlow'
import { Q, Hint, NextBtn, SkipBtn, TextField, OptionGrid } from './phase1/FlowStep'
import { trainingsFrequentie } from '../trainingsFrequentie'
import { BRON_KANAAL_OPTIES, BRON_VOLGDUUR_OPTIES } from '../bronVragen'

// Secties per profiel
// Beginner:   experience → practical → focus → cardio → limitations
// Ervaren:    experience → currentTraining → practical → focus → cardio → limitations
// Geen sport: experience (stopt na reden)

export default function IntakePhase3({ data, onChange, onComplete, personalData, clientEmail, isMobile }) {
  const [section, setSection] = useState(0)
  const [isBeginner, setIsBeginner] = useState(false)
  const [isExperienced, setIsExperienced] = useState(false)

  // Afsluiting in twee schermen: eerst drie korte vragen over hoe de klant
  // bij MY ARC kwam ('bron'), dan de open slotvraag ('slot'). Hangt aan
  // handleComplete i.p.v. aan een sectie-index: er zijn drie manieren om hier
  // te eindigen (beginner, ervaren, en "ik wil niet trainen"), en via deze
  // route mist geen daarvan ze. Geen van de vragen is verplicht.
  const [slotStap, setSlotStap] = useState(null) // null | 'bron' | 'slot'
  const toonSlot = slotStap !== null
  const naarStap = (stap) => { setSlotStap(stap); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  const handleComplete = () => {
    if (!toonSlot) { naarStap('bron'); return }
    console.log('🏁 Phase3 handleComplete — data:', data)
    onComplete({
      ...data,
      // Hoe vaak hij wil trainen is de vraag 'Hoeveel dagen per week' uit de
      // weekplanner, niet het aantal dagen dat hij aanvinkte als beschikbaar.
      // Eerst won dat laatste: 3x gekozen + 5 dagen aangevinkt werd 5x (21 okt 2026).
      days_per_week: data.days_per_week || trainingsFrequentie(personalData),
      training_time: data.training_time || personalData?.training_time || null,
      // Samenvoeg pills + open tekst in avoided_exercises
      avoided_exercises: [
        ...(data.avoided_exercises_pills || []),
        ...(data.avoided_exercises ? [data.avoided_exercises] : [])
      ].join(', ') || null,
    })
  }

  // ExperienceFlow geeft 'beginner', 'intermediate', 'advanced' terug via onNext(level)
  const handleExperienceNext = (level) => {
    console.log('✅ Phase3 experience done — level:', level)
    const beginner = level === 'beginner' || level === 'starting'
    setIsBeginner(beginner)
    setIsExperienced(!beginner)
    setSection(1)
  }

  const goBack = () => setSection(s => Math.max(0, s - 1))
  const goNext = () => setSection(s => s + 1)

  const sharedProps = { data, onChange, isMobile }

  // Beginner flow: 0=experience, 1=practical, 2=spierfocus, 3=cardio, 4=limitations
  // Ervaren flow:  0=experience, 1=currentTraining, 2=practical, 3=spierfocus, 4=cardio, 5=limitations
  // (Spierfocus erbij op 18 nov 2026.)
  // (Focus + stretching/mobiliteit eruit gehaald op 10 nov 2026.)

  return (
    <div style={{ padding: isMobile ? '1rem' : '1.25rem' }}>
      {slotStap === 'bron' && (
        <div style={{ padding: isMobile ? '1rem' : '1.25rem' }}>
          <div style={{ marginBottom: '1.5rem' }}>
            <Q isMobile={isMobile}>Hoe kwam je bij MY ARC terecht?</Q>
            <OptionGrid
              options={BRON_KANAAL_OPTIES}
              value={data.bron_kanaal}
              onChange={v => onChange({ ...data, bron_kanaal: v })}
              isMobile={isMobile}
            />
          </div>
          <div style={{ marginBottom: '1.5rem' }}>
            <Q isMobile={isMobile}>Welke video of post is je bijgebleven?</Q>
            <Hint isMobile={isMobile}>Het onderwerp of een zin is genoeg.</Hint>
            <TextField
              value={data.bron_content || ''}
              onChange={v => onChange({ ...data, bron_content: v })}
              isMobile={isMobile}
            />
          </div>
          <div style={{ marginBottom: '1rem' }}>
            <Q isMobile={isMobile}>Hoe lang volgde je Kersten al voordat je contact opnam?</Q>
            <OptionGrid
              options={BRON_VOLGDUUR_OPTIES}
              value={data.bron_volgduur}
              onChange={v => onChange({ ...data, bron_volgduur: v })}
              isMobile={isMobile}
            />
          </div>
          <NextBtn onClick={() => naarStap('slot')} isMobile={isMobile} />
        </div>
      )}

      {slotStap === 'slot' && (
        <div style={{ padding: isMobile ? '1rem' : '1.25rem' }}>
          <Q isMobile={isMobile}>
            Vertel alles wat je kwijt wil over jezelf, en wat je graag zou willen doen, bereiken of krijgen in de coaching.
          </Q>
          <Hint isMobile={isMobile}>
            Laatste vraag. Schrijf zoveel als je wil, dit lees ik als eerste.
          </Hint>
          <TextField
            multiline
            placeholder="Alles wat je kwijt wil…"
            value={data.intake_slotwoord || ''}
            onChange={v => onChange({ ...data, intake_slotwoord: v })}
            isMobile={isMobile}
          />
          <NextBtn onClick={handleComplete} label="INTAKE AFRONDEN →" isMobile={isMobile} onBack={() => naarStap('bron')} />
          <SkipBtn onClick={handleComplete} label="Overslaan en afronden" isMobile={isMobile} />
        </div>
      )}

      {!toonSlot && (<>

      {/* SECTION 0 — Altijd: willingness + experience */}
      {section === 0 && (
        <ExperienceFlow
          {...sharedProps}
          onNext={handleExperienceNext}
          onNoTraining={handleComplete}
          onBack={undefined}
        />
      )}

      {/* BEGINNER FLOW */}
      {isBeginner && section === 1 && (
        <PracticalFlow {...sharedProps} onNext={goNext} onBack={goBack} isBeginner={true} />
      )}
      {isBeginner && section === 2 && (
        <SpierFocusFlow {...sharedProps} onNext={goNext} onBack={goBack} gender={personalData?.gender} />
      )}
      {isBeginner && section === 3 && (
        <CardioFlow {...sharedProps} onNext={goNext} onBack={goBack} isBeginner={true} />
      )}
      {isBeginner && section === 4 && (
        <LimitationsFlow {...sharedProps} onNext={handleComplete} onBack={goBack} />
      )}

      {/* ERVAREN FLOW */}
      {isExperienced && section === 1 && (
        <CurrentTrainingFlow {...sharedProps} onNext={goNext} onBack={goBack} experienceLevel={data.experience_level} />
      )}
      {isExperienced && section === 2 && (
        <PracticalFlow {...sharedProps} onNext={goNext} onBack={goBack} isBeginner={false} />
      )}
      {isExperienced && section === 3 && (
        <SpierFocusFlow {...sharedProps} onNext={goNext} onBack={goBack} gender={personalData?.gender} />
      )}
      {isExperienced && section === 4 && (
        <CardioFlow {...sharedProps} onNext={goNext} onBack={goBack} isBeginner={false} />
      )}
      {isExperienced && section === 5 && (
        <LimitationsFlow {...sharedProps} onNext={handleComplete} onBack={goBack} />
      )}

      </>)}
    </div>
  )
}

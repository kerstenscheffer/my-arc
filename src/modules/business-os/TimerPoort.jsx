// src/modules/business-os/TimerPoort.jsx
//
// Klein poortje in App.jsx (4 dec 2026): laadt de grote timer (TimerOverlay)
// pas als er een timer loopt of iemand de kiezer opent. Zo betalen klanten
// zonder timer er niets voor. Sleutel en events moeten gelijk blijven aan
// ginoTimer.js (KEY, TIMER_EVENT, KIES_EVENT); bewust niet geïmporteerd, zodat
// dit poortje klein blijft.

import { useState, useEffect, Suspense } from 'react'
import lazy from '../../lazyMetHerlaad'

const TimerOverlay = lazy(() => import('./TimerOverlay'))
const SLEUTEL = 'business_os_timer'
const heeftTimer = () => { try { return !!localStorage.getItem(SLEUTEL) } catch { return false } }

export default function TimerPoort() {
  const [aan, setAan] = useState(heeftTimer)
  const [kiezen, setKiezen] = useState(false)

  useEffect(() => {
    if (aan) return undefined
    const check = () => { if (heeftTimer()) setAan(true) }
    // Kiezer gevraagd voordat de overlay geladen was: laden en daarna openen.
    const kies = () => { setKiezen(true); setAan(true) }
    window.addEventListener('storage', check)
    window.addEventListener('gino-timer-stand', check)
    window.addEventListener('gino-timer-kies', kies)
    return () => {
      window.removeEventListener('storage', check)
      window.removeEventListener('gino-timer-stand', check)
      window.removeEventListener('gino-timer-kies', kies)
    }
  }, [aan])

  if (!aan) return null
  return (
    <Suspense fallback={null}>
      <TimerOverlay openBijStart={kiezen} />
    </Suspense>
  )
}

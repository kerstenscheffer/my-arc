// src/modules/lead-management/components/PeriodStatsBar.jsx
// Grote, kale quick-stats bar bovenaan de lead-kanban (issue 98cefce0).
// Periode-selector (dag/week/maand) staat op dezelfde regel als de stats:
// bold gouden titel + dikke witte pijl, geen vak eromheen. Klik = dropdown die
// de stats voor die periode laadt. Data uit dezelfde range-methodes als de
// week-analytics modal (getRangeFunnelStats + getRangeReactionStats).
import { useState, useEffect } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, BarChart3, TrendingUp, UserPlus, Send, MessageCircle, Phone, CalendarCheck, Trophy, Euro, XCircle, PhoneCall } from 'lucide-react'
import WeekStatsModal from './WeekStatsModal'
import GrowthChart from './GrowthChart'
import { kpiTargetFor, kpiColor, fmtTarget } from '../kpiConfig'
import zichtbaarPollen from '../../../utils/zichtbaarPollen'

const GOLD = '#FFD700'

const PERIODS = [
  { id: 'day', label: 'Vandaag' },
  { id: 'week', label: 'Deze week' },
  { id: 'month', label: 'Deze maand' },
  { id: 'lastMonth', label: 'Vorige maand' },
  { id: 'custom', label: 'Aangepaste datum' },
]

const dmFmt = (x) => x.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })

// Datum/periode-subtekst onder de dropdown (zoals de meal-pagina datum-regel).
function subLabelFor(period, custom) {
  const now = new Date()
  if (period === 'day') return now.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })
  if (period === 'week') {
    const s = new Date(now); const d = s.getDay(); s.setDate(s.getDate() + (d === 0 ? -6 : 1 - d)); s.setHours(0, 0, 0, 0)
    const e = new Date(s); e.setDate(s.getDate() + 6)
    return `${dmFmt(s)} – ${dmFmt(e)}`
  }
  if (period === 'lastMonth') {
    return new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })
  }
  if (period === 'custom') {
    if (custom?.start && custom?.end) return `${dmFmt(new Date(custom.start))} – ${dmFmt(new Date(custom.end))}`
    return 'Kies een periode →'
  }
  return now.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })
}

// stap = hoeveel periodes terug (0 = nu, -1 = gisteren / vorige week / vorige maand).
function rangeFor(period, custom, stap = 0) {
  const now = new Date()
  if (period === 'custom') {
    if (custom?.start && custom?.end) {
      const s = new Date(custom.start + 'T00:00:00')
      const e = new Date(custom.end + 'T23:59:59')
      return { start: s.toISOString(), end: e.toISOString() }
    }
    const s = new Date(now); s.setHours(0, 0, 0, 0) // nog geen datums → val terug op vandaag
    return { start: s.toISOString(), end: now.toISOString() }
  }
  const { start, eind } = periodeGrenzen(period, stap, now)
  // Lopende periode: tot nu. Een periode in het verleden: tot het begin van de volgende.
  return { start: start.toISOString(), end: (eind > now ? now : eind).toISOString() }
}

function periodeGrenzen(period, stap, now = new Date()) {
  if (period === 'lastMonth') return periodeGrenzen('month', stap - 1, now)
  if (period === 'day') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + stap)
    return { start, eind: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1) }
  }
  if (period === 'week') {
    const d = now.getDay()
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (d === 0 ? -6 : 1 - d) + 7 * stap) // maandag-start
    return { start, eind: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7) }
  }
  const start = new Date(now.getFullYear(), now.getMonth() + stap, 1)
  return { start, eind: new Date(start.getFullYear(), start.getMonth() + 1, 1) }
}

// Naam van de getoonde periode: Vandaag, Gisteren, Eergisteren, wo 2 dec …
function periodeNaam(period, stap = 0) {
  if (period === 'custom') return 'Eigen datum'
  if (period === 'lastMonth') return periodeNaam('month', stap - 1)
  const { start, eind } = periodeGrenzen(period, stap)
  if (period === 'day') {
    if (stap === 0) return 'Vandaag'
    if (stap === -1) return 'Gisteren'
    if (stap === -2) return 'Eergisteren'
    return start.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })
  }
  if (period === 'week') {
    if (stap === 0) return 'Deze week'
    if (stap === -1) return 'Vorige week'
    const laatste = new Date(eind); laatste.setDate(laatste.getDate() - 1)
    return `${dmFmt(start)} – ${dmFmt(laatste)}`
  }
  if (stap === 0) return 'Deze maand'
  const naam = start.toLocaleDateString('nl-NL', { month: 'long', ...(start.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
  return naam.charAt(0).toUpperCase() + naam.slice(1)
}

// De periode-keuze en de knop naar alle statistieken staan in de werkbalk van
// het bord, zodat die regel niet twee keer voorkomt. Deze balk toont dan
// alleen nog de cijfers. Zonder die props stuurt hij zichzelf aan, zoals
// eerst.
export default function PeriodStatsBar({
  kleuren = null,
  // Desktop: periode met pijltjes op dezelfde regel als de stats.
  periodeInRij = false, stap = 0, onStap = null,
  naastPeriode = null,   // telefoon: iets rechts van ‹ Vandaag › (de knoppenbalk)
  leadService, coachId, isMobile, refreshKey = 0,
  period: periodProp = null, onPeriodChange = null,
  customRange: customProp = null, onCustomRange = null,
  showWeek: showWeekProp = null, onShowWeek = null,
  verbergControls = false,
}) {
  const [periodEigen, setPeriodEigen] = useState('day')
  const [customEigen, setCustomEigen] = useState({ start: '', end: '' })
  const period = periodProp ?? periodEigen
  const setPeriod = onPeriodChange || setPeriodEigen
  const customRange = customProp ?? customEigen
  const setCustomRange = onCustomRange || setCustomEigen
  const [open, setOpen] = useState(false)
  const [showWeekEigen, setShowWeekEigen] = useState(false)
  // Euro-icoon in de balk → direct het omzet-scherm.
  const [showOmzet, setShowOmzet] = useState(false)
  const showWeek = showWeekProp ?? showWeekEigen
  const setShowWeek = onShowWeek || setShowWeekEigen
  const [loading, setLoading] = useState(true)
  const [s, setS] = useState({ nieuw: 0, follow: 0, reacties: 0, voorgesteld: 0, ingepland: 0, callGevoerd: 0, sales: 0, omzet: 0, noshow: 0, afgewezen: 0, saleVerloren: 0, nietGeschikt: 0 })
  const [chartOpen, setChartOpen] = useState(false)
  // KPI-doelen (per coach) + een key om ze te herladen na opslaan in de modal.
  const [targets, setTargets] = useState({})
  const [targetsKey, setTargetsKey] = useState(0)

  useEffect(() => {
    if (!leadService || !coachId) return
    let alive = true
    const load = async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const { start, end } = rangeFor(period, customRange, stap)
        const [funnel, react, kpiT] = await Promise.all([
          leadService.getRangeFunnelStats(coachId, start, end),
          leadService.getRangeReactionStats ? leadService.getRangeReactionStats(coachId, start, end) : Promise.resolve(null),
          leadService.getKpiTargets ? leadService.getKpiTargets(coachId) : Promise.resolve({}),
        ])
        if (!alive) return
        setTargets(kpiT || {})
        const next = {
          nieuw: react?.newLeads || 0,
          follow: react?.followupsInWindow || 0,
          // Reacties = élke losse +klik op de reactie-teller in deze periode
          // (uit het reactie-logje). Telt dus ook de 2e/3e reactie van dezelfde
          // lead. Valt terug op de eerste-reactie-telling voor oude periodes
          // van vóór het logje (anders zou het 0 tonen).
          reacties: react?.reactionEventsInWindow || react?.reactionsInWindow || 0,
          voorgesteld: funnel?.callProposed?.count || 0,
          ingepland: funnel?.callScheduled?.count || 0,
          callGevoerd: funnel?.callHeld?.count || 0,
          sales: funnel?.sale?.count || 0,
          omzet: funnel?.sale?.omzet || 0,
          noshow: funnel?.noShow?.count || 0,
          afgewezen: funnel?.callRejected?.count || 0,
          saleVerloren: funnel?.saleLost?.count || 0,
          nietGeschikt: funnel?.notSuitable?.count || 0,
        }
        setS(next)
      } catch (e) { console.error('[PeriodStatsBar] laden mislukt:', e) }
      finally { if (alive && !silent) setLoading(false) }
    }
    load()
    // Stil verversen zodat een nieuw aangemaakte lead vanzelf binnenkomt.
    // Elke 2 min en alleen als het tabblad in beeld is: het bord stond de hele
    // dag open en dit was de zwaarste query op de database (Disk IO-mail
    // Supabase, 21 okt 2026).
    const stop = zichtbaarPollen(() => load(true), 120000)
    return () => { alive = false; stop() }
    // refreshKey verandert bij elke reactie/DM/lead-mutatie in het bord, zodat
    // de bovenste stat-bar direct meeloopt (i.p.v. pas bij periode-wissel).
  }, [period, customRange, stap, coachId, leadService, refreshKey, targetsKey])

  // (De groeigrafiek-data werd hier elke minuut opgehaald maar nergens
  // getoond — zwaarste query op de database. Weggehaald 21 okt 2026; de
  // grafiek in WeekStatsModal haalt zijn eigen data.)

  // Elke stat een eigen lucide-icoon + kleur, zodat je zonder label ziet welke
  // het is (label blijft als tooltip). Zo passen ze compact op één rij.
  const items = [
    { key: 'nieuw',       label: 'Nieuwe leads',     value: s.nieuw,       num: s.nieuw,     Icon: UserPlus,      color: '#3b82f6' },
    { key: 'follow',      label: 'Follow-ups',       value: s.follow,      num: s.follow,    Icon: Send,          color: '#f59e0b' },
    { key: 'reacties',    label: 'Reacties',         value: s.reacties,    num: s.reacties,  Icon: MessageCircle, color: '#10b981' },
    { key: 'voorgesteld', label: 'Call voorgesteld', value: s.voorgesteld, num: s.voorgesteld, Icon: Phone,       color: '#a855f7' },
    { key: 'ingepland',   label: 'Call ingepland',   value: s.ingepland,   num: s.ingepland, Icon: CalendarCheck, color: '#06b6d4' },
    { key: 'callGevoerd', label: 'Call gevoerd',     value: s.callGevoerd, num: s.callGevoerd, Icon: PhoneCall,   color: '#10b981' },
    { key: 'sales',       label: 'Sales',            value: s.sales,       num: s.sales,     Icon: Trophy,        color: GOLD },
    { key: 'omzet',       label: 'Omzet',            value: '€' + Math.round(s.omzet || 0).toLocaleString('nl-NL'), num: s.omzet, Icon: Euro, color: '#22c55e' },
    { key: 'saleVerloren', label: 'Sale verloren',   value: s.saleVerloren, num: s.saleVerloren, Icon: XCircle,     color: '#ef4444' },
    // No-shows, call afgewezen en niet geschikt staan niet meer in de balk;
    // die kijk je na in het statistiekenvenster, niet de hele dag door.
  ]
  // Kleur van de bijbehorende kanban-sectie (zie kanban/sectieIcoon.js).
  if (kleuren) for (const it of items) if (kleuren[it.key]) it.color = kleuren[it.key]
  const PERIOD_SHORT = { day: 'Vandaag', week: 'Week', month: 'Maand', lastMonth: 'Vorige', custom: 'Datum' }
  const pill = (active) => ({ flexShrink: 0, minHeight: 32, padding: '0 0.7rem', borderRadius: 9, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5, touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent', background: active ? 'rgba(255,215,0,0.16)' : 'rgba(255,255,255,0.04)', border: `1px solid ${active ? 'rgba(255,215,0,0.45)' : 'rgba(255,255,255,0.08)'}`, color: active ? GOLD : 'rgba(255,255,255,0.62)' })
  const dateInput = { background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,215,0,0.3)', borderRadius: 6, color: '#fff', fontSize: '0.8rem', fontWeight: 700, padding: '0.35rem 0.5rem', fontFamily: 'inherit', outline: 'none', colorScheme: 'dark' }

  // Periode met pijltjes: desktop vooraan in de stats-rij, telefoon op een eigen rij erboven.
  const periodeKnop = periodeInRij && (() => {
          const pijl = (uit) => ({
            width: isMobile ? 28 : 36, height: 36, flexShrink: 0, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            background: 'transparent', border: 'none', color: uit ? 'rgba(255,255,255,0.2)' : '#fff',
            cursor: uit ? 'default' : 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
          })
          const kanPijl = period !== 'custom' && !!onStap
          const volgendeUit = !kanPijl || stap >= 0
          return (
            <div style={{
              flexShrink: 0, display: 'inline-flex', alignItems: 'center',
            }}>
              <button type="button" onClick={() => kanPijl && onStap(stap - 1)} disabled={!kanPijl} aria-label="Vorige periode" title="Vorige" style={pijl(!kanPijl)}>
                <ChevronLeft size={22} strokeWidth={2.8} />
              </button>
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', alignSelf: 'stretch', padding: '0 0.3rem' }}>
                {!isMobile && <CalendarCheck size={19} color="rgba(255,255,255,0.6)" style={{ flexShrink: 0, marginRight: 7 }} />}
                <span style={{ fontSize: isMobile ? '0.95rem' : '1.15rem', fontWeight: 900, color: '#fff', whiteSpace: 'nowrap', minWidth: isMobile ? 70 : 96, textAlign: 'center' }}>{periodeNaam(period, stap)}</span>
                <ChevronDown size={16} color="rgba(255,255,255,0.5)" style={{ flexShrink: 0, marginLeft: 6 }} />
                <select value={period === 'lastMonth' ? 'month' : period} onChange={(e) => setPeriod(e.target.value)} aria-label="Periode"
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', border: 'none', background: 'transparent', fontFamily: 'inherit' }}>
                  <option value="day">Dag</option>
                  <option value="week">Week</option>
                  <option value="month">Maand</option>
                  <option value="custom">Eigen datum</option>
                </select>
              </div>
              <button type="button" onClick={() => !volgendeUit && onStap(stap + 1)} disabled={volgendeUit} aria-label="Volgende periode" title="Volgende" style={pijl(volgendeUit)}>
                <ChevronRight size={22} strokeWidth={2.8} />
              </button>
            </div>
          )
  })()

  return (
    <div style={{ padding: isMobile ? '0.15rem 0.25rem 0.5rem' : (verbergControls ? '0.25rem 1rem 0' : '0.7rem 1rem'), borderBottom: !isMobile && verbergControls ? 'none' : '1px solid rgba(255,255,255,0.06)' }}>
{!verbergControls && (
        <>
      {/* Rij 1 — periode als dropdown, daarnaast de knop naar alle stats.
          Was een rij van vier knoppen; die nam een hele regel in beslag. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 2 }}>
        <div style={{
          position: 'relative', flexShrink: 0, display: 'inline-flex', alignItems: 'center',
          minHeight: 32, padding: '0 0.7rem', borderRadius: 9,
          background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)',
        }}>
          <CalendarCheck size={13} color="rgba(255,255,255,0.55)" style={{ flexShrink: 0, marginRight: 6 }} />
          <span style={{ fontSize: '0.74rem', fontWeight: 900, color: '#fff', whiteSpace: 'nowrap', letterSpacing: '-0.01em' }}>
            {PERIOD_SHORT[period] || 'Periode'}
          </span>
          <ChevronDown size={12} color="rgba(255,255,255,0.4)" style={{ flexShrink: 0, marginLeft: 6 }} />
          {/* De echte select ligt onzichtbaar over de knop: één tik opent de
              lijst van het systeem, ook op telefoon. */}
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            aria-label="Periode"
            style={{
              position: 'absolute', inset: 0, width: '100%', height: '100%',
              opacity: 0, cursor: 'pointer', border: 'none', background: 'transparent',
              fontFamily: 'inherit',
            }}
          >
            {PERIODS.map(p => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </div>
        <button onClick={() => setShowWeek(true)} style={pill(false)} title="Alle statistieken">
          <BarChart3 size={13} /> Stats
        </button>
      </div>
        </>
      )}

            {/* Aangepaste datum-range — alleen bij 'Datum' */}
      {period === 'custom' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <input type="date" value={customRange.start} max={customRange.end || undefined}
            onChange={e => setCustomRange(r => ({ ...r, start: e.target.value }))} style={dateInput} />
          <span style={{ color: 'rgba(255,255,255,0.3)', fontSize: '0.8rem' }}>–</span>
          <input type="date" value={customRange.end} min={customRange.start || undefined}
            onChange={e => setCustomRange(r => ({ ...r, end: e.target.value }))} style={dateInput} />
        </div>
      )}

      {periodeInRij && isMobile && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {periodeKnop}
          {naastPeriode && <div style={{ flex: 1, minWidth: 0, overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', display: 'flex' }}>{naastPeriode}</div>}
        </div>
      )}
      {/* Rij 2 — stats: gekleurd icoon (welke) + getal; label als tooltip */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: isMobile || periodeInRij ? 'safe center' : 'flex-start', gap: isMobile ? 9 : 18, overflowX: 'auto', WebkitOverflowScrolling: 'touch', marginTop: !isMobile && verbergControls ? 0 : 10, paddingBottom: 2 }}>
        {periodeInRij && !isMobile && periodeKnop}
        {items.map((it) => {
          // Doel voor de huidige periode (alleen dag/week). Toont "/ doel"
          // erachter; het getal blijft altijd bold wit (geen kleur).
          const target = kpiTargetFor(targets, it.key, period)
          return (
            <div key={it.label} title={it.key === 'omzet' ? 'Omzet & uitbetalen openen' : (target != null ? `${it.label} — doel ${fmtTarget(it.key, target)}` : it.label)}
              // Het euro-icoon opent het omzet-scherm (recente betalingen +
              // uitbetaling aan de partner).
              {...(it.key === 'omzet' ? {
                role: 'button', tabIndex: 0,
                onClick: () => setShowOmzet(true),
                onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShowOmzet(true) } },
              } : {})}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: isMobile ? 4 : 6, flexShrink: 0,
                ...(it.key === 'omzet' ? {
                  cursor: 'pointer', padding: '0.25rem 0.45rem', margin: '-0.25rem -0.45rem', borderRadius: 8,
                  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
                } : {}),
              }}>
              <it.Icon size={isMobile ? 18 : 20} color={it.color} strokeWidth={2.4} style={{ flexShrink: 0 }} />
              <span style={{ fontSize: isMobile ? '1.12rem' : '1.55rem', fontWeight: 900, color: '#fff', fontVariantNumeric: 'tabular-nums', lineHeight: 1, opacity: loading ? 0.45 : 1 }}>
                {it.value}
                {target != null && (
                  <span style={{ fontSize: isMobile ? '0.75rem' : '0.95rem', fontWeight: 700, color: 'rgba(255,255,255,0.4)' }}>
                    {' / '}{fmtTarget(it.key, target)}
                  </span>
                )}
              </span>
            </div>
          )
        })}
      </div>

      <WeekStatsModal isOpen={showWeek} onClose={() => setShowWeek(false)} leadService={leadService} coachId={coachId} isMobile={isMobile} onTargetsSaved={() => setTargetsKey(k => k + 1)} />
      <WeekStatsModal isOpen={showOmzet} alleenOmzet onClose={() => setShowOmzet(false)} leadService={leadService} coachId={coachId} isMobile={isMobile} />
    </div>
  )
}

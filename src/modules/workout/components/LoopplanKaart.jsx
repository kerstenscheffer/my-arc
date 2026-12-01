// src/modules/workout/components/LoopplanKaart.jsx
//
// Hardloopplan op de workoutpagina (1 dec 2026). Kersten sleept een PDF in
// Gino, die zet hem met pa-db.mjs loopplan in client_loopplannen (zie
// supabase/loopplannen.sql). Alleen zichtbaar als de klant een actief plan
// heeft. Toont de runs van deze week (Gelopen → het gewone cardio-logblad,
// soort Hardlopen), het hele plan in een blad en de PDF van de coach.
// Afgevinkt = aantal Hardlopen-logs deze week, op volgorde van de runs.

import { useEffect, useState } from 'react'
import { Check, FileText, ListOrdered } from 'lucide-react'
import BladModal from './todays-workout/components/BladModal'
import CardioService, { normaliseerSoort } from '../services/CardioService'

const dagMs = 864e5
const isoNaarDatum = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00`)
const kortDatum = (d) => d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
const km = (v) => (v || v === 0) ? `${String(v).replace('.', ',')} km` : null

const kaal = {
  display: 'inline-flex', alignItems: 'center', gap: 6, height: 40, padding: '0 14px', borderRadius: 12,
  background: 'transparent', border: '1px solid rgba(255,255,255,0.2)', color: '#fff',
  fontSize: '0.85rem', fontWeight: 900, fontFamily: 'inherit', cursor: 'pointer',
  touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
}

function RunRegel({ run, klaar, onLog }) {
  const titel = [km(run.afstand_km), run.intensiteit ? `op ${run.intensiteit}` : null].filter(Boolean).join(' ') || run.naam
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0.85rem 0', borderTop: '1px solid rgba(255,255,255,0.07)' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 900, color: 'rgba(255,255,255,0.55)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>{run.naam}</div>
        <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.01em', marginTop: 2 }}>{titel}</div>
        {run.uitleg && <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'rgba(255,255,255,0.75)', marginTop: 2 }}>{run.uitleg}</div>}
        {run.meetstaf && <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#4ade80', marginTop: 4 }}>{run.meetstaf}</div>}
      </div>
      {klaar ? (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.85rem', fontWeight: 900, color: '#4ade80' }}>
          <Check size={16} strokeWidth={3.5} /> Gelopen
        </div>
      ) : (
        <button onClick={onLog} style={{ ...kaal, background: '#fff', color: '#0a0a0a', border: '1px solid #fff' }}>Gelopen</button>
      )}
    </div>
  )
}

export default function LoopplanKaart({ client, db, isMobile }) {
  const [plan, setPlan] = useState(null)
  const [pdfUrl, setPdfUrl] = useState(null)
  const [gelopen, setGelopen] = useState(0)
  const [heelOpen, setHeelOpen] = useState(false)

  useEffect(() => {
    if (!client?.id || !db?.supabase) return
    let leeft = true
    db.supabase.from('client_loopplannen').select('*').eq('client_id', client.id).eq('actief', true)
      .order('created_at', { ascending: false }).limit(1)
      .then(async ({ data }) => {
        const p = data?.[0] || null
        if (!leeft) return
        setPlan(p)
        // Vooraf ondertekend, zodat de klik meteen window.open kan doen
        // (na een await blokkeert Safari het venster).
        if (p?.pdf_pad) {
          const { data: s } = await db.supabase.storage.from('loopplannen').createSignedUrl(p.pdf_pad, 7 * 24 * 3600).then(r => r, () => ({ data: null }))
          if (leeft) setPdfUrl(s?.signedUrl || null)
        }
      }, () => { /* tabel nog niet live of geen recht: geen kaart */ })
    return () => { leeft = false }
  }, [client?.id, db])

  // Weeknummer en de Hardlopen-logs van deze week.
  const start = plan ? isoNaarDatum(plan.start_datum) : null
  const weken = Array.isArray(plan?.weken) ? [...plan.weken].sort((a, b) => a.week - b.week) : []
  const laatste = weken.length ? weken[weken.length - 1].week : 0
  const nu = new Date(); nu.setHours(12, 0, 0, 0)
  const ruwWeek = start ? Math.floor((nu - start) / dagMs / 7) + 1 : 1
  const nogNiet = ruwWeek < 1
  const klaarPlan = ruwWeek > laatste
  const weekNr = Math.min(Math.max(ruwWeek, 1), laatste || 1)
  const deze = weken.find(w => w.week === weekNr) || null
  const weekStart = start ? new Date(start.getTime() + (weekNr - 1) * 7 * dagMs) : null
  const weekStartIso = weekStart ? `${weekStart.getFullYear()}-${String(weekStart.getMonth() + 1).padStart(2, '0')}-${String(weekStart.getDate()).padStart(2, '0')}` : null

  useEffect(() => {
    if (!plan || !weekStartIso || nogNiet || klaarPlan) return
    let leeft = true
    const tel = () => CardioService.getLogs(client.id, weekStartIso, db).then(logs => {
      const eind = new Date(isoNaarDatum(weekStartIso).getTime() + 6 * dagMs)
      const n = logs.filter(l => normaliseerSoort(l.cardio_type) === 'hardlopen' && isoNaarDatum(l.logged_date) <= eind).length
      if (leeft) setGelopen(n)
    }, () => {})
    tel()
    window.addEventListener('myarc:cardio-changed', tel)
    return () => { leeft = false; window.removeEventListener('myarc:cardio-changed', tel) }
  }, [plan, weekStartIso, nogNiet, klaarPlan, client?.id, db])

  if (!plan) return null

  const log = (run) => window.dispatchEvent(new CustomEvent('myarc:cardio-log', { detail: { soort: 'Hardlopen', afstandKm: run.afstand_km || null } }))
  const openPdf = () => { if (pdfUrl) window.open(pdfUrl, '_blank', 'noopener') }

  return (
    <div style={{ padding: isMobile ? '0 1rem' : '0 1.5rem', maxWidth: 720, margin: '0 auto' }}>
      <div style={{ fontSize: '0.75rem', fontWeight: 900, color: 'rgba(255,255,255,0.55)', letterSpacing: '0.1em', textTransform: 'uppercase' }}>Hardloopplan</div>
      <div style={{ fontSize: isMobile ? '1.5rem' : '1.75rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em', marginTop: 4 }}>{plan.titel}</div>
      {plan.doel && <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'rgba(255,255,255,0.8)', marginTop: 4 }}>{plan.doel}</div>}

      <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#fff', marginTop: '1.1rem', marginBottom: 4 }}>
        {nogNiet ? `Start maandag ${kortDatum(start)}` : klaarPlan ? 'Plan afgerond. Sterk gedaan.' : `Week ${weekNr} van ${laatste}${deze?.fase ? ` · ${deze.fase}` : ''}`}
      </div>
      {deze?.notitie && !klaarPlan && <div style={{ fontSize: '0.88rem', fontWeight: 800, color: 'rgba(255,255,255,0.75)', marginBottom: 4 }}>{deze.notitie}</div>}

      {!klaarPlan && (deze?.runs || []).map((run, i) => (
        <RunRegel key={i} run={run} klaar={!nogNiet && i < gelopen} onLog={() => log(run)} />
      ))}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: '0.9rem' }}>
        <button onClick={() => setHeelOpen(true)} style={kaal}><ListOrdered size={16} strokeWidth={2.8} /> Hele plan</button>
        {plan.pdf_pad && (
          <button onClick={openPdf} disabled={!pdfUrl} style={{ ...kaal, opacity: pdfUrl ? 1 : 0.5 }}><FileText size={16} strokeWidth={2.8} /> PDF van je coach</button>
        )}
      </div>

      <BladModal open={heelOpen} titel={plan.titel} onClose={() => setHeelOpen(false)}>
        {weken.map(w => (
          <div key={w.week} style={{ marginBottom: '1rem' }}>
            {(w.week === weken[0].week || w.fase !== weken[weken.indexOf(w) - 1]?.fase) && w.fase && (
              <div style={{ fontSize: '0.75rem', fontWeight: 900, color: 'rgba(255,255,255,0.55)', letterSpacing: '0.1em', textTransform: 'uppercase', margin: '0.6rem 0 0.4rem' }}>{w.fase}</div>
            )}
            <div style={{ fontSize: '0.95rem', fontWeight: 900, color: w.week === weekNr && !nogNiet && !klaarPlan ? '#4ade80' : '#fff' }}>
              Week {w.week}{start ? ` · ${kortDatum(new Date(start.getTime() + (w.week - 1) * 7 * dagMs))}` : ''}{w.notitie ? ` · ${w.notitie}` : ''}
            </div>
            {(w.runs || []).map((r, i) => (
              <div key={i} style={{ fontSize: '0.9rem', fontWeight: 800, color: 'rgba(255,255,255,0.85)', marginTop: 3 }}>
                {r.naam}: {[km(r.afstand_km), r.intensiteit ? `op ${r.intensiteit}` : null].filter(Boolean).join(' ')}{r.meetstaf ? ` · ${r.meetstaf}` : ''}
              </div>
            ))}
          </div>
        ))}
        {[['Hoe hard is het?', (plan.gevoel || []).map(g => ({ titel: `${g.pct} · ${g.titel}`, tekst: g.tekst }))],
          ['Meetstaven', (plan.meetstaven || []).map(m => ({ titel: `Week ${m.week} · ${m.titel}`, tekst: m.tekst }))],
          ['Regels', plan.regels || []]].filter(([, l]) => l.length).map(([kop, lijst]) => (
          <div key={kop} style={{ marginTop: '1.25rem' }}>
            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#fff', marginBottom: 6 }}>{kop}</div>
            {lijst.map((x, i) => (
              <div key={i} style={{ marginBottom: 8 }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 900, color: '#fff' }}>{x.titel}</div>
                {x.tekst && <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'rgba(255,255,255,0.75)' }}>{x.tekst}</div>}
              </div>
            ))}
          </div>
        ))}
        {plan.pdf_pad && <button onClick={openPdf} disabled={!pdfUrl} style={{ ...kaal, marginTop: '0.5rem', opacity: pdfUrl ? 1 : 0.5 }}><FileText size={16} strokeWidth={2.8} /> PDF van je coach</button>}
      </BladModal>
    </div>
  )
}

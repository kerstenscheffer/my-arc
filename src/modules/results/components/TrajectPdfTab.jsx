// src/modules/results/components/TrajectPdfTab.jsx
// Eind-van-traject-PDF maken. Alles op één scherm: links foto's (dropdowns per
// hoek) en Binnen tegenover nu, rechts wat er verder in de PDF komt (berichten
// per pagina via één dropdown + één tekstvak, intake en trots uitklapbaar).
import { useState, useEffect } from 'react'
import { FileText, Loader, X, Plus } from 'lucide-react'
import TrajectPDFService from '../TrajectPDFService'
import { openTrajectForPrint } from '../trajectPdfGenerator'
import { colors, radius, space } from '../../../ui/tokens'

const ANGLES = [
  { key: 'front', label: 'Front' },
  { key: 'side', label: 'Side' },
  { key: 'back', label: 'Back' },
]

// Berichten per pagina: één dropdown kiest welke, één tekstvak.
const BERICHTEN = [
  { key: 'coverText', label: 'Cover', hint: 'Kort welkomstwoord op de voorpagina.' },
  { key: 'introText', label: 'Inleiding', hint: 'Bericht bij jouw traject in cijfers.' },
  { key: 'photoText', label: 'Gewicht', hint: 'Wat je opviel aan het gewicht.' },
  { key: 'workoutText', label: 'Kracht', hint: 'Wat je opviel aan de kracht.' },
  { key: 'journeyText', label: 'Voeding', hint: 'Hoe kwam de klant binnen, wat hebben jullie bereikt?' },
  { key: 'coachText', label: 'Woord van je coach', hint: 'Wat je de klant meegeeft.' },
  { key: 'planText', label: 'Plan voor hierna', hint: 'Doelen en focus voor de komende periode.' },
]

const fmtDate = (d) => {
  try { return new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: '2-digit' }) } catch { return '' }
}
const nl = (n, dec = 1) => (n == null || n === '' || isNaN(Number(n))) ? '' : Number(n).toLocaleString('nl-NL', { maximumFractionDigits: dec })

// Intake-antwoorden die als citaat in de PDF kunnen. aan = standaard aangevinkt.
const INTAKE_VRAGEN = [
  { key: 'motivation', label: 'Waarom je begon', aan: true },
  { key: 'biggest_obstacle', label: 'Waar je op vastliep', aan: true },
  { key: 'coaching_expectations', label: 'Wat je van coaching wilde', aan: true },
  { key: 'quick_win_2weeks', label: 'Je eerste doel', aan: false },
  { key: 'coaching_goals_extra', label: 'Wat je wilde voelen', aan: false },
  { key: 'intake_slotwoord', label: 'Je einddoel', aan: false },
  { key: 'injuries', label: 'Blessure', aan: false },
]

// Vooringevulde vergelijking: binnen uit de intake, nu uit de laatste weging.
function maakRijen({ client: c, laatsteWeging }) {
  const rijen = []
  const startKg = c.start_weight ?? c.current_weight
  if (startKg != null) rijen.push({ label: 'Gewicht', binnen: `${nl(startKg)} kg`, nu: laatsteWeging ? `${nl(laatsteWeging.weight)} kg` : '' })
  if (c.current_body_fat != null) rijen.push({ label: 'Vetpercentage', binnen: `${nl(c.current_body_fat)}%`, nu: '' })
  if (c.stress_level) rijen.push({ label: 'Stress', binnen: `${c.stress_level} / 10`, nu: '' })
  if (c.sleep_hours != null) rijen.push({ label: 'Slaap', binnen: `${nl(c.sleep_hours)} uur`, nu: '' })
  return rijen
}

// ── Stijl: groot, vet, wit. Eén surface-niveau, geen kaart-in-kaart. ──
const T = { titel: 18, tekst: 15, label: 13 }
const kaart = { background: colors.surface, borderRadius: radius.card, padding: space[4], minHeight: 0 }
const kop = { fontSize: T.tekst, fontWeight: 800, color: colors.textPrimary, marginBottom: space[3] }
const veld = {
  boxSizing: 'border-box', width: '100%', minHeight: 40, padding: `0 ${space[3]}px`,
  background: colors.bg, border: `1px solid ${colors.borderSubtle}`, borderRadius: radius.btn,
  color: colors.textPrimary, fontSize: T.tekst, fontWeight: 700, outline: 'none', fontFamily: 'inherit',
}
const kolomKop = { fontSize: T.label, fontWeight: 800, color: colors.textPrimary, textTransform: 'uppercase', letterSpacing: '0.06em' }
const vinkRij = { display: 'flex', gap: space[3], alignItems: 'flex-start', padding: `${space[2]}px 0`, cursor: 'pointer' }
const vinkje = { width: 18, height: 18, accentColor: colors.accent, flexShrink: 0, marginTop: 2 }

function FotoRij({ hoek, fotos, sel, onPick }) {
  const opties = fotos || []
  const voor = opties.find(p => p.id === sel?.before)
  const na = opties.find(p => p.id === sel?.after)
  const thumb = (p) => <div style={{ width: 36, height: 45, borderRadius: 6, overflow: 'hidden', background: colors.bg, flexShrink: 0 }}>{p && <img src={p.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}</div>
  const kies = (welke, waarde) => (
    <select value={waarde ?? ''} onChange={e => onPick(welke, opties.find(p => String(p.id) === e.target.value)?.id)} style={{ ...veld, cursor: 'pointer', colorScheme: 'dark' }} title={welke === 'before' ? 'Startfoto' : 'Nu-foto'}>
      {opties.map(p => <option key={p.id} value={p.id}>{welke === 'before' ? 'Start' : 'Nu'}: {fmtDate(p.date)}</option>)}
    </select>
  )
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '56px 1fr 1fr auto', gap: space[2], alignItems: 'center', marginBottom: space[2] }}>
      <div style={{ fontSize: T.tekst, fontWeight: 800, color: colors.textPrimary }}>{hoek.label}</div>
      {opties.length ? <>{kies('before', sel?.before)}{kies('after', sel?.after)}</> : <div style={{ gridColumn: 'span 2', fontSize: T.tekst, fontWeight: 700, color: colors.textSecondary }}>Geen foto's</div>}
      <div style={{ display: 'flex', gap: space[1] }}>{thumb(voor)}{thumb(na)}</div>
    </div>
  )
}

function Uitklap({ titel, teller, children }) {
  return (
    <details style={{ borderTop: `1px solid ${colors.borderSubtle}` }}>
      <summary style={{ listStyle: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, fontSize: T.tekst, fontWeight: 800, color: colors.textPrimary }}>
        <span>{titel}</span><span style={{ fontSize: T.label, fontWeight: 800, color: colors.textSecondary }}>{teller} ▾</span>
      </summary>
      <div style={{ paddingBottom: space[2], maxHeight: 260, overflowY: 'auto' }}>{children}</div>
    </details>
  )
}

export default function TrajectPdfTab({ client, db }) {
  const [teksten, setTeksten] = useState({})
  const [actiefBericht, setActiefBericht] = useState('coverText')
  const [options, setOptions] = useState(null)      // { front:[], side:[], back:[] }
  const [selection, setSelection] = useState({})    // { front:{before,after}, ... }
  const [loadingPhotos, setLoadingPhotos] = useState(false)
  const [loading, setLoading] = useState(false)
  const [intakeLaden, setIntakeLaden] = useState(false)
  const [rijen, setRijen] = useState([])
  const [vragen, setVragen] = useState([])
  const [trots, setTrots] = useState([])
  const [lastig, setLastig] = useState([])
  const [intakeDatum, setIntakeDatum] = useState(null)

  // Andere klant: teksten leeg.
  useEffect(() => { setTeksten({}) }, [client?.id])

  // Intake + check-in trots laden en de vergelijking vooraf invullen.
  useEffect(() => {
    let cancelled = false
    setRijen([]); setVragen([]); setTrots([]); setLastig([]); setIntakeDatum(null)
    if (!client?.id || !db?.supabase) return
    setIntakeLaden(true)
    new TrajectPDFService(db.supabase).getIntake(client.id).then(res => {
      if (cancelled) return
      setRijen(maakRijen(res))
      setVragen(INTAKE_VRAGEN.map(v => ({ ...v, tekst: String(res.client[v.key] || '').trim() })).filter(v => v.tekst))
      setTrots(res.trots.map((t, i) => ({ ...t, aan: i < 5 })))
      setLastig((res.lastig || []).map((t, i) => ({ ...t, aan: i < 5 })))
      setIntakeDatum(res.client.intake_completed_at || res.client.coaching_start_date || null)
    }).catch(e => console.error('Intake laden mislukt:', e))
      .finally(() => { if (!cancelled) setIntakeLaden(false) })
    return () => { cancelled = true }
  }, [client?.id, db])

  // Foto-opties laden + standaardkeuze (eerste = Start, laatste = Nu).
  useEffect(() => {
    let cancelled = false
    if (!client?.id || !db?.supabase) { setOptions(null); setSelection({}); return }
    setLoadingPhotos(true)
    ;(async () => {
      try {
        const opts = await new TrajectPDFService(db.supabase).getPhotoOptions(client.id)
        if (cancelled) return
        const defSel = {}
        for (const { key } of ANGLES) {
          const arr = opts[key] || []
          if (arr.length) defSel[key] = { before: arr[0].id, after: arr.length >= 2 ? arr[arr.length - 1].id : arr[0].id }
        }
        setOptions(opts); setSelection(defSel)
      } catch (e) { console.error('Foto-opties laden mislukt:', e); if (!cancelled) setOptions({ front: [], side: [], back: [] }) }
      finally { if (!cancelled) setLoadingPhotos(false) }
    })()
    return () => { cancelled = true }
  }, [client?.id, db])

  const pick = (angle, which, id) => setSelection(s => ({ ...s, [angle]: { ...(s[angle] || {}), [which]: id } }))
  const zetRij = (i, k, v) => setRijen(r => r.map((x, j) => j === i ? { ...x, [k]: v } : x))

  const generate = async () => {
    if (!client?.id) return
    setLoading(true)
    try {
      const svc = new TrajectPDFService(db.supabase)
      // De Promise gaat mee: het venster opent direct, de data volgt.
      await openTrajectForPrint(svc.getTrajectData(client.id, selection), {
        clientName: `${client.first_name || ''} ${client.last_name || ''}`.trim() || 'Klant',
        ...Object.fromEntries(BERICHTEN.map(b => [b.key, teksten[b.key] || ''])),
        binnen: {
          datum: intakeDatum,
          rijen: rijen.filter(r => r.label.trim() && r.nu.trim()),
          vragen: vragen.filter(v => v.aan).map(v => ({ label: v.label, tekst: v.tekst })),
          trots: trots.filter(t => t.aan).map(t => ({ datum: t.datum, tekst: t.tekst })),
          lastig: lastig.filter(t => t.aan).map(t => ({ datum: t.datum, tekst: t.tekst })),
        },
      })
    } catch (e) {
      console.error('Traject-PDF mislukt:', e)
      alert('PDF maken mislukt: ' + (e.message || 'onbekende fout'))
    } finally { setLoading(false) }
  }

  if (!client) {
    return <div style={{ padding: space[8], color: colors.textPrimary, fontSize: T.tekst, fontWeight: 800 }}>Kies eerst een klant links.</div>
  }

  const bericht = BERICHTEN.find(b => b.key === actiefBericht)
  const laadRegel = (tekst) => <div style={{ display: 'flex', alignItems: 'center', gap: space[2], color: colors.textSecondary, fontSize: T.tekst, fontWeight: 700 }}><Loader size={16} style={{ animation: 'spin 1s linear infinite' }} /> {tekst}</div>

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: space[4], gap: space[3], overflowY: 'auto' }}>
      {/* Kop + de enige primaire actie */}
      <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
        <div style={{ fontSize: T.titel, fontWeight: 800, color: colors.textPrimary, flex: 1, minWidth: 200 }}>
          Traject-PDF voor {client.first_name}
        </div>
        <button onClick={generate} disabled={loading} style={{
          display: 'inline-flex', alignItems: 'center', gap: space[2], minHeight: 44, padding: `0 ${space[6]}px`,
          borderRadius: radius.btn, border: 'none', fontSize: T.tekst, fontWeight: 800, cursor: loading ? 'wait' : 'pointer',
          background: loading ? colors.surfaceHover : colors.textPrimary, color: loading ? colors.textSecondary : colors.onAccent,
        }}>
          {loading ? <Loader size={17} style={{ animation: 'spin 1s linear infinite' }} /> : <FileText size={17} />}
          {loading ? 'Bezig…' : 'Maak PDF'}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: space[3], alignItems: 'start' }}>
        {/* ── Links: foto's + binnen tegenover nu ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
          <div style={kaart}>
            <div style={kop}>Foto's</div>
            {loadingPhotos && laadRegel("Foto's laden…")}
            {!loadingPhotos && options && ANGLES.map(a => (
              <FotoRij key={a.key} hoek={a} fotos={options[a.key]} sel={selection[a.key]} onPick={(which, id) => pick(a.key, which, id)} />
            ))}
          </div>

          <div style={kaart}>
            <div style={kop}>Binnen tegenover nu</div>
            {intakeLaden ? laadRegel('Intake laden…') : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr 32px', gap: space[2], alignItems: 'center' }}>
                  <div style={kolomKop}>Wat</div><div style={kolomKop}>Binnen</div><div style={{ ...kolomKop, color: colors.accent }}>Nu</div><div />
                  {rijen.map((r, i) => (
                    <div key={i} style={{ display: 'contents' }}>
                      <input value={r.label} onChange={e => zetRij(i, 'label', e.target.value)} placeholder="Energie" style={veld} />
                      <input value={r.binnen} onChange={e => zetRij(i, 'binnen', e.target.value)} placeholder="Binnen" style={veld} />
                      <input value={r.nu} onChange={e => zetRij(i, 'nu', e.target.value)} placeholder="Leeg = weg" style={{ ...veld, borderColor: r.nu ? colors.accent : colors.borderSubtle }} />
                      <button onClick={() => setRijen(rs => rs.filter((_, j) => j !== i))} title="Regel weg" style={{ width: 32, height: 40, background: 'none', border: 'none', color: colors.textSecondary, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><X size={18} /></button>
                    </div>
                  ))}
                </div>
                <button onClick={() => setRijen(r => [...r, { label: '', binnen: '', nu: '' }])} style={{ marginTop: space[2], display: 'inline-flex', alignItems: 'center', gap: space[1], minHeight: 40, padding: `0 ${space[3]}px`, background: colors.surfaceHover, border: 'none', borderRadius: radius.btn, color: colors.textPrimary, fontSize: T.tekst, fontWeight: 800, cursor: 'pointer' }}><Plus size={16} /> Regel</button>
              </>
            )}
          </div>
        </div>

        {/* ── Rechts: berichten + intake + trots ── */}
        <div style={kaart}>
          <div style={kop}>Berichten</div>
          <select value={actiefBericht} onChange={e => setActiefBericht(e.target.value)} style={{ ...veld, cursor: 'pointer', colorScheme: 'dark', marginBottom: space[2] }}>
            {BERICHTEN.map(b => <option key={b.key} value={b.key}>{b.label}{(teksten[b.key] || '').trim() ? '  ✓ ingevuld' : ''}</option>)}
          </select>
          <textarea value={teksten[actiefBericht] || ''} onChange={e => setTeksten(t => ({ ...t, [actiefBericht]: e.target.value }))}
            rows={5} placeholder={`${bericht.hint} Leeg = niet in de PDF.`}
            style={{ ...veld, minHeight: 120, padding: space[3], lineHeight: 1.5, resize: 'vertical', fontWeight: 600 }} />
          <div style={{ fontSize: T.label, fontWeight: 800, color: colors.textSecondary, margin: `${space[2]}px 0 ${space[3]}px` }}>
            {BERICHTEN.filter(b => (teksten[b.key] || '').trim()).length} van {BERICHTEN.length} berichten ingevuld
          </div>

          <Uitklap titel="Uit de intake" teller={intakeLaden ? '…' : `${vragen.filter(v => v.aan).length} van ${vragen.length} aan`}>
            {vragen.length === 0 && <div style={{ fontSize: T.tekst, fontWeight: 700, color: colors.textSecondary }}>Geen intake gevonden.</div>}
            {vragen.map((v, i) => (
              <label key={v.key} style={vinkRij}>
                <input type="checkbox" checked={v.aan} onChange={e => setVragen(vs => vs.map((x, j) => j === i ? { ...x, aan: e.target.checked } : x))} style={vinkje} />
                <div><div style={{ fontSize: T.tekst, fontWeight: 800, color: colors.textPrimary }}>{v.label}</div><div style={{ fontSize: T.tekst, fontWeight: 600, color: colors.textSecondary, lineHeight: 1.45 }}>{v.tekst}</div></div>
              </label>
            ))}
          </Uitklap>

          <Uitklap titel="Trots op (check-ins)" teller={intakeLaden ? '…' : `${trots.filter(t => t.aan).length} van ${trots.length} aan`}>
            {trots.length === 0 && <div style={{ fontSize: T.tekst, fontWeight: 700, color: colors.textSecondary }}>Geen check-ins gevonden.</div>}
            {trots.map((t, i) => (
              <label key={i} style={vinkRij}>
                <input type="checkbox" checked={t.aan} onChange={e => setTrots(ts => ts.map((x, j) => j === i ? { ...x, aan: e.target.checked } : x))} style={vinkje} />
                <div><div style={{ fontSize: T.tekst, fontWeight: 800, color: colors.textPrimary }}>{fmtDate(t.datum)}</div><div style={{ fontSize: T.tekst, fontWeight: 600, color: colors.textSecondary, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{t.tekst}</div></div>
              </label>
            ))}
          </Uitklap>

          <Uitklap titel="Lastig (check-ins)" teller={intakeLaden ? '…' : `${lastig.filter(t => t.aan).length} van ${lastig.length} aan`}>
            {lastig.length === 0 && <div style={{ fontSize: T.tekst, fontWeight: 700, color: colors.textSecondary }}>Geen check-ins gevonden.</div>}
            {lastig.map((t, i) => (
              <label key={i} style={vinkRij}>
                <input type="checkbox" checked={t.aan} onChange={e => setLastig(ts => ts.map((x, j) => j === i ? { ...x, aan: e.target.checked } : x))} style={vinkje} />
                <div><div style={{ fontSize: T.tekst, fontWeight: 800, color: colors.textPrimary }}>{fmtDate(t.datum)}</div><div style={{ fontSize: T.tekst, fontWeight: 600, color: colors.textSecondary, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{t.tekst}</div></div>
              </label>
            ))}
          </Uitklap>
        </div>
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}

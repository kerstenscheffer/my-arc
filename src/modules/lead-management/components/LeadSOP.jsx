// src/modules/lead-management/components/LeadSOP.jsx
// SOP van het lead-bord (4 dec 2026). Eén lijst regels voor het hele team,
// opgeslagen in de tabel lead_sop (zie lead-sop.sql). Aanpassen kan in de app:
// elke regel een eigen vak, Enter of "+ Regel toevoegen" voor een nieuwe.
// Afvinken geldt per dag en staat in lead_sop_dag (per coach), zodat je met de
// pijltjes kunt terugkijken. Achter een stap het cijfer van die dag
// (get_sop_dagstats, zie lead-sop-dag.sql en sopDag.js).
// Vervangt de vaste SOP_STEPS uit DailyStatsBar.
// Desktop: als kolom rechts naast de kanban-kolommen, in dezelfde stijl
// (`kolom`). Telefoon: dezelfde kolom (met dagen en cijfers) in een venster van onderen.

import { useEffect, useRef, useState } from 'react'
import { Check, Pencil, Plus, Trash2, Loader2, X, ListChecks, ChevronLeft, ChevronRight } from 'lucide-react'
import { Venster, VensterKop, VensterVoet, Knop } from '../../../components/arc-ui'
import zichtbaarPollen from '../../../utils/zichtbaarPollen'
import { dagSleutel, verschuif, dagNaam, stapCijfer } from './sopDag'

const SLEUTEL = 'leads'
const GROEN = '#10b981'
// Oude opslag (vóór 4 dec 2026 alleen in deze browser): eenmalig meenemen.
const leesLokaal = (dag) => { try { return JSON.parse(localStorage.getItem(`leadSopAf:${dag}`) || '[]') } catch { return [] } }

// `stap` + `onStap` (optioneel): de dag hangt aan de dag-pijltjes van het bord
// (0 = vandaag, -1 = gisteren). Pijltjes in de SOP schuiven dan het hele bord mee.
export default function LeadSOP({ supabase, isMobile, onClose, kolom = false, stap, onStap }) {
  const [regels, setRegels] = useState(null)
  const [fout, setFout] = useState('')
  const [bewerk, setBewerk] = useState(null)   // array met concept-regels, of null
  const [bezig, setBezig] = useState(false)
  // De getoonde dag. Blijft het bord over middernacht op 'vandaag' staan, dan
  // schuift hij mee naar de nieuwe dag.
  const [eigenDag, setEigenDag] = useState(dagSleutel)
  const [opVandaag, setOpVandaag] = useState(dagSleutel)
  useEffect(() => {
    const t = setInterval(() => {
      const nu = dagSleutel()
      if (nu !== opVandaag) { setEigenDag(d => (d === opVandaag ? nu : d)); setOpVandaag(nu) }
    }, 60000)
    return () => clearInterval(t)
  }, [opVandaag])
  const gekoppeld = typeof stap === 'number' && typeof onStap === 'function'
  const dag = gekoppeld ? verschuif(opVandaag, Math.min(0, stap)) : eigenDag
  const setDag = (d) => {
    if (!gekoppeld) return setEigenDag(d)
    const verschil = Math.round((new Date(`${d}T12:00:00`) - new Date(`${opVandaag}T12:00:00`)) / 864e5)
    onStap(Math.min(0, verschil))
  }
  const isVandaag = dag === opVandaag

  // Afgevinkt op de getoonde dag (uit lead_sop_dag).
  const [af, setAf] = useState(new Set())
  const [afGeladen, setAfGeladen] = useState(false)
  useEffect(() => {
    let weg = false
    setAfGeladen(false)
    supabase.from('lead_sop_dag').select('af').eq('datum', dag).maybeSingle()
      .then(({ data, error }) => {
        if (weg) return
        let lijst = Array.isArray(data?.af) ? data.af.map(String) : []
        if (!error && !data) {
          const lokaal = leesLokaal(dag)
          if (lokaal.length) {
            lijst = lokaal
            supabase.from('lead_sop_dag').upsert({ datum: dag, af: lokaal }, { onConflict: 'coach_id,datum' }).then(() => null, () => null)
          }
        }
        setAf(new Set(lijst)); setAfGeladen(true)
      }, () => { if (!weg) { setAf(new Set()); setAfGeladen(true) } })
    return () => { weg = true }
  }, [supabase, dag])

  // Cijfers van die dag achter de stappen; vandaag elke 2 minuten bij.
  const [stats, setStats] = useState(null)
  useEffect(() => {
    let weg = false
    setStats(null)
    const haal = () => supabase.rpc('get_sop_dagstats', { p_dag: dag })
      .then(({ data, error }) => { if (!weg && !error && data) setStats(data) }, () => null)
    haal()
    if (!isVandaag) return () => { weg = true }
    const stop = zichtbaarPollen(haal, 120000)
    return () => { weg = true; stop() }
  }, [supabase, dag, isVandaag])
  const velden = useRef([])
  const focusOp = useRef(null)

  useEffect(() => {
    let weg = false
    supabase.from('lead_sop').select('regels').eq('sleutel', SLEUTEL).maybeSingle()
      .then(({ data, error }) => {
        if (weg) return
        if (error) { setFout('SOP laden lukte niet.'); setRegels([]); return }
        setRegels(Array.isArray(data?.regels) ? data.regels.map(String) : [])
      }, () => { if (!weg) { setFout('SOP laden lukte niet.'); setRegels([]) } })
    return () => { weg = true }
  }, [supabase])

  // Na een nieuwe regel de cursor er meteen in.
  useEffect(() => {
    if (focusOp.current == null) return
    velden.current[focusOp.current]?.focus()
    focusOp.current = null
  })

  const wisselAf = (tekst) => {
    if (!afGeladen) return
    const nieuw = new Set(af)
    if (nieuw.has(tekst)) nieuw.delete(tekst); else nieuw.add(tekst)
    setAf(nieuw)
    supabase.from('lead_sop_dag')
      .upsert({ datum: dag, af: [...nieuw], bijgewerkt_op: new Date().toISOString() }, { onConflict: 'coach_id,datum' })
      .then(({ error }) => { if (error) { setAf(af); setFout('Afvinken opslaan lukte niet.') } }, () => { setAf(af); setFout('Afvinken opslaan lukte niet.') })
  }

  const startBewerk = () => { setFout(''); setBewerk(regels?.length ? [...regels] : ['']); focusOp.current = regels?.length ? null : 0 }
  const zetRegel = (i, tekst) => setBewerk(b => b.map((r, n) => (n === i ? tekst : r)))
  const nieuweNa = (i) => { setBewerk(b => [...b.slice(0, i + 1), '', ...b.slice(i + 1)]); focusOp.current = i + 1 }
  const weg = (i) => { setBewerk(b => (b.length > 1 ? b.filter((_, n) => n !== i) : [''])); focusOp.current = Math.max(0, i - 1) }

  const opslaan = async () => {
    const schoon = bewerk.map(r => r.trim()).filter(Boolean)
    setBezig(true); setFout('')
    const { error } = await supabase.from('lead_sop')
      .upsert({ sleutel: SLEUTEL, regels: schoon, bijgewerkt_op: new Date().toISOString() }, { onConflict: 'sleutel' })
      .then(r => r, e => ({ error: e }))
    setBezig(false)
    if (error) { setFout('Opslaan lukte niet. Probeer het nog een keer.'); return }
    setRegels(schoon); setBewerk(null)
  }

  const klaar = regels ? regels.filter(r => af.has(r)).length : 0
  const tekst = { fontSize: isMobile ? '1.02rem' : '1rem', fontWeight: 800, color: '#fff', lineHeight: 1.4 }

  if (kolom || isMobile) {
    const KLEUR = GROEN
    const kopKnop = {
      width: 24, height: 24, padding: 0, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 6,
      color: 'rgba(255,255,255,0.7)', cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
    }
    const kaart = (aan) => ({
      background: '#141414', border: '1px solid rgba(255,255,255,0.08)', borderLeft: `3px solid ${aan ? KLEUR : 'rgba(255,255,255,0.35)'}`,
      borderRadius: 14, boxSizing: 'border-box', width: '100%',
    })
    const kolomBlok = (
      <div style={{
        width: kolom ? 320 : '100%', flexShrink: 0, maxHeight: kolom ? 'max(480px, calc(100vh - 230px))' : '88vh', background: '#0a0a0a',
        border: kolom ? '1px solid rgba(255,255,255,0.06)' : 'none', borderRadius: kolom ? 12 : 0, display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>
        {/* Kop zoals een sectie: stip, naam, teller, knoppen. */}
        <div style={{ padding: '0.5rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.375rem', flexShrink: 0 }}>
          <ListChecks size={14} strokeWidth={2.6} color={KLEUR} style={{ flexShrink: 0 }} />
          <h3 style={{ margin: 0, flex: 1, minWidth: 0, fontSize: '0.85rem', fontWeight: 900, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {bewerk ? 'SOP aanpassen' : 'SOP'}
          </h3>
          {!bewerk && regels?.length > 0 && (
            <span style={{ fontSize: '0.75rem', fontWeight: 900, color: klaar === regels.length ? KLEUR : '#fff' }}>{klaar === regels.length ? 'Klaar ✓' : `${klaar}/${regels.length}`}</span>
          )}
          {!bewerk && regels && <button type="button" onClick={startBewerk} title="SOP aanpassen" aria-label="SOP aanpassen" style={kopKnop}><Pencil size={11} /></button>}
          {!bewerk && <button type="button" onClick={onClose} title="SOP inklappen" aria-label="SOP inklappen" style={kopKnop}><X size={12} /></button>}
        </div>

        {/* Dag kiezen: alleen als de SOP los van het bord staat. Op het bord
            kies je de dag met ‹ › bij de stats (4 dec 2026). */}
        {!bewerk && !gekoppeld && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, padding: '0 0.5rem 0.4rem', flexShrink: 0 }}>
            <button type="button" onClick={() => setDag(verschuif(dag, -1))} aria-label="Vorige dag" title="Vorige dag" style={{ ...kopKnop, width: 30, height: 30, background: 'transparent', border: 'none', color: '#fff' }}><ChevronLeft size={18} strokeWidth={2.8} /></button>
            <button type="button" onClick={() => setDag(opVandaag)} disabled={isVandaag} title={isVandaag ? undefined : 'Terug naar vandaag'} style={{
              minWidth: 110, padding: '0.2rem 0.5rem', background: 'transparent', border: 'none', color: '#fff', fontSize: '0.95rem', fontWeight: 900,
              fontFamily: 'inherit', cursor: isVandaag ? 'default' : 'pointer', touchAction: 'manipulation',
            }}>{dagNaam(dag)}</button>
            <button type="button" onClick={() => !isVandaag && setDag(verschuif(dag, 1))} disabled={isVandaag} aria-label="Volgende dag" title="Volgende dag" style={{ ...kopKnop, width: 30, height: 30, background: 'transparent', border: 'none', color: isVandaag ? 'rgba(255,255,255,0.2)' : '#fff', cursor: isVandaag ? 'default' : 'pointer' }}><ChevronRight size={18} strokeWidth={2.8} /></button>
          </div>
        )}

        {/* Voortgang van die dag: de lijn onder de kop vult zich groen. */}
        <div role="progressbar" aria-label={`SOP ${dagNaam(dag).toLowerCase()}`} aria-valuemin={0} aria-valuemax={regels?.length || 0} aria-valuenow={klaar}
          style={{ height: 3, flexShrink: 0, background: 'rgba(255,255,255,0.14)' }}>
          <div style={{ height: '100%', width: `${regels?.length && !bewerk ? (klaar / regels.length) * 100 : 0}%`, background: KLEUR, transition: 'width 0.35s ease', boxShadow: klaar && regels && klaar === regels.length ? `0 0 8px ${KLEUR}` : 'none' }} />
        </div>
        <div style={{ padding: '0.5rem', flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {regels === null && (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '1.5rem 0' }}><Loader2 size={20} color="#fff" style={{ animation: 'sopDraai 1s linear infinite' }} /><style>{'@keyframes sopDraai { to { transform: rotate(360deg) } }'}</style></div>
          )}
          {regels && !bewerk && regels.length === 0 && (
            <button type="button" onClick={startBewerk} style={{ ...kaart(false), padding: '1rem', color: '#fff', fontSize: '0.85rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Nog geen stappen. Tik om te maken.</button>
          )}
          {regels && !bewerk && regels.map((r, i) => {
            const aan = af.has(r)
            return (
              <button key={`${i}-${r}`} type="button" onClick={() => wisselAf(r)} aria-pressed={aan} aria-label={`${r}: ${aan ? 'gedaan, tik om terug te zetten' : 'afvinken'}`} style={{
                ...kaart(aan), display: 'flex', alignItems: 'center', gap: 10, padding: '0.65rem 0.75rem', textAlign: 'left',
                cursor: 'pointer', fontFamily: 'inherit', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
              }}>
                <span style={{
                  width: 22, height: 22, flexShrink: 0, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: 'transparent', border: '1.5px solid rgba(255,255,255,0.3)', opacity: aan ? 0.4 : 1,
                  color: '#fff', fontSize: '0.7rem', fontWeight: 900,
                }}>{i + 1}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: '0.82rem', fontWeight: 800, lineHeight: 1.4, color: '#fff', opacity: aan ? 0.4 : 1, textDecoration: aan ? 'line-through' : 'none' }}>{r}</span>
                {(() => {
                  const c = stapCijfer(r, stats)
                  if (!c) return null
                  return (
                    <span title={c.titel} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0, color: c.goed ? '#fff' : 'rgba(255,255,255,0.45)', fontSize: '0.9rem', fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>
                      <c.Icon size={14} strokeWidth={2.6} color={c.goed ? KLEUR : 'rgba(255,255,255,0.45)'} />{c.tekst}
                    </span>
                  )
                })()}
                {/* Afvinken: check in een cirkel rechts, groen als het gedaan is. */}
                <span aria-hidden="true" style={{
                  width: 26, height: 26, flexShrink: 0, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: aan ? KLEUR : 'transparent', border: `2px solid ${aan ? KLEUR : 'rgba(255,255,255,0.4)'}`,
                  transition: 'background 0.15s, border-color 0.15s',
                }}><Check size={15} strokeWidth={3.4} color={aan ? '#fff' : 'rgba(255,255,255,0.45)'} /></span>
              </button>
            )
          })}

          {bewerk && bewerk.map((r, i) => (
            <div key={i} style={{ ...kaart(false), display: 'flex', alignItems: 'center', gap: 6, padding: '0.35rem 0.35rem 0.35rem 0.65rem' }}>
              <span style={{ width: 16, flexShrink: 0, color: 'rgba(255,255,255,0.55)', fontSize: '0.75rem', fontWeight: 900 }}>{i + 1}</span>
              <input
                ref={el => { velden.current[i] = el }}
                value={r}
                onChange={e => zetRegel(i, e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') { e.preventDefault(); nieuweNa(i) }
                  if (e.key === 'Backspace' && r === '' && bewerk.length > 1) { e.preventDefault(); weg(i) }
                }}
                placeholder={i === 0 ? 'Eerste stap…' : 'Volgende stap…'}
                style={{ flex: 1, minWidth: 0, minHeight: 34, padding: '0.3rem 0.2rem', background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontSize: '0.82rem', fontWeight: 800, fontFamily: 'inherit' }}
              />
              <button type="button" onClick={() => weg(i)} aria-label={`Regel ${i + 1} verwijderen`} style={{ ...kopKnop, width: 28, height: 28, background: 'transparent', border: 'none' }}><Trash2 size={13} /></button>
            </div>
          ))}
          {bewerk && (
            <button type="button" onClick={() => nieuweNa(bewerk.length - 1)} style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, borderRadius: 14,
              background: 'transparent', border: '1.5px dashed rgba(255,255,255,0.25)', color: '#fff', fontSize: '0.8rem', fontWeight: 800,
              cursor: 'pointer', fontFamily: 'inherit', touchAction: 'manipulation',
            }}><Plus size={14} strokeWidth={3} /> Regel toevoegen</button>
          )}
          {fout && <div style={{ color: '#ef4444', fontSize: '0.8rem', fontWeight: 800 }}>{fout}</div>}
        </div>

        {bewerk && (
          <div style={{ display: 'flex', gap: 6, padding: '0.5rem', borderTop: '1px solid rgba(255,255,255,0.06)', flexShrink: 0 }}>
            <Knop soort="stil" flex={1} onClick={() => { setBewerk(null); setFout('') }} disabled={bezig}>Annuleren</Knop>
            <Knop flex={2} onClick={opslaan} disabled={bezig}>{bezig ? 'Opslaan…' : 'Opslaan'}</Knop>
          </div>
        )}
      </div>
    )
    if (kolom) return kolomBlok
    return <Venster isMobile onClose={bewerk ? undefined : onClose} maxWidth={560}>{kolomBlok}</Venster>
  }

  const inhoud = (
    <>
      <VensterKop
        isMobile={isMobile}
        titel={bewerk ? 'SOP aanpassen' : 'SOP lead-bord'}
        sub={!bewerk && regels?.length ? `${klaar} van ${regels.length} gedaan vandaag` : null}
        onClose={bewerk ? null : onClose}
        rechts={!bewerk && regels && (
          <button type="button" onClick={startBewerk} style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 36, padding: '0 0.85rem', borderRadius: 10,
            background: 'rgba(255,255,255,0.08)', border: 'none', color: '#fff', fontSize: '0.9rem', fontWeight: 900,
            cursor: 'pointer', fontFamily: 'inherit', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
          }}><Pencil size={15} strokeWidth={2.8} /> Aanpassen</button>
        )}
      />

      <div style={{ flex: 1, overflowY: 'auto', padding: isMobile ? '0.75rem 1rem' : '0.9rem 1.15rem' }}>
        {regels === null && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '2rem 0' }}><Loader2 size={24} color="#fff" style={{ animation: 'sopDraai 1s linear infinite' }} /><style>{'@keyframes sopDraai { to { transform: rotate(360deg) } }'}</style></div>
        )}

        {/* Lezen en afvinken */}
        {regels && !bewerk && (regels.length === 0 ? (
          <div style={{ ...tekst, textAlign: 'center', padding: '1.5rem 0' }}>Nog geen stappen. Tik op Aanpassen.</div>
        ) : regels.map((r, i) => {
          const aan = af.has(r)
          return (
            <button key={`${i}-${r}`} type="button" onClick={() => wisselAf(r)} style={{
              width: '100%', display: 'flex', alignItems: 'flex-start', gap: 12, padding: '0.75rem 0', textAlign: 'left',
              background: 'transparent', border: 'none', borderBottom: i < regels.length - 1 ? '1px solid rgba(255,255,255,0.07)' : 'none',
              cursor: 'pointer', fontFamily: 'inherit', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            }}>
              <span style={{
                width: 28, height: 28, flexShrink: 0, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                background: aan ? GROEN : 'transparent', border: `2px solid ${aan ? GROEN : 'rgba(255,255,255,0.35)'}`,
                color: '#fff', fontSize: '0.85rem', fontWeight: 900,
              }}>{aan ? <Check size={16} strokeWidth={3.4} /> : i + 1}</span>
              <span style={{ ...tekst, flex: 1, minWidth: 0, paddingTop: 3, opacity: aan ? 0.45 : 1, textDecoration: aan ? 'line-through' : 'none' }}>{r}</span>
            </button>
          )
        }))}

        {/* Aanpassen: elke regel een eigen vak */}
        {bewerk && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {bewerk.map((r, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 24, flexShrink: 0, textAlign: 'right', color: 'rgba(255,255,255,0.6)', fontSize: '0.95rem', fontWeight: 900 }}>{i + 1}</span>
                <input
                  ref={el => { velden.current[i] = el }}
                  value={r}
                  onChange={e => zetRegel(i, e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); nieuweNa(i) }
                    if (e.key === 'Backspace' && r === '' && bewerk.length > 1) { e.preventDefault(); weg(i) }
                  }}
                  placeholder={i === 0 ? 'Eerste stap…' : 'Volgende stap…'}
                  enterKeyHint="next"
                  style={{
                    flex: 1, minWidth: 0, boxSizing: 'border-box', minHeight: 46, padding: '0.6rem 0.8rem', borderRadius: 10,
                    background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.14)', outline: 'none',
                    color: '#fff', fontSize: '1rem', fontWeight: 800, fontFamily: 'inherit',
                  }}
                />
                <button type="button" onClick={() => weg(i)} aria-label={`Regel ${i + 1} verwijderen`} style={{
                  width: 40, height: 40, flexShrink: 0, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: 'transparent', border: 'none', cursor: 'pointer', touchAction: 'manipulation',
                }}><Trash2 size={18} strokeWidth={2.6} color="rgba(255,255,255,0.6)" /></button>
              </div>
            ))}
            <button type="button" onClick={() => nieuweNa(bewerk.length - 1)} style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, marginTop: 4, borderRadius: 10,
              background: 'transparent', border: '1.5px dashed rgba(255,255,255,0.35)', color: '#fff', fontSize: '1rem', fontWeight: 900,
              cursor: 'pointer', fontFamily: 'inherit', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            }}><Plus size={18} strokeWidth={3.2} /> Regel toevoegen</button>
          </div>
        )}

        {fout && <div style={{ marginTop: 10, color: '#ef4444', fontSize: '0.95rem', fontWeight: 800 }}>{fout}</div>}
      </div>

      {bewerk && (
        <VensterVoet isMobile={isMobile}>
          <Knop soort="stil" flex={1} onClick={() => { setBewerk(null); setFout('') }} disabled={bezig}>Annuleren</Knop>
          <Knop flex={2} onClick={opslaan} disabled={bezig}>{bezig ? 'Opslaan…' : 'Opslaan'}</Knop>
        </VensterVoet>
      )}
    </>
  )

  return (
    <Venster isMobile={isMobile} onClose={bewerk ? undefined : onClose} maxWidth={560}>
      {inhoud}
    </Venster>
  )
}

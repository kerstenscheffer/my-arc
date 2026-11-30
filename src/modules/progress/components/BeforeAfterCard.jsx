// src/modules/progress/components/BeforeAfterCard.jsx
// Automatische before/after-transformatiekaart (client-kant). Pakt de EERSTE en
// LAATSTE voorkant-foto uit ch8_progress_photos, tekent ze naast elkaar in een
// 4:5-frame met de MA-COACHING-overlay en de maand-labels ("Maand 1" links,
// "Maand X" rechts). Downloadbaar als PNG.
//
// `bare` = alleen de 4:5-kaart (voor gebruik als preview-blok), zonder eigen
// kop; `fallbackUrl` = afbeelding om te tonen als er nog geen 2 voorkant-foto's
// zijn, met de overlay eroverheen zodat het altijd branded oogt.

import { useEffect, useRef, useState } from 'react'
import { Download, Loader } from 'lucide-react'
import { tekenTransformatie, OVERLAY_SRC } from './transformatieKaart'

// De tabel bevat 'front', 'side', 'back', 'pump' en incidenteel Nederlandse
// varianten ('voor', 'zij'). Eén matcher voor alle hoeken.
const HOEK_WOORDEN = {
  front: ['front', 'voor'],
  side:  ['side', 'zij'],
  back:  ['back', 'achter', 'rug'],
}
const hoekVan = (p) => (p.metadata?.subtype || p.photo_type || '').toLowerCase()
const isHoek = (p, hoek) => {
  const s = hoekVan(p)
  return (HOEK_WOORDEN[hoek] || []).some(w => s === w || s.includes(w))
}
const isFront = (p) => isHoek(p, 'front')

// `hoek` dwingt één specifieke opname-hoek af ('front' | 'side' | 'back') in
// plaats van "voorkant, anders de eerste groep met twee foto's". `fotos` laat
// de aanroeper een al opgehaalde lijst meegeven, zodat drie kaarten naast
// elkaar niet drie keer dezelfde query doen.
// `verbergDownload`: geen download-knop over de foto. In een preview van 120
// pixels breed is die knop het halve plaatje, en downloaden doe je vanuit de
// foto-sectie zelf.
export default function BeforeAfterCard({ client, db, isMobile, bare = false, fallbackUrl = null, hoek = null, fotos = null, bijschrift = null, verbergDownload = false }) {
  const canvasRef = useRef(null)
  const [status, setStatus] = useState('loading') // loading | ready | empty | error
  const [pair, setPair] = useState(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!fotos && (!client?.id || !db?.supabase)) return
      setStatus('loading')
      try {
        let data = fotos
        if (!data) {
          const res = await db.supabase
            .from('ch8_progress_photos')
            .select('id, photo_url, photo_type, photo_date, metadata')
            .eq('client_id', client.id)
            .order('photo_date', { ascending: true })
          data = res.data
        }
        const all = (data || [])
          .filter(p => p.photo_url)
          .sort((a, b) => new Date(a.photo_date) - new Date(b.photo_date))

        // Vaste hoek: alleen die hoek, geen terugval op een andere. Anders zou
        // de 'Achter'-kolom stiekem voorkant-foto's kunnen tonen.
        if (hoek) {
          const eigen = all.filter(p => isHoek(p, hoek))
          if (!eigen.length) { if (!cancelled) setStatus('empty'); return }
          // Eén foto: alvast de linkerhelft (30 nov 2026, Kersten).
          if (!cancelled) setPair({ first: eigen[0], last: eigen.length >= 2 ? eigen[eigen.length - 1] : null })
          return
        }

        const front = all.filter(isFront)
        let use
        if (front.length >= 2) {
          use = front
        } else {
          // Group by angle, pick first group with 2+ photos — never mix angles
          const groups = {}
          for (const p of all) {
            const a = (p.metadata?.subtype || p.photo_type || 'overig').toLowerCase()
            ;(groups[a] = groups[a] || []).push(p)
          }
          const withTwo = Object.values(groups).find(g => g.length >= 2)
          use = withTwo || []
        }
        if (use.length < 2 && front.length === 1) use = front
        if (!use.length) { if (!cancelled) setStatus('empty'); return }
        if (!cancelled) setPair({ first: use[0], last: use.length >= 2 ? use[use.length - 1] : null })
      } catch (e) { console.error('BeforeAfter laden mislukt:', e); if (!cancelled) setStatus('error') }
    })()
    return () => { cancelled = true }
  }, [client?.id, db, hoek, fotos])

  useEffect(() => {
    if (!pair) return
    let cancelled = false
    ;(async () => {
      try {
        const canvas = canvasRef.current
        if (!canvas || cancelled) return
        const klaar = await tekenTransformatie(canvas, pair.first, pair.last, { afgebroken: () => cancelled })
        if (klaar && !cancelled) setStatus('ready')
      } catch (e) { console.error('BeforeAfter tekenen mislukt:', e); if (!cancelled) setStatus('error') }
    })()
    return () => { cancelled = true }
  }, [pair])

  const download = (e) => {
    e?.stopPropagation?.()
    try {
      const a = document.createElement('a')
      a.href = canvasRef.current.toDataURL('image/png')
      a.download = `myarc-transformatie-${(client.first_name || 'client').toLowerCase()}.png`
      document.body.appendChild(a); a.click(); a.remove()
    } catch (err) { console.error('Download mislukt:', err); alert('Download lukt niet (foto-beveiliging). Probeer later opnieuw.') }
  }

  // ── 4:5-canvas (of nette fallback) ──
  const canvasArea = (
    <div style={{ position: 'relative', width: '100%', maxWidth: bare ? '100%' : 480, margin: '0 auto', aspectRatio: '4 / 5', borderRadius: 14, overflow: 'hidden', background: '#0a0a0a' }}>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: status === 'ready' ? 'block' : 'none' }} />

      {(status === 'empty' || status === 'error') && (
        <>
          {fallbackUrl
            ? <div style={{ position: 'absolute', inset: 0, backgroundImage: `url(${fallbackUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
            : <div style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,0.03)' }} />}
          <img src={OVERLAY_SRC} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }} />
          {status === 'empty' && (
            <div style={{ position: 'absolute', top: 10, left: 10, right: 10, textAlign: 'center', fontSize: 12, fontWeight: 700, color: 'rgba(255,255,255,0.85)', textShadow: '0 1px 3px rgba(0,0,0,0.8)' }}>
              {hoek ? 'Nog geen foto' : "Nog geen before/after — upload 2 voorkant-foto's"}
            </div>
          )}
        </>
      )}

      {status === 'loading' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.4)', gap: 8 }}>
          <Loader size={18} style={{ animation: 'spin 1s linear infinite' }} /> Laden…
        </div>
      )}

      {status === 'ready' && !verbergDownload && (
        <button onClick={download} title="Download" style={{ position: 'absolute', top: 8, right: 8, width: 38, height: 38, borderRadius: 10, background: '#fff', color: '#000', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(0,0,0,0.4)', touchAction: 'manipulation' }}>
          <Download size={16} />
        </button>
      )}
      {bijschrift && (
        <div style={{
          position: 'absolute', top: 6, left: 8, zIndex: 2,
          fontSize: '0.78rem', fontWeight: 900, color: '#fff',
          textShadow: '0 1px 4px rgba(0,0,0,0.9)', pointerEvents: 'none',
        }}>{bijschrift}</div>
      )}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )

  if (bare) return canvasArea

  return (
    <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 16, padding: isMobile ? 12 : 16, marginBottom: 16 }}>
      <div style={{ fontSize: 15, fontWeight: 800, color: '#fff', marginBottom: 12 }}>Jouw transformatie</div>
      {canvasArea}
    </div>
  )
}

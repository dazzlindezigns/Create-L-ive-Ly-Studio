import { useState, useEffect } from 'react'
import { GIFT_WRAP } from '../brand'
import { designLines, sizeOf, wrapItems, designTitle } from '../lib/giftWrap'
import { drawSheet, drawTile, loadDesignImages, loadFonts, printFile, tileInches, artDpi } from '../lib/wrapRender'
import { api } from '../lib/api'
import { ui, Button } from './ui'

// The clean design file (private wrap-files bucket) for printing — customers only ever saw a watermarked
// preview (`d.art`, order-files/wrap-preview/…). The server finds the clean file (api/_handlers/wrap-print-files.js),
// even when the order is missing its path. Never print the watermarked preview: if no clean file is found, say so.
// Older orders, made before files were private, have a clean public `d.art` (no wrap-preview in it).
const cleanFiles = {} // orderId → promise of [{ url, path } | null]
const isPreview = (u) => typeof u === 'string' && /\/wrap-preview\//.test(u)
async function printSource(order, d, n) {
  if (!cleanFiles[order.id]) cleanFiles[order.id] = api('wrap-print-files', { auth: true, body: { orderId: order.id } }).then(r => r.files || [])
  let files
  try { files = await cleanFiles[order.id] } catch (e) { delete cleanFiles[order.id]; throw new Error(`The clean print file couldn’t be loaded — ${e.message}. Reload to try again.`) }
  const f = files[n - 1]
  if (f?.url) return { ...d, art: f.url }
  if (isPreview(d.art)) { delete cleanFiles[order.id]; throw new Error('The clean (no watermark) print file for this design couldn’t be found, so nothing was downloaded. Don’t print the preview — it has the watermark.') }
  return d
}

// Order page card for Custom Gift Wrap: the design exactly as the customer approved it, and the files to print.
// Everything is drawn from orders.wrap_design by src/lib/wrapRender.js — the same code their preview used.
// One card per design (cart orders can have several, each with its own size and rolls).
export function WrapPrintSection({ order, flash }) {
  const items = wrapItems(order)
  return items.map((d, i) => <WrapDesignCard key={i} order={order} d={d} n={i + 1} count={items.length} flash={flash} />)
}

function WrapDesignCard({ order, d, n, count, flash }) {
  const rolls = d.quantity || 1
  const [preview, setPreview] = useState(null)
  const [sharp, setSharp] = useState(null) // design art's pixels per inch at print size
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [cleanArt, setCleanArt] = useState('') // signed link to the clean design file
  const size = d && sizeOf(d.size)

  useEffect(() => {
    if (!d) return
    let cancelled = false
    ;(async () => {
      try {
        await loadFonts()
        const src = await printSource(order, d, n)
        if (!cancelled) setCleanArt(src.art)
        const imgs = await loadDesignImages(src)
        if (!cancelled) { setPreview(drawSheet(d, imgs, 300 / (size?.inches[0] || 24)).toDataURL('image/jpeg', 0.85)); setSharp(artDpi(d, imgs)) }
      } catch (e) { if (!cancelled) setErr(e.message) }
    })()
    return () => { cancelled = true }
  }, [order.id, n]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return null
  const base = `gift-wrap-${order.id.slice(0, 8)}${count > 1 ? `-design${n}` : ''}-${d.size}`
  const save = (blob, name) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  }
  const run = async (what) => {
    setBusy(what); setErr('')
    try {
      await loadFonts()
      const imgs = await loadDesignImages(await printSource(order, d, n))
      if (what === 'print') {
        const out = await printFile(d, imgs)
        save(out.blob, `${base}-${out.dpi}dpi.jpg`)
        flash(out.dpi < GIFT_WRAP.printDpi ? `Saved at ${out.dpi} dpi — this device couldn’t hold ${GIFT_WRAP.printDpi}; use a computer for full quality` : 'Print file downloaded')
      } else {
        const tile = drawTile(d, imgs, Math.round(tileInches(d, imgs)[0] * GIFT_WRAP.printDpi))
        save(await new Promise(r => tile.toBlob(r, 'image/png')), `${base}-pattern-tile.png`)
        flash('Pattern tile downloaded')
      }
    } catch (e) { setErr(e.message) } finally { setBusy('') }
  }

  return (
    <section style={ui.card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <h2 style={ui.h2}>{count > 1 ? `Design ${n} of ${count}` : 'Print file'}</h2>
        <span style={ui.muted}>{size?.label} · {rolls} roll{rolls > 1 ? 's' : ''}</span>
      </div>
      <p style={{ ...ui.muted, marginTop: -6 }}>{count > 1 && <><strong>{designTitle(d)}</strong> · </>}Exactly what they approved — no proof needed. Print it as is.</p>
      {preview ? <img src={preview} alt="Approved design" style={styles.preview} /> : <div style={{ ...styles.preview, aspectRatio: size ? `${size.inches[0]} / ${size.inches[1]}` : '2 / 3' }} />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
        <Button block loading={busy === 'print'} disabled={!!busy} onClick={() => run('print')}>⬇ Download print file ({size?.label}, {GIFT_WRAP.printDpi} dpi JPG)</Button>
        <div style={ui.row}>
          <Button small variant="ghost" loading={busy === 'tile'} disabled={!!busy} onClick={() => run('tile')}>Pattern tile (PNG)</Button>
          {cleanArt && !isPreview(cleanArt) && <a href={cleanArt} target="_blank" rel="noreferrer" style={styles.fileLink}>Design art (clean) ↗</a>}
          {d.photo && <a href={d.photo} target="_blank" rel="noreferrer" style={styles.fileLink}>Their photo ↗</a>}
        </div>
      </div>
      {rolls > 1 && <div style={{ ...ui.hint, marginTop: 8 }}>Print <strong>{rolls}</strong> copies of this file.</div>}
      {sharp != null && (
        <div style={{ ...ui.hint, marginTop: 8, color: sharp < 100 ? 'var(--warning)' : undefined, fontWeight: sharp < 100 ? 700 : undefined }}>
          Design sharpness: about <strong>{sharp} dpi</strong> at print size{sharp < 100 ? ' — may look soft up close; upscale it in your print software if you want it crisper.' : sharp < 150 ? ' — good for wrapping paper.' : ' — crisp.'}
        </div>
      )}
      <div style={{ ...ui.hint, marginTop: 8 }}>Best downloaded on a computer — the full sheet is a large image. If a phone can’t hold it, a lower-resolution file is saved instead.</div>
      {err && <div style={{ ...ui.error, marginTop: 8 }}>{err}</div>}
      <div style={{ marginTop: 12 }}>
        {designLines(d).map(([k, v]) => (
          <div key={k} style={styles.line}><span style={ui.muted}>{k}</span><span style={{ textAlign: 'right' }}>{v}</span></div>
        ))}
      </div>
    </section>
  )
}

const styles = {
  preview: { width: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 8, background: 'var(--card2)', border: '1px solid var(--border)', display: 'block' },
  fileLink: { fontSize: 13, fontWeight: 700, alignSelf: 'center' },
  line: { display: 'flex', justifyContent: 'space-between', gap: 12, padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13.5 },
}

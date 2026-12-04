import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { api, uploadFile } from '../lib/api'
import { fmt } from '../lib/money'
import { BRAND, GIFT_WRAP, REFUND_POLICY } from '../brand'
import { wrapSettings, wrapCartTotals, designTitle, MAX_CART, cleanDesign, designProblem, scaleInches, sizeOf, nameLabel, MAX_ROLLS, PATHS, PHOTO_STYLES, NAME_MODES, letteringFor, typesetFont } from '../lib/giftWrap'
import { drawTile, drawSheet, loadDesignImages, loadFonts, tileInches } from '../lib/wrapRender'
import { SiteHeader, SiteFooter } from '../components/SiteChrome'
import { ui, Button, Field, Input, TextArea, Select, Loading, Modal } from '../components/ui'

const MAX_PHOTO_MB = 20
// Designs are shown watermarked; also skip the "Save image" menu and dragging the picture out.
const noSave = (e) => e.preventDefault()
const SMALL_PHOTO_PX = 1000 // shorter side below this may print soft
const MAX_VERSIONS = 6      // design assistant results kept to pick from

// /gift-wrap — Custom Gift Wrap: the story (from her gift wrap site), her starting designs, and the designer:
// size → design assistant art → optional photo → name + lettering → delivery → pay. The preview is drawn by
// src/lib/wrapRender.js from the same recipe as her print file, so what they approve is exactly what prints.
export default function GiftWrap() {
  const [settings, setSettings] = useState(null)
  const [d, setD] = useState({ path: 'style', sample: '', themes: [], size: '', quantity: 1, background: GIFT_WRAP.backgrounds[0][0], art: '', artId: '', artPrompt: '', artName: '', photo: '', photoStyle: 'cartoon', name: '', age: '', nameMode: 'art', font: 'auto', ink: 'auto', scale: 'medium', sheetScale: 'full' })
  const builderRef = useRef(null)

  useEffect(() => {
    document.title = `${GIFT_WRAP.name} · ${BRAND.name}`
    api('get-settings').then(setSettings).catch(() => setSettings({}))
  }, [])
  if (!settings) return <Loading />
  const wrap = wrapSettings(settings)
  const set = (patch) => setD(prev => ({ ...prev, ...patch }))
  const toBuilder = () => builderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const designMyOwn = () => { set({ path: 'photo', art: '', artId: '', artName: '' }); toBuilder() }

  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh' }}>
      <SiteHeader />
      {wrap.notice && <div style={s.notice}>{wrap.notice}</div>}

      {/* Hero */}
      <section className="container" style={{ paddingTop: 28 }}>
        <img src={GIFT_WRAP.cover} alt={`${BRAND.name} custom wrapping paper — personalized designs for every occasion`} style={s.cover} fetchpriority="high" />
        <div style={{ textAlign: 'center', maxWidth: 720, margin: '26px auto 0' }}>
          <span style={s.newPill}>{GIFT_WRAP.badge}</span>
          <div style={{ ...ui.eyebrow, marginTop: 12 }}>{GIFT_WRAP.kicker}</div>
          <h1 style={s.h1}>{GIFT_WRAP.headline} <span style={s.accent}>{GIFT_WRAP.headlineAccent}</span></h1>
          <p style={{ ...s.lead, margin: '14px auto 0' }}>{GIFT_WRAP.intro}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18, justifyContent: 'center' }}>
            <button type="button" onClick={designMyOwn} style={s.btn}>Design my own →</button>
            <a href="#designs" style={s.btnGhost}>See designs</a>
          </div>
          <div style={{ ...s.priceRow, justifyContent: 'center' }}>{wrap.sizes.map(z => <span key={z.key}><strong>{z.label}</strong> · {fmt(z.price)}</span>)}</div>
        </div>
      </section>

      {/* Starting designs (editable in Shop → Gift wrap) */}
      {wrap.samples.length > 0 && (
        <section id="designs" className="container" style={{ paddingTop: 56, scrollMarginTop: 80 }}>
          <div style={{ textAlign: 'center', marginBottom: 18 }}>
            <div style={ui.eyebrow}>A few favorites</div>
            <h2 style={s.h2}>Start with a style you love</h2>
            <p style={ui.muted}>Love one? Pick it and add their name — or design your own from a photo or your idea.</p>
          </div>
          <div style={s.samples}>
            {wrap.samples.map(x => (
              <article key={x.key} style={s.sample}>
                <img src={x.image} alt={`${x.name} gift wrap`} loading="lazy" style={s.sampleImg} />
                <div style={{ padding: '14px 16px 18px' }}>
                  {x.kicker && <div style={ui.eyebrow}>{x.kicker}</div>}
                  <div style={s.sampleName}>{x.name}</div>
                  {x.text && <p style={{ ...ui.muted, margin: '6px 0 12px', lineHeight: 1.5 }}>{x.text}</p>}
                  <button type="button" onClick={() => { set({ path: 'style', sample: x.key, art: x.print || '', artId: '', artPrompt: x.print ? `Her design: ${x.name}` : '', artName: '', nameMode: x.print ? 'typeset' : 'art', layout: x.print ? 'tile' : 'sheet' }); toBuilder() }} style={s.linkBtn}>Start with this style →</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* How it works */}
      <section className="container" style={{ paddingTop: 56 }}>
        <div style={s.howWrap}>
          <div style={{ textAlign: 'center' }}>
            <div style={ui.eyebrow}>Simple as 1, 2, 3</div>
            <h2 style={s.h2}>How it works</h2>
          </div>
          <div className="grid-3" style={s.steps}>
            {[
              ['Pick how to design', 'Start with one of our designs, design your own from their photo and a theme, or describe your idea.'],
              ['Make it theirs', 'Add their name and age (optional). Make versions until you love it — the preview is exactly what prints.'],
              ['Pick a size & order', `${GIFT_WRAP.finish}: ${wrap.sizes.map(z => `${z.label} — ${fmt(z.price)}`).join(', ')}. We print it just as you approved.`],
            ].map(([t, x], i) => (
              <div key={t} style={s.qtyBtn}>
                <div style={s.stepNum}>{i + 1}</div>
                <div style={{ fontWeight: 700, marginTop: 8 }}>{t}</div>
                <p style={{ ...ui.muted, marginTop: 6, lineHeight: 1.55 }}>{x}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Designer */}
      <section ref={builderRef} id="design" className="container" style={{ paddingTop: 56, scrollMarginTop: 80 }}>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div style={ui.eyebrow}>Made just for them</div>
          <h2 style={s.h2}>Design your gift wrap</h2>
          <p style={ui.muted}>What you see in the preview is exactly what we print — so take your time and check every detail.</p>
        </div>
        {wrap.open ? <Builder d={d} set={set} wrap={wrap} settings={settings} /> : (
          <div style={{ ...ui.card, textAlign: 'center', padding: 32 }}>
            <div style={s.h3}>Gift wrap orders are paused right now</div>
            <p style={ui.muted}>Check back soon — or <Link to="/custom">send a custom request</Link> and we'll reach out.</p>
          </div>
        )}
      </section>

      {/* Why it's special */}
      <section className="container" style={{ paddingTop: 56 }}>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div style={ui.eyebrow}>Why it's special</div>
          <h2 style={s.h2}>The wrapping is part of the gift</h2>
          <p style={{ ...ui.muted, maxWidth: 560, margin: '6px auto 0', lineHeight: 1.6 }}>Store-bought paper gets torn and tossed. Paper with their name on it gets noticed, photographed — and sometimes saved.</p>
        </div>
        <div className="grid-3" style={{ gap: 14 }}>
          {GIFT_WRAP.occasions.map(([t, x]) => (
            <div key={t} style={{ ...ui.card, textAlign: 'center' }}>
              <div style={s.h3}>{t}</div>
              <p style={{ ...ui.muted, marginTop: 6, lineHeight: 1.55 }}>{x}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="container" style={{ padding: '56px 20px 64px' }}>
        <div style={s.cta}>
          <div style={ui.eyebrow}>Made just for them</div>
          <h2 style={{ ...s.h2, marginTop: 8 }}>Ready to wrap something unforgettable?</h2>
          <p style={ui.muted}>Create the design, add their name, and we'll print gift wrap they'll remember.</p>
          <button type="button" onClick={designMyOwn} style={{ ...s.btn, marginTop: 14 }}>Design my own →</button>
        </div>
      </section>
      <SiteFooter />
    </div>
  )
}

function Builder({ d, set, wrap, settings }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', fulfillment: 'pickup', street: '', street2: '', city: '', state: '', zip: '', needBy: '' })
  const [photo, setPhoto] = useState(null) // { preview, status: 'uploading'|'done'|'error', small, name }
  const [prompt, setPrompt] = useState('')
  const [versions, setVersions] = useState([]) // design assistant results: [{ id, url, prompt, name, path }]
  const [making, setMaking] = useState(false)
  const [artFont, setArtFont] = useState('auto') // lettering style the chosen version was drawn in
  // "On a gift" photos from the design assistant, one per design (made once, then reused): { [artId]: { status, url, error } }
  const [mockups, setMockups] = useState({})
  const asked = useRef(new Set())
  const askMockup = async (id) => {
    if (!id || asked.current.has(id)) return
    asked.current.add(id)
    setMockups(m => ({ ...m, [id]: { status: 'loading' } }))
    try { const r = await api('generate-wrap-mockup', { body: { id } }); setMockups(m => ({ ...m, [id]: { status: 'done', url: r.url } })) }
    catch (err) { asked.current.delete(id); setMockups(m => ({ ...m, [id]: { status: 'error', error: err.message } })) }
  }
  const [showTip, setShowTip] = useState(false)
  const [descBg, setDescBg] = useState(false) // describe path: false = their description decides the colors
  const [previewOpen, setPreviewOpen] = useState(false) // phones: the preview opens in a sheet instead of covering the form
  const [inView, setInView] = useState(false)
  const colsRef = useRef(null)
  const builderTop = useRef(null)
  useEffect(() => {
    const el = colsRef.current
    if (!el || !('IntersectionObserver' in window)) return setInView(true)
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { rootMargin: '-80px 0px -120px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const [agreed, setAgreed] = useState(false)
  // The cart: designs added so far, each with its own size and rolls. Kept in this browser (survives leaving
  // checkout); cleared once paid (QuoteReview). The server checks every design again.
  const [cart, setCart] = useState(() => { try { const v = JSON.parse(localStorage.getItem('wrap-cart') || '[]'); return Array.isArray(v) ? v.slice(0, MAX_CART) : [] } catch { return [] } })
  useEffect(() => { try { localStorage.setItem('wrap-cart', JSON.stringify(cart)) } catch { /* storage blocked */ } }, [cart])
  const [added, setAdded] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setField = (k) => (e) => setF(p => ({ ...p, [k]: e.target.value }))

  const design = cleanDesign(d)
  const problem = designProblem(design) || (photo?.status === 'uploading' ? 'Your photo is still uploading…' : null)
  // Same design already in the cart (any quantity)?
  const sig = (x) => JSON.stringify({ ...cleanDesign(x), quantity: 0 })
  const inCart = cart.some(x => sig(x) === sig(design))
  const ready = !problem
  // What's being ordered: the cart, or just this design when nothing was added.
  const items = cart.length ? cart : ready ? [design] : []
  const totals = wrapCartTotals(items, settings, { shipping: f.fulfillment === 'shipping' })
  const addToCart = () => {
    if (problem) return setError(problem)
    if (inCart) return setAdded('This design is already in your cart — change its rolls there.')
    if (cart.length >= MAX_CART) return setError(`Up to ${MAX_CART} designs per order`)
    setCart(c => [...c, design]); setError('')
    setAdded(`Added “${designTitle(design, wrap.samples)}” to your cart. Design another below, or check out.`)
  }
  const startAnother = () => { set({ art: '', artId: '', artPrompt: '', artName: '', name: '', age: '', quantity: 1, nameMode: 'art' }); setAdded(''); builderTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const setRolls = (i, n) => setCart(c => c.map((x, j) => j === i ? { ...x, quantity: Math.max(1, Math.min(MAX_ROLLS, n)) } : x))
  const removeItem = (i) => setCart(c => c.filter((_, j) => j !== i))
  const fee = Number(settings.shop_shipping_fee) || 0
  const sample = wrap.samples.find(x => x.key === d.sample)
  const pathVersions = versions.filter(v => v.path === d.path)

  // Her starting design with its own name-free print tile: that's the design — no waiting, the name goes on top.
  const applySample = (x) => set(x.print
    ? { path: 'style', sample: x.key, art: x.print, artId: '', artPrompt: `Her design: ${x.name}`, artName: '', nameMode: 'typeset', layout: 'tile' }
    : { path: 'style', sample: x.key, art: '', artId: '', artPrompt: '', artName: '', nameMode: 'art' })
  const choosePath = (k) => {
    if (k === d.path) return
    setError('')
    if (k === 'style' && sample) return applySample(sample)
    const last = versions.find(v => v.path === k)
    set({ path: k, ...(last ? { art: last.url, artId: last.id, artPrompt: last.prompt, artName: last.name || '', nameMode: 'art', layout: 'sheet' } : { art: '', artId: '', artPrompt: '', artName: '', nameMode: 'art' }) })
  }
  useEffect(() => { if (d.path === 'style' && sample?.print && d.art !== sample.print) applySample(sample) }, [d.sample]) // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    if (photo?.status === 'uploading') return setError('Your photo is still uploading — one moment…')
    if (d.path === 'describe' && photo?.status === 'error') return setError('Your photo didn’t upload — tap it to try again, or remove it')
    if (d.path === 'photo' && !d.photo) return setError('Add their photo first')
    if (d.path === 'photo' && !d.themes?.length && !prompt.trim()) return setError('Pick a theme for the design')
    if (d.path === 'describe' && prompt.trim().length < 8) return setError('Describe your design — the more detail, the better')
    setMaking(true); setError('')
    try {
      const r = await api('generate-wrap-art', { body: {
        mode: d.path, sample: d.sample || null, prompt: d.path === 'style' ? '' : prompt, themes: d.path === 'photo' ? d.themes : [],
        background: d.path === 'style' || (d.path === 'describe' && !descBg) ? null : d.background, photo: d.path !== 'style' ? d.photo || null : null, photoStyle: d.photoStyle,
        name: d.name, age: d.age, nameMode: 'art', font: d.font, // 'auto' = any style (on Describe, their description decides)
      } })
      const v = { ...r, path: d.path }
      setVersions(list => [v, ...list].slice(0, MAX_VERSIONS * 3))
      pick(v)
    } catch (err) { setError(err.message) } finally { setMaking(false) }
  }
  const pick = (v) => { set({ art: v.url, artId: v.id, artPrompt: v.prompt, artName: v.name || '', nameMode: 'art', layout: 'sheet' }); setArtFont(v.font || 'auto'); askMockup(v.id) }
  const nameChanged = d.art && d.artId && d.nameMode === 'art' && nameLabel(design) !== (d.artName || '')
  const fontChanged = !nameChanged && d.art && d.artId && d.nameMode === 'art' && d.artName && artFont !== d.font
  const toggleTheme = (t) => set({ themes: d.themes?.includes(t) ? d.themes.filter(x => x !== t) : [...(d.themes || []), t].slice(0, 6) })

  const onPhoto = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return setError('Please use a JPG, PNG or WEBP photo (iPhone HEIC photos: take a screenshot or export as JPG).')
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) return setError(`That photo is over ${MAX_PHOTO_MB} MB — please use a smaller one.`)
    setError('')
    const preview = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => setPhoto(p => p && p.preview === preview ? { ...p, small: Math.min(img.naturalWidth, img.naturalHeight) < SMALL_PHOTO_PX } : p)
    img.src = preview
    setPhoto({ preview, status: 'uploading', name: file.name })
    set({ photo: '' })
    try {
      const url = await uploadFile(file, 'order-files')
      setPhoto(p => p && p.preview === preview ? { ...p, status: 'done' } : p)
      set({ photo: url })
    } catch (err) {
      setPhoto(p => p && p.preview === preview ? { ...p, status: 'error' } : p)
      setError(err.message)
    }
  }
  const removePhoto = () => { setPhoto(null); set({ photo: '' }) }
  // Their photo: required on "Design my own", optional on "Describe your design" (shared upload).
  const photoField = (required) => (
    <>
    <div style={ui.label}>{required ? 'Their photo' : 'Add a photo (optional)'}</div>
    {!required && <div style={{ ...ui.hint, marginBottom: 6 }}>Want them in the design? Add their photo and say in your description how to show them — e.g. “the girl from my photo in pink pajamas”.</div>}
    <label style={{ ...s.drop, ...(photo ? { padding: 10 } : {}) }}>
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onPhoto} style={{ display: 'none' }} />
      {photo ? (
        <span style={{ display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left' }}>
          <img src={photo.preview} alt="" style={{ width: 56, height: 56, borderRadius: 10, objectFit: 'cover' }} />
          <span style={{ minWidth: 0 }}>
            <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{photo.name}</strong>
            <span style={ui.hint}>{photo.status === 'uploading' ? 'Uploading…' : photo.status === 'error' ? 'Upload failed — tap to try again' : 'Uploaded ✓ · tap to change'}</span>
          </span>
        </span>
      ) : <span><strong>+ Upload their photo</strong><br /><span style={ui.hint}>A clear, well-lit photo of one person works best</span></span>}
    </label>
    {photo && <button type="button" onClick={removePhoto} style={{ ...s.linkBtn, marginTop: 8 }}>Remove photo</button>}
    {photo?.small && <div style={s.warn}>This photo is on the small side. A larger original gives the design assistant more detail to work with.</div>}
    {(required || photo) && <div style={{ ...s.choiceGrid, marginTop: 10 }}>
      {PHOTO_STYLES.map(([k, label, sub]) => (
        <button key={k} type="button" onClick={() => set({ photoStyle: k })} aria-pressed={d.photoStyle === k} style={{ ...s.choice, ...(d.photoStyle === k ? s.choiceOn : {}) }}>
          <span style={{ fontWeight: 800 }}>{label}</span><span style={ui.hint}>{sub}</span>
        </button>
      ))}
    </div>}
    </>
  )

  const checkout = async (e) => {
    e.preventDefault()
    if (!items.length) return setError(problem || 'Add a design to your cart first')
    setBusy(true); setError('')
    try {
      const { url } = await api('create-wrap-order', {
        body: {
          designs: items,
          customerName: f.name, customerEmail: f.email, customerPhone: f.phone,
          fulfillment: f.fulfillment, needBy: f.needBy || null, agreed,
          shippingAddress: { street: f.street, street2: f.street2, city: f.city, state: f.state, zip: f.zip },
        },
      })
      window.location.href = url
    } catch (err) { setError(err.message); setBusy(false) }
  }

  const nameFields = (
    <div style={{ ...ui.row, marginTop: 12 }}>
      <Field label="Name or message (optional)" style={{ flex: 2 }} hint="Spelled exactly like this — double-check it.">
        <Input value={d.name} maxLength={40} onChange={e => set({ name: e.target.value })} placeholder="e.g. Ava · Happy Birthday Jaxyn" />
      </Field>
      <Field label="Age (optional)" style={{ maxWidth: 120 }}>
        <Input value={d.age} maxLength={10} onChange={e => set({ age: e.target.value })} placeholder="e.g. 5" />
      </Field>
      {(d.name.trim() || d.age.trim()) && !(d.path === 'style' && sample?.print) && (
        <div style={{ width: '100%' }}>
          <div style={ui.label}>Lettering style</div>
          <div style={s.pills}>
            {GIFT_WRAP.fonts.map(([k, label, font]) => (
              <button key={k} type="button" onClick={() => set({ font: k })} aria-pressed={d.font === k} title={label}
                style={{ ...s.pill, ...(d.font === k ? s.pillOn : {}), ...(font ? { font: font.replace('{px}', 17), padding: '6px 14px' } : {}) }}>{font ? (d.name.trim() || label) : d.path === 'describe' ? 'Any style (from my description)' : label}</button>
            ))}
          </div>
          <div style={{ ...ui.hint, marginTop: 4 }}>{d.font === 'auto' ? (d.path === 'describe' ? 'Any lettering style — describe it above if you have one in mind, or pick one here.' : 'The lettering will match the style of your design.') : `The name is drawn in ${letteringFor(d.font)[1].toLowerCase()} lettering, like the button above.`}</div>
        </div>
      )}
    </div>
  )
  // On "Describe your design" the description decides the colors unless they pick one here.
  const auto = d.path === 'describe' && !descBg
  const backgroundField = (
    <div style={{ marginTop: 12 }}>
      <div style={ui.label}>Background color</div>
      <div style={s.pills}>
        {d.path === 'describe' && <button type="button" onClick={() => setDescBg(false)} aria-pressed={auto} style={{ ...s.pill, ...(auto ? s.pillOn : {}) }}>From my description</button>}
        {GIFT_WRAP.backgrounds.map(([n, hex]) => (
          <button key={n} type="button" onClick={() => { set({ background: n }); setDescBg(true) }} aria-pressed={!auto && d.background === n} title={n}
            style={{ ...s.colorDot, background: hex, ...(!auto && d.background === n ? s.colorOn : {}) }}><span style={s.srOnly}>{n}</span></button>
        ))}
      </div>
      <div style={{ ...ui.hint, marginTop: 4 }}>{auto ? 'Your description decides the colors.' : <>Picked: <strong>{d.background}</strong></>}</div>
    </div>
  )
  const makeButton = (label) => (
    <>
      <Button type="button" block variant="gradient" loading={making} onClick={create} style={{ marginTop: 14 }}>
        {pathVersions.length ? '✨ Make another version' : label}
      </Button>
      {making && <div style={{ ...ui.hint, textAlign: 'center' }}>Creating your design — this can take a minute or two. Please keep this page open…</div>}
      {nameChanged && <div style={s.warn}>You changed the name since this version was made. Tap “Make another version”, or choose “Our exact lettering” below.</div>}
      {fontChanged && <div style={s.warn}>You picked a different lettering style — tap “Make another version” to draw the name that way.</div>}
      {pathVersions.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div style={ui.label}>Your versions — tap one to use it</div>
          <div style={s.versionRow}>
            {pathVersions.map(v => (
              <button key={v.id} type="button" onClick={() => pick(v)} aria-pressed={d.artId === v.id} title={v.name ? `Says “${v.name}”` : 'No name in it'} style={{ ...s.version, ...(d.artId === v.id ? s.choiceOn : {}) }}>
                <img src={v.url} alt="" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 8 }} />
              </button>
            ))}
          </div>
          <div style={{ ...ui.hint, marginTop: 6 }}>Check the name and faces in the preview’s “Close-up” before you order.</div>
        </div>
      )}
    </>
  )

  return (
    <div className="wrap-cols no-save" ref={colsRef} onContextMenu={e => { if (e.target.tagName === 'IMG' || e.target.tagName === 'CANVAS') noSave(e) }}>
      <div className="wrap-preview">
        <WrapPreview d={design} mockup={d.artId ? mockups[d.artId] : null} onRetry={() => askMockup(d.artId)} sample={d.path === 'style' ? sample : null} />
      </div>

      <form ref={builderTop} onSubmit={checkout} style={{ ...ui.card, scrollMarginTop: 80, display: 'flex', flexDirection: 'column', gap: 22, minWidth: 0 }}>
        <Step n={1} title="Pick a size">
          <div style={s.choiceGrid}>
            {wrap.sizes.map(z => (
              <button key={z.key} type="button" onClick={() => set({ size: z.key })} aria-pressed={d.size === z.key} style={{ ...s.choice, ...(d.size === z.key ? s.choiceOn : {}) }}>
                <span style={{ fontWeight: 800 }}>{z.label}</span>
                <span style={{ fontWeight: 800, color: 'var(--primary)' }}>{fmt(z.price)}</span>
                <span style={ui.hint}>{z.note}</span>
              </button>
            ))}
          </div>
          <Field label="How many rolls of this design?" style={{ maxWidth: 220, marginTop: 10 }}>
            <Input type="number" min={1} max={MAX_ROLLS} value={d.quantity} onChange={e => set({ quantity: Math.max(1, Math.min(MAX_ROLLS, parseInt(e.target.value, 10) || 1)) })} />
          </Field>
        </Step>

        <Step n={2} title="How do you want to design it?">
          <div style={s.pathGrid}>
            {PATHS.filter(([k]) => k !== 'style' || wrap.samples.length).map(([k, label, sub]) => (
              <button key={k} type="button" onClick={() => choosePath(k)} aria-pressed={d.path === k} style={{ ...s.choice, ...(d.path === k ? s.choiceOn : {}) }}>
                <span style={{ fontSize: 20 }}>{{ style: '🎨', photo: '📸', describe: '✍️' }[k]}</span>
                <span style={{ fontWeight: 800 }}>{label}</span>
                <span style={ui.hint}>{sub}</span>
              </button>
            ))}
          </div>

          {d.path === 'style' && (
            <div style={{ marginTop: 14 }}>
              <div style={ui.label}>Pick a design</div>
              <div style={s.sampleRow}>
                {wrap.samples.map(x => (
                  <button key={x.key} type="button" onClick={() => applySample(x)} aria-pressed={d.sample === x.key} title={x.name}
                    style={{ ...s.sampleChip, ...(d.sample === x.key ? s.choiceOn : {}) }}>
                    <img src={x.image} alt="" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 8 }} />
                    <span style={{ fontSize: 11.5, fontWeight: 700, lineHeight: 1.2 }}>{x.name}</span>
                  </button>
                ))}
              </div>
              {nameFields}
              {sample && !sample.print && makeButton(d.name ? '👀 See it with my name' : '👀 See this design')}
              {sample?.print && <div style={{ ...ui.hint, marginTop: 8 }}>That's it — your design is in the preview. {d.name ? 'Your name is added in our lettering; pick the style and color below.' : 'Add a name above if you like.'}</div>}
            </div>
          )}

          {d.path === 'photo' && (
            <div style={{ marginTop: 14 }}>
              {photoField(true)}
              <div style={{ marginTop: 12 }}>
                <div style={ui.label}>Theme</div>
                <div style={s.pills}>
                  {GIFT_WRAP.themes.map(t => (
                    <button key={t} type="button" onClick={() => toggleTheme(t)} aria-pressed={d.themes?.includes(t)} style={{ ...s.pill, ...(d.themes?.includes(t) ? s.pillOn : {}) }}>{t}</button>
                  ))}
                </div>
              </div>
              <Field label="Anything to add? (optional)" style={{ marginTop: 12 }} hint="e.g. pink Christmas pajamas, candy canes, teddy bears">
                <Input value={prompt} maxLength={300} onChange={e => setPrompt(e.target.value)} placeholder="Outfits, favorite things, colors…" />
              </Field>
              {nameFields}
              {backgroundField}
              {makeButton('✨ Create my design')}
            </div>
          )}

          {d.path === 'describe' && (
            <div style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ ...ui.label, marginBottom: 0 }}>Describe your design</span>
                <button type="button" onClick={() => setShowTip(t => !t)} aria-expanded={showTip} aria-label="Tips for describing your design" style={s.tipBtn}>i</button>
              </div>
              {showTip && (
                <div style={s.tip} role="note">
                  <strong>The more detail, the better your design.</strong> The design assistant only knows what you tell it, so include:
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    <li><strong>Who or what</strong> — characters, their skin tone, hair, outfits (or add their photo below)</li>
                    <li><strong>The theme</strong> — the holiday, birthday or occasion</li>
                    <li><strong>Favorite things</strong> — toys, sports, animals, foods</li>
                    <li><strong>Colors & style</strong> — e.g. pink and gold, cute cartoon, bold and bright</li>
                  </ul>
                  <div style={{ marginTop: 6 }}>Paragraphs and lists are great — the whole thing is used just as you write it. Type <strong>NAME</strong> where the name should go and we fill in the name you enter below.</div>
                  <div style={{ marginTop: 6 }}><em>Example:</em> “Cute cartoon girls with brown skin and curly puffs in pink Christmas pajamas, with candy canes, ornaments, gifts and gold snowflakes, in bubblegum pink and lavender, polished glossy cartoon style. Include NAME throughout in cute rounded lettering.”</div>
                </div>
              )}
              <TextArea rows={7} maxLength={4000} value={prompt} onChange={e => setPrompt(e.target.value)} style={{ marginTop: 6 }}
                placeholder="e.g. Cute cartoon boys with brown skin in red Christmas sweaters and sunglasses, with game controllers, red race cars, Christmas trees and stars" />
              <div style={{ ...ui.hint, display: 'flex', justifyContent: 'space-between' }}><span>Be specific — tap ⓘ for tips{/\bNAME\b/.test(prompt) ? ` · NAME becomes ${d.name ? `“${nameLabel(design)}”` : 'the name below'}` : ''}</span><span>{prompt.length}/4000</span></div>
              {/\bNAME\b/.test(prompt) && !d.name.trim() && <div style={{ ...ui.hint, color: 'var(--warning)', fontWeight: 700 }}>Your description says NAME — type the name below, or those parts will be left out of the design.</div>}
              <div style={{ marginTop: 14 }}>{photoField(false)}</div>
              {nameFields}
              {backgroundField}
              {makeButton('✨ Create my design')}
            </div>
          )}

          {d.name && d.art && d.artId && (
            <div style={{ marginTop: 14 }}>
              <div style={ui.label}>How should the name look?</div>
              <div style={s.choiceGrid}>
                {NAME_MODES.map(([k, label]) => (
                  <button key={k} type="button" onClick={() => set({ nameMode: k })} aria-pressed={d.nameMode === k} style={{ ...s.choice, ...(d.nameMode === k ? s.choiceOn : {}) }}>
                    <span style={{ fontWeight: 800 }}>{label}</span>
                    <span style={ui.hint}>{k === 'art' ? 'Bold lettering drawn in the design’s style — check the spelling' : 'Added in our lettering on top — always spelled exactly'}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </Step>

        <Step n={3} title="Finishing touches">
          {d.layout === 'tile' ? (
            <div>
              <div style={ui.label}>Pattern size</div>
              <div style={s.pills}>
                {GIFT_WRAP.scales.map(([k, label, inches]) => (
                  <button key={k} type="button" onClick={() => set({ scale: k })} aria-pressed={d.scale === k} style={{ ...s.pill, ...(d.scale === k ? s.pillOn : {}) }}>{label} <span style={{ opacity: 0.7 }}>· repeats every {inches} in</span></button>
                ))}
              </div>
              <div style={{ ...ui.hint, marginTop: 4 }}>Smaller repeats look busier and print sharper.</div>
            </div>
          ) : (
            <div>
              <div style={ui.label}>Design size</div>
              <div style={s.pills}>
                {GIFT_WRAP.sheetScales.map(([k, label, n]) => (
                  <button key={k} type="button" onClick={() => set({ sheetScale: k })} aria-pressed={d.sheetScale === k} style={{ ...s.pill, ...(d.sheetScale === k ? s.pillOn : {}) }}>{label} <span style={{ opacity: 0.7 }}>· {n === 1 ? 'one design across' : `${n} across`}</span></button>
                ))}
              </div>
              <div style={{ ...ui.hint, marginTop: 4 }}>{d.sheetScale === 'full' ? `Your design is printed the full width of the paper (2 ft)${d.size === '2x6' ? ', repeating down the 6 ft length' : ''}.` : 'Smaller sizes repeat your design across the paper — busier, and sharper up close.'} Check “Full sheet” in the preview to see it exactly.</div>
            </div>
          )}
          {d.name && d.art && d.nameMode === 'typeset' && (
            <>
              <div style={{ marginTop: 10 }}>
                <div style={ui.label}>Lettering</div>
                <div style={s.pills}>
                  {GIFT_WRAP.fonts.filter(([, , f]) => f).map(([k, label, font]) => (
                    <button key={k} type="button" onClick={() => set({ font: k })} aria-pressed={typesetFont(d.font)[0] === k} title={label} style={{ ...s.pill, ...(typesetFont(d.font)[0] === k ? s.pillOn : {}), font: font.replace('{px}', 16), padding: '6px 14px' }}>{d.name || label}</button>
                  ))}
                </div>
              </div>
              <div style={{ marginTop: 10 }}>
                <div style={ui.label}>Lettering color</div>
                <div style={s.pills}>
                  <button type="button" onClick={() => set({ ink: 'auto' })} aria-pressed={d.ink === 'auto'} style={{ ...s.pill, ...(d.ink === 'auto' ? s.pillOn : {}) }}>Auto</button>
                  {GIFT_WRAP.backgrounds.map(([n, hex]) => (
                    <button key={n} type="button" onClick={() => set({ ink: n })} aria-pressed={d.ink === n} title={n}
                      style={{ ...s.colorDot, width: 28, height: 28, background: hex, ...(d.ink === n ? s.colorOn : {}) }}><span style={s.srOnly}>{n}</span></button>
                  ))}
                </div>
              </div>
            </>
          )}
          <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Button type="button" block variant={cart.length ? 'gradient' : 'ghost'} disabled={!ready} onClick={addToCart}>
              {inCart ? '✓ In your cart' : `🛒 Add to cart${design.quantity > 1 ? ` (${design.quantity} rolls)` : ''}`}
            </Button>
            <div style={{ ...ui.hint, textAlign: 'center' }}>{ready ? 'Want more designs in this order? Add this one, then design the next.' : 'Finish your design to add it to your cart.'}</div>
            {added && (
              <div style={s.added} role="status">
                <span>{added}</span>
                <button type="button" onClick={startAnother} style={s.linkBtn}>+ Design another</button>
              </div>
            )}
          </div>
        </Step>

        {cart.length > 0 && (
          <section style={s.cart} aria-label="Your cart">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h3 style={{ ...s.h3, margin: 0 }}>🛒 Your cart</h3>
              <span style={ui.muted}>{cart.length} design{cart.length > 1 ? 's' : ''} · {totals.rolls} roll{totals.rolls > 1 ? 's' : ''}</span>
            </div>
            {cart.map((x, i) => (
              <div key={i} style={s.cartRow}>
                {x.art ? <img src={x.art} alt="" className="no-save" onContextMenu={noSave} onDragStart={noSave} style={s.cartThumb} /> : <div style={{ ...s.cartThumb, background: 'var(--card2)' }} />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{designTitle(x, wrap.samples)}</div>
                  <div style={ui.hint}>{sizeOf(x.size)?.label} · {fmt(totals.lines[i]?.size?.price || 0)} each</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
                    <button type="button" aria-label="One less roll" onClick={() => setRolls(i, x.quantity - 1)} disabled={x.quantity <= 1} style={s.qtyBtn}>−</button>
                    <span style={{ minWidth: 22, textAlign: 'center', fontWeight: 800 }} aria-label="Rolls">{x.quantity}</span>
                    <button type="button" aria-label="One more roll" onClick={() => setRolls(i, x.quantity + 1)} disabled={x.quantity >= MAX_ROLLS} style={s.qtyBtn}>+</button>
                    <span style={ui.hint}>roll{x.quantity > 1 ? 's' : ''}</span>
                    <button type="button" onClick={() => removeItem(i)} style={{ ...s.linkBtn, marginLeft: 'auto', color: 'var(--danger)', fontSize: 12 }}>Remove</button>
                  </div>
                </div>
                <div style={{ fontWeight: 800 }}>{fmt(totals.lines[i]?.amount || 0)}</div>
              </div>
            ))}
            {ready && !inCart && <div style={s.warn}>The design you're working on isn't in your cart yet — tap “🛒 Add to cart” above to order it too.</div>}
            <button type="button" onClick={startAnother} style={{ ...s.linkBtn, alignSelf: 'flex-start' }}>+ Design another</button>
          </section>
        )}

        <Step n={4} title="Delivery & your details">
          <Field label="Delivery">
            <Select value={f.fulfillment} onChange={setField('fulfillment')} options={[
              { value: 'pickup', label: BRAND.pickupLabel },
              { value: 'shipping', label: `Ship to me${fee ? (totals.items && !totals.shipping ? ' (free!)' : ` (+${fmt(fee)})`) : ''}` },
            ]} />
          </Field>
          {f.fulfillment === 'shipping' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
              <Field label="Street"><Input autoComplete="address-line1" value={f.street} onChange={setField('street')} required /></Field>
              <Field label="Apt / suite (optional)"><Input autoComplete="address-line2" value={f.street2} onChange={setField('street2')} /></Field>
              <div style={ui.row}>
                <Field label="City" style={{ flex: 2 }}><Input autoComplete="address-level2" value={f.city} onChange={setField('city')} required /></Field>
                <Field label="State" style={{ minWidth: 70 }}><Input maxLength={2} value={f.state} onChange={e => setF(p => ({ ...p, state: e.target.value.toUpperCase() }))} required /></Field>
                <Field label="ZIP" style={{ minWidth: 90 }}><Input inputMode="numeric" pattern="\d{5}(-\d{4})?" value={f.zip} onChange={setField('zip')} required /></Field>
              </div>
            </div>
          )}
          <Field label="Need it by? (optional)" style={{ marginTop: 10, maxWidth: 220 }}>
            <Input type="date" value={f.needBy} onChange={setField('needBy')} />
          </Field>
          <Field label="Full name" style={{ marginTop: 10 }}><Input autoComplete="name" value={f.name} onChange={setField('name')} required /></Field>
          <div style={{ ...ui.row, marginTop: 10 }}>
            <Field label="Email"><Input type="email" autoComplete="email" value={f.email} onChange={setField('email')} required /></Field>
            <Field label="Phone (optional)"><Input type="tel" autoComplete="tel" value={f.phone} onChange={setField('phone')} /></Field>
          </div>
        </Step>

        <div style={s.totals}>
          {items.length ? <Line k={cart.length ? `${cart.length} design${cart.length > 1 ? 's' : ''} · ${totals.rolls} roll${totals.rolls > 1 ? 's' : ''}` : `${totals.lines[0].size?.label} × ${totals.rolls}`} v={fmt(totals.items)} /> : <Line k={design.size ? 'Finish your design' : 'Pick a size'} v="—" />}
          {totals.shipping > 0 && <Line k="Shipping" v={fmt(totals.shipping)} />}
          <div style={{ ...s.line, fontWeight: 800, fontSize: 17, borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 4 }}><span>Total</span><span>{fmt(totals.total)}</span></div>
        </div>
        <label style={s.agree}>
          <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} required style={{ marginTop: 3 }} />
          <span>I approve {items.length > 1 ? 'these designs' : 'this design'}. I've checked the <strong>spelling, colors and photo</strong>, and I understand it will be <strong>printed exactly as shown in the preview</strong> (colors can look slightly different on paper than on screens). Custom gift wrap is made just for me, so it's <strong>final sale</strong>. Any photo I upload is mine to use.</span>
        </label>
        {error && <div style={ui.error}>{error}</div>}
        <Button type="submit" block loading={busy} disabled={!items.length || !agreed}>
          {items.length ? `Approve & pay ${fmt(totals.total)} →` : problem === 'Pick a paper size' ? 'Pick a size to continue' : problem}
        </Button>
        <div style={{ ...ui.hint, textAlign: 'center' }}>{REFUND_POLICY.custom} By ordering you agree to our <Link to="/terms" target="_blank">Terms</Link> and <Link to="/privacy" target="_blank">Privacy Policy</Link>.</div>
      </form>

      {/* Phones: a floating button opens the preview, so it never sits on top of the fields */}
      {inView && <button type="button" className="hide-desktop" onClick={() => setPreviewOpen(true)} style={s.previewFab}>👀 See preview</button>}
      {previewOpen && (
        <Modal title="Your preview" onClose={() => setPreviewOpen(false)}>
          <WrapPreview d={design} mockup={d.artId ? mockups[d.artId] : null} onRetry={() => askMockup(d.artId)} sample={d.path === 'style' ? sample : null} />
        </Modal>
      )}
    </div>
  )
}

const Step = ({ n, title, optional, children }) => (
  <section>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
      <span style={s.stepDot}>{n}</span>
      <h3 style={{ ...s.h3, margin: 0 }}>{title}{optional && <span style={{ ...ui.muted, fontFamily: 'inherit', fontSize: 13 }}> (optional)</span>}</h3>
    </div>
    {children}
  </section>
)
const Line = ({ k, v }) => <div style={s.line}><span>{k}</span><span>{v}</span></div>

// Live preview: "On a gift" (a styled photo from generate-wrap-mockup), then the exact full sheet and a close-up,
// drawn from the recipe by the same code as her print file. Before any art exists it shows the picked style instead.
function WrapPreview({ d, mockup, onRetry, sample }) {
  const [tab, setView] = useState('gift')
  // "On a gift" is a styled photo the design assistant makes of its own designs; otherwise start on the exact sheet.
  const hasGift = !!d.artId
  const view = tab === 'gift' && !hasGift ? 'sheet' : tab
  const [pics, setPics] = useState({ sheet: null, close: null })
  const [loadErr, setLoadErr] = useState('')
  const size = sizeOf(d.size) || GIFT_WRAP.sizes[0]
  const tileIn = pics.tileIn || scaleInches(d.scale)
  const key = JSON.stringify([d.size, d.background, d.art, d.name, d.age, d.nameMode, d.font, d.ink, d.scale, d.sheetScale])

  useEffect(() => {
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        await loadFonts()
        const imgs = await loadDesignImages(d)
        if (cancelled) return
        const sheetDpi = 560 / size.inches[0]
        const close = document.createElement('canvas'); close.width = close.height = 720
        const tw = tileInches(d, imgs)[0]
        const cg = close.getContext('2d'); cg.fillStyle = cg.createPattern(drawTile(d, imgs, Math.round(tw * 60)), 'repeat'); cg.fillRect(0, 0, 720, 720)
        setPics({ tileIn: tw, sheet: drawSheet(d, imgs, sheetDpi).toDataURL('image/jpeg', 0.88), close: close.toDataURL('image/jpeg', 0.9) })
        setLoadErr('')
      } catch (e) { if (!cancelled) setLoadErr(e.message) }
    }, 250)
    return () => { cancelled = true; clearTimeout(t) }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps


  // Nothing made yet: say so (and show the style they picked) instead of a blank sheet.
  if (!d.art) return (
    <div style={ui.card}>
      <div style={{ ...ui.eyebrow, marginBottom: 12 }}>Your preview</div>
      {sample?.image ? (
        <>
          <img src={sample.image} alt={`${sample.name} — the style you picked`} style={{ ...s.giftPic, aspectRatio: '1', objectFit: 'cover', opacity: 0.9 }} />
          <div style={{ ...ui.hint, marginTop: 10, textAlign: 'center' }}>
            You picked <strong>{sample.name}</strong> (shown with a sample name). Tap <strong>{d.name ? '👀 See it with my name' : '👀 See this design'}</strong> to see your version{d.name ? <> with <strong>{d.name}</strong></> : ''} — it shows here in a minute or two, and nothing is ordered yet.
          </div>
        </>
      ) : (
        <div style={{ ...s.giftPic, aspectRatio: '3 / 4', background: 'var(--card2)', boxShadow: 'none', border: '1.5px dashed var(--border)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24, textAlign: 'center' }}>
          <div style={{ fontSize: 34 }} aria-hidden="true">🎁</div>
          <div style={{ fontWeight: 700 }}>Your design will show here</div>
          <div style={ui.hint}>{d.path === 'style' ? 'Pick a design, then tap 👀 See this design.' : 'Fill in your idea, then tap ✨ Create my design.'}</div>
        </div>
      )}
    </div>
  )

  return (
    <div className="no-save" style={ui.card} onContextMenu={noSave} onDragStart={noSave}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={ui.eyebrow}>Your preview</div>
        <div style={s.tabs} role="tablist">
          {[...(hasGift ? [['gift', 'On a gift']] : []), ['sheet', 'Full sheet'], ['close', 'Close-up']].map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} style={{ ...s.tab, ...(view === k ? s.tabOn : {}) }}>{label}</button>
          ))}
        </div>
      </div>
      {view === 'gift' && (mockup?.status === 'done'
        ? <img src={mockup.url} alt="Your design on a wrapped gift, with a roll of the paper" style={s.giftPic} />
        : (
          <div style={{ ...s.giftPic, aspectRatio: '3 / 2', background: 'var(--card2)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 20, textAlign: 'center' }}>
            {mockup?.status === 'error' ? (
              <>
                <div style={ui.muted}>{mockup.error}</div>
                <Button small variant="ghost" onClick={onRetry}>Try the gift photo again</Button>
              </>
            ) : (
              <>
                <div style={s.spinner} aria-hidden="true" />
                <div style={{ fontWeight: 700 }}>Wrapping your gift…</div>
                <div style={ui.hint}>Making a photo of your design on a gift — about a minute. Meanwhile, check “Full sheet”.</div>
              </>
            )}
          </div>
        ))}
      {view === 'sheet' && pics.sheet && <img src={pics.sheet} alt={`${size.label} sheet — exact print preview`} style={{ ...s.sheet, aspectRatio: `${size.inches[0]} / ${size.inches[1]}`, maxHeight: 520, width: 'auto', maxWidth: '100%', margin: '0 auto', display: 'block' }} />}
      {view === 'close' && pics.close && <img src={pics.close} alt="Close-up of the pattern (12 × 12 in)" style={{ ...s.sheet, aspectRatio: '1' }} />}
      {loadErr && <div style={ui.error}>{loadErr}</div>}
      <div style={{ ...ui.hint, marginTop: 10, textAlign: 'center' }}>
        {view === 'sheet' ? <><strong>{size.label}</strong> — this is the exact print.</> : view === 'close' ? <>A 12 × 12 in close-up{d.layout === 'sheet' && d.art ? ' — at real size' : <> — the pattern repeats every <strong>{tileIn} in</strong></>}.</> : <>A styled photo of your design on a gift — “Full sheet” shows exactly what prints.</>}{d.art && view !== 'gift' && <> The “PREVIEW” watermark protects your design and isn’t printed.</>}
      </div>
    </div>
  )
}

const s = {
  giftPic: { width: '100%', display: 'block', borderRadius: 12, boxShadow: '0 10px 30px rgba(53,44,48,0.12)' },
  spinner: { width: 34, height: 34, borderRadius: '50%', border: '3px solid var(--border)', borderTopColor: 'var(--primary)', animation: 'spin 0.9s linear infinite' },
  added: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 12px', borderRadius: 12, background: 'rgba(76,145,104,0.1)', color: 'var(--success)', fontSize: 13, fontWeight: 700 },
  cart: { display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: 16, border: '1.5px solid var(--primary)', background: 'var(--card2)' },
  cartRow: { display: 'flex', gap: 12, alignItems: 'flex-start', padding: 10, borderRadius: 12, background: '#fff', border: '1px solid var(--border)' },
  cartThumb: { width: 60, height: 60, borderRadius: 8, objectFit: 'cover', flexShrink: 0, border: '1px solid var(--border)' },
  qtyBtn: { font: 'inherit', width: 30, height: 30, minWidth: 30, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', border: '1.5px solid var(--border)', background: '#fff', fontWeight: 800, cursor: 'pointer', lineHeight: 1, padding: 0 },
  notice: { background: 'var(--dark)', color: '#fff', textAlign: 'center', fontSize: 12.5, fontWeight: 700, letterSpacing: '0.04em', padding: '9px 16px' },
  cover: { width: '100%', height: 'auto', display: 'block', borderRadius: 22, boxShadow: '0 18px 44px rgba(148,82,103,0.18)', border: '1px solid var(--border)' },
  newPill: { display: 'inline-block', background: 'var(--primary)', color: '#fff', fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', padding: '4px 10px', borderRadius: 50 },
  h1: { fontFamily: "'Playfair Display', Georgia, serif", fontSize: 'clamp(30px, 5.4vw, 46px)', fontWeight: 600, lineHeight: 1.1, margin: '10px 0 0', letterSpacing: '-0.02em' },
  accent: { fontFamily: "'Dancing Script', cursive", color: 'var(--primary)', fontWeight: 700 },
  lead: { fontSize: 16, lineHeight: 1.65, color: 'var(--mid)', maxWidth: 560 },
  h2: { fontFamily: "'Playfair Display', Georgia, serif", fontSize: 'clamp(26px, 4vw, 34px)', fontWeight: 600, margin: '6px 0 4px' },
  h3: { fontFamily: "'Playfair Display', Georgia, serif", fontSize: 20, fontWeight: 600 },
  btn: { font: 'inherit', display: 'inline-flex', alignItems: 'center', padding: '13px 22px', borderRadius: 50, border: 'none', background: 'var(--primary)', color: '#fff', fontWeight: 800, fontSize: 14, letterSpacing: '0.04em', textTransform: 'uppercase', cursor: 'pointer', textDecoration: 'none' },
  btnGhost: { display: 'inline-flex', alignItems: 'center', padding: '13px 22px', borderRadius: 50, border: '1.5px solid var(--dark)', color: 'var(--dark)', fontWeight: 800, fontSize: 14, letterSpacing: '0.04em', textTransform: 'uppercase', textDecoration: 'none' },
  priceRow: { display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 16, fontSize: 14, color: 'var(--mid)' },
  samples: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 16 },
  sample: { ...ui.card, padding: 0, overflow: 'hidden' },
  sampleImg: { width: '100%', aspectRatio: '1', objectFit: 'cover', display: 'block' },
  sampleName: { fontFamily: "'Playfair Display', Georgia, serif", fontSize: 20, fontWeight: 600, marginTop: 4 },
  linkBtn: { font: 'inherit', background: 'none', border: 'none', padding: 0, color: 'var(--secondary)', fontWeight: 800, fontSize: 13, cursor: 'pointer', textTransform: 'uppercase', letterSpacing: '0.04em' },
  howWrap: { ...ui.card, background: 'var(--card2)', padding: '28px 20px' },
  steps: { gap: 14, marginTop: 16 },
  step: { background: '#fff', borderRadius: 16, padding: 18, textAlign: 'center', border: '1px solid var(--border)' },
  stepNum: { width: 34, height: 34, borderRadius: '50%', background: 'var(--primary)', color: '#fff', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
  pathGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 },
  tipBtn: { font: 'inherit', width: 20, height: 20, borderRadius: '50%', border: '1.5px solid var(--primary)', background: '#fff', color: 'var(--primary)', fontSize: 12, fontWeight: 800, fontStyle: 'italic', lineHeight: 1, cursor: 'pointer', padding: 0, flexShrink: 0 },
  tip: { marginTop: 8, padding: '10px 12px', borderRadius: 12, background: 'var(--card2)', border: '1px solid var(--border)', fontSize: 13, lineHeight: 1.5, color: 'var(--mid)' },
  previewFab: { font: 'inherit', position: 'fixed', left: '50%', bottom: 18, transform: 'translateX(-50%)', zIndex: 40, padding: '12px 22px', borderRadius: 50, border: 'none', background: 'var(--dark)', color: '#fff', fontWeight: 800, fontSize: 14, boxShadow: '0 10px 26px rgba(0,0,0,0.25)', cursor: 'pointer' },
  stepDot: { width: 26, height: 26, borderRadius: '50%', background: 'var(--dark)', color: '#fff', fontWeight: 800, fontSize: 13, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  choiceGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 },
  choice: { font: 'inherit', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3, padding: '12px 12px', borderRadius: 14, borderWidth: 1.5, borderStyle: 'solid', borderColor: 'var(--border)', background: '#fff', cursor: 'pointer', color: 'var(--dark)', textAlign: 'left' },
  choiceOn: { borderColor: 'var(--primary)', background: 'var(--card2)', boxShadow: '0 0 0 2px var(--primary) inset' },
  drop: { display: 'block', textAlign: 'center', padding: '22px 14px', borderRadius: 14, border: '1.5px dashed var(--primary)', background: 'var(--card2)', cursor: 'pointer' },
  warn: { marginTop: 8, padding: '10px 12px', borderRadius: 10, background: 'rgba(199,128,43,0.1)', color: 'var(--warning)', fontSize: 13, fontWeight: 600, lineHeight: 1.45 },
  sampleRow: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 8 },
  sampleChip: { font: 'inherit', display: 'flex', flexDirection: 'column', gap: 5, padding: 5, borderRadius: 12, borderWidth: 1.5, borderStyle: 'solid', borderColor: 'var(--border)', background: '#fff', cursor: 'pointer', color: 'var(--dark)', textAlign: 'center' },
  versionRow: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))', gap: 8 },
  version: { font: 'inherit', padding: 4, borderRadius: 12, borderWidth: 1.5, borderStyle: 'solid', borderColor: 'var(--border)', background: '#fff', cursor: 'pointer', aspectRatio: '1' },
  pills: { display: 'flex', flexWrap: 'wrap', gap: 7 },
  pill: { font: 'inherit', padding: '7px 13px', borderRadius: 50, borderWidth: 1.5, borderStyle: 'solid', borderColor: 'var(--border)', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: 'var(--mid)' },
  pillOn: { borderColor: 'var(--primary)', background: 'var(--card2)', color: 'var(--dark)' },
  colorDot: { width: 32, height: 32, borderRadius: '50%', borderWidth: 2, borderStyle: 'solid', borderColor: 'var(--border)', cursor: 'pointer', padding: 0 },
  colorOn: { borderColor: 'var(--dark)', boxShadow: '0 0 0 3px #fff inset, 0 0 0 1px var(--dark)' },
  srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' },
  totals: { background: 'var(--card2)', borderRadius: 14, padding: 14, fontSize: 14 },
  line: { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '4px 0' },
  agree: { display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, lineHeight: 1.5, color: 'var(--mid)', cursor: 'pointer' },
  tabs: { display: 'flex', gap: 4, background: 'var(--card2)', borderRadius: 50, padding: 3 },
  tab: { font: 'inherit', border: 'none', background: 'none', borderRadius: 50, padding: '6px 11px', fontSize: 12, fontWeight: 700, color: 'var(--mid)', cursor: 'pointer' },
  tabOn: { background: '#fff', color: 'var(--dark)', boxShadow: '0 1px 4px rgba(0,0,0,0.08)' },
  sheet: { width: '100%', borderRadius: 6, boxShadow: '0 10px 26px rgba(53,44,48,0.18)', border: '1px solid var(--border)' },
  cta: { ...ui.card, textAlign: 'center', background: 'var(--card2)', padding: '32px 20px' },

  // 3D gift box: 240 × 160 × 120 px faces (12 × 8 × 6 in), lit from the top left.
}

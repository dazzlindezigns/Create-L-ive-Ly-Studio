import { useState, useEffect, useRef, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { api, uploadFile } from '../lib/api'
import { fmt } from '../lib/money'
import { BRAND, GIFT_WRAP, REFUND_POLICY } from '../brand'
import { wrapSettings, wrapTotals, cleanDesign, designProblem, MAX_ROLLS } from '../lib/giftWrap'
import { SiteHeader, SiteFooter } from '../components/SiteChrome'
import { ui, Button, Field, Input, TextArea, Select, Loading } from '../components/ui'

const MAX_PHOTO_MB = 20
const SMALL_PHOTO_PX = 1000 // shorter side below this may print soft on a 2 ft sheet

// /gift-wrap — Custom Gift Wrap: the story (from her gift wrap site), her sample designs, and a builder where
// customers pick a size, upload a photo or describe the look, see a live preview, and pay. The order then
// runs through the custom flow: she sends a digital proof (with revisions) before anything is printed.
export default function GiftWrap() {
  const [settings, setSettings] = useState(null)
  const [d, setD] = useState({ size: '', quantity: 1, style: 'describe', sample: '', background: GIFT_WRAP.backgrounds[0][0], theme: '', clipart: '', name: '', age: '', notes: '', photo: '' })
  const builderRef = useRef(null)

  useEffect(() => {
    document.title = `${GIFT_WRAP.name} · ${BRAND.name}`
    api('get-settings').then(setSettings).catch(() => setSettings({}))
  }, [])
  if (!settings) return <Loading />
  const wrap = wrapSettings(settings)
  const set = (patch) => setD(prev => ({ ...prev, ...patch }))
  const startWith = (patch) => { set(patch); builderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh' }}>
      <SiteHeader />
      {wrap.notice && <div style={s.notice}>{wrap.notice} · Digital proof + {GIFT_WRAP.revisions} revisions with every roll</div>}

      {/* Hero */}
      <section className="container" style={{ paddingTop: 36 }}>
        <div className="hero-grid" style={{ alignItems: 'center' }}>
          <div>
            <span style={s.newPill}>{GIFT_WRAP.badge}</span>
            <div style={{ ...ui.eyebrow, marginTop: 12 }}>{GIFT_WRAP.kicker}</div>
            <h1 style={s.h1}>{GIFT_WRAP.headline} <span style={s.accent}>{GIFT_WRAP.headlineAccent}</span></h1>
            <p style={s.lead}>{GIFT_WRAP.intro}</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
              <button type="button" onClick={() => startWith({})} style={s.btn}>Design yours →</button>
              <a href="#designs" style={s.btnGhost}>See designs</a>
            </div>
            <div style={s.priceRow}>{wrap.sizes.map(z => <span key={z.key}><strong>{z.label}</strong> · {fmt(z.price)}</span>)}</div>
          </div>
          <div style={s.heroArt}>
            {GIFT_WRAP.samples.slice(0, 3).map((x, i) => (
              <img key={x.key} src={x.image} alt={`${x.name} gift wrap`} style={{ ...s.heroImg, ...s.heroTilt[i] }} />
            ))}
          </div>
        </div>
      </section>

      {/* Sample designs */}
      <section id="designs" className="container" style={{ paddingTop: 56, scrollMarginTop: 80 }}>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div style={ui.eyebrow}>A few favorites</div>
          <h2 style={s.h2}>Personalized designs</h2>
          <p style={ui.muted}>Every sample can be made with any name, age or message you choose.</p>
        </div>
        <div style={s.samples}>
          {GIFT_WRAP.samples.map(x => (
            <article key={x.key} style={s.sample}>
              <img src={x.image} alt={`${x.name} gift wrap`} loading="lazy" style={s.sampleImg} />
              <div style={{ padding: '14px 16px 18px' }}>
                <div style={ui.eyebrow}>{x.kicker}</div>
                <div style={s.sampleName}>{x.name}</div>
                <p style={{ ...ui.muted, margin: '6px 0 12px', lineHeight: 1.5 }}>{x.text}</p>
                <button type="button" onClick={() => startWith({ style: 'describe', sample: x.key })} style={s.linkBtn}>Start with this design →</button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="container" style={{ paddingTop: 56 }}>
        <div style={s.howWrap}>
          <div style={{ textAlign: 'center' }}>
            <div style={ui.eyebrow}>Simple as 1, 2, 3</div>
            <h2 style={s.h2}>How it works</h2>
          </div>
          <div className="grid-3" style={s.steps}>
            {[
              ['Choose a look', 'Upload a photo, start from one of our designs, or tell us the vibe — characters, florals, holiday, gingham, confetti and more.'],
              ['Make it theirs', `Add their name, age or message plus favorite things. You'll approve a digital proof (up to ${GIFT_WRAP.revisions} revisions) before we print.`],
              ['Pick a size', `${GIFT_WRAP.finish} sized for small boxes to big surprises: ${wrap.sizes.map(z => `${z.label} — ${fmt(z.price)}`).join(', ')}.`],
            ].map(([t, x], i) => (
              <div key={t} style={s.step}>
                <div style={s.stepNum}>{i + 1}</div>
                <div style={{ fontWeight: 700, marginTop: 8 }}>{t}</div>
                <p style={{ ...ui.muted, marginTop: 6, lineHeight: 1.55 }}>{x}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Builder */}
      <section ref={builderRef} id="design" className="container" style={{ paddingTop: 56, scrollMarginTop: 80 }}>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div style={ui.eyebrow}>Made just for them</div>
          <h2 style={s.h2}>Design your gift wrap</h2>
          <p style={ui.muted}>See a preview as you go. Your real design is made by hand from your details — you'll approve it before we print.</p>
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
          <p style={ui.muted}>Choose a look, add their name, and we'll create gift wrap they'll remember.</p>
          <button type="button" onClick={() => startWith({})} style={{ ...s.btn, marginTop: 14 }}>Design yours →</button>
        </div>
      </section>
      <SiteFooter />
    </div>
  )
}

// Size → look (photo or description) → delivery + contact → pay. The preview follows every change.
function Builder({ d, set, wrap, settings }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', fulfillment: 'pickup', street: '', street2: '', city: '', state: '', zip: '', needBy: '' })
  const [photo, setPhoto] = useState(null) // { preview, status: 'uploading'|'done'|'error', small, name }
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setField = (k) => (e) => setF(p => ({ ...p, [k]: e.target.value }))

  const design = cleanDesign(d)
  const problem = designProblem(design) || (d.style === 'photo' && photo?.status === 'uploading' ? 'Your photo is still uploading…' : null)
  const totals = wrapTotals({ ...design, size: design.size || '' }, settings, { shipping: f.fulfillment === 'shipping' })
  const fee = Number(settings.shop_shipping_fee) || 0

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

  const checkout = async (e) => {
    e.preventDefault()
    if (problem) return setError(problem)
    setBusy(true); setError('')
    try {
      const { url } = await api('create-wrap-order', {
        body: {
          design: { ...d, photo: d.style === 'photo' ? d.photo : '' },
          customerName: f.name, customerEmail: f.email, customerPhone: f.phone,
          fulfillment: f.fulfillment, needBy: f.needBy || null, agreed,
          shippingAddress: { street: f.street, street2: f.street2, city: f.city, state: f.state, zip: f.zip },
        },
      })
      window.location.href = url
    } catch (err) { setError(err.message); setBusy(false) }
  }

  return (
    <div className="wrap-cols">
      <div style={s.previewCol}>
        <WrapPreview d={design} photoSrc={d.style === 'photo' ? photo?.preview : null} sizes={wrap.sizes} />
      </div>

      <form onSubmit={checkout} style={{ ...ui.card, display: 'flex', flexDirection: 'column', gap: 18, minWidth: 0 }}>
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

        <Step n={2} title="Choose the look">
          <div style={s.choiceGrid}>
            {[['photo', '📷 Use my photo', 'Their face or a favorite picture, repeated across the paper'], ['describe', '🎨 Describe the look', 'Pick a design or theme, colors, clipart and a name']].map(([k, label, sub]) => (
              <button key={k} type="button" onClick={() => set({ style: k })} aria-pressed={d.style === k} style={{ ...s.choice, ...(d.style === k ? s.choiceOn : {}) }}>
                <span style={{ fontWeight: 800 }}>{label}</span>
                <span style={ui.hint}>{sub}</span>
              </button>
            ))}
          </div>

          {d.style === 'photo' ? (
            <div style={{ marginTop: 12 }}>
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
                ) : <span><strong>+ Upload a photo</strong><br /><span style={ui.hint}>JPG, PNG or WEBP · a clear, well-lit photo works best</span></span>}
              </label>
              {photo?.small && <div style={s.warn}>This photo is on the small side and may print a little soft. A larger original works best — or keep it and we'll let you know on your proof.</div>}
            </div>
          ) : (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div style={ui.label}>Start from one of our designs <span style={ui.muted}>(optional)</span></div>
                <div style={s.sampleRow}>
                  {GIFT_WRAP.samples.map(x => (
                    <button key={x.key} type="button" onClick={() => set({ sample: d.sample === x.key ? '' : x.key })} aria-pressed={d.sample === x.key} title={x.name}
                      style={{ ...s.sampleChip, ...(d.sample === x.key ? s.choiceOn : {}) }}>
                      <img src={x.image} alt="" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 8 }} />
                      <span style={{ fontSize: 11.5, fontWeight: 700, lineHeight: 1.2 }}>{x.name}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div style={ui.label}>Theme</div>
                <div style={s.pills}>
                  {GIFT_WRAP.themes.map(t => (
                    <button key={t} type="button" onClick={() => set({ theme: d.theme === t ? '' : t })} aria-pressed={d.theme === t} style={{ ...s.pill, ...(d.theme === t ? s.pillOn : {}) }}>{t}</button>
                  ))}
                </div>
              </div>
              <Field label="Clipart & favorite things" hint="e.g. unicorns, basketballs, dinosaurs, her favorite cartoon style, their team colors">
                <Input value={d.clipart} maxLength={200} onChange={e => set({ clipart: e.target.value })} placeholder="What should be on the paper?" />
              </Field>
            </div>
          )}

          <div style={{ marginTop: 12 }}>
            <div style={ui.label}>Background color</div>
            <div style={s.pills}>
              {GIFT_WRAP.backgrounds.map(([n, hex]) => (
                <button key={n} type="button" onClick={() => set({ background: n })} aria-pressed={d.background === n} title={n}
                  style={{ ...s.colorDot, background: hex, ...(d.background === n ? s.colorOn : {}) }}><span style={s.srOnly}>{n}</span></button>
              ))}
            </div>
            <div style={{ ...ui.hint, marginTop: 4 }}>Picked: <strong>{d.background || 'none'}</strong> · want something else? Say so in the notes.</div>
          </div>
          <div style={{ ...ui.row, marginTop: 12 }}>
            <Field label="Name or message" style={{ flex: 2 }} hint="Printed exactly as typed — double-check the spelling.">
              <Input value={d.name} maxLength={40} onChange={e => set({ name: e.target.value })} placeholder="e.g. Ava, Happy 5th Birthday Jaxyn" />
            </Field>
            <Field label="Age (optional)" style={{ maxWidth: 120 }}>
              <Input value={d.age} maxLength={10} onChange={e => set({ age: e.target.value })} placeholder="e.g. 5" />
            </Field>
          </div>
          <Field label="Anything else? (optional)" style={{ marginTop: 12 }}>
            <TextArea rows={2} maxLength={600} value={d.notes} onChange={e => set({ notes: e.target.value })} placeholder="Colors to avoid, a font style you love, who it's for…" />
          </Field>
        </Step>

        <Step n={3} title="Delivery & your details">
          <Field label="Delivery">
            <Select value={f.fulfillment} onChange={setField('fulfillment')} options={[
              { value: 'pickup', label: BRAND.pickupLabel },
              { value: 'shipping', label: `Ship to me${fee ? (totals.shipping ? ` (+${fmt(fee)})` : ' (free!)') : ''}` },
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
          {totals.size ? <Line k={`${totals.size.label} × ${design.quantity}`} v={fmt(totals.items)} /> : <Line k="Pick a size" v="—" />}
          {totals.shipping > 0 && <Line k="Shipping" v={fmt(totals.shipping)} />}
          <div style={{ ...s.line, fontWeight: 800, fontSize: 17, borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 4 }}><span>Total</span><span>{fmt(totals.total)}</span></div>
        </div>
        <label style={s.agree}>
          <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} required style={{ marginTop: 3 }} />
          <span>I'll get a <strong>digital proof to approve</strong> (up to {GIFT_WRAP.revisions} revisions) before anything is printed. Custom gift wrap is made just for me, so it's <strong>final sale</strong> once approved. Any photo I upload is mine to use.</span>
        </label>
        {error && <div style={ui.error}>{error}</div>}
        <Button type="submit" block loading={busy} disabled={Boolean(problem) || !agreed}>
          {problem && problem !== 'Pick a paper size' ? problem : !totals.size ? 'Pick a size to continue' : `Pay ${fmt(totals.total)} securely →`}
        </Button>
        <div style={{ ...ui.hint, textAlign: 'center' }}>{REFUND_POLICY.custom} By ordering you agree to our <Link to="/terms" target="_blank">Terms</Link> and <Link to="/privacy" target="_blank">Privacy Policy</Link>.</div>
      </form>
    </div>
  )
}

const Step = ({ n, title, children }) => (
  <section>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
      <span style={s.stepDot}>{n}</span>
      <h3 style={{ ...s.h3, margin: 0 }}>{title}</h3>
    </div>
    {children}
  </section>
)
const Line = ({ k, v }) => <div style={s.line}><span>{k}</span><span>{v}</span></div>

// Live preview: a repeat tile drawn on a canvas (their photo or the chosen look + their name), shown wrapped on a
// gift, as the flat sheet, or close up. A starting design shows her real sample art. It's a guide, not the proof.
function WrapPreview({ d, photoSrc, sizes }) {
  const [view, setView] = useState('gift')
  const tile = useTile(d, photoSrc)
  const sample = d.style === 'describe' ? GIFT_WRAP.samples.find(x => x.key === d.sample) : null
  const size = sizes.find(z => z.key === d.size) || sizes[0]
  const paper = sample
    ? { backgroundImage: `url("${sample.image}")`, backgroundSize: view === 'close' ? '70%' : '45%', backgroundRepeat: 'repeat' }
    : { backgroundImage: tile ? `url("${tile}")` : 'none', backgroundColor: bgHex(d.background), backgroundSize: view === 'close' ? '60%' : view === 'gift' ? '42%' : '24%', backgroundRepeat: 'repeat' }

  return (
    <div style={ui.card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={ui.eyebrow}>Your preview</div>
        <div style={s.tabs} role="tablist">
          {[['gift', 'On a gift'], ['sheet', 'Full sheet'], ['close', 'Close-up']].map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} style={{ ...s.tab, ...(view === k ? s.tabOn : {}) }}>{label}</button>
          ))}
        </div>
      </div>
      {view === 'gift' ? (
        <div style={s.stage}>
          <div style={s.gift}>
            <div style={{ ...s.lid, ...paper }} />
            <div style={{ ...s.box, ...paper }} />
            <div style={s.ribbonV} />
            <div style={s.ribbonH} />
            <svg width="120" height="56" viewBox="0 0 120 56" aria-hidden="true" style={s.bow}>
              <path d="M60 46C44 20 14 8 10 26c-3 14 22 22 50 20z" fill="#fff" stroke="var(--accent)" strokeWidth="3" />
              <path d="M60 46C76 20 106 8 110 26c3 14-22 22-50 20z" fill="#fff" stroke="var(--accent)" strokeWidth="3" />
              <circle cx="60" cy="45" r="9" fill="var(--primary)" />
            </svg>
            <div style={s.tag}><div style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.1em', color: 'var(--muted)' }}>TO:</div><div style={s.tagName}>{d.name || 'Their name'}</div></div>
          </div>
        </div>
      ) : (
        <div style={{ ...s.sheet, aspectRatio: view === 'close' ? '1' : `${1 / size.ratio}`, ...paper }} aria-label={`${size.label} sheet preview`} />
      )}
      <div style={{ ...ui.hint, marginTop: 10, textAlign: 'center' }}>
        {view === 'sheet' && <><strong>{size.label}</strong> sheet · </>}
        {sample ? `Starting from “${sample.name}” — we'll make it with your details.` : d.style === 'photo' && !photoSrc ? 'Upload a photo to see it on the paper.' : 'A quick preview to help you picture it.'}
        {' '}Your real design comes as a proof for you to approve.
      </div>
    </div>
  )
}

const bgHex = (name) => GIFT_WRAP.backgrounds.find(([n]) => n === name)?.[1] || '#FFFFFF'
// Dark backgrounds get light lettering.
const isDark = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 140 }

// Draws one 360px repeat tile: background, their photo (two round cut-outs) or simple theme shapes, and their name.
function useTile(d, photoSrc) {
  const [url, setUrl] = useState(null)
  const key = useMemo(() => JSON.stringify([d.background, d.name, d.age, d.theme, d.style, photoSrc]), [d.background, d.name, d.age, d.theme, d.style, photoSrc])
  useEffect(() => {
    let cancelled = false
    const draw = async () => {
      try { await document.fonts?.load('700 40px "Dancing Script"') } catch { /* fall back to cursive */ }
      const S = 360
      const c = document.createElement('canvas'); c.width = S; c.height = S
      const g = c.getContext('2d')
      const bg = bgHex(d.background)
      const ink = isDark(bg) ? '#FFFFFF' : '#A94F6B'
      g.fillStyle = bg; g.fillRect(0, 0, S, S)
      // Little confetti so even a plain tile feels like paper.
      const dots = [[30, 40, '#EFA2B3'], [320, 70, '#8C6A8F'], [190, 330, '#E8C46A'], [80, 250, '#7CCFC9'], [260, 200, '#EFA2B3']]
      dots.forEach(([x, y, col]) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill() })
      if (photoSrc) {
        const img = await loadImage(photoSrc)
        if (cancelled) return
        ;[[95, 95], [275, 275]].forEach(([cx, cy]) => {
          g.save(); g.beginPath(); g.arc(cx, cy, 72, 0, Math.PI * 2); g.closePath()
          g.fillStyle = '#FFFFFF'; g.fill(); g.beginPath(); g.arc(cx, cy, 66, 0, Math.PI * 2); g.clip()
          const sc = Math.max(132 / img.naturalWidth, 132 / img.naturalHeight)
          g.drawImage(img, cx - img.naturalWidth * sc / 2, cy - img.naturalHeight * sc / 2, img.naturalWidth * sc, img.naturalHeight * sc)
          g.restore()
        })
      } else {
        drawShapes(g, d.theme, ink)
      }
      const label = [d.name, d.age && `${d.age}`].filter(Boolean).join(' · ')
      if (label) {
        g.fillStyle = ink; g.textAlign = 'center'
        let size = 40
        g.font = `700 ${size}px "Dancing Script", cursive`
        while (g.measureText(label).width > 200 && size > 18) { size -= 2; g.font = `700 ${size}px "Dancing Script", cursive` }
        g.fillText(label, 275, 105); g.fillText(label, 95, 285)
      }
      if (!cancelled) setUrl(c.toDataURL('image/png'))
    }
    draw()
    return () => { cancelled = true }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return url
}

const loadImage = (src) => new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src })

// Simple shapes that hint at the theme (the real clipart is drawn for the proof).
function drawShapes(g, theme, ink) {
  const heart = (x, y, r, col) => {
    g.fillStyle = col; g.beginPath(); g.moveTo(x, y + r * 0.9)
    g.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.6, y - r * 1.3, x, y - r * 0.4)
    g.bezierCurveTo(x + r * 0.6, y - r * 1.3, x + r * 1.6, y - r * 0.2, x, y + r * 0.9); g.fill()
  }
  const star = (x, y, r, col) => {
    g.fillStyle = col; g.beginPath()
    for (let i = 0; i < 10; i++) { const a = Math.PI / 5 * i - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) }
    g.closePath(); g.fill()
  }
  const flower = (x, y, r, col) => {
    g.fillStyle = col
    for (let i = 0; i < 5; i++) { const a = Math.PI * 2 / 5 * i; g.beginPath(); g.arc(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.5, 0, Math.PI * 2); g.fill() }
    g.fillStyle = '#E8C46A'; g.beginPath(); g.arc(x, y, r * 0.35, 0, Math.PI * 2); g.fill()
  }
  if (theme === 'Gingham') {
    g.fillStyle = 'rgba(201,110,136,0.18)'
    for (let i = 0; i < 360; i += 40) { g.fillRect(i, 0, 20, 360); g.fillRect(0, i, 360, 20) }
  }
  const pick = { Florals: flower, Holiday: star, Faith: star, Sports: star, Graduation: star, Confetti: star }[theme] || heart
  const cols = [ink, '#EFA2B3', '#8C6A8F', '#7CCFC9']
  ;[[95, 95, 34], [275, 275, 34], [300, 150, 14], [160, 300, 14], [40, 180, 12], [200, 30, 12]].forEach(([x, y, r], i) => pick(x, y, r, cols[i % cols.length]))
}

const s = {
  notice: { background: 'var(--dark)', color: '#fff', textAlign: 'center', fontSize: 12.5, fontWeight: 700, letterSpacing: '0.04em', padding: '9px 16px' },
  newPill: { display: 'inline-block', background: 'var(--primary)', color: '#fff', fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', padding: '4px 10px', borderRadius: 50 },
  h1: { fontFamily: "'Playfair Display', Georgia, serif", fontSize: 'clamp(32px, 6vw, 50px)', fontWeight: 600, lineHeight: 1.1, margin: '10px 0 0', letterSpacing: '-0.02em' },
  accent: { fontFamily: "'Dancing Script', cursive", color: 'var(--primary)', fontWeight: 700 },
  lead: { fontSize: 16, lineHeight: 1.65, color: 'var(--mid)', marginTop: 14, maxWidth: 520 },
  h2: { fontFamily: "'Playfair Display', Georgia, serif", fontSize: 'clamp(26px, 4vw, 34px)', fontWeight: 600, margin: '6px 0 4px' },
  h3: { fontFamily: "'Playfair Display', Georgia, serif", fontSize: 20, fontWeight: 600 },
  btn: { font: 'inherit', display: 'inline-flex', alignItems: 'center', padding: '13px 22px', borderRadius: 50, border: 'none', background: 'var(--primary)', color: '#fff', fontWeight: 800, fontSize: 14, letterSpacing: '0.04em', textTransform: 'uppercase', cursor: 'pointer', textDecoration: 'none' },
  btnGhost: { display: 'inline-flex', alignItems: 'center', padding: '13px 22px', borderRadius: 50, border: '1.5px solid var(--dark)', color: 'var(--dark)', fontWeight: 800, fontSize: 14, letterSpacing: '0.04em', textTransform: 'uppercase', textDecoration: 'none' },
  priceRow: { display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 16, fontSize: 14, color: 'var(--mid)' },
  heroArt: { position: 'relative', minHeight: 340, display: 'flex', justifyContent: 'center', alignItems: 'center' },
  heroImg: { position: 'absolute', width: '52%', aspectRatio: '1', objectFit: 'cover', borderRadius: 18, border: '6px solid #fff', boxShadow: '0 14px 36px rgba(148,82,103,0.22)' },
  heroTilt: [{ left: '4%', top: '8%', transform: 'rotate(-6deg)' }, { right: '4%', top: '2%', transform: 'rotate(5deg)' }, { left: '26%', bottom: '0%', transform: 'rotate(-1deg)', zIndex: 1 }],
  samples: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 16 },
  sample: { ...ui.card, padding: 0, overflow: 'hidden' },
  sampleImg: { width: '100%', aspectRatio: '1', objectFit: 'cover', display: 'block' },
  sampleName: { fontFamily: "'Playfair Display', Georgia, serif", fontSize: 20, fontWeight: 600, marginTop: 4 },
  linkBtn: { font: 'inherit', background: 'none', border: 'none', padding: 0, color: 'var(--secondary)', fontWeight: 800, fontSize: 13, cursor: 'pointer', textTransform: 'uppercase', letterSpacing: '0.04em' },
  howWrap: { ...ui.card, background: 'var(--card2)', padding: '28px 20px' },
  steps: { gap: 14, marginTop: 16 },
  step: { background: '#fff', borderRadius: 16, padding: 18, textAlign: 'center', border: '1px solid var(--border)' },
  stepNum: { width: 34, height: 34, borderRadius: '50%', background: 'var(--primary)', color: '#fff', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
  previewCol: { position: 'sticky', top: 84, minWidth: 0 },
  stepDot: { width: 26, height: 26, borderRadius: '50%', background: 'var(--dark)', color: '#fff', fontWeight: 800, fontSize: 13, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  choiceGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 },
  choice: { font: 'inherit', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3, padding: '12px 12px', borderRadius: 14, borderWidth: 1.5, borderStyle: 'solid', borderColor: 'var(--border)', background: '#fff', cursor: 'pointer', color: 'var(--dark)', textAlign: 'left' },
  choiceOn: { borderColor: 'var(--primary)', background: 'var(--card2)', boxShadow: '0 0 0 2px var(--primary) inset' },
  drop: { display: 'block', textAlign: 'center', padding: '22px 14px', borderRadius: 14, border: '1.5px dashed var(--primary)', background: 'var(--card2)', cursor: 'pointer' },
  warn: { marginTop: 8, padding: '10px 12px', borderRadius: 10, background: 'rgba(199,128,43,0.1)', color: 'var(--warning)', fontSize: 13, fontWeight: 600, lineHeight: 1.45 },
  sampleRow: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 },
  sampleChip: { font: 'inherit', display: 'flex', flexDirection: 'column', gap: 5, padding: 5, borderRadius: 12, borderWidth: 1.5, borderStyle: 'solid', borderColor: 'var(--border)', background: '#fff', cursor: 'pointer', color: 'var(--dark)', textAlign: 'center' },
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
  stage: { position: 'relative', background: 'linear-gradient(180deg, var(--card2), #fff)', borderRadius: 16, padding: '40px 12px 26px', display: 'flex', justifyContent: 'center' },
  gift: { position: 'relative', width: 'min(300px, 80%)', aspectRatio: '1 / 0.92' },
  lid: { position: 'absolute', left: '-5%', right: '-5%', top: '10%', height: '18%', borderRadius: 6, boxShadow: '0 4px 10px rgba(0,0,0,0.15)', zIndex: 2 },
  box: { position: 'absolute', left: 0, right: 0, top: '26%', bottom: 0, borderRadius: 4, boxShadow: '0 16px 30px rgba(53,44,48,0.18)', zIndex: 1 },
  ribbonV: { position: 'absolute', left: '45%', width: '10%', top: '10%', bottom: 0, background: 'var(--primary)', zIndex: 3, boxShadow: 'inset 0 0 0 2px rgba(255,255,255,0.25)' },
  ribbonH: { position: 'absolute', left: 0, right: 0, top: '58%', height: '9%', background: 'var(--primary)', zIndex: 3, boxShadow: 'inset 0 0 0 2px rgba(255,255,255,0.25)' },
  bow: { position: 'absolute', left: '50%', top: '-6%', transform: 'translateX(-50%)', zIndex: 4, width: '42%', height: 'auto' },
  tag: { position: 'absolute', right: '-8%', top: '30%', zIndex: 5, background: '#fff', borderRadius: 8, padding: '6px 12px', boxShadow: '0 6px 14px rgba(0,0,0,0.15)', transform: 'rotate(8deg)', textAlign: 'center', minWidth: 80 },
  tagName: { fontFamily: "'Dancing Script', cursive", fontWeight: 700, fontSize: 20, color: 'var(--secondary)', lineHeight: 1.1 },
  sheet: { width: '100%', borderRadius: 10, boxShadow: '0 10px 26px rgba(53,44,48,0.16)', border: '1px solid var(--border)' },
  cta: { ...ui.card, textAlign: 'center', background: 'var(--card2)', padding: '32px 20px' },
}

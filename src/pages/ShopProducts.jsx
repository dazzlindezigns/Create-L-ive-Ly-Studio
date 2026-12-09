import { useState, useEffect, useMemo, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { fmt, round2 } from '../lib/money'
import { BRAND, SHOP_COLLECTIONS as COLLECTIONS, STICKER_BAR, REFUND_POLICY, PARTNER_PROGRAM, GIFT_WRAP } from '../brand'
import { cartTotals, tiersFromSettings, tierFor, lineFormat, unitPrice, offersDigital, offersPhysical, isSticker, optionGroups, resolveOptions, licenseFromSettings, asksUse, digitalFiles, hasSwatches, isMultiPick, isTextInput } from '../lib/cart'
import { ui, Button, Field, Input, Select, Loading, Modal } from '../components/ui'
import { SiteHeader, SiteFooter } from '../components/SiteChrome'
import Stars from '../components/Stars'
import { currentRef, partnerSelf, clearPartnerSelf } from '../lib/ref'
import { wrapLine, wrapSettings, cleanDesign, MAX_ROLLS, MAX_CART } from '../lib/giftWrap'

const CART_KEY = 'shop-cart-v3'
// Some option choices cost more (e.g. bigger sizes), so the listed price is a starting price.
const priceVaries = (p) => p.kind !== 'digital' && optionGroups(p).some(g => g.choices.some(c => c.price > 0) || (isMultiPick(g) && g.extraPrice > 0 && g.max > 1) || (isTextInput(g) && g.extraPrice > 0 && g.required))
// "ZIP file" or "3 files · PDF, PNG" for the digital note on a product.
function fileSummary(p) {
  const types = [...new Set(digitalFiles(p).map(f => (f.name || '').split('.').pop().toUpperCase()).filter(t => t && t.length <= 5))]
  const n = digitalFiles(p).length
  if (!n) return ''
  return n === 1 ? `${types[0] || ''} file`.trim() : `${n} files${types.length ? ` · ${types.join(', ')}` : ''}`
}
const loadCart = () => { try { return JSON.parse(localStorage.getItem(CART_KEY)) || [] } catch { return [] } }

// Products, settings and the cart (saved in this browser) — shared by the shop and single product pages.
export function useShop() {
  const [products, setProducts] = useState(null)
  const [settings, setSettings] = useState({})
  const [cart, setCart] = useState(loadCart) // [{ key, productId, selections, quantity, format, use }] or gift wrap: [{ key, wrap, quantity }]
  useEffect(() => {
    // If products can't load, customers still get the designed shop with "coming soon" collections.
    Promise.all([
      api('get-products').catch(e => { console.error('get-products:', e.message); return [] }),
      api('get-settings').catch(() => ({})),
    ]).then(([p, s]) => { setProducts(p); setSettings(s) })
  }, [])

  useEffect(() => { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)) } catch {} }, [cart])

  const shopOpen = settings.shop_open !== false && settings.shop_open !== 'false'
  const byId = useMemo(() => Object.fromEntries((products || []).map(p => [p.id, p])), [products])
  const license = licenseFromSettings(settings)
  const wrap = wrapSettings(settings)
  const lines = cart.filter(c => c.wrap || byId[c.productId]).map(c => {
    // Custom Gift Wrap design (made on /gift-wrap): priced from the gift wrap settings, like priceCart().
    if (c.wrap) {
      const w = wrapLine(cleanDesign({ ...c.wrap, quantity: c.quantity }), wrap)
      return { ...c, format: 'physical', quantity: w.quantity, product: { name: w.productName, kind: 'wrap', bulk_pricing_enabled: true, stock: null }, unit: w.unitPrice, optionText: w.option, optionImage: w.optionImage, total: w.itemTotal, asksUse: false, use: null }
    }
    const product = byId[c.productId]
    const format = lineFormat(product, c.format)
    const quantity = format === 'digital' ? 1 : c.quantity
    // Mirrors priceCart(): physical lines add the price changes of the chosen options.
    const opts = format === 'digital' ? null : resolveOptions(product, c.selections)
    const unit = round2(unitPrice(product, format) + (opts?.extra || 0))
    // Older carts (or a product that just started asking) have no answer yet — the cart asks for it.
    const use = asksUse(product, license) ? (c.use === 'personal' || c.use === 'business' ? c.use : null) : null
    return { ...c, format, quantity, product, unit, optionText: opts?.text, optionImage: opts?.image || null, total: round2(unit * quantity), asksUse: asksUse(product, license), use }
  })
  const stackTiers = tiersFromSettings(settings)
  const stackCount = lines.filter(l => l.product.bulk_pricing_enabled !== false).reduce((s, l) => s + l.quantity, 0)
  const count = lines.reduce((s, l) => s + l.quantity, 0)

  // Returns true when the product has options (the product view stays open for another combination).
  const addToCart = (product, selections, quantity, format, use = null) => {
    const digital = format === 'digital'
    const picks = digital ? null : selections
    // A digital file is one copy per order, so its use isn't part of the key (adding again updates it).
    const key = `${product.id}|${picks ? JSON.stringify(picks) : ''}|${format}${use && !digital ? `|${use}` : ''}`
    // Digital items are one copy per order — adding again doesn't stack.
    setCart(prev => prev.some(c => c.key === key)
      ? prev.map(c => c.key === key ? { ...c, quantity: digital ? 1 : c.quantity + quantity, ...(use ? { use } : {}) } : c)
      : [...prev, { key, productId: product.id, selections: picks, quantity: digital ? 1 : quantity, format, ...(use ? { use } : {}) }])
    return Boolean(picks)
  }
  // A finished gift wrap design (its own size + rolls). Returns false when that exact design is already in the cart.
  const wrapKey = (d) => `wrap|${JSON.stringify({ ...cleanDesign(d), quantity: 0 })}`
  const hasWrap = (d) => cart.some(c => c.key === wrapKey(d))
  const addWrap = (d) => {
    const design = cleanDesign(d)
    if (hasWrap(design) || cart.filter(c => c.wrap).length >= MAX_CART) return false
    setCart(prev => [...prev, { key: wrapKey(design), wrap: { ...design, quantity: 1 }, quantity: design.quantity }])
    return true
  }
  const setUse = (key, use) => setCart(prev => prev.map(c => c.key === key ? { ...c, use } : c))
  const setQty = (key, q) => setCart(prev => q <= 0 ? prev.filter(c => c.key !== key) : prev.map(c => c.key === key ? { ...c, quantity: c.wrap ? Math.min(MAX_ROLLS, q) : q } : c))
  const clearCart = () => setCart([])
  return { products, settings, byId, lines, shopOpen, stackTiers, stackCount, count, addToCart, setQty, setUse, clearCart, license, addWrap, hasWrap }
}

export default function ShopProducts() {
  const [params, setParams] = useSearchParams()
  const { products, settings, byId, lines, shopOpen, stackTiers, stackCount, count, addToCart, setQty, setUse, clearCart } = useShop()
  const [cartOpen, setCartOpen] = useState(false)
  const selected = params.get('p') ? byId[params.get('p')] : null
  // Filters live in the URL (?c=labs, ?c=digital) so collection links can be shared like her Payhip ones.
  const filter = params.get('c') || 'all'
  const setParam = (key, value) => setParams(prev => {
    const next = new URLSearchParams(prev)
    if (value) next.set(key, value); else next.delete(key)
    return next
  })
  const all = products || []
  const filters = [
    { key: 'all', label: 'All products' },
    ...COLLECTIONS.map(c => ({ key: c.key, label: c.name, blurb: c.blurb })),
    ...(all.some(p => offersDigital(p)) ? [{ key: 'digital', label: '⬇️ Digital downloads' }] : []),
  ]
  const active = filters.find(f => f.key === filter) || filters[0]
  const shown = all.filter(p => active.key === 'all' || (active.key === 'digital' ? offersDigital(p) : p.collection === active.key))
  const stickerView = active.key === STICKER_BAR.collection

  // Collections bar: keep the selected tab in view when it scrolls sideways on phones.
  const barRef = useRef(null)
  useEffect(() => {
    const center = () => {
      const bar = barRef.current
      const tab = bar?.querySelector('[aria-current="true"]')
      if (!tab) return
      const barBox = bar.getBoundingClientRect(), tabBox = tab.getBoundingClientRect()
      bar.scrollLeft += tabBox.left - barBox.left - (barBox.width - tabBox.width) / 2
    }
    center()
    document.fonts?.ready.then(center) // tab widths change once the web font loads
  }, [active.key, products])
  const pickCollection = (key) => {
    setParam('c', key === 'all' ? null : key)
    // If the bar is pinned mid-scroll, jump back up so the new collection starts in view.
    const top = (barRef.current?.parentElement?.offsetTop || 0) - 80
    if (window.scrollY > top + 40) window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }

  const add = (...args) => {
    // Products with options stay open so customers can add another color/size combination;
    // everything else goes straight to the cart.
    if (addToCart(...args)) return
    setParam('p', null)
    setCartOpen(true)
  }

  if (!products) return <Loading />

  return (
    <div style={{ ...ui.page, paddingBottom: 0 }}>
      <SiteHeader />
      <div className="container" style={{ paddingTop: 28, paddingBottom: 90 }}>
        {stickerView ? (
          <div style={{ textAlign: 'center', marginBottom: 18 }}>
            <img src={STICKER_BAR.logo} alt={`${BRAND.shortName} ${STICKER_BAR.name}`} style={{ width: 'min(360px, 80%)', height: 'auto' }} />
            <p style={{ ...ui.muted, maxWidth: 560, margin: '8px auto 0', lineHeight: 1.7 }}>{STICKER_BAR.intro}</p>
          </div>
        ) : (<>
        <h1 style={{ ...ui.h1, textAlign: 'center', marginBottom: 6 }}>{active.key === 'all' ? 'Shop' : active.label}</h1>
        <p style={{ ...ui.muted, textAlign: 'center', marginBottom: 18 }}>{active.blurb || BRAND.subTagline}</p>
        </>)}
        {!shopOpen && (
          <div style={{ ...ui.card, background: 'var(--card2)', textAlign: 'center', marginBottom: 16 }}>
            <strong>Shop is closed</strong>
            <div style={ui.muted}>{settings.shop_closed_message || 'Check back soon!'}</div>
          </div>
        )}
        <div style={styles.bulkStrip}>
          ♡ Stack & Save — mix anything: {stackTiers.slice().reverse().map(t => `${t.min}+ items = ${t.pct}% off`).join(' · ')}
        </div>
        {Number(settings.shop_free_shipping_over) > 0 && (
          <div style={{ ...ui.hint, textAlign: 'center', marginTop: -8, marginBottom: 16 }}>📦 Free shipping on orders over {fmt(settings.shop_free_shipping_over)}</div>
        )}

        <nav aria-label="Shop collections" style={styles.filterBar}>
          <div ref={barRef} className="scroll-x" style={styles.filters}>
            {filters.map((f, i) => (
              <button key={f.key} onClick={() => pickCollection(f.key)} aria-current={active.key === f.key ? 'true' : undefined}
                style={{ ...styles.filter, ...(active.key === f.key ? styles.filterOn : {}), ...(i === 0 ? { marginLeft: 'auto' } : {}) }}>{f.label}</button>
            ))}
            {/* Custom Gift Wrap is its own page (design + proof), linked from the collection bar */}
            <Link to={GIFT_WRAP.path} style={{ ...styles.filter, marginRight: 'auto', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {GIFT_WRAP.name} <span style={styles.newMini}>{GIFT_WRAP.badge}</span>
            </Link>
          </div>
        </nav>
        {shown.length === 0 ? (
          active.key === 'all' || active.key === 'digital'
            ? <ComingSoonCollections onPick={key => setParam('c', key)} />
            : <ComingSoon collection={COLLECTIONS.find(c => c.key === active.key)} onBrowse={() => setParam('c', null)} />
        ) : (
          <>
          <div style={styles.grid}>
            {shown.map(p => {
              const both = offersPhysical(p) && offersDigital(p)
              const soldOut = p.kind !== 'digital' && p.stock != null && p.stock <= 0
              // "New" (added in the last couple of weeks) wins over the format tag, but not over her own badge.
              const tag = soldOut ? (both ? 'Vinyl sold out' : 'Sold out') : p.badge || (p.is_new ? 'New' : p.kind === 'digital' ? 'Digital' : both ? 'Digital + vinyl' : null)
              return (
              <button key={p.id} onClick={() => setParam('p', p.id)} style={{ ...styles.tile, ...(p.featured ? styles.tileFeatured : {}) }}>
                <div style={{ ...styles.imgWrap, position: 'relative' }}>
                  {p.image_urls?.[0] ? <img src={p.image_urls[0]} alt={p.name} style={{ ...styles.img, ...(isSticker(p) ? { objectFit: 'contain' } : {}) }} /> : <div style={styles.noImg}>{p.kind === 'digital' ? '⬇️' : '✨'}</div>}
                  {tag && <span style={{ ...styles.digitalTag, ...(soldOut ? { background: 'var(--dark)' } : {}) }}>{tag}</span>}
                  {p.featured && <span style={styles.featuredTag}>★ Featured</span>}
                </div>
                <div style={{ padding: '10px 12px 14px', textAlign: 'left' }}>
                  {p.series && <div style={styles.series}>{p.series} collection</div>}
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{p.name}</div>
                  {p.rating && <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2, fontSize: 12, color: 'var(--muted)' }}><Stars value={p.rating.avg} size={12} /> {p.rating.count}</div>}
                  <div style={{ fontWeight: 800, color: 'var(--primary)', marginTop: 2 }}>
                    {both || priceVaries(p) ? `from ${fmt(both ? Math.min(p.price, p.digital_price) : p.price)}` : fmt(p.price)}
                  </div>
                </div>
              </button>
              )
            })}
          </div>
          </>
        )}
        <p style={{ ...ui.muted, textAlign: 'center', marginTop: 24 }}>
          Need something custom? <Link to="/custom">Request a custom item</Link>
        </p>
      </div>
      <SiteFooter />

      {count > 0 && !cartOpen && (
        <button onClick={() => setCartOpen(true)} style={styles.cartBar}>
          <span>🛒 {count} item{count === 1 ? '' : 's'}</span>
          <span>View cart · {fmt(lines.reduce((s, l) => s + l.total, 0))}</span>
        </button>
      )}

      {selected && <ProductModal product={selected} stackCount={stackCount} stackTiers={stackTiers} settings={settings}
        onClose={() => setParam('p', null)} onAdd={add} disabled={!shopOpen} cartCount={count}
        onViewCart={() => { setParam('p', null); setCartOpen(true) }} />}
      {cartOpen && <CartModal lines={lines} settings={settings} stackTiers={stackTiers} shopOpen={shopOpen} onClose={() => setCartOpen(false)}
        setQty={setQty} setUse={setUse} onCheckedOut={clearCart} />}
    </div>
  )
}

// Shown while a collection has no products yet (or the shop couldn't load them).
function ComingSoonCollections({ onPick }) {
  return (
    <>
      <p style={{ ...ui.muted, textAlign: 'center', marginBottom: 18 }}>New pieces are on the way — here’s what’s coming to the shop.</p>
      <div className="grid-2">
        {COLLECTIONS.map(c => (
          <button key={c.key} onClick={() => onPick(c.key)} style={{ ...styles.tile, textAlign: 'left' }}>
            <div style={{ aspectRatio: '2 / 1', overflow: 'hidden', background: 'var(--card2)', position: 'relative' }}>
              <img src={c.image} alt={`${BRAND.name} ${c.name}`} loading="lazy" style={styles.img} />
              <span style={styles.digitalTag}>Coming soon</span>
            </div>
            <div style={{ padding: '14px 16px 18px' }}>
              <div style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: 22, fontWeight: 600 }}>{c.name}</div>
              <div style={{ ...ui.muted, marginTop: 4, lineHeight: 1.6 }}>{c.blurb}</div>
            </div>
          </button>
        ))}
      </div>
    </>
  )
}

function ComingSoon({ collection, onBrowse }) {
  if (!collection) return null
  const sticker = collection.key === STICKER_BAR.collection
  return (
    <div style={{ ...ui.card, padding: 0, overflow: 'hidden' }}>
      {sticker ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(30%, 150px), 1fr))', gap: 10, padding: 14, background: 'var(--card2)' }}>
          {STICKER_BAR.showcase.map(src => <img key={src} src={src} alt="Sticker Bar sticker sheet" loading="lazy" style={{ width: '100%', aspectRatio: '2 / 3', objectFit: 'cover', borderRadius: 12, display: 'block' }} />)}
        </div>
      ) : (
        <img src={collection.image} alt={`${BRAND.name} ${collection.name}`} style={{ width: '100%', aspectRatio: '2 / 1', maxHeight: 420, objectFit: 'cover', display: 'block' }} />
      )}
      <div style={{ padding: '22px 22px 26px', textAlign: 'center' }}>
        <div style={{ ...ui.eyebrow, marginBottom: 6 }}>{sticker ? 'First drop coming soon' : 'Coming soon'}</div>
        <p style={{ color: 'var(--mid)', lineHeight: 1.8, maxWidth: 620, margin: '0 auto' }}>{collection.description}</p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 18 }}>
          <Link to="/custom" style={styles.ctaPink}>Request a custom item</Link>
          <button onClick={onBrowse} style={styles.ctaGhost}>Browse all collections</button>
        </div>
      </div>
    </div>
  )
}

function ProductModal({ onClose, ...props }) {
  return <Modal title={props.product.name} onClose={onClose}><ProductDetail {...props} /></Modal>
}

// Photos, price, format, options and Add to cart for one product (inside the shop's modal or on /p/:id).
export function ProductDetail({ product, stackCount, stackTiers, settings, onAdd, disabled, cartCount, onViewCart }) {
  const both = offersPhysical(product) && offersDigital(product)
  const soldOut = product.kind !== 'digital' && product.stock != null && product.stock <= 0
  const [format, setFormat] = useState(product.kind === 'digital' || (both && soldOut) ? 'digital' : 'physical')
  const groups = optionGroups(product)
  // A group whose choices change the price (e.g. Size) shows each choice's full price on its button.
  const pricedGroups = groups.filter(g => !isMultiPick(g) && g.choices.some(c => c.price !== 0))
  // Colors groups start empty (one slot): the buyer picks every color themselves.
  const [picks, setPicks] = useState(() => ({ ...(resolveOptions(product).selections || {}), ...Object.fromEntries(groups.filter(isMultiPick).map(g => [g.name, [null]])) }))
  const [added, setAdded] = useState(null) // last combination added, e.g. "2 × Color: Blush · Size: Large"
  const [qty, setQty] = useState(1)
  const [imgIdx, setImgIdx] = useState(0)
  // Tapping a pattern swatch shows its picture in the big photo; tapping a product photo goes back.
  const [swatchShown, setSwatchShown] = useState(() => product.image_urls?.length ? null : resolveOptions(product).image)
  const license = licenseFromSettings(settings)
  const asks = asksUse(product, license)
  const [use, setUse] = useState(null) // 'personal' | 'business' — no default: they choose
  const isDigital = format === 'digital'
  const sticker = isSticker(product)
  // Colors still being picked count at the first color's price, so the total shows as they go.
  const colorsOpen = !isDigital && groups.some(g => isMultiPick(g) && (picks[g.name] || []).some(x => !x))
  const priced = Object.fromEntries(Object.entries(picks).map(([k, v]) => [k, Array.isArray(v) ? v.map(x => x || groups.find(g => g.name === k)?.choices[0].label) : v]))
  const opts = isDigital ? null : resolveOptions(product, colorsOpen ? priced : picks)
  const price = round2(unitPrice(product, format) + (opts?.extra || 0))
  const maxQty = product.stock != null ? Math.max(0, product.stock) : 10000
  const unavailable = !isDigital && soldOut
  const nextStack = tierFor(stackTiers, stackCount + (isDigital ? 1 : qty))
  const shipNote = Number(settings.shop_free_shipping_over) > 0 ? ` Free shipping over ${fmt(settings.shop_free_shipping_over)}.` : ''
  return (
    <>
      {!product.image_urls?.length && swatchShown && (
        <img src={swatchShown} alt="" style={{ width: '100%', borderRadius: 14, background: 'var(--card2)', aspectRatio: '1', objectFit: 'contain' }} />
      )}
      {product.image_urls?.length > 0 && (
        <>
          <img src={swatchShown || product.image_urls[imgIdx]} alt="" style={{ width: '100%', borderRadius: 14, background: 'var(--card2)', aspectRatio: '1', objectFit: 'contain' }} />
          {product.image_urls.length > 1 && (
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }} className="scroll-x">
              {product.image_urls.map((u, i) => (
                <img key={u} src={u} alt="" onClick={() => { setImgIdx(i); setSwatchShown(null) }} style={{ width: 54, height: 54, objectFit: 'cover', borderRadius: 8, cursor: 'pointer', border: i === imgIdx && !swatchShown ? '2px solid var(--primary)' : '2px solid transparent' }} />
              ))}
            </div>
          )}
        </>
      )}
      {product.series && <div style={{ ...styles.series, marginTop: 12 }}>{product.series} collection</div>}
      <div style={{ fontWeight: 800, fontSize: 22, color: 'var(--primary)', margin: '6px 0 6px' }}>{fmt(price)}</div>
      {product.rating && (
        <a href="#reviews" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--mid)', textDecoration: 'none', marginBottom: 8 }}>
          <Stars value={product.rating.avg} size={15} /> {product.rating.avg.toFixed(1)} · {product.rating.count} review{product.rating.count === 1 ? '' : 's'}
        </a>
      )}
      {product.description && <p style={{ whiteSpace: 'pre-wrap', color: 'var(--mid)', fontSize: 14, lineHeight: 1.6 }}>{product.description}</p>}

      {both && (
        <>
          <div style={{ ...ui.label, marginTop: 14 }}>Choose your format</div>
          <div style={styles.formats}>
            {[
              ['digital', '⬇️', 'Digital', product.digital_price, 'Instant download'],
              ['physical', '📦', sticker ? 'Vinyl' : 'Physical', product.price, soldOut ? 'Sold out' : 'Shipped or picked up'],
            ].map(([k, icon, label, amount, sub]) => (
              <button key={k} type="button" onClick={() => setFormat(k)} disabled={k === 'physical' && soldOut}
                style={{ ...styles.formatBtn, ...(format === k ? styles.formatOn : {}), ...(k === 'physical' && soldOut ? { opacity: 0.5, cursor: 'not-allowed' } : {}) }}>
                <span style={{ fontSize: 18 }}>{icon}</span>
                <span style={{ fontWeight: 700 }}>{label}</span>
                <span style={{ fontWeight: 800, color: 'var(--primary)' }}>{fmt(amount)}</span>
                <span style={ui.hint}>{sub}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {isDigital ? (
        <div style={styles.digitalNote}>
          ⬇️ <strong>Instant digital download</strong>
          {fileSummary(product) && <> · {fileSummary(product)}</>}
          <div style={{ ...ui.hint, marginTop: 4 }}>Your download link is emailed as soon as payment goes through. Nothing is shipped.</div>
          <div style={{ ...ui.hint, marginTop: 4, fontWeight: 600, color: 'var(--mid)' }}>{REFUND_POLICY.digital}</div>
        </div>
      ) : (
      <>
      {both && <div style={{ ...ui.hint, marginTop: 8 }}>{sticker ? 'Premium waterproof vinyl, packed flat so nothing bends.' : 'A finished piece, made and packed by hand.'}{shipNote}</div>}
      {groups.map(g => isTextInput(g) ? (
        <TextOption key={g.name} g={g} value={picks[g.name] || ''} onChange={v => setPicks(prev => ({ ...prev, [g.name]: v }))} />
      ) : isMultiPick(g) ? (
        <ColorsPicker key={g.name} g={g} value={picks[g.name] || [null]}
          onChange={list => setPicks(prev => ({ ...prev, [g.name]: list }))}
          onShow={img => img && setSwatchShown(img)} />
      ) : hasSwatches(g) ? (
        <div key={g.name} style={{ marginTop: 14 }}>
          <div style={ui.label}>{g.name}: <span style={{ fontWeight: 500, color: 'var(--mid)' }}>{picks[g.name]}</span></div>
          <div style={styles.swatches}>
            {g.choices.map(c => {
              const on = picks[g.name] === c.label
              return (
                <button key={c.label} type="button" aria-pressed={on} title={c.label}
                  onClick={() => { setPicks(prev => ({ ...prev, [g.name]: c.label })); if (c.image) setSwatchShown(c.image) }}
                  style={{ ...styles.swatch, ...(on ? styles.swatchOn : {}) }}>
                  {c.image ? <img src={c.image} alt="" style={styles.swatchImg} /> : <span style={{ ...styles.swatchImg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, padding: 4, textAlign: 'center' }}>{c.label}</span>}
                  <span style={styles.swatchLabel}>{c.label}{c.price !== 0 && <> · {pricedGroups.length === 1 && pricedGroups[0] === g ? fmt(unitPrice(product, 'physical') + c.price) : `${c.price > 0 ? '+' : '−'}${fmt(Math.abs(c.price))}`}</>}</span>
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <div key={g.name} style={{ marginTop: 14 }}>
          <div style={ui.label}>{g.name}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {g.choices.map(c => {
              const on = picks[g.name] === c.label
              return (
                <button key={c.label} type="button" onClick={() => setPicks(prev => ({ ...prev, [g.name]: c.label }))}
                  style={{ ...styles.choice, ...(on ? styles.choiceOn : {}) }} aria-pressed={on}>
                  {c.label}{pricedGroups.length === 1 && pricedGroups[0] === g
                    ? <span style={{ opacity: 0.8, fontWeight: 600 }}> · {fmt(unitPrice(product, 'physical') + c.price)}</span>
                    : c.price !== 0 && <span style={{ opacity: 0.8, fontWeight: 600 }}> {c.price > 0 ? '+' : '−'}{fmt(Math.abs(c.price))}</span>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <div style={{ ...ui.row, marginTop: 14 }}>
        <Field label="Quantity" hint={product.stock != null && product.stock > 0 && product.stock <= 10 ? `Only ${product.stock} left` : null}>
          <Input type="number" min={1} max={maxQty} value={qty} onChange={e => setQty(Math.max(1, Math.min(maxQty || 1, parseInt(e.target.value, 10) || 1)))} />
        </Field>
      </div>
      </>
      )}

      {asks && <UsePicker use={use} onPick={setUse} license={license} />}

      {product.bulk_pricing_enabled !== false && (
        <div style={styles.bulkTable}>
          {stackTiers.slice().reverse().map(t => {
            const hit = nextStack?.min === t.min
            return (
              <div key={t.min} style={{ ...styles.bulkRow, ...(hit ? { background: 'rgba(22,163,74,0.08)', fontWeight: 700 } : {}) }}>
                <span>{t.min}+ items</span><span style={{ color: hit ? 'var(--success)' : 'var(--muted)' }}>{t.pct}% off</span>
              </div>
            )
          })}
          <div style={{ ...ui.hint, padding: '6px 12px' }}>Stack & Save: mix any products and formats — the discount applies automatically.</div>
        </div>
      )}
      {added && (
        <div style={styles.added} role="status">
          <div><strong>✓ Added</strong> {added}</div>
          <div style={{ ...ui.hint, marginTop: 2 }}>{groups.some(g => !isTextInput(g)) ? `Pick another ${groups.filter(g => !isTextInput(g)).map(g => g.name.toLowerCase()).join(' or ')}` : `Type another ${groups.find(isTextInput).name.toLowerCase()}`} to add more, or check out.</div>
          <Button small variant="ghost" onClick={onViewCart} style={{ marginTop: 8 }}>View cart ({cartCount}) →</Button>
        </div>
      )}
      <Button block disabled={disabled || unavailable || (asks && !use) || colorsOpen || Boolean(opts?.problem)} style={{ marginTop: 14 }} onClick={() => {
        onAdd(product, opts?.selections || null, qty, format, asks ? use : null)
        if (opts?.selections) { setAdded(`${qty} × ${opts.text}`); setQty(1) }
      }}>
        {disabled ? 'Shop is closed' : unavailable ? 'Sold out' : colorsOpen ? `Choose ${groups.find(g => isMultiPick(g) && (picks[g.name] || []).some(x => !x)).name.toLowerCase()} for every slot` : opts?.problem ? opts.problem : asks && !use ? 'Choose personal or small business use' : `Add to cart · ${fmt(price * (isDigital ? 1 : qty))}`}
      </Button>
      {product.rating && <ProductReviews productId={product.id} />}
    </>
  )
}

// Verified-buyer reviews for one product (hidden ones never reach the browser).
// Personalization box (a name or words). Shows how many characters are left; what they type is printed as is.
function TextOption({ g, value, onChange }) {
  const left = g.maxLength - value.length
  return (
    <div style={{ marginTop: 14 }}>
      <label style={ui.label}>
        {g.name}{!g.required && <span style={{ fontWeight: 500, color: 'var(--muted)' }}> (optional)</span>}
        {g.extraPrice > 0 && <span style={{ fontWeight: 600, color: 'var(--primary)' }}> +{fmt(g.extraPrice)}</span>}
        <Input value={value} maxLength={g.maxLength} onChange={e => onChange(e.target.value.slice(0, g.maxLength))}
          placeholder={g.required ? `Type the ${g.name.toLowerCase()}` : 'Leave blank if you don’t want it'} style={{ marginTop: 6, fontWeight: 500 }} autoComplete="off" />
      </label>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, ...ui.hint }}>
        <span>{g.hint || 'Double-check the spelling — it’s made exactly as you type it.'}</span>
        <span style={{ flexShrink: 0, color: left <= 3 ? 'var(--warning)' : undefined }}>{left} left</span>
      </div>
    </div>
  )
}

// Colors group: "How many?" (1 to max), then a picker per slot. Without repeats, a color picked in one
// slot is greyed out in the others. Extra slots after the first add extraPrice each.
function ColorsPicker({ g, value, onChange, onShow }) {
  const count = value.length
  const one = g.name.toLowerCase().replace(/s$/, '')
  const setCount = (n) => onChange(Array.from({ length: n }, (_, i) => value[i] ?? null))
  const pick = (i, label) => onChange(value.map((x, j) => j === i ? label : x))
  const swatches = hasSwatches(g)
  return (
    <div style={{ marginTop: 14 }}>
      {g.max > 1 && (
        <>
          <div style={ui.label}>How many {g.name.toLowerCase()}?</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {Array.from({ length: g.max }, (_, i) => i + 1).map(n => (
              <button key={n} type="button" onClick={() => setCount(n)} aria-pressed={count === n} style={{ ...styles.choice, minWidth: 46, ...(count === n ? styles.choiceOn : {}) }}>
                {n}{g.extraPrice > 0 && n > 1 && <span style={{ opacity: 0.8, fontWeight: 600 }}> +{fmt(g.extraPrice * (n - 1))}</span>}
              </button>
            ))}
          </div>
        </>
      )}
      {value.map((cur, i) => (
        <div key={i} style={{ marginTop: 12 }}>
          <div style={ui.label}>{count > 1 ? `${one[0].toUpperCase()}${one.slice(1)} ${i + 1}` : g.name}: <span style={{ fontWeight: 500, color: cur ? 'var(--mid)' : 'var(--warning)' }}>{cur || 'choose one'}</span></div>
          <div style={swatches ? styles.swatches : { display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {g.choices.map(c => {
              const on = cur === c.label
              const taken = !g.allowRepeat && !on && value.includes(c.label)
              const extra = c.price !== 0 && <span style={{ opacity: 0.8, fontWeight: 600 }}> {c.price > 0 ? '+' : '−'}{fmt(Math.abs(c.price))}</span>
              return swatches ? (
                <button key={c.label} type="button" disabled={taken} aria-pressed={on} title={taken ? `${c.label} is already picked` : c.label}
                  onClick={() => { pick(i, c.label); onShow(c.image) }}
                  style={{ ...styles.swatch, ...(on ? styles.swatchOn : {}), ...(taken ? { opacity: 0.35, cursor: 'not-allowed' } : {}) }}>
                  {c.image ? <img src={c.image} alt="" style={styles.swatchImg} /> : <span style={{ ...styles.swatchImg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700 }}>{c.label}</span>}
                  <span style={styles.swatchLabel}>{c.label}{extra}</span>
                </button>
              ) : (
                <button key={c.label} type="button" disabled={taken} aria-pressed={on} onClick={() => pick(i, c.label)}
                  style={{ ...styles.choice, ...(on ? styles.choiceOn : {}), ...(taken ? { opacity: 0.35, cursor: 'not-allowed' } : {}) }}>
                  {c.label}{extra}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

// "How will you use it?" — small business adds the license fee once per order (see cartTotals).
function UsePicker({ use, onPick, license, compact }) {
  return (
    <div style={{ marginTop: compact ? 8 : 14 }}>
      {!compact && <div style={ui.label}>How will you use it?</div>}
      <div style={styles.formats}>
        {[['personal', 'Personal use', 'Just for me'], ['business', 'Small business', `+${fmt(license.price)} license, once per order`]].map(([k, label, sub]) => (
          <button key={k} type="button" onClick={() => onPick(k)} aria-pressed={use === k}
            style={{ ...styles.formatBtn, padding: compact ? '8px 6px' : '12px 8px', ...(use === k ? styles.formatOn : {}) }}>
            <span style={{ fontWeight: 700, fontSize: compact ? 13 : 14 }}>{label}</span>
            <span style={ui.hint}>{sub}</span>
          </button>
        ))}
      </div>
      {use === 'business' && license.details && !compact && <div style={{ ...ui.hint, marginTop: 6 }}>{license.name}: {license.details}</div>}
    </div>
  )
}

function ProductReviews({ productId }) {
  const [reviews, setReviews] = useState(null)
  useEffect(() => { api(`get-reviews?productId=${productId}`).then(setReviews).catch(() => setReviews([])) }, [productId])
  if (!reviews?.length) return null
  return (
    <section id="reviews" style={{ marginTop: 20, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
      <div style={ui.label}>Reviews</div>
      {reviews.map((r, i) => (
        <div key={i} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Stars value={r.rating} size={14} />
            <span style={{ fontSize: 13, fontWeight: 700 }}>{r.name || 'Customer'}</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--success)' }}>✓ Verified buyer</span>
          </div>
          {r.body && <p style={{ fontSize: 14, color: 'var(--mid)', lineHeight: 1.5, marginTop: 4, whiteSpace: 'pre-wrap' }}>{r.body}</p>}
        </div>
      ))}
    </section>
  )
}

export function CartModal({ lines, settings, stackTiers, shopOpen, onClose, setQty, setUse, onCheckedOut, returnTo }) {
  const [step, setStep] = useState('cart')
  const [code, setCode] = useState('')
  const [discount, setDiscount] = useState(null)
  const [codeMsg, setCodeMsg] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [f, setF] = useState({ name: '', email: '', phone: '', fulfillment: 'pickup', street: '', street2: '', city: '', state: '', zip: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [finalSale, setFinalSale] = useState(false)
  const [wrapOk, setWrapOk] = useState(false)
  const [me, setMe] = useState(partnerSelf)
  useEffect(() => {
    const sync = () => setMe(partnerSelf())
    window.addEventListener('partner-self', sync)
    return () => window.removeEventListener('partner-self', sync)
  }, [])
  const set = (k) => (e) => setF(p => ({ ...p, [k]: e.target.value }))

  // Display math mirrors api/_lib/pricing.js; the server recalculates before charging.
  const license = licenseFromSettings(settings)
  const needsUse = lines.some(l => l.asksUse && !l.use)
  const hasPhysical = lines.some(l => l.format === 'physical')
  const hasDigital = lines.some(l => l.format === 'digital')
  const hasWrap = lines.some(l => l.wrap)
  // Gift wrap has its own on/off switch: a cart of only gift wrap can check out while the shop is closed.
  const closed = !shopOpen && lines.some(l => !l.wrap)
  const fee = Number(settings.shop_shipping_fee) || 0
  const freeOver = Number(settings.shop_free_shipping_over) || 0
  const t = cartTotals(
    lines.map(l => ({ itemTotal: l.total, quantity: l.quantity, bulkEligible: l.product.bulk_pricing_enabled !== false, business: l.use === 'business',
      kind: l.wrap ? 'wrap' : l.format, productId: l.productId, collection: l.product.collection })),
    {
      stackTiers,
      licensePrice: license.price,
      // A partner shopping for themselves gets their discount instead of a code.
      code: me ? { discount_type: 'percent', discount_value: me.pct } : discount && { discount_type: discount.type, discount_value: discount.value, min_order: discount.minOrder, applies_to: discount.appliesTo },
      shippingFee: hasPhysical && f.fulfillment === 'shipping' ? fee : 0,
      freeShippingOver: freeOver,
    },
  )
  const { subtotal, stackTier, stackDiscount, codeDiscount, shipping, total } = t
  const afterBulk = round2(subtotal - stackDiscount)
  const toFreeShipping = hasPhysical && fee > 0 && freeOver > 0 ? round2(freeOver - t.merchandise) : 0

  const applyCode = async () => {
    setCodeMsg('')
    const r = await api('validate-discount', { body: { code, subtotal: afterBulk } }).catch(e => ({ valid: false, error: e.message }))
    if (r.valid) { setDiscount(r); setCodeMsg([r.appliesLabel ? `${r.code} — for ${r.appliesLabel}` : `${r.code} applied`, r.minOrder ? `on orders of ${fmt(r.minOrder)}+` : ''].filter(Boolean).join(' · ')) } else { setDiscount(null); setCodeMsg(r.error) }
  }

  const checkout = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const { url } = await api('create-shop-order', {
        body: {
          items: lines.map(l => l.wrap ? { wrap: { ...l.wrap, quantity: l.quantity } } : ({ productId: l.productId, selections: l.selections, quantity: l.quantity, format: l.format, use: l.use || null })),
          wrapApproved: hasWrap && wrapOk,
          // Below a code's minimum the cart already shows full price, so the code isn't sent.
          discountCode: !me && discount && !t.codeShort && !t.codeNoMatch ? discount.code : null,
          partnerToken: me?.token || null,
          customerName: f.name, customerEmail: f.email, customerPhone: f.phone,
          fulfillment: hasPhysical ? f.fulfillment : 'digital',
          shippingAddress: { street: f.street, street2: f.street2, city: f.city, state: f.state, zip: f.zip },
          returnTo,
          ref: currentRef(),
        },
      })
      onCheckedOut()
      window.location.href = url
    } catch (err) { setError(err.message); setBusy(false) }
  }

  const totals = (
    <div style={{ background: 'var(--card2)', borderRadius: 14, padding: 14, marginTop: 12, fontSize: 14 }}>
      <Line k="Subtotal" v={fmt(subtotal)} />
      {stackTier && <Line k={`Stack & Save (${stackTier.pct}% off)`} v={`−${fmt(stackDiscount)}`} green />}
      {me && <Line k={`${PARTNER_PROGRAM.short} discount (${me.pct}%)`} v={`−${fmt(codeDiscount)}`} green />}
      {!me && discount && !t.codeShort && !t.codeNoMatch && <Line k={`Code ${discount.code}${discount.appliesLabel ? ` (${discount.appliesLabel})` : ''}`} v={`−${fmt(codeDiscount)}`} green />}
      {!me && discount && t.codeNoMatch && <div style={{ ...ui.hint, padding: '3px 0', color: 'var(--warning)', fontWeight: 600 }}>{discount.code} is for {discount.appliesLabel} — add one to your cart to use it</div>}
      {!me && discount && t.codeShort > 0 && <div style={{ ...ui.hint, padding: '3px 0', color: 'var(--warning)', fontWeight: 600 }}>Add {fmt(t.codeShort)} more to use {discount.code} ({fmt(t.codeMin)} minimum)</div>}
      {t.licenseFee > 0 && <Line k={`${license.name} (once per order)`} v={fmt(t.licenseFee)} />}
      {shipping > 0 && <Line k="Shipping" v={fmt(shipping)} />}
      {t.freeShipping && <Line k="Shipping" v="Free 🎉" green />}
      {toFreeShipping > 0 && <div style={{ ...ui.hint, padding: '3px 0' }}>Add {fmt(toFreeShipping)} more for free shipping</div>}
      <div style={{ ...styles.line, fontWeight: 800, fontSize: 17, borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 4 }}><span>Total</span><span>{fmt(total)}</span></div>
    </div>
  )

  return (
    <Modal title={step === 'cart' ? 'Your cart' : 'Checkout'} onClose={onClose}>
      {step === 'cart' ? (
        <>
          {lines.length === 0 && <p style={ui.muted}>Your cart is empty.</p>}
          {lines.map(l => (
            <div key={l.key} style={styles.cartLine}>
              {l.optionImage && <img src={l.optionImage} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{l.product.name}</div>
                <div style={ui.muted}>{l.format === 'digital' ? 'Digital download' : l.wrap ? `${l.optionText} · ${fmt(l.unit)} per roll` : `${isSticker(l.product) && offersDigital(l.product) ? 'Vinyl · ' : ''}${l.optionText ? `${l.optionText} · ` : ''}${fmt(l.unit)} each`}</div>
                {l.use && <button type="button" onClick={() => setUse(l.key, l.use === 'business' ? 'personal' : 'business')} style={styles.useTag} title="Tap to change">{l.use === 'business' ? 'Small business' : 'Personal'} · change</button>}
                {l.asksUse && !l.use && <UsePicker use={null} onPick={u => setUse(l.key, u)} license={license} compact />}
              </div>
              {l.format === 'digital' ? (
                <button onClick={() => setQty(l.key, 0)} style={{ ...styles.qtyBtn, width: 'auto', padding: '0 10px', fontSize: 12, fontWeight: 600 }}>Remove</button>
              ) : (
              <div style={styles.qty}>
                <button onClick={() => setQty(l.key, l.quantity - 1)} style={styles.qtyBtn}>−</button>
                <span style={{ minWidth: 26, textAlign: 'center', fontWeight: 700 }}>{l.quantity}</span>
                <button onClick={() => setQty(l.key, l.quantity + 1)} disabled={(l.product.stock != null && l.quantity >= l.product.stock) || (l.wrap && l.quantity >= MAX_ROLLS)} style={styles.qtyBtn}>+</button>
              </div>
              )}
              <div style={{ width: 70, textAlign: 'right', fontWeight: 700 }}>{fmt(l.total)}</div>
            </div>
          ))}
          {lines.length > 0 && (
            <>
              {me ? (
                <div style={styles.partnerBanner}>
                  {PARTNER_PROGRAM.icon} Shopping as a {PARTNER_PROGRAM.short} partner — <strong>{me.pct}% off</strong> your order.
                  <button onClick={clearPartnerSelf} style={styles.partnerOff}>Not {me.name}? Remove</button>
                </div>
              ) : showCode || discount ? (
                <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                  <Input placeholder="Discount code" value={code} autoFocus={!discount} onChange={e => setCode(e.target.value)} style={{ flex: 1 }} />
                  <Button variant="ghost" small onClick={applyCode} disabled={!code.trim()}>Apply</Button>
                </div>
              ) : (
                <button onClick={() => setShowCode(true)} style={styles.addCode}>+ Add a discount code</button>
              )}
              {codeMsg && <div style={{ ...ui.hint, color: discount ? 'var(--success)' : 'var(--danger)' }}>{codeMsg}</div>}
              {totals}
              {t.licenseFee > 0 && license.details && <div style={{ ...ui.hint, marginTop: 10 }}>{license.name}: {license.details} One license covers every item in this order.</div>}
              <Button block disabled={closed || needsUse} onClick={() => setStep('checkout')} style={{ marginTop: 14 }}>
                {closed ? 'Shop is closed' : needsUse ? 'Choose personal or small business use above' : 'Checkout →'}
              </Button>
            </>
          )}
        </>
      ) : (
        <form onSubmit={checkout} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="Full name"><Input autoComplete="name" value={f.name} onChange={set('name')} required /></Field>
          <div style={ui.row}>
            <Field label="Email"><Input type="email" autoComplete="email" value={f.email} onChange={set('email')} required /></Field>
            <Field label="Phone (optional)"><Input type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} /></Field>
          </div>
          {hasDigital && (
            <div style={styles.digitalNote}>⬇️ Download links for your digital items are emailed to <strong>{f.email || 'you'}</strong> right after payment.</div>
          )}
          {hasPhysical && (
          <Field label={hasDigital ? 'Delivery for physical items' : 'Delivery'}>
            <Select value={f.fulfillment} onChange={set('fulfillment')} options={[
              { value: 'pickup', label: BRAND.pickupLabel },
              { value: 'shipping', label: `Ship to me${fee ? (t.freeShipping ? ' (free!)' : ` (+${fmt(fee)})`) : ''}` },
            ]} />
          </Field>
          )}
          {hasPhysical && f.fulfillment === 'shipping' && (
            <>
              <Field label="Street"><Input autoComplete="address-line1" value={f.street} onChange={set('street')} required /></Field>
              <Field label="Apt / suite (optional)"><Input autoComplete="address-line2" value={f.street2} onChange={set('street2')} /></Field>
              <div style={ui.row}>
                <Field label="City" style={{ flex: 2 }}><Input autoComplete="address-level2" value={f.city} onChange={set('city')} required /></Field>
                <Field label="State" style={{ minWidth: 70 }}><Input maxLength={2} value={f.state} onChange={e => setF(p => ({ ...p, state: e.target.value.toUpperCase() }))} required /></Field>
                <Field label="ZIP" style={{ minWidth: 90 }}><Input inputMode="numeric" pattern="\d{5}(-\d{4})?" value={f.zip} onChange={set('zip')} required /></Field>
              </div>
            </>
          )}
          {lines.some(l => l.format === 'physical' && !l.wrap) && (
            <div style={styles.asShown}>
              Shop items are made exactly as shown — we can’t add names, colors or other changes to shop orders.
              Want something personalized? <Link to="/custom">Request a custom order →</Link>
            </div>
          )}
          {hasDigital && (
            <label style={{ ...styles.asShown, display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
              <input type="checkbox" required checked={finalSale} onChange={e => setFinalSale(e.target.checked)} style={{ marginTop: 3 }} />
              <span>I understand <strong>digital downloads are final sale</strong> — no refunds or exchanges.{hasPhysical ? ` ${REFUND_POLICY.physical}` : ''}</span>
            </label>
          )}
          {hasWrap && (
            <label style={{ ...styles.asShown, display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
              <input type="checkbox" required checked={wrapOk} onChange={e => setWrapOk(e.target.checked)} style={{ marginTop: 3 }} />
              <span>I approve my gift wrap design{lines.filter(l => l.wrap).length > 1 ? 's' : ''}. I've checked the <strong>spelling, colors and photo</strong>, and I understand {lines.filter(l => l.wrap).length > 1 ? 'they' : 'it'} will be <strong>printed exactly as shown in the preview</strong> (colors can look slightly different on paper than on screens). Custom gift wrap is made just for me, so it's <strong>final sale</strong>. Any photo I upload is mine to use.</span>
            </label>
          )}
          {totals}
          {error && <div style={ui.error}>{error}</div>}
          {total > 0 && total < 0.5 && <div style={ui.error}>Card payments must be at least $0.50 — add another item or use a different code.</div>}
          <Button type="submit" block loading={busy} disabled={total > 0 && total < 0.5}>
            {total === 0 ? 'Place free order →' : `Pay ${fmt(total)} securely →`}
          </Button>
          <div style={{ ...ui.hint, textAlign: 'center' }}>By placing your order you agree to our <Link to="/terms" target="_blank">Terms</Link> and <Link to="/privacy" target="_blank">Privacy Policy</Link>.</div>
          <Button type="button" variant="ghost" block onClick={() => setStep('cart')}>← Back to cart</Button>
        </form>
      )}
    </Modal>
  )
}

const Line = ({ k, v, green }) => <div style={{ ...styles.line, color: green ? 'var(--success)' : undefined }}><span>{k}</span><span>{v}</span></div>

const styles = {
  bulkStrip: { textAlign: 'center', fontSize: 12, fontWeight: 600, color: 'var(--secondary)', background: 'var(--card2)', border: '1px solid var(--border)', borderRadius: 50, padding: '8px 14px', marginBottom: 16 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(46%, 220px), 1fr))', gap: 14 },
  tile: { display: 'flex', flexDirection: 'column', alignItems: 'stretch', background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden', padding: 0, cursor: 'pointer', font: 'inherit', color: 'inherit' },
  newMini: { background: 'var(--primary)', color: '#fff', fontSize: 9.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '2px 6px', borderRadius: 50 },
  tileFeatured: { borderColor: 'var(--primary)', boxShadow: '0 0 0 1px var(--primary), 0 8px 22px color-mix(in srgb, var(--primary) 18%, transparent)' },
  featuredTag: { position: 'absolute', top: 8, right: 8, background: 'var(--dark)', color: '#fff', fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', padding: '3px 8px', borderRadius: 6 },
  imgWrap: { aspectRatio: '1', background: 'var(--card2)' },
  img: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  noImg: { width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 34 },
  cartBar: {
    position: 'fixed', left: 16, right: 16, bottom: 'calc(16px + env(safe-area-inset-bottom))', maxWidth: 560, margin: '0 auto',
    display: 'flex', justifyContent: 'space-between', padding: '16px 22px', borderRadius: 50, border: 'none',
    background: 'var(--dark)', color: '#fff', fontWeight: 700, fontSize: 15, cursor: 'pointer', boxShadow: '0 8px 30px rgba(0,0,0,0.25)', zIndex: 50,
  },
  bulkTable: { border: '1px solid var(--border)', borderRadius: 12, marginTop: 14, overflow: 'hidden', fontSize: 13 },
  bulkRow: { display: 'flex', justifyContent: 'space-between', padding: '7px 12px', borderBottom: '1px solid var(--border)' },
  cartLine: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--border)' },
  qty: { display: 'flex', alignItems: 'center', gap: 4 },
  // Pinned just under the 68px site header while scrolling the shop.
  filterBar: { position: 'sticky', top: 68, zIndex: 90, margin: '0 -20px 16px', padding: '10px 20px', background: 'rgba(255,250,249,0.94)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', borderBottom: '1px solid var(--border)' },
  // Centered via auto margins on the end tabs (justify-content: center clips overflowing tabs).
  filters: { display: 'flex', gap: 8, overflowX: 'auto', flexWrap: 'nowrap' },
  filter: { flexShrink: 0, whiteSpace: 'nowrap', padding: '8px 14px', borderRadius: 50, border: '1.5px solid var(--border)', background: 'var(--card)', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: 'var(--mid)' },
  filterOn: { background: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' },
  digitalTag: { position: 'absolute', top: 8, left: 8, background: 'var(--primary)', color: '#fff', fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', padding: '3px 8px', borderRadius: 20 },
  ctaPink: { display: 'inline-flex', alignItems: 'center', background: 'linear-gradient(135deg, var(--accent), var(--primary))', color: '#fff', padding: '12px 18px', borderRadius: 13, fontSize: 12, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', textDecoration: 'none' },
  ctaGhost: { font: 'inherit', display: 'inline-flex', alignItems: 'center', background: '#fff', color: 'var(--dark)', border: '1px solid var(--border)', padding: '12px 18px', borderRadius: 13, fontSize: 12, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', cursor: 'pointer' },
  choice: { font: 'inherit', padding: '9px 14px', borderRadius: 12, borderWidth: 1.5, borderStyle: 'solid', borderColor: 'var(--border)', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', color: 'var(--mid)' },
  choiceOn: { borderColor: 'var(--primary)', background: 'var(--card2)', color: 'var(--dark)', boxShadow: '0 0 0 1px var(--primary) inset' },
  added: { marginTop: 14, padding: '12px 14px', borderRadius: 12, background: 'rgba(47,158,98,0.08)', border: '1px solid rgba(47,158,98,0.3)', fontSize: 14 },
  addCode: { background: 'none', border: 'none', padding: '12px 0 0', fontSize: 13, fontWeight: 600, color: 'var(--secondary)', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3 },
  series: { fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 2 },
  formats: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 },
  formatBtn: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, padding: '12px 8px', borderRadius: 14, borderWidth: 1.5, borderStyle: 'solid', borderColor: 'var(--border)', background: '#fff', cursor: 'pointer', font: 'inherit', color: 'var(--dark)' },
  useTag: { font: 'inherit', whiteSpace: 'nowrap', display: 'inline-block', marginTop: 4, padding: '2px 9px', borderRadius: 50, border: '1px solid var(--border)', background: 'var(--card2)', fontSize: 11.5, fontWeight: 700, color: 'var(--secondary)', cursor: 'pointer' },
  swatches: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 10 },
  swatch: { font: 'inherit', display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 5, padding: 4, borderRadius: 14, borderWidth: 1.5, borderStyle: 'solid', borderColor: 'var(--border)', background: '#fff', cursor: 'pointer', color: 'var(--dark)' },
  swatchOn: { borderColor: 'var(--primary)', boxShadow: '0 0 0 2px var(--primary) inset' },
  swatchImg: { width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 10, background: 'var(--card2)' },
  swatchLabel: { fontSize: 11.5, fontWeight: 600, lineHeight: 1.25, textAlign: 'center', padding: '0 2px 3px' },
  formatOn: { borderColor: 'var(--primary)', background: 'var(--card2)', boxShadow: '0 0 0 2px var(--primary) inset' },
  partnerBanner: { marginTop: 14, padding: '10px 12px', borderRadius: 12, background: 'var(--card2)', border: '1px solid var(--border)', fontSize: 13, lineHeight: 1.5 },
  partnerOff: { display: 'block', background: 'none', border: 'none', padding: '4px 0 0', color: 'var(--secondary)', fontWeight: 700, fontSize: 12, cursor: 'pointer' },
  asShown: { background: 'var(--card2)', borderRadius: 12, padding: '12px 14px', fontSize: 13, lineHeight: 1.5, color: 'var(--mid)' },
  digitalNote: { background: 'var(--card2)', borderRadius: 12, padding: '12px 14px', fontSize: 14, marginTop: 12 },
  qtyBtn: { width: 28, height: 28, borderRadius: '50%', border: '1.5px solid var(--border)', background: '#fff', cursor: 'pointer', fontSize: 16, lineHeight: 1 },
  line: { display: 'flex', justifyContent: 'space-between', padding: '3px 0' },
}

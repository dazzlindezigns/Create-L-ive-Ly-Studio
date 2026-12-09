import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { api, uploadFile, APP_URL } from '../lib/api'
import { fmt, round2 } from '../lib/money'
import { COLLECTIONS, STICKER_BAR, SHOP_CLOSED_TEMPLATE, PARTNER_PROGRAM, FINDS, GIFT_WRAP } from '../brand'
import { normalizeTiers, tiersFromSettings, optionGroups, licenseFromSettings, digitalFiles, codeScope } from '../lib/cart'
import { cleanSets, groupFromSet, applySet } from '../lib/optionSets'
import { orderProducts, featuredIds, shopSort, isNew, MAX_FEATURED } from '../lib/shopOrder'
import { wrapSettings, cleanWrapSettings, triesFrom, TRIES_DEFAULT } from '../lib/giftWrap'
import FindsManager from '../components/FindsManager'
import Nav from '../components/Nav'
import { ui, Button, Field, Input, TextArea, Select, Loading, Modal, useFlash } from '../components/ui'

// Option presets. Prices are the change from the base price (0 = same price).
const choice = (label, price = 0) => ({ label, price })
const STICKER_STYLE = () => ({ name: 'Style', choices: [choice('Sticker sheet'), choice('Die-cut stickers')] })
const OPTION_PRESETS = [
  ['Size', () => ({ name: 'Size', choices: [choice('Small'), choice('Medium'), choice('Large')] })],
  ['Color', () => ({ name: 'Color', choices: [choice('Blush'), choice('Gold'), choice('White')] })],
  ['Sticker style', STICKER_STYLE],
  ['Personalization', () => ({ name: 'Name', type: 'text', maxLength: 20, required: true, extraPrice: 0, hint: '', choices: [] })],
  ['Pick several colors', () => ({ name: 'Colors', type: 'colors', max: 3, extraPrice: 0, allowRepeat: false, choices: [choice('Pink'), choice('Gold'), choice('White')] })],
  ['Custom', () => ({ name: '', choices: [choice('')] })],
]

const BLANK = { kind: 'physical', collection: '', series: '', badge: '', name: '', description: '', price: '', digital_price: '', sell_digital: false, stock: '', option_groups: [], image_urls: [], digital_file_path: null, digital_file_name: null, digital_files: [], bulk_pricing_enabled: true, ask_use: false, active: true, sort_order: 0 }
const BLANK_DIGITAL = { ...BLANK, kind: 'digital', collection: 'paper-studio', bulk_pricing_enabled: false }
// Sticker Bar sheet: one listing, sold as vinyl AND as a download (prices from her mockups).
const BLANK_SHEET = { ...BLANK, collection: STICKER_BAR.collection, price: 6.5, digital_price: 4, sell_digital: true, option_groups: [STICKER_STYLE()], description: 'A sheet of 12 premium waterproof vinyl stickers. Perfect for planners, journals, laptops and water bottles.' }
const LOW_STOCK = 5
// In the editor, the group whose choices set the price ("own prices") holds full prices;
// saved data keeps the cheapest as the product price and each choice as a difference from it.
const formGroups = (p) => {
  const groups = optionGroups(p)
  const i = groups.findIndex(g => g.choices.some(c => c.price !== 0))
  return groups.map((g, j) => j !== i ? g : { ...g, ownPrices: true, choices: g.choices.map(c => ({ ...c, price: round2(Number(p.price) + c.price) })) })
}
const toForm = (p) => ({ ...p, ask_use: Boolean(p.ask_use), digital_files: digitalFiles(p), option_groups: formGroups(p), series: p.series || '', badge: p.badge || '', stock: p.stock ?? '', digital_price: p.digital_price ?? '', sell_digital: p.kind !== 'digital' && p.digital_price != null })
const ALL_PREVIEW = 4 // products shown per collection on the "All" view
const MAX_DIGITAL_MB = 50 // matches the digital-products bucket limit in supabase/migrations/

export default function AdminProducts() {
  const navigate = useNavigate()
  const [panel, setPanel] = useState(null) // 'settings' | 'codes' | 'stack' | 'sets'
  const [q, setQ] = useState('')
  const [view, setView] = useState(() => { try { return sessionStorage.getItem('products-view') || 'all' } catch { return 'all' } })
  const pickView = (key) => { setView(key); try { sessionStorage.setItem('products-view', key) } catch { /* ignore */ } window.scrollTo(0, 0) }
  const [products, setProducts] = useState(null)
  const [codes, setCodes] = useState(null)
  const [settings, setSettings] = useState({})
  const [editing, setEditing] = useState(null)
  const [toast, flash] = useFlash()

  const load = async () => {
    const [{ data: p }, { data: c }, s] = await Promise.all([
      supabase.from('products').select('*').order('sort_order').order('created_at'),
      supabase.from('discount_codes').select('*').order('created_at', { ascending: false }),
      supabase.from('settings').select('key, value'),
    ])
    setProducts(p || []); setCodes(c || []); setSettings(Object.fromEntries((s.data || []).map(r => [r.key, r.value])))
  }
  useEffect(() => { load() }, [])

  // Settings are written straight to Supabase as the signed-in admin (RLS allows it).
  const saveSetting = async (key, raw, msg = 'Saved') => {
    const value = key === 'stack_save_tiers' ? normalizeTiers(raw).reverse()
      : key === 'business_license' ? licenseFromSettings({ business_license: raw })
      : key === 'gift_wrap' ? cleanWrapSettings(raw)
      : ['shop_shipping_fee', 'shop_free_shipping_over'].includes(key) ? Math.max(0, Number(raw) || 0) : raw
    const { error } = await supabase.from('settings').upsert({ key, value })
    if (error) return flash(error.message, 'error')
    setSettings(s => ({ ...s, [key]: value })); flash(msg)
  }

  const optionSets = cleanSets(settings.option_sets)
  const saveOptionSets = async (list, msg = 'Saved') => {
    const { error } = await supabase.from('settings').upsert({ key: 'option_sets', value: list })
    if (error) { flash(error.message, 'error'); return false }
    setSettings(s => ({ ...s, option_sets: list })); flash(msg); return true
  }
  // After a set changes: offer to update every product that uses it (prices they set per product are kept).
  const pushSet = async (set) => {
    const using = products.filter(p => (p.option_groups || []).some(g => g.set === set.id))
    if (!using.length || !confirm(`Update ${using.length} product${using.length > 1 ? 's' : ''} that use “${set.title}”?`)) return
    let n = 0
    for (const p of using) {
      const next = applySet(p.option_groups, set)
      if (!next) continue
      const { error } = await supabase.from('products').update({ option_groups: next }).eq('id', p.id)
      if (error) flash(`${p.name}: ${error.message}`, 'error'); else n++
    }
    flash(`Updated ${n} product${n === 1 ? '' : 's'}`); load()
  }

  // Starred products show first in the shop with a "Featured" ribbon (settings.featured_products).
  const starred = featuredIds(settings)
  const toggleStar = (p) => {
    const id = String(p.id)
    if (!starred.includes(id) && starred.length >= MAX_FEATURED) return flash(`You can feature up to ${MAX_FEATURED} — unstar one first`, 'error')
    saveSetting('featured_products', starred.includes(id) ? starred.filter(x => x !== id) : [...starred, id], starred.includes(id) ? `${p.name} is no longer featured` : `⭐ ${p.name} is featured at the top of the shop`)
  }

  // Products grouped under their collection (in the same order the shop shows them); anything without one goes last.
  const ordered = products && orderProducts(products, settings)
  const groups = [
    ...COLLECTIONS.map(c => ({ key: c.key, name: c.name, items: ordered?.filter(p => p.collection === c.key) || [] })),
    { key: '', name: 'No collection', items: ordered?.filter(p => !COLLECTIONS.some(c => c.key === p.collection)) || [] },
  ].filter(g => g.key || g.items.length)
  const blankFor = (key) => key === STICKER_BAR.collection ? BLANK_SHEET : key === 'paper-studio' ? BLANK_DIGITAL : { ...BLANK, collection: key }

  if (!products) return <div style={ui.page} className="admin-page"><Loading /><Nav /></div>

  return (
    <div style={ui.page} className="admin-page">
      <div style={{ ...ui.wrap, maxWidth: 900, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={ui.eyebrow}>Shop</div>
            <h1 style={ui.h1}>Products</h1>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button small variant="ghost" onClick={() => setEditing(BLANK_SHEET)}>+ Sticker sheet</Button>
            <Button small variant="ghost" onClick={() => setEditing(BLANK_DIGITAL)}>+ Digital</Button>
            <Button small onClick={() => setEditing(BLANK)}>+ Physical</Button>
          </div>
        </header>

        {/* Everything besides products opens from these pills, so the page stays just products. */}
        <div style={styles.pills}>
          <button onClick={() => setPanel('wrap')} style={styles.pill}>🎁 Gift wrap</button>
          <button onClick={() => setPanel('settings')} style={styles.pill}>⚙️ Shop settings</button>
          <button onClick={() => setPanel('codes')} style={styles.pill}>🏷 Discount codes{codes?.filter(c => c.active).length ? ` · ${codes.filter(c => c.active).length}` : ''}</button>
          <button onClick={() => setPanel('stack')} style={styles.pill}>📚 Stack & Save</button>
          <button onClick={() => setPanel('sets')} style={styles.pill}>🎨 Option sets{optionSets.length ? ` · ${optionSets.length}` : ''}</button>
          <button onClick={() => setPanel('finds')} style={styles.pill}>🛍️ {FINDS.title}</button>
          <button onClick={() => navigate('/dashboard/partners')} style={styles.pill}>{PARTNER_PROGRAM.icon} {PARTNER_PROGRAM.short}</button>
          <button onClick={() => navigate('/dashboard/inbox#reviews')} style={styles.pill}>⭐ Reviews</button>
          <button onClick={() => navigator.clipboard.writeText(`${APP_URL}/shop/products`).then(() => flash('Shop link copied'))} style={styles.pill}>🔗 Copy shop link</button>
        </div>

        {/* Find products fast: search, or look at one collection at a time. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Input type="search" placeholder={`Search ${products.length} product${products.length === 1 ? '' : 's'}…`} value={q} onChange={e => setQ(e.target.value)} />
          {!q && (
            <div className="scroll-x" style={{ display: 'flex', gap: 6 }}>
              {[{ key: 'all', name: 'All', items: products }, ...groups].map(g => (
                <button key={g.key || 'none'} onClick={() => pickView(g.key)} style={{ ...styles.viewPill, ...(view === g.key ? styles.viewPillOn : {}) }}>
                  {g.name} <span style={{ opacity: 0.7 }}>{g.items.length}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {q ? (
          (() => {
            const hits = ordered.filter(p => [p.name, p.series, p.badge, p.description].some(v => String(v || '').toLowerCase().includes(q.trim().toLowerCase())))
            return hits.length
              ? <div style={styles.list}>{hits.map(p => <ProductRow key={p.id} p={p} starred={starred.includes(String(p.id))} onStar={() => toggleStar(p)} onClick={() => setEditing(toForm(p))} />)}</div>
              : <div style={styles.emptyGroup}>No products match “{q}”.</div>
          })()
        ) : view === 'all' && !products.length ? (
          <div style={styles.emptyGroup}>No products yet — tap + Physical, + Digital or + Sticker sheet to add your first one.</div>
        ) : groups.filter(g => view === 'all' ? g.items.length > 0 : g.key === view).map(g => {
          // "All" shows a few from each collection; tap the collection to see the rest.
          const preview = view === 'all' ? g.items.slice(0, ALL_PREVIEW) : g.items
          return (
            <section key={g.key || 'none'}>
              <div style={styles.groupHead}>
                <h2 style={{ ...ui.h2, marginBottom: 0 }}>{g.name} <span style={styles.count}>{g.items.length}</span></h2>
                <button onClick={() => setEditing(blankFor(g.key))} style={styles.groupAdd}>+ Add</button>
              </div>
              {g.items.length === 0 ? (
                <div style={styles.emptyGroup}>Nothing here yet.</div>
              ) : (
                <div style={styles.list}>
                  {preview.map(p => <ProductRow key={p.id} p={p} starred={starred.includes(String(p.id))} onStar={() => toggleStar(p)} onClick={() => setEditing(toForm(p))} />)}
                  {preview.length < g.items.length && (
                    <button onClick={() => pickView(g.key)} style={styles.seeAll}>See all {g.items.length} in {g.name} →</button>
                  )}
                </div>
              )}
            </section>
          )
        })}

      </div>

      {panel === 'settings' && (
        <Modal title="Shop settings" onClose={() => setPanel(null)}>
          <SettingField label="Flat shipping fee ($)" type="number" value={settings.shop_shipping_fee ?? 0} onSave={v => saveSetting('shop_shipping_fee', Number(v) || 0)} />
          <SettingField label="Free shipping when the order is at least ($) — 0 turns it off" type="number" value={settings.shop_free_shipping_over ?? 0} onSave={v => saveSetting('shop_free_shipping_over', Number(v) || 0)} />
          <Field label="Shop order" style={{ marginBottom: 12 }}
            hint={shopSort(settings) === 'newest' ? 'New products show at the top (with a “New” tag for two weeks). ⭐ starred products always come first.' : 'Products follow the “Sort order” number on each one (lowest first). ⭐ starred products always come first.'}>
            <Select value={shopSort(settings)} onChange={e => saveSetting('shop_sort', e.target.value)}
              options={[{ value: 'newest', label: 'Newest first' }, { value: 'manual', label: 'My own order (sort numbers)' }]} />
          </Field>
          <SettingField label="Message when shop is closed" multiline value={settings.shop_closed_message || ''} onSave={v => saveSetting('shop_closed_message', v)}
            template={SHOP_CLOSED_TEMPLATE} />
          <SettingField label="In-person payment instructions (shown on quotes)" value={settings.in_person_payment_note || ''} onSave={v => saveSetting('in_person_payment_note', v)} />
          <LicenseSettings license={licenseFromSettings(settings)} onSave={v => saveSetting('business_license', v)} />
          <p style={ui.hint}>Open/close the shop from the Orders dashboard.</p>
        </Modal>
      )}
      {panel === 'wrap' && (
        <Modal title={GIFT_WRAP.name} onClose={() => setPanel(null)}>
          <GiftWrapManager raw={settings.gift_wrap} onSave={v => saveSetting('gift_wrap', v, 'Gift wrap saved')} flash={flash} />
        </Modal>
      )}
      {panel === 'codes' && (
        <Modal title="Discount codes" onClose={() => setPanel(null)}>
          <DiscountCodes codes={codes} products={products} reload={load} flash={flash} />
        </Modal>
      )}
      {panel === 'finds' && (
        <Modal title={FINDS.title} onClose={() => setPanel(null)}>
          <FindsManager products={products} flash={flash} />
        </Modal>
      )}
      {panel === 'sets' && (
        <Modal title="Option sets" onClose={() => setPanel(null)}>
          <OptionSets sets={optionSets} products={products} onSave={saveOptionSets} onPush={pushSet} />
        </Modal>
      )}
      {panel === 'stack' && (
        <Modal title="Stack & Save" onClose={() => setPanel(null)}>
          <StackTiers key={JSON.stringify(tiersFromSettings(settings))} value={tiersFromSettings(settings)} onSave={v => saveSetting('stack_save_tiers', v)} />
        </Modal>
      )}
      {editing && <ProductModal product={editing} license={licenseFromSettings(settings)} optionSets={optionSets} onSaveSet={(set) => saveOptionSets([...optionSets, set], `“${set.title}” saved — add it to any product`)} seriesList={[...new Set(products.map(x => x.series).filter(Boolean))]} onClose={() => setEditing(null)} onSaved={(msg) => { setEditing(null); flash(msg); load() }} flash={flash} />}
      {toast}
      <Nav />
    </div>
  )
}

// Option groups (Size, Color, Sticker style…). Customers pick one choice per group on the
// product page; a choice's price is added to (or taken off) the base price.
// The picture for one option choice (a pattern, a color): tap to upload, tap again to change or remove.
function ChoiceImage({ image, label, onChange }) {
  const [busy, setBusy] = useState(false)
  const pick = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try { onChange(await uploadFile(file, 'product-images', { auth: true })) }
    catch (err) { alert(err.message) } finally { setBusy(false) }
  }
  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <label style={{ ...styles.choiceImg, ...(image ? { backgroundImage: `url("${image}")`, borderStyle: 'solid' } : {}), opacity: busy ? 0.5 : 1 }}
        title={image ? `Change the picture for ${label || 'this choice'}` : `Add a picture for ${label || 'this choice'}`}>
        <input type="file" accept="image/*" onChange={pick} disabled={busy} style={{ display: 'none' }} />
        {busy ? '…' : image ? '' : '📷'}
      </label>
      {image && !busy && <button type="button" onClick={() => onChange(undefined)} style={styles.choiceImgX} aria-label={`Remove the picture for ${label || 'this choice'}`}>×</button>}
    </div>
  )
}

function OptionGroupsEditor({ groups, onChange, sets = [], onSaveSet }) {
  const setGroup = (i, patch) => onChange(groups.map((g, j) => j === i ? { ...g, ...patch } : g))
  const setChoice = (i, k, patch) => setGroup(i, { choices: groups[i].choices.map((c, j) => j === k ? { ...c, ...patch } : c) })
  // One group can carry the prices (e.g. Size: Small $10 / Large $15); the rest are just names.
  const setOwnPrices = (i, on) => onChange(groups.map((g, j) => j === i
    ? { ...g, ownPrices: on, choices: g.choices.map(c => ({ ...c, price: 0 })) }
    : on && g.ownPrices ? { ...g, ownPrices: false, choices: g.choices.map(c => ({ ...c, price: 0 })) } : g))
  return (
    <div>
      <div style={ui.label}>Options</div>
      {groups.length === 0 && <div style={{ ...ui.hint, marginBottom: 8 }}>No options — customers just pick a quantity. Add sizes, colors, or sticker style below.</div>}
      {groups.map((g, i) => (
        <div key={i} style={styles.optGroup}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Input value={g.name} placeholder="Option name (e.g. Size)" onChange={e => setGroup(i, { name: e.target.value })} style={{ fontWeight: 700 }} />
            <button type="button" onClick={() => onChange(groups.filter((_, j) => j !== i))} style={styles.optRemove}>Remove</button>
          </div>
          {g.type === 'text' ? (
            <div style={styles.multiBox}>
              <div style={ui.hint}>Customers type this in (a name, initials, a date…). Rename the box above to what you want them to enter, e.g. “Name”.</div>
              <div style={ui.row}>
                <Field label="Most characters" style={{ maxWidth: 140 }}>
                  <Input type="number" min={1} max={200} value={g.maxLength ?? ''} onChange={e => setGroup(i, { maxLength: e.target.value === '' ? '' : Math.max(1, Math.min(200, parseInt(e.target.value, 10) || 1)) })} />
                </Field>
                <Field label="Extra charge when filled in ($)" style={{ flex: 1, minWidth: 160 }}>
                  <Input type="number" min={0} step="0.01" inputMode="decimal" value={g.extraPrice || ''} placeholder="0 = no extra charge" onChange={e => setGroup(i, { extraPrice: e.target.value === '' ? 0 : Number(e.target.value) })} />
                </Field>
              </div>
              <label style={{ ...styles.check, fontSize: 13 }}>
                <input type="checkbox" checked={g.required !== false} onChange={e => setGroup(i, { required: e.target.checked })} /> Required (they can’t add it to the cart without it)
              </label>
              <Field label="Note under the box (optional)">
                <Input value={g.hint || ''} placeholder="e.g. Letters and numbers only, exactly as you want it printed" onChange={e => setGroup(i, { hint: e.target.value })} />
              </Field>
            </div>
          ) : (<>
          <label style={{ ...styles.check, fontSize: 13, paddingTop: 8 }}>
            <input type="checkbox" checked={g.type === 'colors'} onChange={e => setGroup(i, e.target.checked
              ? { type: 'colors', max: g.max || 3, extraPrice: g.extraPrice || 0, allowRepeat: Boolean(g.allowRepeat), ownPrices: false, choices: g.ownPrices ? g.choices.map(c => ({ ...c, price: 0 })) : g.choices }
              : { type: undefined })} />
            <span>Customer picks how many, then a choice for each <span style={ui.muted}>(e.g. number of colors)</span></span>
          </label>
          {g.type === 'colors' && (
            <div style={styles.multiBox}>
              <div style={ui.row}>
                <Field label="Most they can pick" style={{ maxWidth: 140 }}>
                  <Input type="number" min={1} max={20} value={g.max ?? ''} onChange={e => setGroup(i, { max: e.target.value === '' ? '' : Math.max(1, Math.min(20, parseInt(e.target.value, 10) || 1)) })} />
                </Field>
                <Field label="Extra for each one after the first ($)" style={{ flex: 1, minWidth: 160 }}>
                  <Input type="number" min={0} step="0.01" inputMode="decimal" value={g.extraPrice || ''} placeholder="0 = no extra charge" onChange={e => setGroup(i, { extraPrice: e.target.value === '' ? 0 : Number(e.target.value) })} />
                </Field>
              </div>
              <label style={{ ...styles.check, fontSize: 13 }}>
                <input type="checkbox" checked={Boolean(g.allowRepeat)} onChange={e => setGroup(i, { allowRepeat: e.target.checked })} /> The same choice can be picked more than once
              </label>
              <div style={ui.hint}>
                Customers see “How many {(g.name || 'colors').toLowerCase()}?” (1 to {g.max || 1}{!g.allowRepeat && g.choices.filter(c => c.label.trim()).length < (g.max || 1) ? ` — only ${g.choices.filter(c => c.label.trim()).length} choices listed, so ${g.choices.filter(c => c.label.trim()).length} is the most` : ''}), then pick one for each.
                {g.extraPrice > 0 ? ` 3 picks add ${fmt(g.extraPrice * 2)}.` : ''}
              </div>
            </div>
          )}
          {g.set && sets.some(x => x.id === g.set) && (
            <div style={{ ...ui.hint, marginTop: 4 }}>🔗 From your “{sets.find(x => x.id === g.set).title}” set — editing that set (Shop → Option sets) updates this product too.</div>
          )}
          {g.choices.map((c, k) => (
            <div key={k} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}>
              <ChoiceImage image={c.image} label={c.label} onChange={image => setChoice(i, k, { image })} />
              <Input value={c.label} placeholder="Choice" onChange={e => setChoice(i, k, { label: e.target.value })} style={{ flex: 2, padding: '9px 10px', fontSize: 14 }} />
              {(g.ownPrices || g.choices.some(x => x.price)) && (
                <Input id={g.ownPrices && k === 0 ? 'option-prices' : undefined} type="number" step="0.01" min="0" inputMode="decimal"
                  value={c.price === 0 ? '' : c.price} placeholder={g.ownPrices ? '$ Price' : '+$0'}
                  title={g.ownPrices ? 'Price for this choice' : 'Extra cost for this choice'}
                  onChange={e => setChoice(i, k, { price: e.target.value === '' ? 0 : Number(e.target.value) })} style={{ flex: 1, minWidth: 80, padding: '9px 10px', fontSize: 14 }} />
              )}
              <button type="button" onClick={() => setGroup(i, { choices: g.choices.filter((_, j) => j !== k) })} style={{ ...styles.x, position: 'static', flexShrink: 0 }} aria-label="Remove choice">×</button>
            </div>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setGroup(i, { choices: [...g.choices, choice('')] })} style={styles.optAdd}>+ Add choice</button>
            {g.type !== 'colors' && (
              <label style={{ ...styles.check, fontSize: 13, paddingTop: 8 }}>
                <input type="checkbox" checked={Boolean(g.ownPrices)} onChange={e => setOwnPrices(i, e.target.checked)} /> Each choice has its own price
              </label>
            )}
          </div>
          {onSaveSet && !(g.set && sets.some(x => x.id === g.set)) && g.choices.some(c => c.label.trim()) && (
            <button type="button" style={styles.optAdd} onClick={async () => {
              const title = window.prompt('Name this set so you can reuse it (e.g. Tumbler colors):', g.name)
              if (!title?.trim()) return
              const set = { id: crypto.randomUUID(), title: title.trim(), name: g.name.trim() || 'Option',
                choices: g.choices.filter(c => c.label.trim()).map(c => ({ label: c.label.trim(), price: g.ownPrices ? 0 : Number(c.price) || 0, ...(c.image ? { image: c.image } : {}) })) }
              if (await onSaveSet(set)) setGroup(i, { set: set.id })
            }}>⭐ Save as reusable set</button>
          )}
          </>)}
        </div>
      ))}
      {sets.filter(x => !groups.some(g => g.set === x.id)).length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4, marginBottom: 6 }}>
          {sets.filter(x => !groups.some(g => g.set === x.id)).map(x => (
            <button key={x.id} type="button" onClick={() => onChange([...groups, groupFromSet(x)])} style={{ ...styles.chip, borderColor: 'var(--primary)', color: 'var(--primary)' }}>+ {x.title}</button>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
        {OPTION_PRESETS.filter(([label]) => !groups.some(g => g.name === label || (label === 'Sticker style' && g.name === 'Style') || (label === 'Pick several colors' && g.type === 'colors'))).map(([label, make]) => (
          <button key={label} type="button" onClick={() => { const g = make(); if (groups.some(x => x.name === g.name)) g.name = g.type === 'text' ? 'Date' : ''; onChange([...groups, g]) }} style={styles.chip}>+ {label}</button>
        ))}
      </div>
      <div style={{ ...ui.hint, marginTop: 6 }}>Tap 📷 next to a choice to give it a picture (a pattern, a color) — choices with pictures show as swatches, and tapping one shows its picture. The first choice is selected by default. Choices cost the product’s price — unless you tick “Each choice has its own price” on one option (like Size), then type each choice’s price and the main price isn’t needed.</div>
    </div>
  )
}

// Direct link to one product (/p/:id) for texts and social posts — previews with its photo and price.
function ShareLink({ product, flash }) {
  const url = `${APP_URL}/p/${product.id}`
  const share = async () => {
    if (navigator.share && window.matchMedia?.('(pointer: coarse)').matches) {
      try { await navigator.share({ title: product.name, url }); return } catch { /* cancelled — fall back to copy */ }
    }
    navigator.clipboard.writeText(url).then(() => flash('Product link copied 🔗'), () => flash(url))
  }
  return (
    <div style={styles.shareRow}>
      <span style={{ fontSize: 12, color: 'var(--mid)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>{url}</span>
      <Button small onClick={share}>🔗 Copy link</Button>
      <a href={url} target="_blank" rel="noreferrer" style={{ fontSize: 13, fontWeight: 700 }}>View ↗</a>
      {!product.active && <div style={{ ...ui.hint, width: '100%', color: 'var(--warning)' }}>This product is hidden — tick “Visible in shop” and save before sharing the link.</div>}
    </div>
  )
}

// Product photos: pick several at once (added in the order picked), first photo is the cover.
// Tap a photo for Make cover / move / remove (works on phones); drag and drop on a computer.
function PhotoManager({ urls, update, setUploading, flash }) {
  const [pending, setPending] = useState([]) // uploads in flight: [{ id, preview }]
  const [selected, setSelected] = useState(null)
  const [dragFrom, setDragFrom] = useState(null)

  const move = (from, to) => {
    if (to < 0 || to >= urls.length || from === to) return
    update(list => { const next = [...list]; const [u] = next.splice(from, 1); next.splice(to, 0, u); return next })
    setSelected(to)
  }

  const onFiles = async (e) => {
    const files = [...e.target.files]
    e.target.value = ''
    if (!files.length) return
    const batch = files.map(f => ({ id: crypto.randomUUID(), file: f, preview: URL.createObjectURL(f) }))
    setPending(prev => [...prev, ...batch])
    setUploading(true)
    // Upload together, but add them in the order they were picked.
    const results = await Promise.allSettled(batch.map(b => uploadFile(b.file, 'product-images', { auth: true })))
    const done = results.filter(r => r.status === 'fulfilled').map(r => r.value)
    if (done.length) update(list => [...list, ...done])
    const failed = results.filter(r => r.status === 'rejected')
    if (failed.length) flash(`${failed.length} photo${failed.length > 1 ? 's' : ''} didn’t upload: ${failed[0].reason.message}`, 'error')
    batch.forEach(b => URL.revokeObjectURL(b.preview))
    setPending(prev => {
      const left = prev.filter(x => !batch.includes(x))
      if (!left.length) setUploading(false)
      return left
    })
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {urls.map((u, i) => (
          <div key={u} draggable onDragStart={() => setDragFrom(i)} onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); if (dragFrom != null) move(dragFrom, i); setDragFrom(null) }}
            onClick={() => setSelected(selected === i ? null : i)}
            style={{ ...styles.photo, outline: selected === i ? '3px solid var(--primary)' : 'none', opacity: dragFrom === i ? 0.4 : 1 }}>
            <img src={u} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }} />
            {i === 0 && <span style={styles.cover}>Cover</span>}
            <span style={styles.photoNum}>{i + 1}</span>
          </div>
        ))}
        {pending.map(x => (
          <div key={x.id} style={{ ...styles.photo, opacity: 0.5 }}>
            <img src={x.preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            <span style={{ ...styles.cover, background: 'var(--dark)' }}>Uploading…</span>
          </div>
        ))}
        <label style={{ ...styles.photo, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', border: '2px dashed var(--border)', color: 'var(--muted)', fontSize: 12, fontWeight: 600, gap: 2 }}>
          <input type="file" accept="image/*" multiple onChange={onFiles} style={{ display: 'none' }} />
          <span style={{ fontSize: 22 }}>+</span>Add photos
        </label>
      </div>
      {selected != null && urls[selected] && (
        <div style={styles.photoBar}>
          <span style={{ fontWeight: 700, fontSize: 13 }}>Photo {selected + 1}</span>
          {selected > 0 && <Button small onClick={() => move(selected, 0)}>★ Make cover</Button>}
          <Button small variant="ghost" disabled={selected === 0} onClick={() => move(selected, selected - 1)}>◀</Button>
          <Button small variant="ghost" disabled={selected === urls.length - 1} onClick={() => move(selected, selected + 1)}>▶</Button>
          <Button small variant="ghost" onClick={() => { update(list => list.filter((_, j) => j !== selected)); setSelected(null) }}>Remove</Button>
        </div>
      )}
      <div style={{ ...ui.hint, marginTop: 6 }}>
        Pick several at once — they’re added in the order you pick them. The first photo is the cover in the shop. Tap a photo to move it or make it the cover{typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches ? ', or drag to reorder' : ''}.
      </div>
    </div>
  )
}

// One compact list row: photo, name, price, then status chips on their own line so nothing gets squeezed.
function ProductRow({ p, onClick, starred, onStar }) {
  const both = p.kind !== 'digital' && p.digital_price != null
  const chips = [
    !p.active && ['Hidden', 'var(--muted)', 'rgba(0,0,0,0.06)'],
    p.kind === 'digital' && ['Digital', 'var(--primary)', 'var(--card2)'],
    both && ['Vinyl + digital', 'var(--primary)', 'var(--card2)'],
    (p.kind === 'digital' || both) && !digitalFiles(p).some(f => f.path) && ['Needs file', 'var(--danger)', 'rgba(200,65,75,0.08)'],
    p.kind !== 'digital' && p.stock != null && p.stock <= LOW_STOCK && [p.stock ? `${p.stock} left` : 'Sold out', p.stock ? 'var(--warning)' : 'var(--danger)', 'rgba(199,128,43,0.1)'],
    p.badge && [p.badge, 'var(--secondary)', 'var(--card2)'],
    starred && ['★ Featured', '#fff', 'var(--dark)'],
    isNew(p) && !p.badge && ['New', 'var(--success)', 'rgba(47,158,98,0.1)'],
  ].filter(Boolean)
  return (
    <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid var(--border)' }}>
    <button type="button" onClick={onStar} aria-pressed={starred} title={starred ? 'Featured — tap to unstar' : 'Feature this at the top of the shop'}
      style={{ ...styles.star, color: starred ? 'var(--star)' : 'var(--starOff)' }}>{starred ? '★' : '☆'}</button>
    <button onClick={onClick} style={{ ...styles.row, borderBottom: 'none', paddingLeft: 0 }}>
      {p.image_urls?.[0] ? <img src={p.image_urls[0]} alt="" style={styles.thumb} /> : <div style={{ ...styles.thumb, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✨</div>}
      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <div style={styles.rowName}>{p.name}</div>
        <div style={{ ...ui.muted, marginTop: 2 }}>
          {fmt(p.price)}{both && ` · ${fmt(p.digital_price)} digital`}{p.series && ` · ${p.series}`}
          {p.kind !== 'digital' && p.stock != null && p.stock > LOW_STOCK && ` · ${p.stock} in stock`}
        </div>
        {chips.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
            {chips.map(([label, color, bg]) => <span key={label} style={{ ...styles.chipTag, color, background: bg }}>{label}</span>)}
          </div>
        )}
      </div>
      <span style={{ color: 'var(--muted)', fontSize: 20, flexShrink: 0 }}>›</span>
    </button>
    </div>
  )
}

// "Stack & Save": % off every eligible item once the cart holds N+ of them (any products, any formats).
function StackTiers({ value, onSave }) {
  // Remounted (via key) when the saved value changes, so local edits start from it.
  const initial = () => normalizeTiers(value).slice().reverse()
  const [tiers, setTiers] = useState(initial)
  const set = (i, k, v) => setTiers(prev => prev.map((t, j) => j === i ? { ...t, [k]: v } : t))
  const changed = JSON.stringify(tiers) !== JSON.stringify(initial())
  return (
    <div>
      <p style={{ ...ui.muted, marginBottom: 12 }}>Customers get this discount when they mix several items from anywhere in the shop. Untick “Counts toward Stack & Save” on a product to leave it out.</p>
      {tiers.map((t, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginBottom: 8 }}>
          <Field label="Buy at least"><Input type="number" min={2} value={t.min} onChange={e => set(i, 'min', e.target.value)} /></Field>
          <Field label="% off"><Input type="number" min={1} max={90} value={t.pct} onChange={e => set(i, 'pct', e.target.value)} /></Field>
          <button onClick={() => setTiers(prev => prev.filter((_, j) => j !== i))} style={{ ...styles.x, position: 'static', flexShrink: 0, marginBottom: 10 }} aria-label="Remove tier">×</button>
        </div>
      ))}
      <div style={ui.row}>
        {tiers.length < 6 && <Button small variant="ghost" onClick={() => setTiers(prev => [...prev, { min: (Number(prev.at(-1)?.min) || 1) + 2, pct: (Number(prev.at(-1)?.pct) || 0) + 5 }])}>+ Add tier</Button>}
        {changed && <Button small onClick={() => onSave(tiers)}>Save tiers</Button>}
      </div>
    </div>
  )
}

// Custom Gift Wrap (/gift-wrap) panel: taking orders, prices, the notice bar, the design assistant's daily limit,
// and her starting designs (style inspiration customers pick from; shown on the page). Saved to settings.gift_wrap.
function GiftWrapManager({ raw, onSave, flash }) {
  const toForm = () => {
    const w = wrapSettings({ gift_wrap: raw })
    return { open: w.open, notice: w.notice, prices: Object.fromEntries(w.sizes.map(z => [z.key, z.price])), samples: w.samples.map(x => ({ ...x })), dailyCap: raw?.dailyCap || '', tries: w.tries }
  }
  const [v, setV] = useState(toForm)
  const [uploading, setUploading] = useState('')
  const saved = JSON.stringify(toForm())
  useEffect(() => setV(JSON.parse(saved)), [saved])
  const changed = JSON.stringify(v) !== saved
  const setSample = (i, patch) => setV(x => ({ ...x, samples: x.samples.map((y, j) => j === i ? { ...y, ...patch } : y) }))
  const move = (i, dir) => setV(x => { const l = [...x.samples]; const [y] = l.splice(i, 1); l.splice(i + dir, 0, y); return { ...x, samples: l } })
  const upload = async (i, e, field = 'image') => {
    const file = e.target.files[0]; e.target.value = ''
    if (!file) return
    setUploading(`${i}-${field}`)
    try {
      if (field === 'print') {
        // The clean tile goes in the private wrap-files bucket; customers only get the watermarked copy.
        const ext = (file.name.split('.').pop() || '').toLowerCase().replace('jpeg', 'jpg')
        if (!['png', 'jpg', 'webp'].includes(ext)) throw new Error('Use a PNG, JPG or WEBP tile')
        const path = `tiles/${Date.now()}-${crypto.randomUUID()}.${ext}`
        const { error } = await supabase.storage.from('wrap-files').upload(path, file, { contentType: file.type || undefined })
        if (error) throw new Error(/bucket/i.test(error.message) ? 'Run the gift wrap protection database update first (20261204000000_wrap_files_private.sql)' : `Upload failed: ${error.message}`)
        const { preview } = await api('wrap-tile-preview', { body: { path }, auth: true })
        setSample(i, { print: preview, printFile: path })
      } else setSample(i, { [field]: await uploadFile(file, 'product-images', { auth: true }) })
    }
    catch (err) { flash(err.message, 'error') } finally { setUploading('') }
  }
  const save = () => {
    const missing = v.samples.find(x => !x.name.trim() || !x.image)
    if (missing) return flash('Each starting design needs a picture and a name (or remove it)', 'error')
    onSave({ ...v, prices: Object.fromEntries(Object.entries(v.prices).map(([k, p]) => [k, Number(p) || 0])), dailyCap: Number(v.dailyCap) || 0, tries: triesFrom(v.tries),
      samples: v.samples.map((x, i) => ({ ...x, key: x.key || `design-${Date.now().toString(36)}-${i}` })) })
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <label style={{ ...styles.check, fontSize: 14 }}>
          <input type="checkbox" checked={v.open} onChange={e => setV(x => ({ ...x, open: e.target.checked }))} /> Taking gift wrap orders
        </label>
        <a href={GIFT_WRAP.path} target="_blank" rel="noreferrer" style={{ fontSize: 13, fontWeight: 700 }}>View page ↗</a>
      </div>
      <div style={ui.row}>
        {GIFT_WRAP.sizes.map(z => (
          <Field key={z.key} label={`${z.label} price ($)`} style={{ flex: 1, minWidth: 130 }}>
            <Input type="number" min={0} step="0.01" value={v.prices[z.key] ?? ''} onChange={e => setV(x => ({ ...x, prices: { ...x.prices, [z.key]: e.target.value } }))} />
          </Field>
        ))}
      </div>
      <Field label="Notice bar at the top of the page (leave blank to hide)">
        <Input value={v.notice} maxLength={200} onChange={e => setV(x => ({ ...x, notice: e.target.value }))} placeholder="e.g. Holiday orders: order by Dec 15 for shipping" />
      </Field>
      <Field label="Design assistant: tries per design" hint="How many versions a customer can make for each design. Adding one to the cart gives their next design fresh tries — so 6 designs in one order get this many tries each.">
        <Input type="number" min={1} max={10} value={v.tries} onChange={e => setV(x => ({ ...x, tries: e.target.value }))} placeholder={String(TRIES_DEFAULT)} style={{ maxWidth: 160 }} />
      </Field>
      <Field label="Design assistant: most designs per day, whole site" hint="Each design costs a few cents. Leave blank for 150.">
        <Input type="number" min={0} max={5000} value={v.dailyCap} onChange={e => setV(x => ({ ...x, dailyCap: e.target.value }))} placeholder="150" style={{ maxWidth: 160 }} />
      </Field>

      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
        <div style={ui.label}>Starting designs</div>
        <p style={{ ...ui.hint, marginTop: 0 }}>Shown on the gift wrap page under “Start with a style you love”. Customers pick one and add their name. For an exact match, add its <strong>name-free print tile</strong> (a square repeat of the pattern with no names, at least 1500 × 1500 px) — that's printed as is with their name on top.</p>
        {v.samples.map((x, i) => (
          <div key={x.key || i} style={styles.wrapSample}>
            <label style={{ ...styles.wrapThumb, backgroundImage: x.image ? `url("${x.image}")` : 'none', opacity: uploading === `${i}-image` ? 0.5 : 1 }} title="Tap to change the picture">
              <input type="file" accept="image/*" onChange={e => upload(i, e)} style={{ display: 'none' }} />
              {!x.image && (uploading === `${i}-image` ? '…' : '+ Photo')}
            </label>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Input value={x.name} maxLength={60} placeholder="Name (e.g. Pink Holiday Wish)" onChange={e => setSample(i, { name: e.target.value })} style={{ padding: '8px 10px', fontSize: 14, fontWeight: 700 }} />
              <Input value={x.kicker} maxLength={60} placeholder="Small label (e.g. Holiday • Name + character)" onChange={e => setSample(i, { kicker: e.target.value })} style={{ padding: '8px 10px', fontSize: 13 }} />
              <TextArea rows={2} value={x.text} maxLength={240} placeholder="A line about it" onChange={e => setSample(i, { text: e.target.value })} style={{ padding: '8px 10px', fontSize: 13 }} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <label style={{ ...styles.wrapThumb, width: 44, height: 44, fontSize: 10, backgroundImage: x.print ? `url("${x.print}")` : 'none', opacity: uploading === `${i}-print` ? 0.5 : 1 }} title="Name-free print tile">
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => upload(i, e, 'print')} style={{ display: 'none' }} />
                  {!x.print && (uploading === `${i}-print` ? '…' : '+ Tile')}
                </label>
                <span style={{ ...ui.hint, marginTop: 0, flex: 1 }}>
                  {x.print && !x.printFile ? <>This tile isn’t protected — customers can save the clean file. Tap it to upload it again (it’ll be kept private and shown watermarked). <button type="button" onClick={() => setSample(i, { print: '', printFile: '' })} style={styles.inlineLink}>Remove</button></>
                    : x.print ? <>Print tile ✓ (kept private — customers see a watermarked copy). They get this design exactly, with their name added in our lettering. <button type="button" onClick={() => setSample(i, { print: '', printFile: '' })} style={styles.inlineLink}>Remove</button></>
                    : 'Name-free print tile (optional): one square repeat of this pattern with no names. Without it, the design assistant recreates the design with their name.'}
                </span>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} style={{ ...styles.fileBtn, opacity: i === 0 ? 0.3 : 1 }} aria-label="Move up">▲</button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === v.samples.length - 1} style={{ ...styles.fileBtn, opacity: i === v.samples.length - 1 ? 0.3 : 1 }} aria-label="Move down">▼</button>
              <button type="button" onClick={() => setV(y => ({ ...y, samples: y.samples.filter((_, j) => j !== i) }))} style={styles.fileBtn} aria-label={`Remove ${x.name || 'design'}`}>✕</button>
            </div>
          </div>
        ))}
        {v.samples.length < 12 && <button type="button" onClick={() => setV(x => ({ ...x, samples: [...x.samples, { key: '', name: '', kicker: '', text: '', image: '' }] }))} style={styles.optAdd}>+ Add a starting design</button>}
      </div>
      {changed && <Button block onClick={save}>Save gift wrap</Button>}
    </div>
  )
}

// Small Business License: one fee per order when any item is for small business use.
function LicenseSettings({ license, onSave }) {
  const [v, setV] = useState(license)
  useEffect(() => setV(license), [license.price, license.name, license.details]) // eslint-disable-line react-hooks/exhaustive-deps
  const changed = String(v.price) !== String(license.price) || v.name !== license.name || v.details !== license.details
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14, marginBottom: 12 }}>
      <div style={ui.label}>Small Business License</div>
      <p style={{ ...ui.hint, marginTop: 0 }}>Products set to “Ask: personal or small business use?” make shoppers choose. Small business adds this fee once per order, no matter how many items. 0 turns the question off.</p>
      <div style={ui.row}>
        <Field label="Price ($)" style={{ maxWidth: 120 }}><Input type="number" min={0} step="0.01" value={v.price} onChange={e => setV(x => ({ ...x, price: e.target.value }))} /></Field>
        <Field label="Name" style={{ flex: 1, minWidth: 180 }}><Input value={v.name} onChange={e => setV(x => ({ ...x, name: e.target.value }))} /></Field>
      </div>
      <Field label="What it covers (shown to shoppers)" style={{ marginTop: 10 }}><TextArea rows={2} value={v.details} onChange={e => setV(x => ({ ...x, details: e.target.value }))} /></Field>
      {changed && <Button small style={{ marginTop: 8 }} onClick={() => onSave({ ...v, price: Number(v.price) || 0 })}>Save license</Button>}
    </div>
  )
}

function SettingField({ label, value, onSave, type = 'text', multiline, template }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginBottom: 12, flexWrap: 'wrap' }}>
      <Field label={label} style={{ flex: 1, minWidth: 220 }}
        hint={template && v !== template ? <button type="button" onClick={() => setV(template)} style={styles.useTemplate}>Use the template message</button> : null}>
        {multiline ? <TextArea rows={3} value={v} onChange={e => setV(e.target.value)} /> : <Input type={type} value={v} onChange={e => setV(e.target.value)} />}
      </Field>
      {String(v) !== String(value) && <Button small onClick={() => onSave(v)}>Save</Button>}
    </div>
  )
}

function ProductModal({ product, seriesList, onClose, onSaved, flash, optionSets = [], onSaveSet, license }) {
  const [p, setP] = useState(product)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [fileUploading, setFileUploading] = useState(false)
  const isDigital = p.kind === 'digital'
  const hasFile = isDigital || p.sell_digital // a download file is part of this listing
  const set = (k) => (e) => setP(prev => ({ ...prev, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  // Digital files go to the PRIVATE digital-products bucket; we store only the paths.
  // Pick several at once (or add more later); buyers get a download button for each.
  const files = p.digital_files || []
  const onDigitalFiles = async (e) => {
    const picked = [...e.target.files]
    e.target.value = ''
    const tooBig = picked.filter(f => f.size > MAX_DIGITAL_MB * 1024 * 1024)
    if (tooBig.length) flash(`${tooBig.map(f => f.name).join(', ')} ${tooBig.length > 1 ? 'are' : 'is'} over ${MAX_DIGITAL_MB} MB — zip or compress first`, 'error')
    const ok = picked.filter(f => !tooBig.includes(f))
    if (!ok.length) return
    setFileUploading(true)
    try {
      for (const file of ok) {
        const path = await uploadFile(file, 'digital-products', { auth: true })
        setP(prev => ({ ...prev, digital_files: [...(prev.digital_files || []), { path, name: file.name }] }))
      }
    } catch (err) { flash(err.message, 'error') } finally { setFileUploading(false) }
  }
  const removeFile = (i) => setP(prev => ({ ...prev, digital_files: prev.digital_files.filter((_, j) => j !== i) }))
  const moveFile = (i, d) => setP(prev => {
    const list = [...prev.digital_files]; const [f] = list.splice(i, 1); list.splice(i + d, 0, f)
    return { ...prev, digital_files: list }
  })

  const pricedGroup = !isDigital && (p.option_groups || []).find(g => g.ownPrices)
  const pricedFrom = pricedGroup ? Math.min(...pricedGroup.choices.map(c => Number(c.price)).filter(v => v > 0)) : null

  const save = async () => {
    // Point at the exact field — it's usually scrolled out of view by the options.
    const missing = (id, msg) => {
      const el = document.getElementById(id)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.focus({ preventScroll: true })
      flash(msg, 'error')
    }
    if (!p.name.trim()) return missing('product-name', 'Add a product name (top of the form)')
    // When a group's choices carry the prices, the cheapest becomes the product price.
    let base = Number(p.price)
    let groups = p.option_groups || []
    const priced = !isDigital && groups.find(g => g.ownPrices)
    if (priced) {
      const named = priced.choices.filter(c => String(c.label).trim())
      if (!named.length || named.some(c => !(Number(c.price) > 0))) return missing('option-prices', `Give every ${priced.name || 'option'} choice a price`)
      base = Math.min(...named.map(c => Number(c.price)))
      groups = groups.map(g => g !== priced ? g : { ...(g.set ? { set: g.set } : {}), name: g.name, choices: g.choices.map(c => ({ ...c, price: round2(Number(c.price) - base) })) })
    }
    if (!(base > 0)) return missing('product-price', `Add the ${p.sell_digital && !isDigital ? 'physical ' : ''}price (above), or tick “Each choice has its own price” on an option`)
    if (p.sell_digital && !isDigital && !(Number(p.digital_price) > 0)) return flash('Add the digital price', 'error')
    if (hasFile && !files.length && p.active) return flash('Upload the download file, or untick "Visible in shop" to save a draft', 'error')
    setBusy(true)
    const row = {
      kind: isDigital ? 'digital' : 'physical',
      collection: p.collection || null,
      series: p.series?.trim() || null,
      badge: p.badge || null,
      // The first file also fills the older single-file columns, so everything that reads them keeps working.
      digital_files: hasFile ? files : [],
      digital_file_path: hasFile ? files[0]?.path || null : null,
      digital_file_name: hasFile ? files[0]?.name || null : null,
      digital_price: !isDigital && p.sell_digital ? round2(p.digital_price) : null,
      stock: !isDigital && String(p.stock).trim() !== '' ? Math.max(0, parseInt(p.stock, 10) || 0) : null,
      name: p.name.trim(), description: p.description?.trim() || null, price: round2(base),
      // Options live in option_groups now; the old flat list is cleared once a product is saved.
      option_groups: isDigital ? [] : optionGroups({ option_groups: groups }),
      options: [],
      image_urls: p.image_urls || [], bulk_pricing_enabled: p.bulk_pricing_enabled, active: p.active,
      ask_use: Boolean(p.ask_use),
      sort_order: parseInt(p.sort_order, 10) || 0,
    }
    const write = (r) => p.id ? supabase.from('products').update(r).eq('id', p.id) : supabase.from('products').insert(r)
    let { error } = await write(row)
    // Database not updated for options yet (20261024000000_product_option_groups.sql): products
    // without options still save; with options, say exactly what to run.
    if (error && /option_groups/.test(error.message)) {
      if (row.option_groups.length) {
        setBusy(false)
        return flash('Options need a quick database update first: run 20261024000000_product_option_groups.sql in Supabase → SQL Editor.', 'error')
      }
      const { option_groups: _skip, ...rest } = row // eslint-disable-line no-unused-vars
      ;({ error } = await write(rest))
    }
    // Several download files need 20261108000000_multiple_download_files.sql; one file still saves without it.
    if (error && /digital_files/.test(error.message)) {
      if (row.digital_files.length > 1) {
        setBusy(false)
        return flash('More than one download file needs a quick database update first: run 20261108000000_multiple_download_files.sql in Supabase → SQL Editor.', 'error')
      }
      const { digital_files: _skip, ...rest } = row // eslint-disable-line no-unused-vars
      ;({ error } = await write(rest))
    }
    // Same for the personal / small business question (20261031000000_business_license.sql).
    if (error && /ask_use/.test(error.message)) {
      if (row.ask_use) {
        setBusy(false)
        return flash('The personal / small business question needs a quick database update first: run 20261031000000_business_license.sql in Supabase → SQL Editor.', 'error')
      }
      const { ask_use: _skip, ...rest } = row // eslint-disable-line no-unused-vars
      ;({ error } = await write(rest))
    }
    setBusy(false)
    if (error) return flash(error.message, 'error')
    onSaved(p.id ? 'Product updated' : 'Product added')
  }

  const remove = async () => {
    if (!confirm(`Delete "${p.name}"? Past orders keep their details.`)) return
    const { error } = await supabase.from('products').delete().eq('id', p.id)
    if (error) return flash(error.message, 'error')
    onSaved('Product deleted')
  }

  return (
    <Modal title={p.id ? 'Edit product' : isDigital ? 'New digital product' : p.collection === STICKER_BAR.collection ? 'New sticker sheet' : 'New physical product'} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {p.id && <ShareLink product={p} flash={flash} />}
        <div style={styles.toggle}>
          {[['physical', '📦 Physical'], ['digital', '⬇️ Digital download']].map(([k, label]) => (
            <button key={k} type="button" onClick={() => setP(prev => ({ ...prev, kind: k }))}
              style={{ ...styles.toggleBtn, ...(p.kind === k ? styles.toggleOn : {}) }}>{label}</button>
          ))}
        </div>
        <div>
          <div style={ui.label}>{isDigital ? 'Preview images' : 'Photos'}</div>
          <PhotoManager urls={p.image_urls || []} setUploading={setUploading} flash={flash}
            update={fn => setP(prev => ({ ...prev, image_urls: fn(prev.image_urls || []) }))} />
        </div>
        <ImageStudio p={p} setP={setP} flash={flash} />
        <ListingAssistant p={p} setP={setP} flash={flash} />
        <Field label="Name"><Input id="product-name" value={p.name} onChange={set('name')} /></Field>
        <Field label="Collection">
          <Select value={p.collection || ''} onChange={set('collection')}
            options={[{ value: '', label: 'No collection' }, ...COLLECTIONS.map(c => ({ value: c.key, label: c.name }))]} />
        </Field>
        <div style={ui.row}>
          <Field label="Series (optional)" hint={p.collection === STICKER_BAR.collection ? 'e.g. Journal, Block Party, Book Lover' : null}>
            <Input list="series-list" value={p.series} onChange={set('series')} />
            <datalist id="series-list">{seriesList.map(s => <option key={s} value={s} />)}</datalist>
          </Field>
          <Field label="Badge">
            <Select value={p.badge} onChange={set('badge')} options={[{ value: '', label: 'None' }, ...STICKER_BAR.badges]} />
          </Field>
        </div>
        <div style={ui.row}>
          {pricedGroup ? (
            <Field label={p.sell_digital ? 'Physical price' : 'Price'}>
              <div style={styles.priceFrom}>From {pricedGroup.name || 'option'} choices{pricedFrom ? ` · from ${fmt(pricedFrom)}` : ''}</div>
            </Field>
          ) : (
            <Field label={isDigital ? 'Price ($)' : p.sell_digital ? 'Physical price ($)' : 'Price ($)'}><Input id="product-price" type="number" step="0.01" min="0" inputMode="decimal" value={p.price} onChange={set('price')} /></Field>
          )}
          {!isDigital && <Field label="Stock on hand" hint="Blank = don’t track"><Input type="number" min={0} value={p.stock} onChange={set('stock')} /></Field>}
          <Field label="Sort order"><Input type="number" value={p.sort_order} onChange={set('sort_order')} /></Field>
        </div>
        <Field label="Description"><TextArea rows={3} value={p.description || ''} onChange={set('description')} /></Field>
        {!isDigital && (
          <label style={{ ...styles.check, ...styles.aiBox, padding: '12px 14px' }}>
            <input type="checkbox" checked={p.sell_digital} onChange={set('sell_digital')} />
            <span><strong>Also sell as a digital download</strong><br /><span style={ui.hint}>Customers pick digital or physical on the product page — great for sticker sheets.</span></span>
          </label>
        )}
        {!isDigital && p.sell_digital && (
          <Field label="Digital price ($)"><Input type="number" step="0.01" value={p.digital_price} onChange={set('digital_price')} /></Field>
        )}
        {hasFile && (
          <div>
            <div style={ui.label}>Download files{files.length > 1 ? ` (${files.length})` : ''}</div>
            {files.map((f, i) => (
              <div key={f.path || i} style={styles.fileRow}>
                <span style={styles.fileType}>{(f.name || '').split('.').pop().toUpperCase().slice(0, 4) || 'FILE'}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 14, fontWeight: 600 }}>{f.name}</span>
                {files.length > 1 && <button type="button" onClick={() => moveFile(i, -1)} disabled={i === 0} style={{ ...styles.fileBtn, opacity: i === 0 ? 0.3 : 1 }} aria-label="Move up">▲</button>}
                {files.length > 1 && <button type="button" onClick={() => moveFile(i, 1)} disabled={i === files.length - 1} style={{ ...styles.fileBtn, opacity: i === files.length - 1 ? 0.3 : 1 }} aria-label="Move down">▼</button>}
                <button type="button" onClick={() => removeFile(i)} style={styles.fileBtn} aria-label={`Remove ${f.name}`}>✕</button>
              </div>
            ))}
            <label style={{ ...styles.fileDrop, opacity: fileUploading ? 0.6 : 1 }}>
              <input type="file" multiple onChange={onDigitalFiles} disabled={fileUploading} style={{ display: 'none' }} />
              {fileUploading ? 'Uploading…' : files.length ? '+ Add more files' : '+ Upload the files buyers will download'}
            </label>
            <div style={ui.hint}>
              Pick one or several at once: PDF, ZIP, PNG, SVG, cut files (DXF, Studio3), Procreate, fonts… up to {MAX_DIGITAL_MB} MB each.
              Buyers get a download button for every file. Stored privately — links only work after they pay.
            </div>
          </div>
        )}
        {!isDigital && (
          <OptionGroupsEditor groups={p.option_groups || []} onChange={groups => setP(prev => ({ ...prev, option_groups: groups }))} sets={optionSets} onSaveSet={onSaveSet} />
        )}
        <label style={styles.check}><input type="checkbox" checked={p.bulk_pricing_enabled} onChange={set('bulk_pricing_enabled')} /> Counts toward Stack & Save</label>
        <label style={styles.check}><input type="checkbox" checked={p.ask_use} onChange={set('ask_use')} /> Ask: personal or small business use?</label>
        {p.ask_use && <div style={{ ...ui.hint, marginTop: -6 }}>{license?.price > 0
          ? `Small business adds the ${license.name} (${fmt(license.price)}) — once per order, however many items.`
          : 'Set the license price in Shop settings to start asking.'}</div>}
        <label style={styles.check}><input type="checkbox" checked={p.active} onChange={set('active')} /> Visible in shop</label>
        <Button block loading={busy} disabled={uploading || fileUploading} onClick={save}>Save product</Button>
        {p.id && <Button block variant="danger" onClick={remove}>Delete product</Button>}
      </div>
    </Modal>
  )
}

// ── Claude: draft the listing copy from photos + quick notes ────────────────
function ListingAssistant({ p, setP, flash }) {
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  const write = async () => {
    setBusy(true)
    try {
      const r = await api('write-listing', {
        auth: true,
        body: { name: p.name, notes, collection: p.collection, kind: p.kind, price: p.price, imageUrls: p.image_urls || [] },
      })
      setP(prev => ({
        ...prev,
        name: r.title || prev.name,
        description: r.description || prev.description,
        ...(prev.kind !== 'digital' && r.options?.length && !(prev.option_groups || []).length
          ? { option_groups: [{ name: 'Option', choices: r.options.map(label => choice(label)) }] } : {}),
      }))
      setResult(r)
      flash('Listing drafted — review and edit before saving ✨')
    } catch (e) { flash(e.message, 'error') } finally { setBusy(false) }
  }

  return (
    <div style={styles.aiBox}>
      <div style={{ ...ui.eyebrow, marginBottom: 6 }}>✨ Listing assistant</div>
      <TextArea rows={3} value={notes} onChange={e => setNotes(e.target.value)}
        placeholder={p.kind === 'digital'
          ? 'What is it? e.g. "12 blush floral digital papers, 12x12 JPG at 300dpi, commercial use OK, great for scrapbooking & sublimation"'
          : 'What is it? e.g. "3D printed name keychain, PLA silk, any name up to 10 letters, 5 colors, about 3 inches wide"'} />
      <div style={{ ...ui.hint, margin: '6px 0 10px' }}>Reads your notes and photos, writes the title, description and options in the studio’s voice, and suggests a price. It only states facts you give it.</div>
      <Button small variant="gradient" loading={busy} onClick={write}>{busy ? 'Writing…' : p.description ? 'Rewrite the listing' : 'Write the listing'}</Button>
      {result && (
        <div style={{ marginTop: 12, fontSize: 13, lineHeight: 1.6 }}>
          {result.suggestedPrice != null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span>Suggested price: <strong>{fmt(result.suggestedPrice)}</strong></span>
              <Button small variant="ghost" onClick={() => setP(prev => ({ ...prev, price: result.suggestedPrice }))}>Use it</Button>
            </div>
          )}
          {result.priceNote && <div style={ui.muted}>{result.priceNote}</div>}
          {result.missingInfo?.length > 0 && (
            <div style={{ marginTop: 8, color: 'var(--warning)' }}>
              <strong>Add to the description if you can:</strong> {result.missingInfo.join(' · ')}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Gemini: restage her real product photo as listing images ────────────────
const IMAGE_STYLES = [
  ['studio', 'Clean studio'], ['lifestyle', 'Lifestyle'], ['flatlay', 'Flat lay'],
  ['gift', 'Gift-ready'], ['vendor', 'Vendor table'], ['mockup', 'Print mockup'],
]

function ImageStudio({ p, setP, flash }) {
  const photos = p.image_urls || []
  const [source, setSource] = useState(null)
  const [style, setStyle] = useState(p.kind === 'digital' ? 'mockup' : 'studio')
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState([])
  const src = source && photos.includes(source) ? source : photos[0] || null

  const generate = async () => {
    setBusy(true)
    // Two variations per click; each call returns one saved image.
    const calls = [0, 1].map(() => api('generate-listing-image', {
      auth: true,
      body: { sourceImageUrl: src, style, productName: p.name, notes: p.description?.slice(0, 300) },
    }))
    const settled = await Promise.allSettled(calls)
    const urls = settled.filter(r => r.status === 'fulfilled').map(r => r.value.url)
    const failed = settled.find(r => r.status === 'rejected')
    setResults(prev => [...urls, ...prev])
    if (!urls.length && failed) flash(failed.reason.message, 'error')
    setBusy(false)
  }

  const add = (url) => {
    setP(prev => ({ ...prev, image_urls: [...(prev.image_urls || []), url] }))
    setResults(prev => prev.filter(u => u !== url))
  }

  return (
    <div style={styles.aiBox}>
      <div style={{ ...ui.eyebrow, marginBottom: 6 }}>🎨 Photo assistant</div>
      {photos.length > 0 ? (
        <>
          <div style={ui.hint}>Start from your photo — the product stays exactly as made and only the scene is restyled. Tap the photo to use:</div>
          <div style={{ display: 'flex', gap: 6, margin: '8px 0', flexWrap: 'wrap' }}>
            {photos.map(u => (
              <img key={u} src={u} alt="" onClick={() => setSource(u)}
                style={{ ...styles.thumbSm, outline: u === src ? '3px solid var(--primary)' : 'none' }} />
            ))}
          </div>
        </>
      ) : (
        <div style={{ ...ui.hint, marginBottom: 8, color: 'var(--warning)' }}>
          {p.kind === 'digital'
            ? 'Upload a preview of the design first for the most accurate mockups (or fill in the name/description to generate from scratch).'
            : 'Upload a real photo first — images made from scratch won’t look exactly like what customers receive.'}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {IMAGE_STYLES.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setStyle(k)} style={{ ...styles.chip, ...(style === k ? styles.chipOn : {}) }}>{label}</button>
        ))}
      </div>
      <Button small variant="gradient" loading={busy} disabled={!src && !p.name && !p.description} onClick={generate}>
        {busy ? 'Creating… (~20 sec)' : 'Create 2 photos'}
      </Button>
      {results.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8, marginTop: 12 }}>
          {results.map(u => (
            <div key={u} style={{ position: 'relative' }}>
              <a href={u} target="_blank" rel="noreferrer"><img src={u} alt="" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 10, display: 'block' }} /></a>
              <Button small onClick={() => add(u)} style={{ position: 'absolute', bottom: 6, left: 6, right: 6, padding: '6px 8px' }}>+ Add</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Saved option sets: build "Tumbler colors" once, add it to any product in one tap.
function OptionSets({ sets, products, onSave, onPush }) {
  const [form, setForm] = useState(null) // set being edited/created
  const used = (id) => products.filter(p => (p.option_groups || []).some(g => g.set === id)).length
  const setChoice = (k, patch) => setForm(f => ({ ...f, choices: f.choices.map((c, j) => j === k ? { ...c, ...patch } : c) }))

  const save = async () => {
    const set = { ...form, title: form.title.trim(), name: form.name.trim(), choices: form.choices.map(c => ({ label: c.label.trim(), price: Number(c.price) || 0, ...(c.image ? { image: c.image } : {}) })).filter(c => c.label) }
    if (!set.title || !set.name || !set.choices.length) return alert('Add a set name, what customers see, and at least one choice')
    const list = sets.some(x => x.id === set.id) ? sets.map(x => x.id === set.id ? set : x) : [...sets, set]
    if (await onSave(list, `“${set.title}” saved`)) { setForm(null); await onPush(set) }
  }
  const remove = async (x) => {
    if (!confirm(`Delete the “${x.title}” set? Products keep the options they already have.`)) return
    await onSave(sets.filter(y => y.id !== x.id), 'Set deleted')
  }

  if (form) return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={ui.row}>
        <Field label="Set name (just for you)"><Input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. Tumbler colors" autoFocus /></Field>
        <Field label="Customers see"><Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Color" /></Field>
      </div>
      <div style={ui.label}>Choices</div>
      <div style={{ ...ui.hint, marginTop: -6 }}>Tap 📷 to add a picture (great for patterns) — products using this set get the pictures too.</div>
      {form.choices.map((c, k) => (
        <div key={k} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <ChoiceImage image={c.image} label={c.label} onChange={image => setChoice(k, { image })} />
          <Input value={c.label} placeholder="Choice" onChange={e => setChoice(k, { label: e.target.value })} style={{ flex: 2, padding: '9px 10px', fontSize: 14 }} />
          <Input type="number" step="0.01" inputMode="decimal" value={c.price || ''} placeholder="+$0" title="Extra cost for this choice (optional)"
            onChange={e => setChoice(k, { price: e.target.value })} style={{ flex: 1, minWidth: 70, padding: '9px 10px', fontSize: 14 }} />
          <button type="button" onClick={() => setForm(f => ({ ...f, choices: f.choices.filter((_, j) => j !== k) }))} style={{ ...styles.x, position: 'static', flexShrink: 0 }} aria-label="Remove choice">×</button>
        </div>
      ))}
      <button type="button" onClick={() => setForm(f => ({ ...f, choices: [...f.choices, choice('')] }))} style={{ ...styles.optAdd, textAlign: 'left' }}>+ Add choice</button>
      {used(form.id) > 0 && <div style={ui.hint}>Used on {used(form.id)} product{used(form.id) > 1 ? 's' : ''} — you’ll be asked to update them. Prices you set on a product stay as they are.</div>}
      <div style={ui.row}>
        <Button small onClick={save}>Save set</Button>
        <Button small variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
      </div>
    </div>
  )

  return (
    <div>
      <p style={{ ...ui.muted, marginBottom: 10 }}>Make a list of options once (colors, sizes…) and add it to any product in one tap. Change it here and the products using it can update too.</p>
      <Button small onClick={() => setForm({ id: crypto.randomUUID(), title: '', name: '', choices: [choice(''), choice('')] })}>+ New set</Button>
      {sets.map(x => (
        <div key={x.id} style={styles.codeRow}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700 }}>{x.title}</div>
            <div style={{ ...ui.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.name}: {x.choices.map(c => c.label).join(', ')}</div>
            {x.choices.some(c => c.image) && (
              <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>{x.choices.filter(c => c.image).slice(0, 8).map(c => <img key={c.label} src={c.image} alt={c.label} title={c.label} style={{ width: 24, height: 24, borderRadius: 6, objectFit: 'cover' }} />)}</div>
            )}
            <div style={ui.hint}>On {used(x.id)} product{used(x.id) === 1 ? '' : 's'}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <Button small variant="ghost" onClick={() => setForm({ ...x, choices: x.choices.map(c => ({ ...c })) })}>Edit</Button>
            <Button small variant="ghost" onClick={() => remove(x)}>Delete</Button>
          </div>
        </div>
      ))}
    </div>
  )
}

const NO_SCOPE = { products: [], collections: [], giftWrap: false }
const BLANK_CODE = { code: '', discount_type: 'percent', discount_value: '', min_order: '', max_uses: '', expires_at: '', selected: false, scope: NO_SCOPE }
const codeForm = (c) => ({
  selected: !!codeScope(c.applies_to), scope: codeScope(c.applies_to) || NO_SCOPE,
  code: c.code, discount_type: c.discount_type, discount_value: c.discount_value ?? '', min_order: c.min_order ?? '',
  max_uses: c.max_uses ?? '', expires_at: c.expires_at ? new Date(c.expires_at).toLocaleDateString('en-CA') : '',
})

// "Sticker Bar, Gift wrap, Mini Elf Welcome Set" — what a code for selected items covers (admin list).
function scopeText(scope, products) {
  if (!scope) return ''
  const names = [
    ...scope.collections.map(k => COLLECTIONS.find(c => c.key === k)?.name).filter(Boolean),
    ...(scope.giftWrap ? [GIFT_WRAP.name] : []),
    ...scope.products.map(id => (products || []).find(p => p.id === id)?.name || 'a removed product'),
  ]
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3} more` : names.join(', ')
}

function DiscountCodes({ codes, products, reload, flash }) {
  const [find, setFind] = useState('')
  const [n, setN] = useState(BLANK_CODE)
  const [editing, setEditing] = useState(null) // code id being edited, or null for a new code
  const [formOpen, setFormOpen] = useState(false)
  const set = (k) => (e) => setN(p => ({ ...p, [k]: e.target.value }))

  const save = async () => {
    if (!n.code.trim() || !(Number(n.discount_value) > 0)) return flash('Code and value are required', 'error')
    const scope = n.selected ? codeScope(n.scope) : null
    if (n.selected && !scope) return flash('Pick at least one item for this code, or choose “Whole order”', 'error')
    const row = {
      code: n.code.trim().toUpperCase(), discount_type: n.discount_type, discount_value: Number(n.discount_value),
      max_uses: n.max_uses ? parseInt(n.max_uses, 10) : null, expires_at: n.expires_at ? new Date(n.expires_at + 'T23:59:59').toISOString() : null,
    }
    // Only send a minimum when one is set (or the code already had one), so codes still save on databases
    // that haven't added the min_order column yet (20261025000000_refunds_and_code_minimums.sql).
    const had = (codes || []).find(c => c.id === editing)
    if (Number(n.min_order) > 0 || Number(had?.min_order) > 0) row.min_order = Number(n.min_order) > 0 ? round2(n.min_order) : null
    if (scope || had?.applies_to) row.applies_to = scope // same for "selected items" (20261209000000_code_applies_to.sql)
    const { error } = editing
      ? await supabase.from('discount_codes').update(row).eq('id', editing)
      : await supabase.from('discount_codes').insert(row)
    if (error) {
      return flash(/min_order/.test(error.message)
        ? 'Minimum order needs a quick database update — run 20261025000000_refunds_and_code_minimums.sql in Supabase'
        : /applies_to/.test(error.message)
          ? 'Codes for selected items need a quick database update — run 20261209000000_code_applies_to.sql in Supabase'
          : error.message, 'error')
    }
    flash(editing ? 'Code updated' : 'Code created')
    setN(BLANK_CODE); setEditing(null); setFormOpen(false); reload()
  }

  const toggle = async (c) => {
    const { error } = await supabase.from('discount_codes').update({ active: !c.active }).eq('id', c.id)
    if (error) flash(error.message, 'error'); else reload()
  }

  return (
    <div>
      {!formOpen && (
        <>
          <Button small onClick={() => { setEditing(null); setN(BLANK_CODE); setFormOpen(true) }}>+ New code</Button>
          {!(codes || []).length && <p style={{ ...ui.muted, marginTop: 12 }}>No codes yet.</p>}
        </>
      )}
      {!formOpen && (codes || []).map(c => (
        <div key={c.id} style={styles.codeRow}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontFamily: 'monospace', fontSize: 15, opacity: c.active ? 1 : 0.5 }}>{c.code}</div>
            <div style={ui.muted}>
              {c.discount_type === 'percent' ? `${c.discount_value}% off` : `${fmt(c.discount_value)} off`}
              {codeScope(c.applies_to) ? ` · only ${scopeText(codeScope(c.applies_to), products)}` : ''}
              {Number(c.min_order) > 0 ? ` · orders ${fmt(c.min_order)}+` : ''} · used {c.uses || 0}{c.max_uses ? `/${c.max_uses}` : ''}
              {c.expires_at ? ` · ends ${new Date(c.expires_at).toLocaleDateString()}` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <Button small variant="ghost" onClick={() => { setEditing(c.id); setN(codeForm(c)); setFormOpen(true) }}>Edit</Button>
            <Button small variant={c.active ? 'ghost' : 'secondary'} onClick={() => toggle(c)}>{c.active ? 'Disable' : 'Enable'}</Button>
          </div>
        </div>
      ))}
      {formOpen && <>
      <div style={ui.eyebrow}>{editing ? `Editing ${n.code || 'code'}` : 'New code'}</div>
      <div style={{ ...ui.row, marginTop: 8 }}>
        <Field label="Code"><Input value={n.code} onChange={set('code')} placeholder="STICKY10" /></Field>
        <Field label="Type"><Select value={n.discount_type} onChange={set('discount_type')} options={[{ value: 'percent', label: '% off' }, { value: 'fixed', label: '$ off' }]} /></Field>
        <Field label="Value"><Input type="number" value={n.discount_value} onChange={set('discount_value')} /></Field>
      </div>
      <div style={{ ...ui.row, marginTop: 10 }}>
        <Field label="Minimum order $ (optional)" hint="Cart total after Stack & Save, before shipping"><Input type="number" step="0.01" min="0" inputMode="decimal" value={n.min_order} onChange={set('min_order')} placeholder="No minimum" /></Field>
        <Field label="Max uses (optional)"><Input type="number" value={n.max_uses} onChange={set('max_uses')} /></Field>
        <Field label="Expires (optional)"><Input type="date" value={n.expires_at} onChange={set('expires_at')} /></Field>
      </div>
      <div style={{ marginTop: 12 }}>
        <div style={ui.label}>Applies to</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[[false, 'Whole order'], [true, 'Selected items']].map(([v, label]) => (
            <button key={label} type="button" onClick={() => setN(p => ({ ...p, selected: v }))} aria-pressed={n.selected === v} style={{ ...styles.pill, ...(n.selected === v ? styles.pillOnCode : {}) }}>{label}</button>
          ))}
        </div>
        {n.selected && (() => {
          const sc = n.scope
          const toggle = (k, v) => setN(p => ({ ...p, scope: { ...p.scope, [k]: p.scope[k].includes(v) ? p.scope[k].filter(x => x !== v) : [...p.scope[k], v] } }))
          const shown = (products || []).filter(p => p.active !== false && (!find.trim() || p.name.toLowerCase().includes(find.trim().toLowerCase())))
          return (
            <div style={styles.scopeBox}>
              <div style={ui.hint}>The code only takes money off these. Pick whole collections, gift wrap, or single products.</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {COLLECTIONS.filter(c => !c.retired || sc.collections.includes(c.key)).map(c => (
                  <button key={c.key} type="button" onClick={() => toggle('collections', c.key)} aria-pressed={sc.collections.includes(c.key)} style={{ ...styles.pill, ...(sc.collections.includes(c.key) ? styles.pillOnCode : {}) }}>{sc.collections.includes(c.key) ? '✓ ' : ''}All {c.name}</button>
                ))}
                <button type="button" onClick={() => setN(p => ({ ...p, scope: { ...p.scope, giftWrap: !p.scope.giftWrap } }))} aria-pressed={sc.giftWrap} style={{ ...styles.pill, ...(sc.giftWrap ? styles.pillOnCode : {}) }}>{sc.giftWrap ? '✓ ' : ''}{GIFT_WRAP.name}</button>
              </div>
              <Input value={find} onChange={e => setFind(e.target.value)} placeholder="Search products…" style={{ marginTop: 10 }} />
              <div style={styles.scopeList}>
                {shown.map(p => (
                  <label key={p.id} style={styles.scopeRow}>
                    <input type="checkbox" checked={sc.products.includes(p.id)} onChange={() => toggle('products', p.id)} />
                    <span style={{ flex: 1, minWidth: 0 }}>{p.name}</span>
                    <span style={ui.muted}>{fmt(p.price)}</span>
                  </label>
                ))}
                {!shown.length && <div style={ui.muted}>No products match.</div>}
              </div>
              {codeScope(sc) && <div style={{ ...ui.hint, marginTop: 6 }}>Only for: <strong>{scopeText(codeScope(sc), products)}</strong></div>}
            </div>
          )
        })()}
      </div>
      <div style={{ ...ui.row, marginTop: 12 }}>
        <Button small onClick={save}>{editing ? 'Save changes' : 'Create code'}</Button>
        <Button small variant="ghost" onClick={() => { setEditing(null); setN(BLANK_CODE); setFormOpen(false) }}>Cancel</Button>
      </div>
      </>}
    </div>
  )
}

const styles = {
  priceFrom: { ...ui.input, background: 'var(--card2)', color: 'var(--mid)', fontSize: 14, display: 'flex', alignItems: 'center' },
  shareRow: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '10px 12px', borderRadius: 12, background: 'var(--card2)', border: '1px solid var(--border)' },
  optGroup: { background: 'var(--card2)', border: '1px solid var(--border)', borderRadius: 12, padding: 10, marginBottom: 8 },
  optRemove: { background: 'none', border: 'none', color: 'var(--danger)', fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0 },
  optAdd: { background: 'none', border: 'none', color: 'var(--secondary)', fontSize: 13, fontWeight: 700, cursor: 'pointer', padding: '8px 0 0' },
  photo: { position: 'relative', width: 84, height: 84, borderRadius: 12, overflow: 'hidden', background: 'var(--card2)', cursor: 'pointer', flexShrink: 0 },
  cover: { position: 'absolute', left: 4, bottom: 4, background: 'var(--primary)', color: '#fff', fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', borderRadius: 6, padding: '2px 6px' },
  photoNum: { position: 'absolute', top: 4, right: 4, background: 'rgba(0,0,0,0.55)', color: '#fff', fontSize: 10, fontWeight: 700, borderRadius: 10, minWidth: 18, height: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 5px' },
  photoBar: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 8, padding: '8px 10px', borderRadius: 12, background: 'var(--card2)', border: '1px solid var(--border)' },
  groupHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, margin: '4px 2px 8px' },
  count: { fontFamily: "'Montserrat', Arial, sans-serif", fontSize: 12, fontWeight: 700, color: 'var(--muted)', background: 'var(--card2)', borderRadius: 10, padding: '2px 8px', verticalAlign: 'middle' },
  groupAdd: { background: 'none', border: 'none', fontSize: 13, fontWeight: 700, color: 'var(--secondary)', cursor: 'pointer', padding: 4 },
  emptyGroup: { ...ui.card, padding: '14px 16px', color: 'var(--muted)', fontSize: 13 },
  list: { ...ui.card, padding: 0, overflow: 'hidden' },
  star: { flexShrink: 0, width: 44, alignSelf: 'stretch', border: 'none', background: 'none', cursor: 'pointer', fontSize: 22, lineHeight: 1, padding: 0 },
  row: { display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', cursor: 'pointer', width: '100%', font: 'inherit', color: 'inherit', background: 'none', border: 'none', borderBottom: '1px solid var(--border)' },
  rowName: { fontWeight: 700, fontSize: 14.5, lineHeight: 1.3, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' },
  chipTag: { fontSize: 10.5, fontWeight: 700, letterSpacing: '0.03em', textTransform: 'uppercase', borderRadius: 6, padding: '2px 7px', whiteSpace: 'nowrap' },
  useTemplate: { background: 'none', border: 'none', padding: 0, font: 'inherit', fontSize: 12, fontWeight: 700, color: 'var(--secondary)', cursor: 'pointer', textDecoration: 'underline' },
  thumb: { width: 56, height: 56, borderRadius: 10, objectFit: 'cover', background: 'var(--card2)', flexShrink: 0 },
  x: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: '50%', border: 'none', background: 'var(--dark)', color: '#fff', cursor: 'pointer' },
  check: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 500, cursor: 'pointer' },
  toggle: { display: 'flex', background: 'var(--card2)', borderRadius: 50, padding: 4, gap: 4 },
  toggleBtn: { flex: 1, padding: '10px 12px', borderRadius: 50, border: 'none', background: 'transparent', fontSize: 14, fontWeight: 600, cursor: 'pointer', color: 'var(--mid)' },
  toggleOn: { background: '#fff', color: 'var(--dark)', boxShadow: '0 1px 6px rgba(0,0,0,0.08)' },
  multiBox: { marginTop: 8, padding: '10px 12px', borderRadius: 12, background: '#fff', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 },
  choiceImg: { width: 38, height: 38, borderRadius: 10, border: '1.5px dashed var(--border)', background: 'var(--card2) center / cover no-repeat', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, cursor: 'pointer' },
  choiceImgX: { position: 'absolute', top: -6, right: -6, width: 18, height: 18, borderRadius: '50%', border: 'none', background: 'var(--dark)', color: '#fff', fontSize: 12, lineHeight: '18px', padding: 0, cursor: 'pointer' },
  inlineLink: { font: 'inherit', background: 'none', border: 'none', padding: 0, color: 'var(--secondary)', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' },
  wrapSample: { display: 'flex', gap: 10, alignItems: 'flex-start', padding: 10, marginBottom: 8, borderRadius: 12, border: '1px solid var(--border)', background: '#fff' },
  wrapThumb: { width: 76, height: 76, flexShrink: 0, borderRadius: 10, border: '1.5px dashed var(--border)', background: 'var(--card2) center / cover no-repeat', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: 'var(--secondary)', cursor: 'pointer' },
  fileRow: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', marginBottom: 6, borderRadius: 12, border: '1px solid var(--border)', background: '#fff' },
  fileType: { flexShrink: 0, minWidth: 38, textAlign: 'center', padding: '4px 6px', borderRadius: 8, background: 'var(--card2)', color: 'var(--secondary)', fontSize: 10.5, fontWeight: 800 },
  fileBtn: { flexShrink: 0, width: 30, height: 30, borderRadius: 8, border: '1px solid var(--border)', background: '#fff', cursor: 'pointer', fontSize: 12, color: 'var(--mid)' },
  fileDrop: { display: 'block', textAlign: 'center', padding: 18, borderRadius: 12, border: '2px dashed var(--border)', background: 'var(--card2)', cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'var(--secondary)', wordBreak: 'break-all' },
  aiBox: { background: 'var(--card2)', border: '1px solid var(--border)', borderRadius: 14, padding: 14 },
  thumbSm: { width: 52, height: 52, borderRadius: 8, objectFit: 'cover', cursor: 'pointer' },
  chip: { padding: '6px 11px', borderRadius: 50, border: '1.5px solid var(--border)', background: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer', color: 'var(--mid)' },
  chipOn: { background: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' },
  pills: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  viewPill: { padding: '7px 13px', borderRadius: 50, border: '1.5px solid var(--border)', background: 'var(--card)', fontSize: 13, fontWeight: 700, color: 'var(--mid)', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 },
  viewPillOn: { background: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' },
  seeAll: { width: '100%', padding: '12px 14px', border: 'none', background: 'var(--card2)', color: 'var(--secondary)', fontWeight: 700, fontSize: 13, cursor: 'pointer', textAlign: 'left' },
  pill: { padding: '8px 14px', borderRadius: 50, border: '1.5px solid var(--border)', background: 'var(--card)', fontSize: 13, fontWeight: 600, color: 'var(--mid)', cursor: 'pointer', whiteSpace: 'nowrap' },
  pillOnCode: { background: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' },
  scopeBox: { marginTop: 8, padding: 12, borderRadius: 12, background: 'var(--card2)', border: '1px solid var(--border)' },
  scopeList: { maxHeight: 220, overflowY: 'auto', marginTop: 8, background: 'var(--card)', borderRadius: 10, border: '1px solid var(--border)' },
  scopeRow: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderBottom: '1px solid var(--border)', fontSize: 14, cursor: 'pointer' },
  codeRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--border)' },
}

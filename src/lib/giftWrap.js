// Custom Gift Wrap rules shared by the /gift-wrap page, her admin and api/_handlers/create-wrap-order.js.
// A design is a "recipe" (background, design art, photo, name + lettering, pattern size). The customer's preview
// and her print file are both drawn from it by src/lib/wrapRender.js, so what they approve is exactly what prints.
// The server always re-prices from settings — never from the browser.
import { round2 } from './money.js'
import { GIFT_WRAP } from '../brand.js'

export const MAX_ROLLS = 20
export const MAX_SAMPLES = 12

const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
const oneOf = (v, list) => (list.includes(v) ? v : '')
// Starting-design pictures: her uploads (https) or images that ship with the site (/img/...).
const imageUrl = (v) => (typeof v === 'string' && (/^https?:\/\/\S+$/.test(v) || /^\/img\/[\w./-]+$/.test(v)) && v.length <= 600 ? v : '')

export function cleanSamples(list) {
  return (Array.isArray(list) ? list : [])
    .map((x, i) => ({
      key: text(x?.key, 40).replace(/[^\w-]/g, '') || `design-${i + 1}`,
      name: text(x?.name, 60),
      kicker: text(x?.kicker, 60),
      text: text(x?.text, 240),
      image: imageUrl(x?.image),
    }))
    .filter(x => x.name && x.image)
    .slice(0, MAX_SAMPLES)
}

// settings.gift_wrap = { open, notice, prices: { '2x3': 19.99 }, samples: [...] } → what customers see.
export function wrapSettings(s = {}) {
  const v = s.gift_wrap || {}
  const prices = v.prices || {}
  return {
    open: v.open !== false,
    notice: v.notice != null ? String(v.notice).trim().slice(0, 200) : GIFT_WRAP.notice,
    sizes: GIFT_WRAP.sizes.map(z => ({ ...z, price: Number(prices[z.key]) > 0 ? round2(prices[z.key]) : z.price })),
    samples: Array.isArray(v.samples) ? cleanSamples(v.samples) : GIFT_WRAP.samples,
  }
}

// What gets saved for settings.gift_wrap (admin Shop → Gift wrap).
export function cleanWrapSettings(v = {}) {
  const w = wrapSettings({ gift_wrap: v })
  const dailyCap = Math.max(0, Math.min(5000, parseInt(v.dailyCap, 10) || 0)) // 0 = the built-in default
  return { open: w.open, notice: w.notice, prices: Object.fromEntries(w.sizes.map(z => [z.key, z.price])), samples: w.samples, ...(dailyCap ? { dailyCap } : {}) }
}

export const scaleInches = (key) => (GIFT_WRAP.scales.find(([k]) => k === key) || GIFT_WRAP.scales[1])[2]
export const sizeOf = (key) => GIFT_WRAP.sizes.find(z => z.key === key) || null

export const PHOTO_STYLES = [['cartoon', 'Cartoon character', 'Turned into an illustrated character in the design’s style'], ['cutout', 'Real photo cut-out', 'Their real photo with the background removed']]
// How the name appears: drawn into the art by the design assistant (matches the style; check the spelling),
// or typeset by us on top (exact spelling, our lettering).
export const NAME_MODES = [['art', 'Drawn into the design'], ['typeset', 'Our exact lettering']]

// What the customer chose, tidied. `art` (design assistant result) and `photo` are URLs the server checks again.
// The photo is never printed as is: the design assistant turns it into cut-out characters inside the art.
export function cleanDesign(d = {}) {
  const colors = GIFT_WRAP.backgrounds.map(([n]) => n)
  return {
    size: oneOf(d.size, GIFT_WRAP.sizes.map(z => z.key)),
    quantity: Math.max(1, Math.min(MAX_ROLLS, parseInt(d.quantity, 10) || 1)),
    background: oneOf(d.background, colors) || colors[0],
    art: typeof d.art === 'string' ? d.art : '',
    artId: /^[0-9a-f-]{36}$/i.test(d.artId || '') ? d.artId : '',
    artPrompt: text(d.artPrompt, 300),
    photo: typeof d.photo === 'string' ? d.photo : '',
    photoStyle: oneOf(d.photoStyle, PHOTO_STYLES.map(([k]) => k)) || 'cartoon',
    name: text(d.name, 40).replace(/"/g, ''), // no quote marks: the name goes into the design assistant's instructions
    age: text(d.age, 10).replace(/"/g, ''),
    nameMode: d.nameMode === 'typeset' ? 'typeset' : 'art',
    artName: text(d.artName, 60), // the words the chosen art was drawn with, as nameLabel() (the server sets it from wrap_designs)
    font: oneOf(d.font, GIFT_WRAP.fonts.map(([k]) => k)) || 'bubbly',
    ink: d.ink === 'auto' || !d.ink ? 'auto' : oneOf(d.ink, colors) || 'auto',
    scale: oneOf(d.scale, GIFT_WRAP.scales.map(([k]) => k)) || 'medium',
  }
}

// The words drawn into the art: the name, plus the age when there is one (e.g. “Ava · 5”).
export const nameLabel = (d) => [d.name, d.age].filter(Boolean).join(' · ')

// What's missing before they can order (null when ready).
export function designProblem(d) {
  if (!d.size) return 'Pick a paper size'
  if (!d.art && !d.name) return 'Create your design first (or type a name for a simple name pattern)'
  if (d.photo && !d.art) return 'Tap “Create my design” to put their photo into the design'
  // A name drawn into the art can't be changed afterwards — the art has to be made again.
  const label = nameLabel(d)
  if (d.art && d.nameMode === 'art' && label !== (d.artName || '')) return d.artName ? `This design says “${d.artName}” — make a new version for ${label ? `“${label}”` : 'no name'}, or use our exact lettering` : 'This design has no name in it — make a new version, or use our exact lettering'
  return null
}

// Readable lines for the order, the emails and her dashboard.
export function designLines(d) {
  const font = GIFT_WRAP.fonts.find(([k]) => k === d.font)?.[1]
  const scale = GIFT_WRAP.scales.find(([k]) => k === d.scale)
  return [
    ['Design art', d.art ? (d.artPrompt ? `Created from “${d.artPrompt}”` : 'Created with the design assistant') : 'None (solid background)'],
    ['Photo', d.photo ? (d.photoStyle === 'cutout' ? 'Their photo as a real cut-out' : 'Their photo as a cartoon character') : ''],
    ['Background', d.background],
    ['Name or message', d.name && `“${d.name}”${d.age ? ` · ${d.age}` : ''} (${d.art && d.nameMode === 'art' ? 'drawn into the design' : `${font} lettering`})`],
    ['Pattern size', scale && `${scale[1]} (repeats every ${scale[2]} in)`],
  ].filter(([, v]) => v)
}

// Price: rolls × size price, plus flat shipping (free over her threshold) when shipped.
export function wrapTotals(d, settings = {}, { shipping = false } = {}) {
  const size = wrapSettings(settings).sizes.find(z => z.key === d.size)
  const items = size ? round2(size.price * d.quantity) : 0
  const fee = Math.max(0, Number(settings.shop_shipping_fee) || 0)
  const freeOver = Number(settings.shop_free_shipping_over) || 0
  const ship = shipping && fee > 0 && !(freeOver > 0 && items >= freeOver) ? round2(fee) : 0
  return { size, items, shipping: ship, total: round2(items + ship) }
}

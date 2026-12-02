// Custom Gift Wrap rules shared by the /gift-wrap page (display) and api/_handlers/create-wrap-order.js
// (what is charged). The server always re-prices from settings — never from the browser.
import { round2 } from './money.js'
import { GIFT_WRAP } from '../brand.js'

export const MAX_ROLLS = 20

// settings.gift_wrap = { open, notice, prices: { '2x3': 19.99, '2x6': 24.99 } } → what customers see.
export function wrapSettings(s = {}) {
  const v = s.gift_wrap || {}
  const prices = v.prices || {}
  return {
    open: v.open !== false,
    notice: v.notice != null ? String(v.notice).trim().slice(0, 200) : GIFT_WRAP.notice,
    sizes: GIFT_WRAP.sizes.map(z => ({ ...z, price: Number(prices[z.key]) > 0 ? round2(prices[z.key]) : z.price })),
  }
}

// What gets saved for settings.gift_wrap (admin Shop settings).
export function cleanWrapSettings(v = {}) {
  const w = wrapSettings({ gift_wrap: v })
  return { open: w.open, notice: w.notice, prices: Object.fromEntries(w.sizes.map(z => [z.key, z.price])) }
}

const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
const oneOf = (v, list) => (list.includes(v) ? v : '')

// What the customer chose, tidied. `photo` is the uploaded image URL (checked again on the server).
export function cleanDesign(d = {}) {
  const bgNames = GIFT_WRAP.backgrounds.map(([n]) => n)
  return {
    size: oneOf(d.size, GIFT_WRAP.sizes.map(z => z.key)),
    quantity: Math.max(1, Math.min(MAX_ROLLS, parseInt(d.quantity, 10) || 1)),
    style: d.style === 'photo' ? 'photo' : 'describe',
    // A starting sample design only applies to described designs (a photo design is built around the photo).
    sample: d.style === 'photo' ? '' : oneOf(d.sample, GIFT_WRAP.samples.map(x => x.key)),
    background: oneOf(d.background, bgNames) || text(d.background, 40),
    theme: oneOf(d.theme, GIFT_WRAP.themes),
    clipart: text(d.clipart, 200),
    name: text(d.name, 40),
    age: text(d.age, 10),
    notes: text(d.notes, 600),
    photo: typeof d.photo === 'string' ? d.photo : '',
  }
}

// What's missing before they can order (null when ready).
export function designProblem(d) {
  if (!d.size) return 'Pick a paper size'
  if (d.style === 'photo' && !d.photo) return 'Add your photo, or choose “Describe the look”'
  if (d.style === 'describe' && !d.sample && !d.theme && !d.clipart && !d.name) return 'Tell us the look — pick a sample or theme, add clipart ideas or a name'
  return null
}

// Readable lines for the order, the emails and her dashboard.
export function designLines(d) {
  const sample = GIFT_WRAP.samples.find(x => x.key === d.sample)
  return [
    ['Design', d.style === 'photo' ? 'From their photo' : 'Designed from their description'],
    ['Based on', sample?.name],
    ['Theme', d.theme],
    ['Background', d.background],
    ['Clipart / favorite things', d.clipart],
    ['Name or message', d.name && `“${d.name}”`],
    ['Age', d.age],
    ['Notes', d.notes],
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

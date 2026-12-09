// Shop cart math shared by the browser (display) and api/_lib/pricing.js (what is charged).
// Keep it pure — the server always re-prices from the products table before charging.
import { round2 } from './money.js'
import { STACK_TIERS, STICKER_BAR, BUSINESS_LICENSE } from '../brand.js'

const sum = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0)

// Settings value → clean tiers, highest first. Falls back to the brand defaults.
export function normalizeTiers(raw) {
  const list = (Array.isArray(raw) ? raw : [])
    .map(t => ({ min: parseInt(t?.min, 10), pct: Number(t?.pct) }))
    .filter(t => t.min >= 2 && t.pct > 0 && t.pct <= 90)
    .slice(0, 6)
  return (list.length ? list : STACK_TIERS).slice().sort((a, b) => b.min - a.min)
}

// Saved tiers from the settings table (older installs saved them as sticker_bar_tiers).
export const tiersFromSettings = (s = {}) => normalizeTiers(s.stack_save_tiers ?? s.sticker_bar_tiers)

export const tierFor = (tiers, qty) => normalizeTiers(tiers).find(t => qty >= t.min) || null

// Which price a product line uses. Digital-only products are always digital; a physical
// product offers a download too when it has a digital price and an uploaded file.
// A product's download files: [{ path, name }] (the shop gets names only). Older products stored a
// single digital_file_path / digital_file_name, read here as a one-file list.
export function digitalFiles(p) {
  const list = (Array.isArray(p?.digital_files) ? p.digital_files : []).filter(f => f && (f.path || f.name))
  if (list.length) return list
  return p?.digital_file_path || p?.digital_file_name ? [{ path: p.digital_file_path, name: p.digital_file_name }] : []
}
export const offersDigital = (p) => p.kind === 'digital' || (p.digital_price != null && digitalFiles(p).length > 0)
export const offersPhysical = (p) => p.kind !== 'digital'
export function lineFormat(p, wanted) {
  if (p.kind === 'digital') return 'digital'
  return wanted === 'digital' && offersDigital(p) ? 'digital' : 'physical'
}
export const unitPrice = (p, format) => round2(format === 'digital' && p.kind !== 'digital' ? p.digital_price : p.price)
// Option groups the buyer picks from (physical format only), e.g. Size, Color, Sticker style.
// Each choice can change the price, and can have a picture (`image`, a public product-images URL) —
// a group with pictures shows as swatches (e.g. Pattern). Older products stored a flat `options` list — read as one group.
// A "colors" group (`type: 'colors'`) lets the buyer pick how many (1 to `max`) and then a choice for each:
// `extraPrice` is added per pick after the first, `allowRepeat` lets the same choice be picked twice.
// Its selection is a list: { Colors: ['Pink', 'Gold'] }.
// A "text" group (`type: 'text'`) is a personalization box (a name or words): no choices, `maxLength`
// characters, `required` or optional, `extraPrice` added when filled in, `hint` shown under it.
export function optionGroups(p) {
  const raw = Array.isArray(p.option_groups) && p.option_groups.length ? p.option_groups
    : p.options?.length ? [{ name: 'Option', choices: p.options.map(label => ({ label, price: 0 })) }] : []
  return raw
    .map(g => ({
      // `set` links a group to a saved option set (admin), so editing the set can update every product using it.
      ...(g?.set ? { set: String(g.set).slice(0, 64) } : {}),
      name: String(g?.name || 'Option').trim().slice(0, 40),
      choices: (Array.isArray(g?.choices) ? g.choices : [])
        .map(c => ({ label: String(c?.label || '').trim().slice(0, 60), price: round2(c?.price), ...(choiceImage(c) ? { image: choiceImage(c) } : {}) }))
        .filter(c => c.label),
      ...(g?.type === 'colors' ? {
        type: 'colors',
        max: Math.max(1, Math.min(20, parseInt(g.max, 10) || 1)),
        extraPrice: Math.max(0, round2(g.extraPrice)),
        allowRepeat: Boolean(g.allowRepeat),
      } : {}),
      ...(g?.type === 'text' ? {
        type: 'text',
        maxLength: Math.max(1, Math.min(200, parseInt(g.maxLength, 10) || 20)),
        required: g.required !== false,
        extraPrice: Math.max(0, round2(g.extraPrice)),
        hint: String(g.hint || '').trim().slice(0, 200),
      } : {}),
    }))
    .filter(g => g.type === 'text' || g.choices.length)
    // Without repeats, nobody can pick more colors than there are.
    .map(g => g.type === 'colors' && !g.allowRepeat ? { ...g, max: Math.min(g.max, g.choices.length) } : g)
}
export const isMultiPick = (g) => g.type === 'colors'
export const isTextInput = (g) => g.type === 'text'
// What a customer typed, tidied: no control characters, single spaces, trimmed.
export const cleanText = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()

// A choice's picture, only when it's a real web address.
export const choiceImage = (c) => typeof c?.image === 'string' && /^https?:\/\/\S+$/.test(c.image) && c.image.length <= 600 ? c.image : null
export const hasSwatches = (g) => g.choices.some(c => c.image)

// A colors group's picks: [labels] → the problem with them (or null) — too many, unknown, repeated, missing.
export function colorsProblem(g, list) {
  if (!Array.isArray(list) || !list.length) return `Choose your ${g.name.toLowerCase()}`
  if (list.length > g.max) return `Pick up to ${g.max} ${g.name.toLowerCase()}`
  if (list.some(l => !g.choices.some(c => c.label === l))) return `Choose a ${g.name.toLowerCase().replace(/s$/, '')} for each one`
  if (!g.allowRepeat && new Set(list).size !== list.length) return `Each ${g.name.toLowerCase().replace(/s$/, '')} can only be picked once`
  return null
}

// Wanted picks ({ Size: '4 inch' }) → valid picks (first choice when missing or unknown),
// the extra per-unit cost, and a readable label like "Size: 4 inch · Style: Die-cut".
// Colors groups aren't guessed: `problem` says what's missing or wrong (priceCart refuses it).
export function resolveOptions(p, wanted = {}) {
  const groups = optionGroups(p)
  let problem = null
  const picks = groups.map(g => {
    if (isTextInput(g)) {
      const value = cleanText(wanted?.[g.name])
      if (!value && g.required) problem ||= `Enter the ${g.name.toLowerCase()}`
      else if (value.length > g.maxLength) problem ||= `${g.name} can be up to ${g.maxLength} characters`
      return { group: g.name, text: true, label: value.slice(0, g.maxLength), price: value ? g.extraPrice : 0, image: null }
    }
    if (isMultiPick(g)) {
      const list = Array.isArray(wanted?.[g.name]) ? wanted[g.name].map(String) : []
      const issue = colorsProblem(g, list)
      if (issue) problem ||= issue
      const chosen = issue ? [g.choices[0]] : list.map(l => g.choices.find(c => c.label === l))
      return { group: g.name, label: chosen.map(c => c.label), price: round2(sum(chosen, c => c.price) + g.extraPrice * (chosen.length - 1)), image: chosen.find(c => c.image)?.image || null }
    }
    const c = g.choices.find(x => x.label === wanted?.[g.name]) || g.choices[0]
    return { group: g.name, label: c.label, price: c.price, image: c.image || null }
  })
  const shown = picks.filter(x => !x.text || x.label)
  const show = (x) => x.text ? `${x.group}: “${x.label}”` : Array.isArray(x.label) ? `${x.label.length > 1 ? `${x.label.length} ` : ''}${x.group}: ${x.label.join(', ')}` : groups.length === 1 && x.group === 'Option' ? x.label : `${x.group}: ${x.label}`
  return {
    selections: shown.length ? Object.fromEntries(shown.map(x => [x.group, x.label])) : null,
    extra: round2(sum(picks, x => x.price)),
    text: shown.map(show).join(' · ') || null,
    image: picks.find(x => x.image)?.image || null, // e.g. the chosen pattern, shown on the order
    problem,
  }
}

// Small Business License (settings.business_license). A price of 0 turns the question off everywhere.
export function licenseFromSettings(s = {}) {
  const v = s.business_license || {}
  return {
    name: String(v.name || '').trim().slice(0, 60) || BUSINESS_LICENSE.name,
    details: String(v.details ?? BUSINESS_LICENSE.details).trim().slice(0, 500),
    price: Math.max(0, round2(v.price)),
  }
}
// Does this product ask "personal or small business use?" right now?
export const asksUse = (p, license) => Boolean(p?.ask_use) && license?.price > 0
export const USE_LABEL = { personal: 'Personal use', business: 'Small business use' }

export const isSticker = (p) => p.collection === STICKER_BAR.collection

// code = discount_codes row shape: { discount_type: 'percent'|'fixed', discount_value, min_order }
export function discountAmount(code, base) {
  if (!code) return 0
  const v = Number(code.discount_value) || 0
  return code.discount_type === 'percent'
    ? round2(base * Math.min(v, 100) / 100)
    : round2(Math.min(v, base))
}

// Which items a discount code covers (discount_codes.applies_to). null = the whole order.
// { products: [product ids], collections: [collection keys], giftWrap: true } — an item matching any of them counts.
export function codeScope(v) {
  if (!v || typeof v !== 'object') return null
  const ids = (x) => [...new Set((Array.isArray(x) ? x : []).map(String).filter(Boolean))].slice(0, 200)
  const scope = { products: ids(v.products), collections: ids(v.collections), giftWrap: v.giftWrap === true }
  return scope.products.length || scope.collections.length || scope.giftWrap ? scope : null
}
// line: { kind: 'wrap'|'physical'|'digital', productId, collection }
export const inScope = (scope, l) => !scope || (l.kind === 'wrap' ? scope.giftWrap : scope.products.includes(l.productId) || scope.collections.includes(l.collection))

// lines: [{ itemTotal, quantity, bulkEligible, business, kind, productId, collection }]
// Stack & Save: every eligible item in the cart (any product, any format) counts toward one tier.
export function cartTotals(lines, { stackTiers, code = null, shippingFee = 0, freeShippingOver = 0, licensePrice = 0 } = {}) {
  const subtotal = round2(sum(lines, l => l.itemTotal))
  const stack = lines.filter(l => l.bulkEligible)
  const stackTier = tierFor(stackTiers, sum(stack, l => l.quantity))
  const stackDiscount = stackTier ? round2(sum(stack, l => l.itemTotal) * stackTier.pct / 100) : 0

  const afterTiers = round2(subtotal - stackDiscount)
  // A code with a minimum only applies once the cart (after Stack & Save, before shipping) reaches it.
  const codeMin = Number(code?.min_order) || 0
  const codeShort = code && codeMin > 0 && afterTiers < codeMin ? round2(codeMin - afterTiers) : 0
  // A code for selected items only discounts those items (after their share of Stack & Save).
  const scope = code ? codeScope(code.applies_to) : null
  const codeBase = !scope ? afterTiers : round2(sum(lines.filter(l => inScope(scope, l)), l => l.itemTotal * (stackTier && l.bulkEligible ? 1 - stackTier.pct / 100 : 1)))
  const codeNoMatch = Boolean(scope) && !lines.some(l => inScope(scope, l))
  const codeDiscount = codeShort || codeNoMatch ? 0 : discountAmount(code, codeBase)
  const merchandise = round2(afterTiers - codeDiscount)

  const fee = round2(shippingFee)
  const threshold = Number(freeShippingOver) || 0
  const freeShipping = fee > 0 && threshold > 0 && merchandise >= threshold
  const shipping = freeShipping ? 0 : fee
  // One Small Business License per order, however many items are for business use. It's a flat fee:
  // not discounted, not counted toward free shipping or partner commission.
  const licenseFee = lines.some(l => l.business) ? Math.max(0, round2(licensePrice)) : 0
  const total = Math.max(0, round2(merchandise + licenseFee + shipping))
  return { subtotal, stackTier, stackDiscount, codeDiscount, codeMin, codeShort, codeNoMatch, merchandise, licenseFee, freeShipping, shipping, total }
}

import { db, requireMethod, HttpError, isEmail, APP_URL, BRAND } from '../_lib/core.js'
import { createCheckoutSession } from '../_lib/stripe.js'
import { storageUrlsOnly, cleanAddress } from '../_lib/validate.js'
import { GIFT_WRAP } from '../../src/brand.js'
import { cleanDesign, designProblem, designLines, wrapSettings, wrapTotals } from '../../src/lib/giftWrap.js'

// Custom Gift Wrap order from /gift-wrap: priced here from settings, paid by card up front, then made
// through the custom flow (status confirmed → she sends the digital proof → revisions → printed).
// She hears about it once it's paid (stripe-webhook.js), like shop orders.
export default async function handler(req, res) {
  requireMethod(req, 'POST')
  const b = req.body || {}
  const supabase = db()

  const { data: rows } = await supabase.from('settings').select('key, value')
    .in('key', ['gift_wrap', 'shop_shipping_fee', 'shop_free_shipping_over'])
  const settings = Object.fromEntries((rows || []).map(r => [r.key, r.value]))
  if (!wrapSettings(settings).open) throw new HttpError(400, 'Gift wrap orders are paused right now — check back soon!')

  const customerName = String(b.customerName || '').trim()
  const customerEmail = String(b.customerEmail || '').trim().toLowerCase()
  if (!customerName || !isEmail(customerEmail)) throw new HttpError(400, 'Name and a valid email are required')
  if (!b.agreed) throw new HttpError(400, 'Please tick the box to agree to the proof and final-sale terms')

  const design = cleanDesign(b.design)
  // Only photos uploaded through this site's order-files bucket are accepted.
  design.photo = design.style === 'photo' ? storageUrlsOnly([design.photo], 'order-files')?.[0] || '' : ''
  const problem = designProblem(design)
  if (problem) throw new HttpError(400, problem)

  const fulfillment = b.fulfillment === 'shipping' ? 'shipping' : 'pickup'
  const shippingAddress = fulfillment === 'shipping' ? cleanAddress(b.shippingAddress, customerName) : null
  if (fulfillment === 'shipping' && !shippingAddress) throw new HttpError(400, 'Complete shipping address is required')
  const needBy = /^\d{4}-\d{2}-\d{2}$/.test(b.needBy || '') ? b.needBy : null

  const totals = wrapTotals(design, settings, { shipping: fulfillment === 'shipping' })
  if (!(totals.total >= 0.5)) throw new HttpError(400, 'Pick a paper size')
  const rollLabel = `${GIFT_WRAP.name} — ${totals.size.label}`

  const { data: order, error } = await supabase.from('orders').insert({
    product_type: GIFT_WRAP.name,
    quantity: design.quantity,
    size: totals.size.label,
    finish: GIFT_WRAP.finish,
    description: designLines(design).map(([k, v]) => `${k}: ${v}`).join('\n'),
    image_urls: design.photo ? [design.photo] : null,
    need_by: needBy,
    customer_name: customerName.slice(0, 200),
    customer_email: customerEmail,
    customer_phone: String(b.customerPhone || '').trim().slice(0, 40) || null,
    fulfillment,
    shipping_address: shippingAddress,
    source: 'wrap',
    status: 'payment_pending',
    price: totals.total,
    deposit_type: 'full',
    deposit_amount: totals.total,
    payment_methods: ['card'],
    turnaround: `Digital proof first (up to ${GIFT_WRAP.revisions} revisions), printed once you approve`,
    quote_breakdown: {
      lines: [
        { description: rollLabel, qty: design.quantity, unitPrice: totals.size.price },
        ...(totals.shipping ? [{ description: 'Shipping', qty: 1, unitPrice: totals.shipping }] : []),
      ],
    },
    customer_signature: customerName.slice(0, 200),
    terms_agreed_at: new Date().toISOString(),
  }).select().single()
  if (error) throw new HttpError(500, error.message)

  const url = await createCheckoutSession({
    orderId: order.id,
    kind: 'full',
    amount: totals.total,
    name: `${BRAND.name} — ${rollLabel}${design.quantity > 1 ? ` × ${design.quantity}` : ''}`,
    buyerEmail: customerEmail,
    successUrl: `${APP_URL}/quote/${order.id}?paid=1`,
    cancelUrl: `${APP_URL}${GIFT_WRAP.path}`,
  })
  await supabase.from('orders').update({ stripe_payment_url: url }).eq('id', order.id)
  return res.status(200).json({ orderId: order.id, url })
}

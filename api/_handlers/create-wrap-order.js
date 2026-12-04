import { db, requireMethod, HttpError, isEmail, APP_URL, BRAND } from '../_lib/core.js'
import { createCheckoutSession } from '../_lib/stripe.js'
import { storageUrlsOnly, cleanAddress } from '../_lib/validate.js'
import { GIFT_WRAP } from '../../src/brand.js'
import { cleanDesign, designProblem, designLines, wrapSettings, wrapTotals } from '../../src/lib/giftWrap.js'

// Custom Gift Wrap order from /gift-wrap: priced here from settings and paid by card up front. The approved
// design recipe is saved on the order (orders.wrap_design) — what they approved is exactly what she prints, by
// downloading the print file from the order page (no proofs). She hears about it once it's paid (stripe-webhook.js).
// The design art must be one the design assistant made (wrap_designs); the photo must be this site's upload.
// `art` is the watermarked preview the customer saw; `artFile` the clean private file her print file uses.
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
  design.artFile = '' // the clean print file comes only from our records below
  // Only photos uploaded through this site's order-files bucket, and art the design assistant made, are accepted.
  design.photo = design.photo ? storageUrlsOnly([design.photo], 'order-files')?.[0] || '' : ''
  // Her starting design's own print tile (Shop → Gift wrap): printed as is, the name added in our lettering.
  const sample = design.path === 'style' && !design.artId ? wrapSettings(settings).samples.find(x => x.key === design.sample && x.print) : null
  if (sample) {
    if (design.art !== sample.print) throw new HttpError(400, 'That design couldn’t be found — please pick it again')
    Object.assign(design, { nameMode: 'typeset', artName: '', artPrompt: `Her design: ${sample.name}`, photo: '', layout: 'tile', artFile: sample.printFile || '' })
  } else if (design.art || design.artId) {
    const { data: art } = design.artId ? await supabase.from('wrap_designs').select('*').eq('id', design.artId).maybeSingle() : { data: null }
    if (!art || art.image_url !== design.art) throw new HttpError(400, 'That design couldn’t be found — please create it again')
    // What the art was actually made with comes from our record, not the browser.
    design.artPrompt = art.prompt || design.artPrompt
    design.artName = art.name || ''
    design.layout = 'sheet'
    design.artFile = art.file_path || '' // the clean, unwatermarked art (private); older designs only have image_url
    // The photo, too: only the one this art was made from (none if it wasn't made from a photo).
    design.photo = art.photo_url || ''
    if (art.photo_url) design.photoStyle = art.photo_style || design.photoStyle
  }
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
    image_urls: [design.art, design.photo].filter(Boolean),
    wrap_design: design, // the exact recipe the print file is drawn from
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
    turnaround: 'Printed exactly as you designed and approved it',
    quote_breakdown: {
      lines: [
        { description: rollLabel, qty: design.quantity, unitPrice: totals.size.price },
        ...(totals.shipping ? [{ description: 'Shipping', qty: 1, unitPrice: totals.shipping }] : []),
      ],
    },
    customer_signature: customerName.slice(0, 200),
    terms_agreed_at: new Date().toISOString(),
  }).select().single()
  if (error) {
    // The database update for gift wrap (20261202000000_gift_wrap_designs.sql) hasn't been run yet.
    if (/wrap_design/.test(error.message)) { console.error('gift wrap needs its migration:', error.message); throw new HttpError(503, 'Gift wrap checkout is being set up — please try again soon') }
    throw new HttpError(500, error.message)
  }
  if (design.artId) await supabase.from('wrap_designs').update({ order_id: order.id }).eq('id', design.artId)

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

import { db, requireMethod, HttpError, isEmail, APP_URL, BRAND } from '../_lib/core.js'
import { createCheckoutSession } from '../_lib/stripe.js'
import { storageUrlsOnly, cleanAddress } from '../_lib/validate.js'
import { GIFT_WRAP } from '../../src/brand.js'
import { cleanDesign, designProblem, designLines, wrapSettings, wrapCartTotals, designTitle, MAX_CART } from '../../src/lib/giftWrap.js'

// Custom Gift Wrap order from /gift-wrap: one or more designs (the cart, each with its own size and rolls), priced
// here from settings and paid by card up front. The approved design recipes are saved on the order
// (orders.wrap_design = a list; older orders hold one recipe — read them with wrapItems()) — what they approved is exactly what she prints, by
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

  const list = Array.isArray(b.designs) ? b.designs : b.design ? [b.design] : []
  if (!list.length) throw new HttpError(400, 'Add a design to your cart first')
  if (list.length > MAX_CART) throw new HttpError(400, `Up to ${MAX_CART} designs per order — place a second order for the rest`)
  const samples = wrapSettings(settings).samples
  const designs = []
  for (const [i, raw] of list.entries()) {
    try { designs.push(await checkDesign(supabase, cleanDesign(raw), samples)) } catch (e) {
      if (e.status === 400 && list.length > 1) throw new HttpError(400, `Design ${i + 1} (${designTitle(cleanDesign(raw), samples)}): ${e.message}`)
      throw e
    }
  }

  const fulfillment = b.fulfillment === 'shipping' ? 'shipping' : 'pickup'
  const shippingAddress = fulfillment === 'shipping' ? cleanAddress(b.shippingAddress, customerName) : null
  if (fulfillment === 'shipping' && !shippingAddress) throw new HttpError(400, 'Complete shipping address is required')
  const needBy = /^\d{4}-\d{2}-\d{2}$/.test(b.needBy || '') ? b.needBy : null

  const totals = wrapCartTotals(designs, settings, { shipping: fulfillment === 'shipping' })
  if (!(totals.total >= 0.5)) throw new HttpError(400, 'Pick a paper size')
  const many = designs.length > 1
  const sizes = [...new Set(totals.lines.map(l => l.size.label))]
  const description = designs.map((d, i) => {
    const head = many ? [`Design ${i + 1} of ${designs.length}: ${designTitle(d, samples)}`, `Size: ${totals.lines[i].size.label} × ${d.quantity} roll${d.quantity > 1 ? 's' : ''}`] : []
    return [...head, ...designLines(d).map(([k, v]) => `${k}: ${v}`)].join('\n')
  }).join('\n\n')

  const { data: order, error } = await supabase.from('orders').insert({
    product_type: GIFT_WRAP.name,
    quantity: totals.rolls,
    size: sizes.join(', '),
    finish: GIFT_WRAP.finish,
    description,
    image_urls: designs.flatMap(d => [d.art, d.photo]).filter(Boolean),
    wrap_design: designs, // the exact recipes the print files are drawn from (one per design, each with its rolls)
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
        ...designs.map((d, i) => ({ description: `${GIFT_WRAP.name} — ${totals.lines[i].size.label}${many ? ` · ${designTitle(d, samples)}` : ''}`, qty: d.quantity, unitPrice: totals.lines[i].size.price })),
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
  const artIds = designs.map(d => d.artId).filter(Boolean)
  if (artIds.length) await supabase.from('wrap_designs').update({ order_id: order.id }).in('id', artIds)

  const url = await createCheckoutSession({
    orderId: order.id,
    kind: 'full',
    amount: totals.total,
    name: `${BRAND.name} — ${GIFT_WRAP.name}${many ? ` · ${designs.length} designs` : ` — ${sizes[0]}`}${totals.rolls > 1 ? ` · ${totals.rolls} rolls` : ''}`,
    buyerEmail: customerEmail,
    successUrl: `${APP_URL}/quote/${order.id}?paid=1`,
    cancelUrl: `${APP_URL}${GIFT_WRAP.path}`,
  })
  await supabase.from('orders').update({ stripe_payment_url: url }).eq('id', order.id)
  return res.status(200).json({ orderId: order.id, url })
}

// One design from the cart, checked against our records: art the design assistant made (wrap_designs) or her own
// print tile; what it was made with (name, photo, clean file) comes from the record, never the browser.
async function checkDesign(supabase, design, samples) {
  design.artFile = '' // the clean print file comes only from our records below
  // Only photos uploaded through this site's order-files bucket, and art the design assistant made, are accepted.
  design.photo = design.photo ? storageUrlsOnly([design.photo], 'order-files')?.[0] || '' : ''
  // Her starting design's own print tile (Shop → Gift wrap): printed as is, the name added in our lettering.
  const sample = design.path === 'style' && !design.artId ? samples.find(x => x.key === design.sample && x.print) : null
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
  return design
}

import crypto from 'crypto'
import { db, requireMethod, HttpError, APP_URL } from '../_lib/core.js'
import { GIFT_WRAP } from '../../src/brand.js'
import { wrapSettings } from '../../src/lib/giftWrap.js'

// Gift wrap design assistant (public, /gift-wrap): turns a description (and optionally one of her starting
// designs as style inspiration) into ONE square repeat tile of wrapping-paper art. The art never has lettering —
// the customer's name is typeset on top by src/lib/wrapRender.js, so it's always spelled exactly right.
// Saved in order-files/wrap-art/ and listed in wrap_designs; create-wrap-order only accepts art listed there.
const MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image'
const PER_HOUR = 6        // per visitor
const PER_DAY = 15        // per visitor
const DAILY_DEFAULT = 150 // whole site (settings.gift_wrap.dailyCap overrides) — keeps the image bill predictable

export default async function handler(req, res) {
  requireMethod(req, 'POST')
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new HttpError(503, 'The design assistant isn’t available right now — try again later')
  const supabase = db()
  const b = req.body || {}

  const { data: rows } = await supabase.from('settings').select('key, value').eq('key', 'gift_wrap')
  const raw = rows?.[0]?.value || {}
  const wrap = wrapSettings({ gift_wrap: raw })
  if (!wrap.open) throw new HttpError(400, 'Gift wrap orders are paused right now — check back soon!')

  const description = String(b.prompt || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)
  const sample = wrap.samples.find(x => x.key === b.sample) || null
  if (!description && !sample) throw new HttpError(400, 'Describe the design you want, or pick a starting design')
  const background = GIFT_WRAP.backgrounds.find(([n]) => n === b.background)?.[0] || ''

  // Limits: a few designs per visitor per hour/day, and a daily total for the whole site.
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim()
  const ipHash = crypto.createHash('sha256').update(`${ip}|${process.env.CRON_SECRET || 'wrap'}`).digest('hex').slice(0, 32)
  const since = (h) => new Date(Date.now() - h * 3600000).toISOString()
  const count = async (h, mine) => {
    let q = supabase.from('wrap_designs').select('id', { count: 'exact', head: true }).gte('created_at', since(h))
    if (mine) q = q.eq('ip_hash', ipHash)
    const { count: n, error } = await q
    if (error) throw new HttpError(500, error.message)
    return n || 0
  }
  if (await count(1, true) >= PER_HOUR) throw new HttpError(429, 'You’ve made a lot of designs this hour — pick your favorite, or try again a little later')
  if (await count(24, true) >= PER_DAY) throw new HttpError(429, 'You’ve reached today’s design limit — pick your favorite, or come back tomorrow')
  if (await count(24, false) >= (Number(raw.dailyCap) > 0 ? Number(raw.dailyCap) : DAILY_DEFAULT)) throw new HttpError(429, 'The design assistant is very busy today — please try again tomorrow')

  const parts = []
  if (sample) {
    const src = sample.image.startsWith('/') ? `${APP_URL}${sample.image}` : sample.image
    const img = await fetch(src).catch(() => null)
    if (img?.ok) parts.push({ inlineData: { mimeType: img.headers.get('content-type') || 'image/jpeg', data: Buffer.from(await img.arrayBuffer()).toString('base64') } })
  }
  const prompt = [
    'Create ONE square tile of a seamless, repeating gift-wrapping-paper pattern.',
    description && `What it should show: ${description}.`,
    parts.length && `Use the attached wrapping paper only as STYLE inspiration (colors, illustration style, density). Do not copy any names or words from it.`,
    background && `Main background color: ${background.toLowerCase()}.`,
    'Bright, crisp, high-quality illustration suitable for printing. Motifs evenly spread across the whole tile, with a little open space between them. The left/right and top/bottom edges must continue seamlessly so the tile repeats with no visible seams.',
    'Absolutely NO words, letters, numbers, names, logos, watermarks or text of any kind (a name is added separately).',
    'Original artwork only — no trademarked or copyrighted characters or brand logos. Family-friendly.',
  ].filter(Boolean).join(' ')
  parts.push({ text: prompt })

  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1' } } }),
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) {
    console.error('Gemini error:', resp.status, JSON.stringify(data).slice(0, 500))
    throw new HttpError(resp.status === 429 ? 429 : 502, resp.status === 429 ? 'The design assistant is busy — try again in a minute' : 'The design assistant isn’t responding right now — try again shortly')
  }
  const out = data.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data)?.inlineData
  if (!out) throw new HttpError(422, 'The design assistant couldn’t make that one — try describing it a little differently')

  const ext = out.mimeType === 'image/jpeg' ? 'jpg' : 'png'
  const path = `wrap-art/${Date.now()}-${crypto.randomUUID()}.${ext}`
  const { error: upErr } = await supabase.storage.from('order-files').upload(path, Buffer.from(out.data, 'base64'), { contentType: out.mimeType || 'image/png' })
  if (upErr) throw new HttpError(500, upErr.message)
  const url = supabase.storage.from('order-files').getPublicUrl(path).data.publicUrl
  const { data: row, error } = await supabase.from('wrap_designs').insert({ image_url: url, prompt: description || `Inspired by ${sample.name}`, ip_hash: ipHash }).select('id').single()
  if (error) throw new HttpError(500, error.message)
  return res.status(200).json({ id: row.id, url, prompt: description || `Inspired by ${sample.name}` })
}

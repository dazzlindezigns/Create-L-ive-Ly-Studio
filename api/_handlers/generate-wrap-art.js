import crypto from 'crypto'
import { db, requireMethod, HttpError, APP_URL } from '../_lib/core.js'
import { GIFT_WRAP } from '../../src/brand.js'
import { wrapSettings, nameLabel, PHOTO_STYLES } from '../../src/lib/giftWrap.js'
import { storageUrlsOnly } from '../_lib/validate.js'

// Gift wrap design assistant (public, /gift-wrap): makes ONE square repeat tile of wrapping-paper art in her
// samples' look — a packed, sticker-style pattern of cut-out characters and themed clipart — from a description,
// optionally one of her starting designs (style reference), their photo (turned into cut-out cartoon characters
// or real-photo cut-outs; never framed) and their name drawn into the art. The customer approves the result as is,
// so a misspelled name is caught in the preview (they make another version or switch to our exact lettering).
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

  // mode: 'style' = recreate one of her starting designs with their name, 'photo' = their photo around a theme,
  // 'describe' = from their own description (see PATHS in src/lib/giftWrap.js).
  const mode = ['style', 'photo', 'describe'].includes(b.mode) ? b.mode : 'describe'
  const description = String(b.prompt || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600)
  const themes = (Array.isArray(b.themes) ? b.themes : []).filter(t => GIFT_WRAP.themes.includes(t)).slice(0, 6)
  const sample = mode === 'style' ? wrap.samples.find(x => x.key === b.sample) || null : null
  const photo = mode === 'photo' ? storageUrlsOnly([b.photo], 'order-files')?.[0] || null : null
  const photoStyle = PHOTO_STYLES.some(([k]) => k === b.photoStyle) ? b.photoStyle : 'cartoon'
  const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f\u007f"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n)
  const label = b.nameMode === 'typeset' ? '' : nameLabel({ name: clean(b.name, 40), age: clean(b.age, 10) })
  if (mode === 'style' && !sample) throw new HttpError(400, 'Pick one of our designs')
  if (mode === 'photo' && !photo) throw new HttpError(400, 'Add their photo first')
  if (mode === 'photo' && !themes.length && !description) throw new HttpError(400, 'Pick a theme for the design')
  if (mode === 'describe' && description.length < 8) throw new HttpError(400, 'Describe your design — the more detail, the better')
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
  const attach = async (src, caption) => {
    const img = await fetch(src).catch(() => null)
    if (!img?.ok) return false
    const buf = Buffer.from(await img.arrayBuffer())
    if (buf.length > 10 * 1024 * 1024) throw new HttpError(400, 'That photo is too large (10 MB max)')
    parts.push({ text: caption }, { inlineData: { mimeType: img.headers.get('content-type') || 'image/jpeg', data: buf.toString('base64') } })
    return true
  }
  const hasStyle = sample && await attach(sample.image.startsWith('/') ? `${APP_URL}${sample.image}` : sample.image, 'THE DESIGN TO RECREATE:')
  if (sample && !hasStyle) throw new HttpError(502, 'That design couldn’t be loaded — please try again')
  const hasPhoto = photo && await attach(photo, 'PHOTO OF THE PERSON to feature:')
  if (photo && !hasPhoto) throw new HttpError(400, 'That photo couldn’t be loaded — please upload it again')
  const prompt = [
    'Create ONE square tile of a seamless, repeating personalized gift-wrapping-paper pattern.',
    !hasStyle && `Look: a joyful, densely packed all-over pattern of cut-out elements — characters and themed clipart placed close together at different sizes and angles, each one a clean cut-out with no frames, borders, circles or boxes around it, on a ${background ? background.toLowerCase() : 'light'} background.`,
    themes.length && `Theme: ${themes.join(', ').toLowerCase()}.`,
    description && (mode === 'describe' ? `The customer's design idea — follow it closely: ${description}.` : `Also include: ${description}.`),
    hasStyle && 'Recreate the attached wrapping paper design as closely as possible — the same characters, outfits, clipart, colors, background and density — as a square repeat tile. The ONLY change is the lettering, as described next.',
    hasPhoto && (photoStyle === 'cutout'
      ? 'Feature the person from the photo as REAL PHOTO cut-outs: the background fully removed, their face and features kept exactly as in the photo, shown 3 to 5 times at different sizes among the clipart. No frames or circles.'
      : 'Feature the person from the photo as a cute, friendly illustrated cartoon character (keep their skin tone, hair style, hair color and features recognizable), shown 3 to 5 times in different playful poses as cut-out characters. No frames or circles.'),
    label && hasStyle
      ? `Replace every name or word in it with "${label}" in the same lettering style, spelled EXACTLY "${label}", letter for letter; no other words, letters or numbers.`
      : label
      ? `Write the words "${label}" 3 to 5 times across the tile in big, bold, bubbly lettering with a thick white outline and a soft drop shadow, like personalized wrapping paper. Spell it EXACTLY "${label}", letter for letter, and write no other words, letters or numbers.`
      : hasStyle ? 'Remove every name, word, letter and number from it — no text of any kind.' : 'Absolutely NO words, letters, numbers, names, logos, watermarks or text of any kind.',
    'Bright, crisp, high-quality illustration suitable for printing. Elements spread across the whole tile; the left/right and top/bottom edges must continue seamlessly so the tile repeats with no visible seams.',
    'Original artwork only — no trademarked or copyrighted characters (no cartoon or movie characters) or brand logos. Family-friendly.',
  ].filter(Boolean).join(' ')
  parts.push({ text: prompt })

  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    // GEMINI_IMAGE_SIZE (e.g. 2K) asks newer image models for a bigger tile — sharper prints.
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1', ...(process.env.GEMINI_IMAGE_SIZE ? { imageSize: process.env.GEMINI_IMAGE_SIZE } : {}) } } }),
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
  const summary = sample ? `Her design: ${sample.name}` : [themes.join(', '), description].filter(Boolean).join(' — ') || 'From their photo'
  const { data: row, error } = await supabase.from('wrap_designs')
    .insert({ image_url: url, prompt: summary, ip_hash: ipHash, name: label || null, photo_url: photo, photo_style: photo ? photoStyle : null }).select('id').single()
  if (error) throw new HttpError(500, /name|photo/.test(error.message) ? 'The design assistant is being set up — please try again soon' : error.message)
  return res.status(200).json({ id: row.id, url, prompt: summary, name: label, photo, photoStyle: photo ? photoStyle : null })
}

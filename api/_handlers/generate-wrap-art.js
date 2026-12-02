import crypto from 'crypto'
import { db, requireMethod, HttpError, APP_URL } from '../_lib/core.js'
import { GIFT_WRAP } from '../../src/brand.js'
import { wrapSettings, nameLabel, PHOTO_STYLES } from '../../src/lib/giftWrap.js'
import { storageUrlsOnly } from '../_lib/validate.js'

// Gift wrap design assistant (public, /gift-wrap): makes ONE full-bleed portrait (2:3) sheet of wrapping-paper
// art — printed the full width of the paper (layout 'sheet' in src/lib/wrapRender.js). Three modes:
//   describe — the customer's own description IS the instructions (up to 4000 characters, used as written; a
//              "NAME" placeholder is replaced with their name). We only add a few must-follow rules after it.
//   photo    — their photo (cartoon character or real cut-out) in a themed, polished cartoon tossed pattern.
//   style    — one of her starting designs recreated with their name swapped in (or names removed).
// The customer approves the result as is, so a misspelled name is caught in the preview.
// Saved in order-files/wrap-art/ and listed in wrap_designs; create-wrap-order only accepts art listed there.
// Model: GEMINI_IMAGE_MODEL, else the newer image model (sharper, bigger) falling back to the older one;
// GEMINI_IMAGE_SIZE (1K / 2K / 4K, default 2K) on models that support it. Vercel allows 60 s per call.
const MODELS = process.env.GEMINI_IMAGE_MODEL ? [process.env.GEMINI_IMAGE_MODEL, 'gemini-2.5-flash-image'] : ['gemini-3-pro-image-preview', 'gemini-2.5-flash-image']
const IMAGE_SIZE = process.env.GEMINI_IMAGE_SIZE || '2K'
const MAX_PROMPT = 4000
const TIME_BUDGET_MS = 55000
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
  // Keep their line breaks (their paragraphs and lists matter); drop other control characters.
  const description = String(b.prompt || '').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_PROMPT)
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
  // The must-follow rules every design gets, whatever the mode.
  const nameRule = label
    ? `The name must read exactly "${label}" — spelled letter for letter — in cute, rounded, highly legible lettering, repeated throughout the design. Don't add any other words unless the description asks for them.`
    : 'Do not include any names. No words, letters or numbers unless the description asks for them.'
  const rules = [
    'MUST-FOLLOW RULES (these win over anything above):',
    '- Output one flat, full-bleed PORTRAIT (2:3) wrapping paper design that fills the entire image edge to edge. No mockups, wrapped presents, rolls, borders, frames, folds, watermarks or shadows around the overall design.',
    '- The top and bottom edges must continue seamlessly so the design can repeat down a longer roll.',
    `- ${nameRule}`,
    '- Original characters only — no trademarked or copyrighted characters, logos or brands. Family-friendly and age-appropriate.',
    background && `- Background color: ${background.toLowerCase()}.`,
  ].filter(Boolean).join('\n')

  let brief
  if (mode === 'describe') {
    const theirs = description.replace(/\bNAME\b/g, label || '(no name)')
    brief = `Create personalized gift wrapping paper artwork from the customer's description below. Their description decides the style, characters, colors, layout and density — follow it closely and completely.\n\nCUSTOMER'S DESCRIPTION:\n${theirs}`
  } else if (mode === 'photo') {
    brief = [
      'Create a personalized gift wrapping paper design: a seamless, evenly distributed tossed pattern in a polished, glossy digital cartoon style with expressive faces, clean outlines, soft shading and charming details. Small-scale motifs facing different directions, balanced spacing, no large empty areas, no overcrowding and no visible repetition lines.',
      themes.length && `Theme: ${themes.join(', ').toLowerCase()} — fill it with playful miniature illustrations that fit the theme.`,
      description && `Also include: ${description}.`,
      photoStyle === 'cutout'
        ? 'Feature the person from the attached photo as REAL PHOTO cut-outs: background fully removed, their face and features kept exactly as in the photo, shown several times at different sizes among the illustrations. No frames or circles around them.'
        : 'Feature the person from the attached photo as stylish illustrated cartoon characters: keep their skin tone, face shape, hair style and hair color recognizable, and show them several times in different poses and theme-appropriate outfits. No frames or circles around them.',
    ].filter(Boolean).join(' ')
  } else {
    brief = `Recreate the attached wrapping paper design as one full-bleed portrait sheet — the same characters, outfits, clipart, colors, background, density and art style, as closely as possible. ${label ? `The only change: every name or word in it becomes "${label}" in the same lettering style.` : 'The only change: remove every name, word, letter and number from it.'}`
  }
  parts.push({ text: `${brief}\n\n${rules}` })

  // Newer model first (sharper, supports a bigger image), older one if it isn't available on this key.
  const started = Date.now()
  let data = null
  let lastStatus = 0
  for (const model of MODELS) {
    const left = TIME_BUDGET_MS - (Date.now() - started)
    if (left < 8000) break
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), left)
    try {
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '2:3', ...(model.startsWith('gemini-2') ? {} : { imageSize: IMAGE_SIZE }) } } }),
      })
      const json = await resp.json().catch(() => ({}))
      lastStatus = resp.status
      if (resp.ok) { data = json; break }
      console.error('Gemini error:', model, resp.status, JSON.stringify(json).slice(0, 400))
      if (![400, 403, 404].includes(resp.status)) break // busy / server trouble: don't retry on another model
    } catch (e) {
      console.error('Gemini call failed:', model, e.name)
      lastStatus = e.name === 'AbortError' ? 504 : 502
      break
    } finally { clearTimeout(timer) }
  }
  if (!data) {
    throw new HttpError(lastStatus === 429 ? 429 : lastStatus === 504 ? 504 : 502,
      lastStatus === 429 ? 'The design assistant is busy — try again in a minute'
        : lastStatus === 504 ? 'That design took too long — please try again'
        : 'The design assistant isn’t responding right now — try again shortly')
  }
  const out = data.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data)?.inlineData
  if (!out) throw new HttpError(422, 'The design assistant couldn’t make that one — try describing it a little differently')

  const ext = out.mimeType === 'image/jpeg' ? 'jpg' : 'png'
  const path = `wrap-art/${Date.now()}-${crypto.randomUUID()}.${ext}`
  const { error: upErr } = await supabase.storage.from('order-files').upload(path, Buffer.from(out.data, 'base64'), { contentType: out.mimeType || 'image/png' })
  if (upErr) throw new HttpError(500, upErr.message)
  const url = supabase.storage.from('order-files').getPublicUrl(path).data.publicUrl
  const summary = sample ? `Her design: ${sample.name}` : [themes.join(', '), description.slice(0, 1000)].filter(Boolean).join(' — ') || 'From their photo'
  const { data: row, error } = await supabase.from('wrap_designs')
    .insert({ image_url: url, prompt: summary, ip_hash: ipHash, name: label || null, photo_url: photo, photo_style: photo ? photoStyle : null }).select('id').single()
  if (error) throw new HttpError(500, /name|photo/.test(error.message) ? 'The design assistant is being set up — please try again soon' : error.message)
  return res.status(200).json({ id: row.id, url, prompt: summary, name: label, photo, photoStyle: photo ? photoStyle : null })
}

import { db, requireMethod, requireAdmin, HttpError, APP_URL } from '../_lib/core.js'
import { GIFT_WRAP } from '../../src/brand.js'
import { MAX_CART, wrapSettings, nameLabel, PHOTO_STYLES, withoutNamePlaceholder, letteringFor } from '../../src/lib/giftWrap.js'
import { storageUrlsOnly } from '../_lib/validate.js'
import { generateWrapImage, hasWrapEngine } from '../_lib/wrapImage.js'
import { storeWrapArt } from '../_lib/wrapFiles.js'
import { visitorHash } from '../_lib/visitor.js'

// Gift wrap design assistant (public, /gift-wrap): makes ONE full-bleed portrait (2:3) sheet of wrapping-paper
// art — printed the full width of the paper (layout 'sheet' in src/lib/wrapRender.js). Three modes:
//   describe — the customer's own description IS the instructions (up to 4000 characters, used as written; a
//              "NAME" placeholder is replaced with their name, or its sentences dropped when there's no name).
//              We only add a few must-follow rules after it. An optional photo puts the person into the design.
//   photo    — their photo (cartoon character or real cut-out) in a themed, polished cartoon tossed pattern.
//   style    — one of her starting designs recreated with their name swapped in (or names removed).
// Engines: api/_lib/wrapImage.js (OpenAI gpt-image when OPENAI_API_KEY is set, Gemini otherwise / as fallback).
// The clean art is stored PRIVATELY (wrap-files bucket); the customer only gets a smaller watermarked preview
// (api/_lib/wrapFiles.js). wrap_designs keeps both; create-wrap-order only accepts art listed there.
const MAX_PROMPT = 4000
const TIME_BUDGET_MS = Number(process.env.WRAP_TIME_BUDGET_MS) > 0 ? Number(process.env.WRAP_TIME_BUDGET_MS) : 270000 // under vercel.json's 300 s
const DAILY_DEFAULT = 150 // whole site (settings.gift_wrap.dailyCap overrides) — keeps the image bill predictable

export default async function handler(req, res) {
  requireMethod(req, 'POST')
  if (!hasWrapEngine()) throw new HttpError(503, 'The design assistant isn’t available right now — try again later')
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
  const photo = mode !== 'style' ? storageUrlsOnly([b.photo], 'order-files')?.[0] || null : null
  const photoStyle = PHOTO_STYLES.some(([k]) => k === b.photoStyle) ? b.photoStyle : 'cartoon'
  const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f\u007f"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n)
  const label = b.nameMode === 'typeset' ? '' : nameLabel({ name: clean(b.name, 40), age: clean(b.age, 10) })
  if (mode === 'style' && !sample) throw new HttpError(400, 'Pick one of our designs')
  if (mode === 'photo' && !photo) throw new HttpError(400, 'Add their photo first')
  if (mode === 'photo' && !themes.length && !description) throw new HttpError(400, 'Pick a theme for the design')
  if (mode === 'describe' && description.length < 8) throw new HttpError(400, 'Describe your design — the more detail, the better')
  const lettering = letteringFor(b.font) // how the name is drawn: a picked style is followed; 'auto' = any style (their description decides)
  const background = GIFT_WRAP.backgrounds.find(([n]) => n === b.background)?.[0] || ''

  // Limits (a signed-in admin — her, testing — skips them; customers' pages send no session, so they never do):
  //  - tries per design: `wrap.tries` versions per visitor, counted from the last design they added to the cart
  //    (wrap-carted marks it), so someone ordering 6 designs gets a fresh set of tries for each one;
  //  - safety caps per visitor (enough for a full cart of designs) and a daily total for the whole site.
  const isAdmin = req.headers.authorization ? await requireAdmin(req).then(() => true, () => false) : false
  const ipHash = visitorHash(req)
  const since = (h) => new Date(Date.now() - h * 3600000).toISOString()
  const count = async (from, mine) => {
    let q = supabase.from('wrap_designs').select('id', { count: 'exact', head: true }).gt('created_at', from)
    if (mine) q = q.eq('ip_hash', ipHash)
    const { count: n, error } = await q
    if (error) throw new HttpError(500, error.message)
    return n || 0
  }
  let used = 0
  if (!isAdmin) {
    const { data: last, error: lastErr } = await supabase.from('wrap_designs').select('carted_at').eq('ip_hash', ipHash)
      .not('carted_at', 'is', null).gte('carted_at', since(24)).order('carted_at', { ascending: false }).limit(1)
    // Until the carted_at migration (20261205000000) runs, only the safety caps below apply.
    used = lastErr ? 0 : await count(last?.[0]?.carted_at || since(24), true)
    if (used >= wrap.tries) throw new HttpError(429, `You’ve used all ${wrap.tries} tries for this design. Pick your favorite version and add it to your cart — your next design gets ${wrap.tries} fresh tries.`)
    if (await count(since(1), true) >= wrap.tries * 6) throw new HttpError(429, 'You’ve made a lot of designs this hour — add your favorites to the cart, or try again a little later')
    if (await count(since(24), true) >= wrap.tries * MAX_CART + 10) throw new HttpError(429, 'You’ve reached today’s design limit — add your favorites to the cart, or come back tomorrow')
    if (await count(since(24), false) >= (Number(raw.dailyCap) > 0 ? Number(raw.dailyCap) : DAILY_DEFAULT)) throw new HttpError(429, 'The design assistant is very busy today — please try again tomorrow')
  }

  const images = []
  const attach = async (src, caption) => {
    const img = await fetch(src).catch(() => null)
    if (!img?.ok) return false
    const buf = Buffer.from(await img.arrayBuffer())
    if (buf.length > 10 * 1024 * 1024) throw new HttpError(400, 'That photo is too large (10 MB max)')
    images.push({ buf, mime: (img.headers.get('content-type') || 'image/jpeg').split(';')[0], caption })
    return true
  }
  const hasStyle = sample && await attach(sample.image.startsWith('/') ? `${APP_URL}${sample.image}` : sample.image, 'THE DESIGN TO RECREATE')
  if (sample && !hasStyle) throw new HttpError(502, 'That design couldn’t be loaded — please try again')
  const hasPhoto = photo && await attach(photo, 'the PHOTO OF THE PERSON to feature')
  if (photo && !hasPhoto) throw new HttpError(400, 'That photo couldn’t be loaded — please upload it again')
  // The must-follow rules every design gets, whatever the mode.
  const nameRule = label
    ? `The name must read exactly "${label}" — spelled letter for letter — ${lettering[3]}, highly legible, repeated throughout the design. Don't add any other words unless the description asks for them.`
    : 'Do not include any names. No words, letters or numbers unless the description asks for them.'
  const rules = [
    'MUST-FOLLOW RULES (these win over anything above):',
    '- Output one flat, full-bleed PORTRAIT (2:3) wrapping paper design that fills the entire image edge to edge. No mockups, wrapped presents, rolls, borders, frames, folds, watermarks or shadows around the overall design.',
    '- All four edges must continue seamlessly (top matches bottom, left matches right) so the design can repeat down a longer roll and side by side.',
    `- ${nameRule}`,
    '- Original characters only — no trademarked or copyrighted characters. Absolutely NO real brand names, logos, wordmarks or emblems anywhere: cups, drinks, clothing, shoes, bags, phones and packaging are drawn plain or with simple original patterns. Family-friendly and age-appropriate.',
    background && `- Background color: ${background.toLowerCase()}.`,
  ].filter(Boolean).join('\n')

  let brief
  if (mode === 'describe') {
    const theirs = label ? description.replace(/\bNAME\b/g, label) : withoutNamePlaceholder(description)
    brief = `Create personalized gift wrapping paper artwork from the customer's description below. Their description decides the style, characters, colors, layout and density — follow it closely and completely.\n\nCUSTOMER'S DESCRIPTION:\n${theirs}`
    if (photo) brief += `\n\nTHEIR PHOTO: Feature the person from the attached photo in the design, the way the description asks (outfits, poses, how often). ${photoStyle === 'cutout'
      ? 'Show them as REAL PHOTO cut-outs: background fully removed, their face and features kept exactly as in the photo, at different sizes among the illustrations.'
      : 'Draw them as illustrated characters in the design\'s art style, keeping their skin tone, face shape, hair style and hair color recognizable.'} No frames or circles around them.`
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
    brief = `Recreate the attached wrapping paper design as one full-bleed portrait sheet — the same characters, outfits, clipart, colors, background, density and art style, as closely as possible. ${label ? `The only change: every name or word in it becomes "${label}" ${lettering[0] === 'auto' ? 'in the same lettering style' : lettering[3]}.` : 'The only change: remove every name, word, letter and number from it.'}`
  }
  let out
  try {
    out = await generateWrapImage({ prompt: `${brief}\n\n${rules}`, images, budgetMs: TIME_BUDGET_MS })
  } catch (e) {
    throw new HttpError(e.status === 429 ? 429 : e.status === 504 ? 504 : e.status === 422 ? 422 : 502,
      e.status === 429 ? 'The design assistant is busy — try again in a minute'
        : e.status === 504 ? 'That design took too long — please try again'
        : e.status === 422 ? 'The design assistant couldn’t make that one — try describing it a little differently'
        : 'The design assistant isn’t responding right now — try again shortly')
  }

  // Clean art → private storage (for her print file); the customer only sees the watermarked preview.
  let stored
  try { stored = await storeWrapArt(supabase, out.buf, out.mime) } catch (e) { console.error('wrap art store failed:', e.message); throw new HttpError(500, 'Your design couldn’t be saved — please try again') }
  const url = stored.preview
  const summary = (sample ? `Her design: ${sample.name}` : [themes.join(', '), description.slice(0, 1000)].filter(Boolean).join(' — ') || 'From their photo')
    + (label && lettering[0] !== 'auto' ? ` · ${lettering[1]} lettering` : '')
  const { data: row, error } = await supabase.from('wrap_designs')
    .insert({ image_url: url, file_path: stored.file, prompt: summary, ip_hash: ipHash, name: label || null, photo_url: photo, photo_style: photo ? photoStyle : null }).select('id').single()
  if (error) throw new HttpError(500, /name|photo|file_path/.test(error.message) ? 'The design assistant is being set up — please try again soon' : error.message)
  return res.status(200).json({ id: row.id, url, prompt: summary, name: label, font: lettering[0], photo, photoStyle: photo ? photoStyle : null, triesLeft: isAdmin ? null : Math.max(0, wrap.tries - used - 1) })
}

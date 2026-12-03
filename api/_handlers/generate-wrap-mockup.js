import sharp from 'sharp'
import { db, requireMethod, HttpError } from '../_lib/core.js'
import { generateWrapImage, hasWrapEngine } from '../_lib/wrapImage.js'
import { WRAP_BUCKET } from '../_lib/wrapFiles.js'

// "On a gift" photo for the gift wrap page (public): the design assistant photographs a gift box wrapped in a
// design it made (wrap_designs row) — a styled photo, not the print (the Full sheet view is the exact print).
// POST { id } → { url }. Made once per design and kept in order-files/wrap-mockup/<id>.jpg, so asking again is free.
// Small (900 px) JPEG: the design on a box in perspective can't be printed from it.
const TIME_BUDGET_MS = 240000
const PHOTO_W = 900

export default async function handler(req, res) {
  requireMethod(req, 'POST')
  const id = String(req.body?.id || '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Pick a design first')
  const supabase = db()
  const path = `wrap-mockup/${id}.jpg`
  const url = supabase.storage.from('order-files').getPublicUrl(path).data.publicUrl

  const { data: found } = await supabase.storage.from('order-files').list('wrap-mockup', { search: `${id}.jpg`, limit: 1 })
  if (found?.some(f => f.name === `${id}.jpg`)) return res.status(200).json({ url })

  if (!hasWrapEngine()) throw new HttpError(503, 'The gift photo isn’t available right now')
  const { data: row } = await supabase.from('wrap_designs').select('id, file_path, image_url, created_at').eq('id', id).maybeSingle()
  if (!row) throw new HttpError(404, 'That design couldn’t be found — please create it again')
  // Only fresh designs (keeps the image bill tied to people actually designing right now).
  if (Date.now() - new Date(row.created_at).getTime() > 2 * 86400000) throw new HttpError(410, 'Make a new version to see it on a gift')

  // The clean art when we have it (sharper result), else the preview.
  let buf
  if (row.file_path) {
    const { data: file } = await supabase.storage.from(WRAP_BUCKET).download(row.file_path)
    if (file) buf = Buffer.from(await file.arrayBuffer())
  }
  if (!buf) { const r = await fetch(row.image_url).catch(() => null); if (r?.ok) buf = Buffer.from(await r.arrayBuffer()) }
  if (!buf) throw new HttpError(502, 'That design couldn’t be loaded — please try again')
  const input = await sharp(buf).resize({ width: 1024, withoutEnlargement: true }).png().toBuffer()

  const prompt = [
    'A professional, photorealistic product photograph: a rectangular gift box neatly wrapped in the wrapping paper from the attached image, finished with a satin ribbon and a big bow in a color that complements the paper, and a roll of the same wrapping paper lying in front of it, partly unrolled.',
    'The printed design on the paper must match the attached design exactly — the same characters, faces, colors, lettering and layout — printed at a realistic wrapping-paper scale and following the box\'s folds and perspective, with crisp creased edges and a soft satin sheen.',
    'Setting: a warm, cozy holiday studio scene on a wooden tabletop, soft golden bokeh lights in the background, a few pine sprigs, soft natural light, shallow depth of field. Landscape composition with the gift as the hero.',
    'Do not add any other text, logos, labels or watermarks, and do not change the design.',
  ].join(' ')

  let out
  try {
    out = await generateWrapImage({ prompt, images: [{ buf: input, mime: 'image/png', caption: 'THE WRAPPING PAPER DESIGN' }], budgetMs: TIME_BUDGET_MS, shape: 'landscape', quality: 'medium' })
  } catch (e) {
    throw new HttpError(e.status === 429 ? 429 : 502, 'The gift photo couldn’t be made right now — your design is ready in “Full sheet”')
  }
  const jpg = await sharp(out.buf).resize({ width: PHOTO_W, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()
  const { error } = await supabase.storage.from('order-files').upload(path, jpg, { contentType: 'image/jpeg', upsert: true })
  if (error) throw new HttpError(500, error.message)
  return res.status(200).json({ url })
}

import { db, requireMethod, requireAdmin, HttpError } from '../_lib/core.js'
import { WRAP_BUCKET, makePreview } from '../_lib/wrapFiles.js'
import { wrapFilePath } from '../../src/lib/giftWrap.js'

// Admin: after she uploads a clean, name-free print tile to the private wrap-files bucket (Shop → Gift wrap),
// make the watermarked copy customers see. POST { path: 'tiles/…' } → { preview } (public URL).
export default async function handler(req, res) {
  requireMethod(req, 'POST')
  await requireAdmin(req)
  const path = wrapFilePath(req.body?.path)
  if (!path.startsWith('tiles/')) throw new HttpError(400, 'Upload the tile first')
  const supabase = db()
  const { data: file, error } = await supabase.storage.from(WRAP_BUCKET).download(path)
  if (error || !file) throw new HttpError(404, 'That tile couldn’t be found — upload it again')
  const out = await makePreview(Buffer.from(await file.arrayBuffer()))
  const previewPath = `wrap-preview/tile-${path.split('/').pop().replace(/\.\w+$/, '')}.jpg`
  const { error: upErr } = await supabase.storage.from('order-files').upload(previewPath, out, { contentType: 'image/jpeg', upsert: true })
  if (upErr) throw new HttpError(500, upErr.message)
  return res.status(200).json({ preview: supabase.storage.from('order-files').getPublicUrl(previewPath).data.publicUrl })
}

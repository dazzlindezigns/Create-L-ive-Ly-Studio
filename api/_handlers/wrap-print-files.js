import { db, requireMethod, requireAdmin, HttpError } from '../_lib/core.js'
import { WRAP_BUCKET } from '../_lib/wrapFiles.js'
import { wrapItems, wrapFilePath } from '../../src/lib/giftWrap.js'

// Admin: the CLEAN (unwatermarked) design file for each gift wrap design on an order, as short-lived signed links.
// Customers only ever saw the watermarked preview (order-files/wrap-preview/…); she prints from the private copy.
// Finds it from the order's artFile, else from our records (the wrap_designs row, its preview URL, or her print
// tile), and saves any path it had to look up back onto the order so it's there next time.
// POST { orderId } → { files: [{ url, path } | null] } (one per design, same order as wrapItems()).
const isPreview = (u) => typeof u === 'string' && /\/wrap-preview\//.test(u)

export default async function handler(req, res) {
  requireMethod(req, 'POST')
  await requireAdmin(req)
  const supabase = db()
  const id = String(req.body?.orderId || '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Missing order')
  const { data: order, error } = await supabase.from('orders').select('id, wrap_design').eq('id', id).maybeSingle()
  if (error) throw new HttpError(500, error.message)
  if (!order?.wrap_design) throw new HttpError(404, 'This order has no gift wrap')
  const items = wrapItems(order)

  let samples = null
  const sampleTiles = async () => {
    if (!samples) {
      const { data } = await supabase.from('settings').select('value').eq('key', 'gift_wrap').maybeSingle()
      samples = Array.isArray(data?.value?.samples) ? data.value.samples : []
    }
    return samples
  }
  const exists = async (path) => !!path && !(await supabase.storage.from(WRAP_BUCKET).createSignedUrl(path, 60)).error

  let repaired = false
  const files = []
  for (const d of items) {
    let path = wrapFilePath(d.artFile)
    if (!path && d.artId) {
      const { data } = await supabase.from('wrap_designs').select('file_path').eq('id', d.artId).maybeSingle()
      path = wrapFilePath(data?.file_path)
    }
    if (!path && d.art) {
      const { data } = await supabase.from('wrap_designs').select('file_path').eq('image_url', d.art).limit(1)
      path = wrapFilePath(data?.[0]?.file_path)
    }
    if (!path && isPreview(d.art)) {
      // Her print tiles: the preview was made from tiles/<name>; design assistant art: art/<same id>.
      const tile = (await sampleTiles()).find(x => x.print === d.art)
      path = wrapFilePath(tile?.printFile)
      const name = d.art.split('/wrap-preview/')[1]?.split('?')[0]?.replace(/\.jpg$/, '') || ''
      if (!path && /^[\w-]+$/.test(name)) {
        for (const p of name.startsWith('tile-') ? ['png', 'jpg', 'webp'].map(e => `tiles/${name.slice(5)}.${e}`) : ['png', 'jpg', 'webp'].map(e => `art/${name}.${e}`)) {
          if (await exists(p)) { path = p; break }
        }
      }
    }
    if (path && path !== d.artFile) { d.artFile = path; repaired = true }
    if (!path) { files.push(null); continue }
    const { data: signed, error: e } = await supabase.storage.from(WRAP_BUCKET).createSignedUrl(path, 3600)
    files.push(e || !signed?.signedUrl ? null : { url: signed.signedUrl, path })
  }
  if (repaired) {
    const value = Array.isArray(order.wrap_design) ? items : items[0]
    await supabase.from('orders').update({ wrap_design: value }).eq('id', order.id)
  }
  res.setHeader('Cache-Control', 'no-store')
  return res.status(200).json({ files })
}

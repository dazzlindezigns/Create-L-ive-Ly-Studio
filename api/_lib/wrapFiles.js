import fs from 'fs'
import crypto from 'crypto'
import sharp from 'sharp'
import opentype from 'opentype.js'
import { BRAND } from '../../src/brand.js'

// Custom Gift Wrap files. The clean, full-size art (what she prints) goes in the PRIVATE `wrap-files` bucket;
// customers only ever get a smaller, watermarked copy (public `order-files/wrap-preview/`), so a design can't be
// saved from the page and printed somewhere else. The order page signs a link to the clean file for her.
export const WRAP_BUCKET = 'wrap-files'
const PREVIEW_W = 820 // px wide: enough for the gift-box / full-sheet / close-up previews, too small to print well

// The watermark is drawn as outlines from a bundled font (Montserrat, OFL), not SVG text: Vercel's servers have
// no system fonts, so text would come out blank.
let font = null
const loadFont = () => {
  if (!font) {
    const buf = fs.readFileSync(new URL('./fonts/montserrat-800.woff', import.meta.url))
    font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length))
  }
  return font
}

// A repeating diagonal "BRAND · PREVIEW" across the whole picture: white letters with a dark edge, see-through
// enough to judge the design, impossible to crop or paint out cleanly.
export function watermarkSvg(w, h) {
  const f = loadFont()
  const size = Math.max(14, Math.round(w / 22))
  const text = `${BRAND.name}  ·  PREVIEW`
  const path = f.getPath(text, 0, 0, size)
  const bb = path.getBoundingBox()
  const tw = bb.x2 - bb.x1
  const stepX = tw + size * 2.5
  const stepY = size * 4.2
  const diag = Math.hypot(w, h)
  const uses = []
  for (let r = 0, y = -diag; y < diag; r++, y += stepY) {
    for (let x = -diag + (r % 2) * stepX / 2; x < diag; x += stepX) uses.push(`<use href="#wm" x="${x.toFixed(1)}" y="${y.toFixed(1)}"/>`)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
<defs><path id="wm" d="${path.toPathData(1)}"/></defs>
<g transform="translate(${w / 2} ${h / 2}) rotate(-28)" fill="#FFFFFF" fill-opacity="0.42" stroke="#2B2B2B" stroke-opacity="0.32" stroke-width="${(size / 18).toFixed(2)}" stroke-linejoin="round">${uses.join('')}</g>
</svg>`
}

// Smaller, watermarked JPEG of a design for customers.
export async function makePreview(buf) {
  const img = sharp(buf).rotate().resize({ width: PREVIEW_W, withoutEnlargement: true }).flatten({ background: '#FFFFFF' })
  const small = await img.png().toBuffer({ resolveWithObject: true })
  const { width, height } = small.info
  return sharp(small.data).composite([{ input: Buffer.from(watermarkSvg(width, height)), top: 0, left: 0 }]).jpeg({ quality: 80 }).toBuffer()
}

// Saves the clean art privately and a watermarked preview publicly. Returns { file, preview } — `file` is the
// private path (wrap-files bucket), `preview` the public URL customers see.
export async function storeWrapArt(supabase, buf, mime, folder = 'art') {
  const id = `${Date.now()}-${crypto.randomUUID()}`
  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png'
  const file = `${folder}/${id}.${ext}`
  const { error: e1 } = await supabase.storage.from(WRAP_BUCKET).upload(file, buf, { contentType: mime || 'image/png' })
  if (e1) throw new Error(/bucket/i.test(e1.message) ? 'wrap-files bucket missing — run the gift wrap protection migration' : e1.message)
  const previewPath = `wrap-preview/${id}.jpg`
  const { error: e2 } = await supabase.storage.from('order-files').upload(previewPath, await makePreview(buf), { contentType: 'image/jpeg' })
  if (e2) throw new Error(e2.message)
  return { file, preview: supabase.storage.from('order-files').getPublicUrl(previewPath).data.publicUrl }
}

export const isWrapFile = (v) => typeof v === 'string' && /^(art|tiles)\/[\w.-]+\.(png|jpg|webp)$/.test(v)

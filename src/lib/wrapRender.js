// Draws Custom Gift Wrap from a design recipe (src/lib/giftWrap.js). Browser only (canvas).
// The SAME functions make the customer's preview and her print file, so what they approve is what prints:
//   one square repeat tile = background color → design art → their photo (two round cut-outs) → their name,
//   and the sheet is that tile repeated every `scale` inches across the paper size.
// Items that cross a tile edge are drawn on every side so the repeat has no seams.
import { COLORS, GIFT_WRAP } from '../brand.js'
import { scaleInches, sizeOf } from './giftWrap.js'

export const bgHex = (name) => GIFT_WRAP.backgrounds.find(([n]) => n === name)?.[1] || '#FFFFFF'
const isDark = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 140 }

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    if (!src) return resolve(null)
    const img = new Image()
    if (!src.startsWith('blob:') && !src.startsWith('data:')) img.crossOrigin = 'anonymous' // keeps the canvas exportable
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('A design image could not be loaded'))
    img.src = src
  })
}

// Images used by a recipe. `photoSrc` lets the page use the local file while it uploads.
export async function loadDesignImages(d, { photoSrc } = {}) {
  const [art, photo] = await Promise.all([loadImage(d.art), loadImage(photoSrc || d.photo)])
  return { art, photo }
}

export async function loadFonts() {
  try { await Promise.all(GIFT_WRAP.fonts.map(([, , f]) => document.fonts?.load(f.replace('{px}', 40)))) } catch { /* system fallback */ }
}

const cover = (g, img, x, y, w, h) => {
  const sc = Math.max(w / img.naturalWidth, h / img.naturalHeight)
  g.drawImage(img, x + (w - img.naturalWidth * sc) / 2, y + (h - img.naturalHeight * sc) / 2, img.naturalWidth * sc, img.naturalHeight * sc)
}
const everywhere = (S, fn) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) fn(dx, dy) }

// One square tile, S pixels wide.
export function drawTile(d, imgs, S) {
  const c = document.createElement('canvas'); c.width = S; c.height = S
  const g = c.getContext('2d')
  const bg = bgHex(d.background)
  g.fillStyle = bg; g.fillRect(0, 0, S, S)
  if (imgs.art) cover(g, imgs.art, 0, 0, S, S)

  const spots = imgs.photo ? [[0.25, 0.25], [0.75, 0.75]] : []
  const names = imgs.photo ? [[0.75, 0.27], [0.25, 0.77]] : [[0.25, 0.27], [0.75, 0.77]]
  for (const [fx, fy] of spots) everywhere(S, (dx, dy) => {
    const cx = fx * S + dx, cy = fy * S + dy, r = 0.16 * S
    g.save()
    g.shadowColor = 'rgba(0,0,0,0.22)'; g.shadowBlur = 0.025 * S; g.shadowOffsetY = 0.008 * S
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(cx, cy, r + 0.014 * S, 0, Math.PI * 2); g.fill()
    g.restore()
    g.save(); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.clip()
    cover(g, imgs.photo, cx - r, cy - r, r * 2, r * 2)
    g.restore()
  })

  if (d.name) {
    const font = (GIFT_WRAP.fonts.find(([k]) => k === d.font) || GIFT_WRAP.fonts[0])[2]
    const fill = d.ink && d.ink !== 'auto' ? bgHex(d.ink) : !imgs.art && isDark(bg) ? '#FFFFFF' : COLORS.secondary
    const stroke = isDark(fill) ? '#FFFFFF' : COLORS.dark
    let px = 0.11 * S
    const set = (p) => { g.font = font.replace('{px}', Math.round(p)) }
    set(px)
    while (g.measureText(d.name).width > 0.44 * S && px > 0.035 * S) { px *= 0.94; set(px) }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'
    const line = (txt, x, y, p) => {
      set(p)
      // An outline keeps the name readable over busy art (and looks like a printed sticker on plain paper).
      if (imgs.art || imgs.photo) { g.strokeStyle = stroke; g.lineWidth = p * 0.16; g.strokeText(txt, x, y) }
      g.fillStyle = fill; g.fillText(txt, x, y)
    }
    for (const [fx, fy] of names) everywhere(S, (dx, dy) => {
      const x = fx * S + dx, y = fy * S + dy
      line(d.name, x, d.age ? y - px * 0.35 : y, px)
      if (d.age) line(d.age, x, y + px * 0.75, px * 0.7)
    })
  }
  return c
}

// The whole sheet at `dpi`: its exact paper size with the tile repeated every `scale` inches.
export function drawSheet(d, imgs, dpi) {
  const size = sizeOf(d.size) || GIFT_WRAP.sizes[0]
  const [wIn, hIn] = size.inches
  const tilePx = Math.round(scaleInches(d.scale) * dpi)
  const c = document.createElement('canvas'); c.width = Math.round(wIn * dpi); c.height = Math.round(hIn * dpi)
  const g = c.getContext('2d')
  g.fillStyle = g.createPattern(drawTile(d, imgs, tilePx), 'repeat'); g.fillRect(0, 0, c.width, c.height)
  return c
}

// Print file for her: the full sheet as a high-quality JPEG blob (falls back to a lower dpi if the device can't hold it).
export async function printFile(d, imgs, dpi = GIFT_WRAP.printDpi) {
  for (const tryDpi of [dpi, Math.round(dpi * 0.75), Math.round(dpi * 0.5)]) {
    try {
      const c = drawSheet(d, imgs, tryDpi)
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95))
      if (blob) return { blob, dpi: tryDpi, width: c.width, height: c.height }
    } catch { /* too big for this device: try smaller */ }
  }
  throw new Error('This device couldn’t build the print file — try on a computer')
}

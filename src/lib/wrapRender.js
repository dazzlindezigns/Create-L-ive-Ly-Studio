// Draws Custom Gift Wrap from a design recipe (src/lib/giftWrap.js). Browser only (canvas).
// The SAME functions make the customer's preview and her print file, so what they approve is what prints:
//   one repeat (see drawTile) laid across the paper size. Two layouts:
//   'sheet' — design assistant art is one portrait design the full width of the paper (like a single printed
//             sheet), repeated down the length only when the paper is longer than the art (2 × 6 ft);
//   'tile'  — her name-free print tile, a square repeated every `scale` inches.
import { COLORS, GIFT_WRAP } from '../brand.js'
import { scaleInches, sizeOf, typesetFont, sheetAcross } from './giftWrap.js'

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

// Images used by a recipe (the photo isn't drawn: it lives inside the art as cut-out characters).
export async function loadDesignImages(d) {
  return { art: await loadImage(d.art) }
}

export async function loadFonts() {
  try { await Promise.all(GIFT_WRAP.fonts.filter(([, , f]) => f).map(([, , f]) => document.fonts?.load(f.replace('{px}', 40)))) } catch { /* system fallback */ }
}

const cover = (g, img, x, y, w, h) => {
  const sc = Math.max(w / img.naturalWidth, h / img.naturalHeight)
  g.drawImage(img, x + (w - img.naturalWidth * sc) / 2, y + (h - img.naturalHeight * sc) / 2, img.naturalWidth * sc, img.naturalHeight * sc)
}
const everywhere = (W, H, fn) => { for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) fn(dx, dy) }

// The repeat's size in inches: [width, height].
export function tileInches(d, imgs) {
  const sheetW = (sizeOf(d.size) || GIFT_WRAP.sizes[0]).inches[0]
  // Sheet art: the paper width divided by how many copies go across (sheetScale; 'full' = 1, older orders too).
  if (d.layout === 'sheet' && imgs.art) { const w = sheetW / sheetAcross(d.sheetScale); return [w, w * imgs.art.naturalHeight / imgs.art.naturalWidth] }
  const s = scaleInches(d.scale)
  return [s, s]
}

// One repeat, W pixels wide (its height follows tileInches): background → design art (which already holds the
// characters and, in "drawn into the design" mode, the name) → our typeset name when the customer chose exact
// lettering (or there's no art: a simple name pattern).
export function drawTile(d, imgs, W) {
  const [wIn, hIn] = tileInches(d, imgs)
  const H = Math.round(W * hIn / wIn)
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')
  const bg = bgHex(d.background)
  g.fillStyle = bg; g.fillRect(0, 0, W, H)
  if (imgs.art) cover(g, imgs.art, 0, 0, W, H)

  const typeset = d.name && (!imgs.art || d.nameMode === 'typeset')
  if (typeset) {
    const font = typesetFont(d.font)[2]
    const fill = d.ink && d.ink !== 'auto' ? bgHex(d.ink) : !imgs.art && isDark(bg) ? '#FFFFFF' : COLORS.secondary
    const outline = isDark(fill) ? '#FFFFFF' : COLORS.dark
    // Names sit in ~9 in wide cells (two per cell, staggered rows ~2.25 in apart), so the lettering is the
    // same real size whatever the repeat's size.
    const cols = Math.max(1, Math.round(wIn / 9))
    const rows = Math.max(2, Math.round(hIn / 2.25 / 2) * 2)
    const cell = W / cols
    let px = 0.1 * cell
    const set = (p) => { g.font = font.replace('{px}', Math.round(p)) }
    set(px)
    while (g.measureText(d.name).width > 0.42 * cell && px > 0.035 * cell) { px *= 0.94; set(px) }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'
    // Bold "sticker" lettering like her samples: thick outline with a soft drop shadow.
    const line = (txt, x, y, p) => {
      set(p)
      g.save(); g.shadowColor = 'rgba(0,0,0,0.25)'; g.shadowBlur = p * 0.12; g.shadowOffsetY = p * 0.06
      g.strokeStyle = outline; g.lineWidth = p * 0.22; g.strokeText(txt, x, y); g.restore()
      g.fillStyle = fill; g.fillText(txt, x, y)
    }
    // Drawn on every side so names crossing an edge repeat seamlessly.
    const spots = []
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) spots.push([(k + (r % 2 ? 0.75 : 0.25)) * cell, (r + 0.5) * H / rows])
    for (const [sx, sy] of spots) everywhere(W, H, (dx, dy) => {
      const x = sx + dx, y = sy + dy
      line(d.name, x, d.age ? y - px * 0.3 : y, px)
      if (d.age) line(d.age, x, y + px * 0.7, px * 0.65)
    })
  }
  return c
}

// The whole sheet at `dpi`: its exact paper size with the repeat laid across it.
export function drawSheet(d, imgs, dpi) {
  const size = sizeOf(d.size) || GIFT_WRAP.sizes[0]
  const [wIn, hIn] = size.inches
  const c = document.createElement('canvas'); c.width = Math.round(wIn * dpi); c.height = Math.round(hIn * dpi)
  const g = c.getContext('2d')
  g.fillStyle = g.createPattern(drawTile(d, imgs, Math.round(tileInches(d, imgs)[0] * dpi)), 'repeat'); g.fillRect(0, 0, c.width, c.height)
  return c
}

// How sharp the design art prints: its pixels per inch at the paper's width (null when there's no art).
export function artDpi(d, imgs) {
  if (!imgs.art) return null
  return Math.round(imgs.art.naturalWidth / tileInches(d, imgs)[0])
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

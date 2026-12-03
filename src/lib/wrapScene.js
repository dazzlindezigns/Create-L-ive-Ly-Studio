// "On a gift" preview: a product-photo style scene drawn on canvas — soft background lights, a table, a gift box
// wrapped in the customer's exact pattern (at its real size in inches), satin ribbon and bow, and a roll of the
// paper in front. Only the box/roll lighting is added on top: the pattern itself is the same tile as the print file.
// Browser only.

const BOX = { w: 12, h: 6, d: 8 } // inches
const P = 52 // px per inch on the front face
const W = 1200, H = 800
// Scene colors (not brand colors): warm studio backdrop, wooden table, gold satin.
const C = {
  wallTop: '#E4CFB6', wallBottom: '#C9AE8E', tableTop: '#E8D8C3', tableBottom: '#CDB495',
  bokeh: ['255,214,150', '255,236,200', '255,196,120'],
  satin: ['#9C7326', '#E9C97A', '#FFF1C9', '#D2A847', '#8A6420'], satinEdge: '#7A5818',
  tube: '#C9A57A', tubeDark: '#8C6B45', paperEdge: '#F7F3EC',
}

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

let noise = null
function noisePattern(g) {
  if (!noise) {
    noise = document.createElement('canvas'); noise.width = noise.height = 128
    const n = noise.getContext('2d'), d = n.createImageData(128, 128), r = rng(7)
    for (let i = 0; i < d.data.length; i += 4) { const v = 110 + r() * 60; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255 }
    n.putImageData(d, 0, 0)
  }
  return g.createPattern(noise, 'repeat')
}

// Draw `fn` in a face's own inch coordinates: origin o, U = px per inch along its width, V = along its height.
function inFace(g, o, U, V, fn) {
  g.save(); g.setTransform(U[0], U[1], V[0], V[1], o[0], o[1]); fn(); g.restore()
}

function satinBand(g, x, y, w, h, vertical) {
  const gr = vertical ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y, 0, y + h)
  C.satin.forEach((c, i) => gr.addColorStop(i / (C.satin.length - 1), c))
  g.fillStyle = gr; g.fillRect(x, y, w, h)
}

// One wrapped face: pattern at real size, then light, paper texture and a soft edge highlight.
function paperFace(g, o, U, V, wIn, hIn, pattern, tilePxPerIn, light) {
  inFace(g, o, U, V, () => {
    g.beginPath(); g.rect(0, 0, wIn, hIn); g.clip()
    pattern.setTransform(new DOMMatrix([1 / tilePxPerIn, 0, 0, 1 / tilePxPerIn, 0, 0]))
    g.fillStyle = pattern; g.fillRect(0, 0, wIn, hIn)
    light(wIn, hIn)
    g.globalAlpha = 0.07; g.globalCompositeOperation = 'overlay'
    const np = noisePattern(g); np.setTransform(new DOMMatrix([1 / 30, 0, 0, 1 / 30, 0, 0])); g.fillStyle = np; g.fillRect(0, 0, wIn, hIn)
  })
}

export function drawGiftScene({ tile, tileIn }) {
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')
  const r = rng(42)
  const tilePxPerIn = tile.width / tileIn
  const pattern = () => g.createPattern(tile, 'repeat')

  // Backdrop: warm wall with out-of-focus lights, then the table.
  const tableY = 440
  let gr = g.createLinearGradient(0, 0, 0, tableY); gr.addColorStop(0, C.wallTop); gr.addColorStop(1, C.wallBottom)
  g.fillStyle = gr; g.fillRect(0, 0, W, tableY)
  g.save(); g.filter = 'blur(14px)'
  for (let i = 0; i < 26; i++) {
    const x = r() < 0.55 ? r() * 360 : 900 + r() * 300, y = 10 + r() * 330, rad = 16 + r() * 44
    g.fillStyle = `rgba(${C.bokeh[i % 3]},${0.35 + r() * 0.45})`; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill()
  }
  g.restore()
  gr = g.createLinearGradient(0, tableY, 0, H); gr.addColorStop(0, C.tableTop); gr.addColorStop(1, C.tableBottom)
  g.fillStyle = gr; g.fillRect(0, tableY, W, H - tableY)
  gr = g.createLinearGradient(0, tableY - 10, 0, tableY + 26); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(60,40,20,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = gr; g.fillRect(0, tableY - 10, W, 36)

  // Box geometry (3/4 view: front, right side and top).
  const U = [0.97 * P, -0.07 * P]   // along the width
  const V = [0, P]                  // down the height
  const D = [0.5 * P, -0.36 * P]    // into the depth (up and to the right)
  const A = [205, 725]              // front bottom-left corner on the table
  const T = [A[0] - V[0] * BOX.h, A[1] - V[1] * BOX.h] // front top-left
  const add = (p, v, k) => [p[0] + v[0] * k, p[1] + v[1] * k]
  const TR = add(T, U, BOX.w)       // front top-right

  // Contact shadow (light from the upper left).
  g.save(); g.filter = 'blur(22px)'; g.fillStyle = 'rgba(55,35,15,0.38)'
  g.beginPath(); g.moveTo(A[0] + 10, A[1] + 6); g.lineTo(add(A, U, BOX.w)[0] + 40, add(A, U, BOX.w)[1] + 10)
  const backR = add(add(A, U, BOX.w), D, BOX.d); g.lineTo(backR[0] + 60, backR[1] + 8); g.lineTo(add(A, D, BOX.d)[0] + 30, add(A, D, BOX.d)[1] + 4); g.closePath(); g.fill()
  g.restore()

  // Top face.
  paperFace(g, T, U, D, BOX.w, BOX.d, pattern(), tilePxPerIn, (w, h) => {
    const l = g.createLinearGradient(0, h, w, 0); l.addColorStop(0, 'rgba(255,255,255,0.22)'); l.addColorStop(0.6, 'rgba(255,255,255,0.06)'); l.addColorStop(1, 'rgba(0,0,0,0.04)')
    g.fillStyle = l; g.fillRect(0, 0, w, h)
  })
  // Front face.
  paperFace(g, T, U, V, BOX.w, BOX.h, pattern(), tilePxPerIn, (w, h) => {
    let l = g.createLinearGradient(0, 0, 0, h); l.addColorStop(0, 'rgba(255,255,255,0.06)'); l.addColorStop(1, 'rgba(0,0,0,0.16)')
    g.fillStyle = l; g.fillRect(0, 0, w, h)
    l = g.createLinearGradient(0, 0, w, h * 0.6); l.addColorStop(0, 'rgba(255,255,255,0.0)'); l.addColorStop(0.28, 'rgba(255,255,255,0.16)'); l.addColorStop(0.42, 'rgba(255,255,255,0.0)')
    g.fillStyle = l; g.fillRect(0, 0, w, h)
  })
  // Right side, with the folded paper ends like a real wrapped box.
  paperFace(g, TR, D, V, BOX.d, BOX.h, pattern(), tilePxPerIn, (w, h) => {
    const l = g.createLinearGradient(0, 0, w, 0); l.addColorStop(0, 'rgba(0,0,0,0.26)'); l.addColorStop(1, 'rgba(0,0,0,0.38)')
    g.fillStyle = l; g.fillRect(0, 0, w, h)
    g.lineWidth = 0.05; g.strokeStyle = 'rgba(255,255,255,0.35)'
    g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 6; g.shadowOffsetY = 2
    g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.5, h * 0.42); g.lineTo(w, 0); g.stroke() // top flap folded down
    g.beginPath(); g.moveTo(0.2, h * 0.62); g.lineTo(w - 0.2, h * 0.62); g.stroke() // bottom flap folded up
  })
  // Crisp edges where the paper turns over the box corners.
  g.save(); g.lineCap = 'round'
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2
  g.beginPath(); g.moveTo(...T); g.lineTo(...TR); g.stroke()
  g.strokeStyle = 'rgba(255,255,255,0.3)'; g.beginPath(); g.moveTo(...TR); g.lineTo(...add(TR, V, BOX.h)); g.stroke()
  g.beginPath(); g.moveTo(...TR); g.lineTo(...add(TR, D, BOX.d)); g.stroke()
  g.restore()

  // Satin ribbon: around the box at 62% of the width, and across the top at half the depth.
  const RX = BOX.w * 0.62, RW = 1.15
  inFace(g, T, U, V, () => satinBand(g, RX - RW / 2, 0, RW, BOX.h, true))
  inFace(g, T, U, D, () => { satinBand(g, RX - RW / 2, 0, RW, BOX.d, true); satinBand(g, 0, BOX.d / 2 - RW / 2, BOX.w, RW, false) })
  inFace(g, TR, D, V, () => satinBand(g, BOX.d / 2 - RW / 2, 0, RW, BOX.h, true))
  // Shade the ribbon on the side and front like the paper.
  inFace(g, TR, D, V, () => { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(BOX.d / 2 - RW / 2, 0, RW, BOX.h) })
  inFace(g, T, U, V, () => { const l = g.createLinearGradient(0, 0, 0, BOX.h); l.addColorStop(0, 'rgba(0,0,0,0)'); l.addColorStop(1, 'rgba(0,0,0,0.18)'); g.fillStyle = l; g.fillRect(RX - RW / 2, 0, RW, BOX.h) })

  // Bow where the ribbons cross on top.
  const K = add(add(T, U, RX), D, BOX.d / 2)
  drawBow(g, K[0], K[1] - 8, 1.55)

  // Roll of the same paper lying in front.
  drawRoll(g, { x: -20, y: 755, len: 600, rad: 56, angle: -0.05 }, pattern(), tilePxPerIn)

  // Gentle vignette, like a studio photo.
  gr = g.createRadialGradient(W / 2, H * 0.55, H * 0.35, W / 2, H * 0.55, H * 0.95)
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(40,25,10,0.28)')
  g.fillStyle = gr; g.fillRect(0, 0, W, H)
  return c
}

function satinFill(g, x0, y0, x1, y1) {
  const gr = g.createLinearGradient(x0, y0, x1, y1)
  C.satin.forEach((c, i) => gr.addColorStop(i / (C.satin.length - 1), c))
  return gr
}

function drawBow(g, x, y, k) {
  g.save(); g.translate(x, y); g.scale(k, k)
  g.shadowColor = 'rgba(40,25,5,0.45)'; g.shadowBlur = 18; g.shadowOffsetY = 10
  g.lineJoin = 'round'; g.strokeStyle = C.satinEdge; g.lineWidth = 1.6
  // tails
  for (const s of [-1, 1]) {
    g.fillStyle = satinFill(g, 0, 0, s * 60, 90)
    g.beginPath(); g.moveTo(-6 * s, 4); g.bezierCurveTo(s * 18, 30, s * 30, 60, s * 52, 96); g.lineTo(s * 62, 80); g.lineTo(s * 72, 100)
    g.bezierCurveTo(s * 46, 60, s * 28, 28, 8 * s, 2); g.closePath(); g.fill(); g.stroke()
  }
  // loops
  for (const s of [-1, 1]) {
    g.fillStyle = satinFill(g, s * 10, -60, s * 110, 20)
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(s * 30, -78, s * 120, -86, s * 118, -26); g.bezierCurveTo(s * 116, 8, s * 52, 14, 0, 0); g.closePath(); g.fill(); g.stroke()
    // inner fold shadow
    g.save(); g.shadowColor = 'transparent'; g.fillStyle = 'rgba(90,60,10,0.35)'
    g.beginPath(); g.moveTo(s * 6, -4); g.bezierCurveTo(s * 34, -46, s * 84, -52, s * 96, -26); g.bezierCurveTo(s * 70, -34, s * 34, -22, s * 6, -4); g.fill()
    g.fillStyle = 'rgba(255,248,225,0.55)'
    g.beginPath(); g.moveTo(s * 20, -40); g.bezierCurveTo(s * 50, -70, s * 92, -70, s * 104, -44); g.bezierCurveTo(s * 80, -58, s * 50, -56, s * 20, -40); g.fill()
    g.restore()
  }
  // knot
  g.fillStyle = satinFill(g, -16, -16, 16, 16)
  g.beginPath(); g.ellipse(0, -4, 18, 15, 0, 0, Math.PI * 2); g.fill(); g.stroke()
  g.shadowColor = 'transparent'; g.fillStyle = 'rgba(255,250,230,0.6)'; g.beginPath(); g.ellipse(-5, -9, 7, 4, -0.4, 0, Math.PI * 2); g.fill()
  g.restore()
}

function drawRoll(g, { x, y, len, rad, angle }, pattern, tilePxPerIn) {
  g.save()
  // shadow on the table
  g.save(); g.filter = 'blur(14px)'; g.fillStyle = 'rgba(55,35,15,0.4)'; g.translate(x, y); g.rotate(angle)
  g.beginPath(); g.ellipse(len / 2 + 18, rad * 0.95, len / 2 + 10, rad * 0.32, 0, 0, Math.PI * 2); g.fill(); g.restore()

  g.translate(x, y); g.rotate(angle)
  // body: the pattern, then cylinder shading top to bottom
  const pxPerIn = rad / 1.4 // a 2.8 in roll
  g.save(); g.beginPath(); g.rect(0, -rad, len, rad * 2); g.clip()
  pattern.setTransform(new DOMMatrix([pxPerIn / tilePxPerIn, 0, 0, pxPerIn / tilePxPerIn, 0, -rad]))
  g.fillStyle = pattern; g.fillRect(0, -rad, len, rad * 2)
  const sh = g.createLinearGradient(0, -rad, 0, rad)
  sh.addColorStop(0, 'rgba(0,0,0,0.42)'); sh.addColorStop(0.22, 'rgba(255,255,255,0.22)'); sh.addColorStop(0.36, 'rgba(255,255,255,0.05)')
  sh.addColorStop(0.75, 'rgba(0,0,0,0.18)'); sh.addColorStop(1, 'rgba(0,0,0,0.55)')
  g.fillStyle = sh; g.fillRect(0, -rad, len, rad * 2)
  g.restore()
  // the loose edge of the paper along the roll
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, rad * 0.55); g.lineTo(len, rad * 0.5); g.stroke()
  // end cap: rolled paper layers around the cardboard tube
  const ex = len, rx = rad * 0.36
  g.fillStyle = C.paperEdge; g.beginPath(); g.ellipse(ex, 0, rx, rad, 0, 0, Math.PI * 2); g.fill()
  g.strokeStyle = 'rgba(120,100,80,0.28)'; g.lineWidth = 1
  for (let k = 0.92; k > 0.5; k -= 0.07) { g.beginPath(); g.ellipse(ex, 0, rx * k, rad * k, 0, 0, Math.PI * 2); g.stroke() }
  g.fillStyle = C.tube; g.beginPath(); g.ellipse(ex, 0, rx * 0.5, rad * 0.5, 0, 0, Math.PI * 2); g.fill()
  g.fillStyle = C.tubeDark; g.beginPath(); g.ellipse(ex - rx * 0.06, 0, rx * 0.38, rad * 0.4, 0, 0, Math.PI * 2); g.fill()
  g.restore()
}

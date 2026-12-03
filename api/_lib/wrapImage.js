// Image engines for the gift wrap design assistant. Never named to customers.
//   OpenAI gpt-image (when OPENAI_API_KEY is set) — the polished, glossy illustration look (1024 × 1536 portrait);
//   Gemini (GEMINI_API_KEY) — the fallback, or the first choice with WRAP_DESIGN_ENGINE=gemini.
// generateWrapImage({ prompt, images: [{ buf, mime, caption }], budgetMs }) → { buf, mime, engine }
// Throws { status } errors (429 busy, 504 too slow, 502 other) when every engine failed.

// --- OpenAI: which gpt-image models this key can use, newest first (same idea as MakerQue's _openaiImage.js) ---
export function rankImageModels(ids) {
  const parsed = [...new Set(ids)].filter(id => /^gpt-image-\d/.test(id)).map(id => {
    const m = id.match(/^gpt-image-(\d+(?:\.\d+)?)/)
    return { id, v: Number(m[1]), mini: /mini/.test(id), dated: /\d{4}-\d{2}-\d{2}/.test(id) }
  })
  parsed.sort((a, b) => b.v - a.v || a.mini - b.mini || a.dated - b.dated || a.id.localeCompare(b.id))
  return parsed.map(p => p.id)
}
let cached = null
async function openaiModels(key) {
  const pinned = (process.env.OPENAI_IMAGE_MODEL || '').trim()
  if (!cached || Date.now() - cached.at > 10 * 60 * 1000) {
    try {
      const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } })
      cached = { at: Date.now(), ids: r.ok ? rankImageModels(((await r.json()).data || []).map(m => m.id)) : [] }
    } catch { cached = { at: Date.now(), ids: [] } }
  }
  const list = [...new Set([pinned, ...cached.ids].filter(Boolean))]
  return (list.length ? list : ['gpt-image-2']).slice(0, 3)
}
const modelGone = (status, err = {}) =>
  status === 404 || err.code === 'model_not_found' || /does not exist|not found|retired|deprecated|no longer (available|supported)/i.test(err.message || '')

class EngineError extends Error { constructor(status, msg) { super(msg); this.status = status } }

const withTimeout = async (ms, fn) => {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try { return await fn(ctl.signal) } catch (e) {
    if (e.name === 'AbortError') throw new EngineError(504, 'timed out')
    if (e instanceof EngineError) throw e
    throw new EngineError(502, e.message)
  } finally { clearTimeout(t) }
}

async function openai({ prompt, images, deadline, shape = 'portrait', quality: q }) {
  const key = process.env.OPENAI_API_KEY
  const quality = q || (['low', 'medium', 'high'].includes(process.env.OPENAI_IMAGE_QUALITY) ? process.env.OPENAI_IMAGE_QUALITY : 'high')
  const size = shape === 'landscape' ? '1536x1024' : '1024x1536'
  // Attached pictures are referred to by their order ("the first attached image is …").
  const ord = ['first', 'second', 'third', 'fourth']
  const full = images.length
    ? `${images.map((im, i) => `The ${ord[i]} attached image is ${im.caption}`).join(' ')}\n\n${prompt}`
    : prompt
  for (const model of await openaiModels(key)) {
    const left = deadline - Date.now()
    if (left < 15000) throw new EngineError(504, 'no time left')
    const r = await withTimeout(left, async (signal) => {
      let resp
      if (images.length) {
        const form = new FormData()
        form.append('model', model)
        form.append('prompt', full)
        form.append('size', size)
        form.append('quality', quality)
        form.append('n', '1')
        images.forEach((im, i) => form.append('image[]', new Blob([im.buf], { type: im.mime }), `image-${i}.${im.mime === 'image/png' ? 'png' : im.mime === 'image/webp' ? 'webp' : 'jpg'}`))
        resp = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', signal, headers: { Authorization: `Bearer ${key}` }, body: form })
      } else {
        resp = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST', signal,
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, prompt: full, size, quality, n: 1 }),
        })
      }
      return { status: resp.status, json: await resp.json().catch(() => ({})) }
    })
    const b64 = r.json?.data?.[0]?.b64_json
    if (r.status < 300 && b64) return { buf: Buffer.from(b64, 'base64'), mime: 'image/png', engine: model }
    console.error('OpenAI image error:', model, r.status, JSON.stringify(r.json?.error || r.json).slice(0, 400))
    if (r.status < 300) throw new EngineError(422, 'no image returned')
    if (!modelGone(r.status, r.json?.error)) throw new EngineError(r.status === 429 ? 429 : r.status === 400 ? 422 : 502, r.json?.error?.message || 'error')
  }
  throw new EngineError(502, 'no usable image model')
}

async function gemini({ prompt, images, deadline, shape = 'portrait' }) {
  const key = process.env.GEMINI_API_KEY
  const models = process.env.GEMINI_IMAGE_MODEL ? [process.env.GEMINI_IMAGE_MODEL, 'gemini-2.5-flash-image'] : ['gemini-3-pro-image-preview', 'gemini-2.5-flash-image']
  const size = process.env.GEMINI_IMAGE_SIZE || '2K'
  const parts = []
  for (const im of images) parts.push({ text: `${im.caption}:` }, { inlineData: { mimeType: im.mime, data: im.buf.toString('base64') } })
  parts.push({ text: prompt })
  let last = 502
  for (const model of models) {
    const left = deadline - Date.now()
    if (left < 8000) break
    const r = await withTimeout(left, async (signal) => {
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: shape === 'landscape' ? '3:2' : '2:3', ...(model.startsWith('gemini-2') ? {} : { imageSize: size }) } } }),
      })
      return { status: resp.status, json: await resp.json().catch(() => ({})) }
    })
    last = r.status
    if (r.status < 300) {
      const out = r.json.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data)?.inlineData
      if (!out) throw new EngineError(422, 'no image returned')
      return { buf: Buffer.from(out.data, 'base64'), mime: out.mimeType || 'image/png', engine: model }
    }
    console.error('Gemini error:', model, r.status, JSON.stringify(r.json).slice(0, 400))
    if (![400, 403, 404].includes(r.status)) break // busy / server trouble: don't retry on another model
  }
  throw new EngineError(last === 429 ? 429 : 502, 'gemini failed')
}

export const hasWrapEngine = () => !!(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY)

// shape: 'portrait' (2:3 designs) or 'landscape' (3:2 gift photos); quality overrides OPENAI_IMAGE_QUALITY.
export async function generateWrapImage({ prompt, images = [], budgetMs, shape, quality }) {
  const deadline = Date.now() + budgetMs
  const order = [process.env.OPENAI_API_KEY && 'openai', process.env.GEMINI_API_KEY && 'gemini'].filter(Boolean)
  if (process.env.WRAP_DESIGN_ENGINE === 'gemini') order.reverse()
  let err = new EngineError(503, 'no engine')
  for (const name of order) {
    try { return await (name === 'openai' ? openai : gemini)({ prompt, images, deadline, shape, quality }) } catch (e) {
      err = e
      console.error(`wrap design engine ${name} failed:`, e.status, e.message)
      if (e.status === 504) break // out of time: don't start another engine
    }
  }
  throw err
}

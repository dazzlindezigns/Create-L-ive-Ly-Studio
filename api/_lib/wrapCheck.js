import { HttpError } from './core.js'
import { storageUrlsOnly } from './validate.js'
import { designProblem } from '../../src/lib/giftWrap.js'

// One design from the cart, checked against our records: art the design assistant made (wrap_designs) or her own
// print tile; what it was made with (name, photo, clean file) comes from the record, never the browser.
export async function checkDesign(supabase, design, samples) {
  design.artFile = '' // the clean print file comes only from our records below
  // Only photos uploaded through this site's order-files bucket, and art the design assistant made, are accepted.
  design.photo = design.photo ? storageUrlsOnly([design.photo], 'order-files')?.[0] || '' : ''
  // Her starting design's own print tile (Shop → Gift wrap): printed as is, the name added in our lettering.
  const sample = design.path === 'style' && !design.artId ? samples.find(x => x.key === design.sample && x.print) : null
  if (sample) {
    if (design.art !== sample.print) throw new HttpError(400, 'That design couldn’t be found — please pick it again')
    Object.assign(design, { nameMode: 'typeset', artName: '', artPrompt: `Her design: ${sample.name}`, photo: '', layout: 'tile', artFile: sample.printFile || '' })
  } else if (design.art || design.artId) {
    const { data: art } = design.artId ? await supabase.from('wrap_designs').select('*').eq('id', design.artId).maybeSingle() : { data: null }
    if (!art || art.image_url !== design.art) throw new HttpError(400, 'That design couldn’t be found — please create it again')
    // What the art was actually made with comes from our record, not the browser.
    design.artPrompt = art.prompt || design.artPrompt
    design.artName = art.name || ''
    design.layout = 'sheet'
    design.artFile = art.file_path || '' // the clean, unwatermarked art (private); older designs only have image_url
    // The photo, too: only the one this art was made from (none if it wasn't made from a photo).
    design.photo = art.photo_url || ''
    if (art.photo_url) design.photoStyle = art.photo_style || design.photoStyle
  }
  const problem = designProblem(design)
  if (problem) throw new HttpError(400, problem)
  return design
}

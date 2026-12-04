import { db, requireMethod } from '../_lib/core.js'
import { visitorHash } from '../_lib/visitor.js'

// Public POST { id }: the customer added this design assistant design to their cart, so their NEXT design starts
// a fresh set of tries (generate-wrap-art counts tries from the latest carted_at). Only their own design, only once:
// re-adding the same design doesn't reset anything.
export default async function handler(req, res) {
  requireMethod(req, 'POST')
  const id = String(req.body?.id || '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(200).json({ ok: false })
  const { data, error } = await db().from('wrap_designs').update({ carted_at: new Date().toISOString() })
    .eq('id', id).eq('ip_hash', visitorHash(req)).is('carted_at', null).select('id')
  if (error) console.error('wrap-carted:', error.message)
  return res.status(200).json({ ok: !!data?.length })
}

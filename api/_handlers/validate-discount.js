import { requireMethod } from '../_lib/core.js'
import { findDiscount, discountAmount, scopeLabel } from '../_lib/pricing.js'
import { codeScope } from '../../src/lib/cart.js'

export default async function handler(req, res) {
  requireMethod(req, 'POST')
  const { code, subtotal } = req.body || {}
  const found = await findDiscount(code)
  if (found.error) return res.status(200).json({ valid: false, error: found.error })
  const d = found.row
  const scope = codeScope(d.applies_to)
  return res.status(200).json({
    valid: true,
    code: d.code,
    type: d.discount_type,
    value: Number(d.discount_value),
    minOrder: Number(d.min_order) || 0,
    // A code for selected items: the cart works out which lines it covers; the label says what it's for.
    appliesTo: scope,
    appliesLabel: scope ? await scopeLabel(scope) : null,
    discountAmount: discountAmount(d, Number(subtotal) || 0),
  })
}

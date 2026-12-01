import { db, requireMethod, HttpError } from '../_lib/core.js'
import { digitalFiles } from '../../src/lib/cart.js'
import { orderProducts, featuredIds, isNew } from '../../src/lib/shopOrder.js'

export default async function handler(req, res) {
  requireMethod(req, 'GET')
  const supabase = db()
  let query = supabase
    .from('products')
    .select('*')
    .eq('active', true)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (req.query.id) query = query.eq('id', req.query.id)

  const { data, error } = await query
  if (error) throw new HttpError(500, error.message)
  res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=300')
  // select('*') keeps the shop working whether or not the latest migration has run.
  // Strip the private download location (and anything admin-only) before it reaches the browser.
  // Star rating per product from visible reviews (skipped quietly if reviews aren't set up yet).
  const ratings = {}
  const { data: reviews } = await supabase.from('reviews').select('product_id, rating').eq('hidden', false)
  for (const r of reviews || []) (ratings[r.product_id] ||= []).push(r.rating)
  const rating = (id) => ratings[id] ? { avg: Math.round(ratings[id].reduce((s, n) => s + n, 0) / ratings[id].length * 10) / 10, count: ratings[id].length } : null
  // Her starred products first, then newest first (or her own sort numbers) — see src/lib/shopOrder.js.
  const { data: rows } = await supabase.from('settings').select('key, value').in('key', ['featured_products', 'shop_sort'])
  const order = Object.fromEntries((rows || []).map(r => [r.key, r.value]))
  const starred = new Set(featuredIds(order))
  // Download files go out as names only (for "3 files · PDF, PNG"); their storage paths never leave the server.
  // eslint-disable-next-line no-unused-vars
  return res.status(200).json(orderProducts(data, order).map(({ digital_file_path, digital_files, active, created_at, ...p }) => ({
    ...p, featured: starred.has(String(p.id)), is_new: isNew({ created_at }), digital_files: digitalFiles({ digital_files, digital_file_path, digital_file_name: p.digital_file_name }).map(f => ({ name: f.name })), rating: rating(p.id),
  })))
}

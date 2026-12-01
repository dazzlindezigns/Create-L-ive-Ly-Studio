// Which order products show in (shop, product lists, admin): her starred picks first, in the order she
// starred them, then the rest — newest first (default) or by her own sort numbers.
// Settings: featured_products = [product ids], shop_sort = 'newest' | 'manual'.
export const NEW_DAYS = 14 // a product gets the "New" tag for this long after it's added
export const MAX_FEATURED = 8

export const featuredIds = (s = {}) => (Array.isArray(s.featured_products) ? s.featured_products : []).map(String).slice(0, MAX_FEATURED)
export const shopSort = (s = {}) => (s.shop_sort === 'manual' ? 'manual' : 'newest')

export const isNew = (p, now = Date.now()) => Boolean(p.created_at) && now - new Date(p.created_at).getTime() < NEW_DAYS * 86400000

export function orderProducts(list, settings = {}) {
  const featured = featuredIds(settings)
  const time = (p) => new Date(p.created_at || 0).getTime()
  const rest = settings && shopSort(settings) === 'manual'
    ? (a, b) => (a.sort_order || 0) - (b.sort_order || 0) || time(a) - time(b)
    : (a, b) => time(b) - time(a)
  const rank = (p) => { const i = featured.indexOf(String(p.id)); return i === -1 ? Infinity : i }
  return [...(list || [])].sort((a, b) => (rank(a) - rank(b)) || (rank(a) === Infinity ? rest(a, b) : 0))
}

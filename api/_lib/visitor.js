import crypto from 'crypto'

// A visitor's hashed IP (never the IP itself) — used to count gift wrap design tries per visitor.
export function visitorHash(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim()
  return crypto.createHash('sha256').update(`${ip}|${process.env.CRON_SECRET || 'wrap'}`).digest('hex').slice(0, 32)
}

// Dates are closed ranges at the precision supplied by the publisher.
export function range(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}(-\d\d(-\d\d)?)?$/.test(value))
    throw Error('Invalid date ' + value)
  const [year, month, day] = value.split('-').map(Number)
  const iso = (m, d) => new Date(Date.UTC(year, m, d)).toISOString().slice(0, 10)
  const first = iso((month ?? 1) - 1, day ?? 1)
  if (!first.startsWith(value)) throw Error('Invalid date ' + value)
  return [first, day ? first : iso(month ?? 12, 0)]
}

export const speaker = (extract, source) => extract.proofKind ?? source.proofKind

// Each independentOrigin belongs to the support for this particular claim.
export function proof(asOf, pairs, {loweredTo, loweredBecause} = {}) {
  if (!pairs.length || range(asOf)[0] !== asOf) throw Error('Evidence and review day required')
  const [y,m,d] = asOf.split('-').map(Number)
  const last = new Date(Date.UTC(y-2, m, 0)).getUTCDate()
  const cutoff = new Date(Date.UTC(y-2, m-1, Math.min(d,last))).toISOString().slice(0,10)
  const origins = new Set(), pages = new Set()
  let primary = false, adequate = false, fresh = false, stale = true
  for (const {extract: x, source: s, independentOrigin} of pairs) {
    if (range(x.readOn)[0] !== x.readOn || x.readOn > asOf) throw Error('Invalid reading day')
    const date = s.publishedOn ?? (s.publication === 'document' ? null : x.readOn)
    if (!date || x.reading !== 'page') { stale = false; continue }
    const [lo,hi] = range(date)
    if (lo > x.readOn) throw Error('Source read before publication')
    if (hi > cutoff) stale = false
    if (lo > cutoff) fresh = true
    const kind = speaker(x,s)
    if (['job','conference','aggregator'].includes(kind)) continue
    adequate = true
    if (independentOrigin) {
      origins.add(independentOrigin)
      pages.add(s.url ?? s.id)
    }
    if (lo > cutoff && ['company','authority'].includes(kind)) primary = true
  }
  const agreement = origins.size >= 2 && pages.size >= 2
  const strength = !adequate ? 'weak' : primary || agreement ? 'strong' : 'medium'
  if (loweredTo != null || loweredBecause != null) {
    const levels = ['weak','medium','strong']
    if (!levels.includes(loweredTo) || levels.indexOf(loweredTo) >= levels.indexOf(strength)
        || typeof loweredBecause !== 'string' || !loweredBecause.trim())
      throw Error('A downgrade requires a strictly lower strength and a reason')
  }
  return {
    strength: loweredTo ?? strength,
    freshness: fresh ? 'fresh' : stale ? 'stale' : 'uncertain'
  }
}

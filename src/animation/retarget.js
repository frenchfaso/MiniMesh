import { check, record, finite, triple } from './schema.js'

export function mappedName(id, mapping) {
  if (typeof id !== 'string') return id
  if (!Array.isArray(mapping)) return Object.hasOwn(mapping, id) ? mapping[id] : id
  const [from, to] = mapping
  return id.startsWith(from) ? to + id.slice(from.length) : id
}

// Copy editable drivers between rigs with matching rest axes. No dependency on
// the original clip remains, and only translation distances change with size.
export function remap(source, mapping, scale = 1) {
  check(
    (record(mapping) ||
      (Array.isArray(mapping) &&
        mapping.length === 2 &&
        mapping.every((s) => typeof s === 'string'))) &&
      finite(scale) &&
      scale > 0,
    'Expected ID map or [oldPrefix,newPrefix] and positive scale',
  )
  const name = (id) => mappedName(id, mapping)
  const length = (v) => (Array.isArray(v) ? v.map(length) : v * scale)
  const point = (v) => (triple(v) ? length(v) : name(v))
  return structuredClone(source).map((row) => {
    const [op, id, a, b, c] = row
    row[1] = name(id)
    if (op === 'keys' && b && a.startsWith('p')) row[3] = b.map(([t, v]) => [t, length(v)])
    if (op === 'path') row[2] = length(a)
    if (['spring', 'sine', 'bounce'].includes(op) && a[0] === 'p') row[3] = length(b)
    if (['ik', 'reach'].includes(op)) {
      row[2] = name(a)
      row[3] = point(b)
      if (c) row[4] = point(c)
    }
    if (['pole', 'lookat', 'pin', 'follow', 'distance', 'copyrot', 'attach', 'grab'].includes(op)) {
      row[2] = point(a)
      if (['distance', 'follow', 'attach'].includes(op) && b !== undefined) row[3] = length(b)
      if (op === 'grab' && c) row[4] = length(c)
    }
    return row
  })
}

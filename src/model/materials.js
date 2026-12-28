export const maps = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']
const unit = (n) => Number.isFinite(n) && n >= 0 && n <= 1
const hex = (s) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s)
const image = (s) => typeof s === 'string' && !!s.trim()
const valid = new Map([
  ['color', hex],
  ['roughness', unit],
  ['metalness', unit],
  ['opacity', unit],
  ['emissive', hex],
  ['emissiveIntensity', (n) => Number.isFinite(n) && n >= 0],
  ...maps.map((key) => [key, image]),
])
const pair = (a) => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite)

export function materialCommand(palette, items, [, name, value, roughness, metalness]) {
  if (typeof name !== 'string' || !/^[\w.-]{1,60}$/.test(name) || name === '.')
    throw Error('Invalid material name')
  if (value === null) {
    if (items.some((o) => o.mat === name)) throw Error('Material still assigned')
    if (!palette.delete(name)) throw Error('Unknown material ' + name)
    return
  }
  let patch = value
  if (typeof value === 'string') {
    patch = { color: value }
    if (roughness != null) patch.roughness = roughness
    if (metalness != null) patch.metalness = metalness
  } else if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !Object.keys(value).length
  )
    throw Error('Expected #rrggbb or PBR properties')
  const result = { ...palette.get(name) }
  for (const [k, v] of Object.entries(patch)) {
    if (!valid.has(k)) throw Error('Unknown material property ' + k)
    if (v === null) delete result[k]
    else if (!valid.get(k)(v)) throw Error('Invalid material ' + k)
    else result[k] = v
  }
  palette.set(name, result)
}

export function assignSurface(palette, items, targets, [op, , value, ...options]) {
  const sources = new Set(targets)
  const groups = new Set(targets.filter((o) => o.mode === 'meta').map((o) => o.group))
  const selected = items.filter((o) => sources.has(o) || (o.mode === 'meta' && groups.has(o.group)))
  if (op === 'paint') {
    if (value !== null && !palette.has(value)) throw Error('Unknown material ' + value)
    for (const o of selected) {
      if (value === null) delete o.mat
      else o.mat = value
    }
    return
  }
  if (op === 'map') {
    if (value !== null && !image(value)) throw Error('Expected bitmap path or null')
    for (const o of selected) {
      if (value === null) delete o.map
      else o.map = value
    }
    if (!options.length) return
  }
  const [projection, repeat = 1, offset = [0, 0], degrees = 0] =
    op === 'map' ? options : [value, ...options]
  const scale = typeof repeat === 'number' ? [repeat, repeat] : repeat
  if (
    !['box', 'xy', 'xz', 'zy', 'sphere', 'cylinder'].includes(projection) ||
    !pair(scale) ||
    scale.includes(0) ||
    !pair(offset) ||
    !Number.isFinite(degrees)
  )
    throw Error('Invalid UV projection or transform')
  for (const o of selected) o.uv = [projection, scale, offset, degrees]
}

export function inheritSurface(o, items) {
  if (o.mode !== 'meta') return
  const group = items.find((v) => v.mode === 'meta' && v.group === o.group)
  if (group)
    for (const k of ['mat', 'map', 'uv', 'res']) if (group[k] !== undefined) o[k] = group[k]
}

// Normalize disk images supplied by the CLI before committing the recipe.
export function texturePaths(command, convert) {
  const [op, , value] = command
  if (op === 'map' && typeof value === 'string') command[2] = convert(value)
  if (op === 'mat' && value && typeof value === 'object') {
    for (const k of maps) if (typeof value[k] === 'string') value[k] = convert(value[k])
  }
}

export function describeMaterials(items, palette, id) {
  const short = (src) => (src?.startsWith('data:') ? 'embedded' : src)
  const spec = (name) => {
    const props = { ...palette.get(name) }
    for (const k of maps) if (props[k]) props[k] = short(props[k])
    return props
  }
  if (id !== undefined) {
    const o = items.find((o) => o.id === id)
    if (!o) throw Error('Unknown id ' + id)
    return {
      id,
      group: o.group,
      mat: o.mat ?? null,
      ...spec(o.mat),
      ...(o.map ? { map: short(o.map) } : {}),
      uv: structuredClone(o.uv ?? ['box']),
    }
  }
  return Object.fromEntries([...palette.keys()].map((name) => [name, spec(name)]))
}

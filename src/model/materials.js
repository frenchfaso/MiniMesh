import { terrainMaps } from '../terrain/schema.js'
import { addEffect, isPreset, shortEffects } from '../surface/recipe.js'
export const maps = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'orm',
  'heightMap',
]
const unit = (n) => Number.isFinite(n) && n >= 0 && n <= 1
const hex = (s) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s)
const image = (s) => typeof s === 'string' && !!s.trim()
const valid = new Map([
  ['type', isPreset],
  ['variation', unit],
  ['normalScale', (v) => Number.isFinite(v) && v >= 0 && v <= 10],
  ['bump', (v) => Number.isFinite(v) && Math.abs(v) <= 10],
  ['color', hex],
  ['roughness', unit],
  ['metalness', unit],
  ['opacity', unit],
  ['emissive', hex],
  ['emissiveIntensity', (n) => Number.isFinite(n) && n >= 0],
  ...maps.map((key) => [key, image]),
])
const pair = (a) => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite)

export const channels = {
  color: 'map',
  normal: 'normalMap',
  roughness: 'roughnessMap',
  metalness: 'metalnessMap',
}

function pbr([, , map, normalMap, roughness, metalness]) {
  if (!image(map)) throw Error('Expected a color map')
  const spec = { map }
  if (normalMap != null) spec.normalMap = normalMap
  for (const [k, v] of Object.entries({ roughness, metalness }))
    if (v != null) spec[typeof v === 'string' ? channels[k] : k] = v
  return spec
}

export function materialCommand(palette, items, tuple) {
  const [op, name, source, roughness, metalness] = tuple
  const value = op === 'pbr' ? pbr(tuple) : source
  if (typeof name !== 'string' || !/^[\w.-]{1,60}$/.test(name) || name === '.')
    throw Error('Invalid material name')
  if (value === null) {
    if (items.some((o) => o.mat === name || o.effects?.some((e) => e.layer === name)))
      throw Error('Material still assigned')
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
  const result = op === 'pbr' ? {} : { ...palette.get(name) }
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
  if (op === 'layer' && options[0]?.uv !== undefined)
    options[0] = { ...options[0], uv: projectionUV(options[0].uv) }
  if (op === 'layer' || op === 'project')
    return addEffect(palette, selected, [op, targets, value, ...options])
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
  const mapping = op === 'map' ? options : [value, ...options]
  if (mapping[0] === 'longitudinal' && selected.some((o) => !o.flow))
    throw Error('Longitudinal UVs require loft rings')
  const uv = projectionUV(mapping, true)
  for (const o of selected) o.uv = uv
}
function projectionUV(values, base = false) {
  if (!Array.isArray(values) || values.length > 4)
    throw Error('Expected [projection,repeat?,offset?,degrees?]')
  const [projection, repeat = 1, offset = [0, 0], degrees = 0] = values
  const scale = typeof repeat === 'number' ? [repeat, repeat] : repeat
  if (
    (!(base && projection === 'longitudinal') &&
      !['box', 'xy', 'xz', 'zy', 'sphere', 'cylinder', 'triplanar', 'auto'].includes(projection)) ||
    !pair(scale) ||
    scale.includes(0) ||
    !pair(offset) ||
    !Number.isFinite(degrees)
  )
    throw Error('Invalid UV projection or transform')
  return [projection, scale, offset, degrees]
}

export function inheritSurface(o, items) {
  if (o.mode !== 'meta') return
  const group = items.find((v) => v.mode === 'meta' && v.group === o.group)
  if (group)
    for (const k of ['mat', 'map', 'uv', 'res', 'effects'])
      if (group[k] !== undefined) o[k] = group[k]
}

// Normalize disk images supplied by the CLI before committing the recipe.
export function texturePaths(command, convert) {
  const [op, , value] = command
  if (op === 'add' && value === 'terrain')
    for (const key of terrainMaps)
      if (typeof command[3]?.[key] === 'string') command[3][key] = convert(command[3][key])
  if (op === 'pbr')
    for (let i = 2; i < command.length; i++)
      if (typeof command[i] === 'string') command[i] = convert(command[i])
  if (op === 'atlas' && value && typeof value === 'object')
    for (const k of Object.keys(channels))
      if (typeof value[k] === 'string') value[k] = convert(value[k])
  if (op === 'layer' && typeof command[3]?.mask === 'string')
    command[3].mask = convert(command[3].mask)
  if (op === 'project') {
    if (typeof command[3] === 'string') command[3] = convert(command[3])
    if (Array.isArray(value))
      for (const p of value) if (typeof p?.image === 'string') p.image = convert(p.image)
  }
  if ((op === 'map' || op === 'atlas') && typeof value === 'string') command[2] = convert(value)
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
      ...(o.effects && { effects: shortEffects(o.effects) }),
      uv: structuredClone(o.uv ?? [o.flow ? 'longitudinal' : 'box']),
    }
  }
  return Object.fromEntries([...palette.keys()].map((name) => [name, spec(name)]))
}

import { check, finite, identifier, record, triple } from '../animation/schema.js'

const point = (p) => Array.isArray(p) && p.length === 2 && p.every(finite)
const positive = (x) => finite(x) && x > 0
function keys(v, allowed) {
  check(
    record(v) && Object.keys(v).every((k) => allowed.includes(k)),
    'Expected options ' + allowed.join(', '),
  )
}

export const terrainMaps = ['heightmap', 'splatmap']
export const range = {
  size: [512, 16, 2048],
  cell: [1, 0.25, 8],
  seed: [0, 0, 1000000],
  relief: [0, 0, 512],
  scale: [100, 1, 4096],
}

export function terrainOptions(options, params) {
  keys(options, [...Object.keys(range), 'surface', ...terrainMaps])
  for (const key of terrainMaps) {
    if (options[key] !== undefined)
      check(typeof options[key] === 'string' && options[key].trim(), 'Expected bitmap for ' + key)
  }
  if (options.heightmap && options.relief === undefined) params.relief = 32
  Object.assign(params, options)
  for (const [k, [, min, max]] of Object.entries(range))
    check(finite(params[k]) && params[k] >= min && params[k] <= max, 'Invalid terrain ' + k)
  const cells = params.size / params.cell
  check(
    Number.isInteger(params.seed) && [16, 32, 64, 128, 256, 512, 1024].includes(cells),
    'Invalid terrain. Use integer seed and size/cell = 16,32,…,1024 (power of two)',
  )
  const { surface } = params
  if (surface !== undefined) {
    check(
      Array.isArray(surface) && surface.length > 0 && surface.length <= 4,
      'Use 1–4 surface rows',
    )
    check(!params.splatmap || surface.length >= 2, 'Use 2–4 surface layers with splatmap')
    const seen = new Set()
    for (const row of surface) {
      check(
        Array.isArray(row) &&
          row.length >= 2 &&
          row.length <= 3 &&
          typeof row[0] === 'string' &&
          !seen.has(row[0]) &&
          positive(row[1]),
        'Expected unique [material,meters,rule?]',
      )
      const rule = row[2] ?? {}
      keys(rule, ['height', 'slope'])
      for (const [key, p] of Object.entries(rule))
        check(
          seen.size &&
            point(p) &&
            p[0] !== p[1] &&
            (key !== 'slope' || p.every((a) => a >= 0 && a <= 90)),
          'Invalid ' + key + ' fade. First layer is the base',
        )
      seen.add(row[0])
    }
  }
  return { terrain: params }
}

export function collider(options) {
  keys(options, ['box', 'offset'])
  const { box, offset = [0, 0, 0] } = options
  check(
    triple(box) && box.every(positive) && triple(offset),
    'Expected {box:[width,height,depth],offset?:XYZ}',
  )
  return { collider: { box, offset } }
}

export function editLand(node, op, key, spec, scenes) {
  check(node.components.terrain, 'Add terrain to ' + node.id + ' first')
  check(identifier(key), 'Expected a stable rule ID')
  check(
    !node[op === 'stamp' ? 'scatter' : 'stamp']?.has(key),
    'Use unique keys across stamps and scatter',
  )
  const rows = (node[op] ??= new Map())
  if (spec === null) {
    check(rows.delete(key), 'Unknown ' + op + ' ' + key)
    return
  }
  if (op === 'stamp') {
    keys(spec, [
      'at',
      'radius',
      'path',
      'width',
      'box',
      'raise',
      'level',
      'smooth',
      'grade',
      'material',
      'feather',
      'clear',
    ])
    const {
      at,
      radius,
      path,
      width,
      box,
      raise,
      level,
      smooth,
      grade,
      material,
      feather = 0,
      clear,
    } = spec
    check(
      [at, path, box].filter((x) => x !== undefined).length === 1 &&
        (at !== undefined
          ? point(at) && positive(radius) && width === undefined
          : path !== undefined
            ? Array.isArray(path) &&
              path.length >= 2 &&
              path.length <= 128 &&
              path.every(point) &&
              positive(width) &&
              radius === undefined
            : Array.isArray(box) &&
              box.length === 2 &&
              box.every(point) &&
              box[1].every((v, i) => v > box[0][i]) &&
              width === undefined &&
              radius === undefined),
      'Use at XZ + radius, path XZ[] + width or box [minXZ,maxXZ]',
    )
    const edits = [raise, level, smooth, grade].filter((x) => x !== undefined)
    check(
      edits.length <= 1 &&
        (edits.length || material !== undefined || clear !== undefined) &&
        (raise === undefined || finite(raise)) &&
        (level === undefined || finite(level)) &&
        (smooth === undefined || (Number.isInteger(smooth) && smooth >= 1 && smooth <= 8)) &&
        (grade === undefined || (grade === true && path)) &&
        (material === undefined || typeof material === 'string') &&
        finite(feather) &&
        feather >= 0 &&
        (clear === undefined || (finite(clear) && clear >= 0)),
      'Use one height action (raise, level, smooth 1–8 or grade:true on path), optional material, feather and clear',
    )
  } else {
    keys(spec, ['source', 'spacing', 'maxSlope', 'material', 'scale', 'density'])
    const { source, spacing, maxSlope = 90, material, scale = [1, 1], density = 1 } = spec
    check(scenes.has(source), 'Unknown scatter source scene ' + source)
    check(
      positive(spacing) &&
        finite(maxSlope) &&
        maxSlope >= 0 &&
        maxSlope <= 90 &&
        (material === undefined || typeof material === 'string') &&
        point(scale) &&
        scale.every(positive) &&
        scale[0] <= scale[1] &&
        finite(density) &&
        density >= 0 &&
        density <= 1,
      'Expected source, spacing and optional maxSlope, material, scale [min,max], density 0–1',
    )
  }
  rows.set(key, spec)
  check(rows.size <= (op === 'stamp' ? 256 : 32), 'Too many ' + op + ' rules')
}

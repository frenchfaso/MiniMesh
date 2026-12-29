import { channels, maps, texturePaths } from '../model/materials.js'

const name = (id) => typeof id === 'string' && /^[\w-]{1,60}$/.test(id)
export const cellPath = (path) => typeof path === 'string' && /^\$[\w-]+\./.test(path)

// A sheet belongs to the project. Its cells are immutable, so undo can share decoded images.
export function addSheet(sheets, [, id, path, layout, names]) {
  if (!name(id) || sheets.has(id)) throw Error('Use a unique atlas name (letters, digits, _ or -)')
  const sources = {}
  const input = typeof path === 'string' ? { color: path } : path
  if (!input?.color) throw Error('Expected a bitmap or channels with color')
  for (let [key, src] of Object.entries(input)) {
    if (key === 'normalScale' && Number.isFinite(src) && src >= 0 && src <= 10) continue
    if (!Object.hasOwn(channels, key)) throw Error('Invalid atlas channel ' + key)
    if (cellPath(src) && src.endsWith('.full')) src = sheets.get(src.slice(1, -5))?.path
    if (typeof src !== 'string' || !src.trim() || cellPath(src))
      throw Error('Expected a source bitmap for ' + key)
    sources[key] = src
  }
  if (input.normalScale !== undefined && !sources.normal)
    throw Error('normalScale needs a normal map')
  const cells = new Map()
  function add(key, rect) {
    if (!name(key) || key === 'full' || cells.has(key))
      throw Error('Invalid or duplicate cell ' + key)
    cells.set(key, rect)
  }
  if (Array.isArray(names)) {
    if (!Number.isInteger(layout) || layout < 1 || !names.length || names.length % layout)
      throw Error('Expected columns and complete rows of cell names. Use null to skip')
    names.forEach((key, i) => {
      if (key !== null) add(key, [i % layout, Math.floor(i / layout)])
    })
  } else if (layout !== undefined || names !== undefined) {
    if (names !== undefined || !layout || typeof layout !== 'object' || Array.isArray(layout))
      throw Error('Expected columns + names or {name:[x,y,w,h]}')
    for (const [key, r] of Object.entries(layout)) {
      if (
        !Array.isArray(r) ||
        r.length !== 4 ||
        !r.every(Number.isSafeInteger) ||
        r[0] < 0 ||
        r[1] < 0 ||
        r[2] < 1 ||
        r[3] < 1
      )
        throw Error('Invalid crop for ' + key)
      add(key, r)
    }
  }
  if (layout !== undefined && !cells.size) throw Error('Name at least one atlas cell')
  sheets.set(id, {
    path: sources.color,
    sources,
    normalScale: input.normalScale,
    cells,
    columns: layout,
    rows: names && names.length / layout,
  })
}

export const channelPath = (key, channel) => (channel === 'color' ? key : key + '.' + channel)

// Keep cell aliases small. Materialize only the channels actually used by a part.
export function cellMaterial(sheets, key) {
  if (!cellPath(key)) return
  const [id, cell, ...extra] = key.slice(1).split('.')
  const sheet = sheets?.get(id)
  if (!sheet || extra.length || (cell !== 'full' && !sheet.cells.has(cell))) return
  const spec = {}
  for (const channel of Object.keys(sheet.sources))
    spec[channels[channel]] = channelPath(key, channel)
  if (sheet.normalScale !== undefined) spec.normalScale = sheet.normalScale
  return spec
}

export function projectionMaterial(sheets, p) {
  if (p.pbr === false) return
  const m = cellMaterial(sheets, p.image)
  if (m?.normalMap || m?.roughnessMap || m?.metalnessMap) return m
}

// Crop only cells referenced by a part, a projection or a terrain layer.
export function imagePaths(state) {
  function include(spec) {
    if (spec) for (const k of maps) if (spec[k]) paths.add(spec[k])
  }
  const paths = new Set()
  for (const { items, palette, nodes } of state.active ? state.scenes.values() : [state]) {
    for (const m of palette.values()) include(m)
    for (const node of nodes?.values() ?? [])
      for (const [name] of node.components.terrain?.surface ?? [])
        include(cellMaterial(state.sheets, name))
    for (const o of items) {
      if (o.map) paths.add(o.map)
      for (const effect of o.effects ?? []) {
        if (effect.mask?.mask) paths.add(effect.mask.mask)
        for (const p of effect.project ?? []) {
          paths.add(p.image)
          include(projectionMaterial(state.sheets, p))
        }
      }
    }
  }
  for (const sheet of state.sheets?.values() ?? [])
    for (const path of Object.values(sheet.sources)) paths.add(path)
  return paths
}

export function rectangles(sheet, width, height) {
  const { columns, rows, cells } = sheet
  const result = new Map()
  for (const [key, [x, y, w, h]] of cells) {
    const left = (i) => Math.round((i * width) / columns)
    const top = (i) => Math.round((i * height) / rows)
    const rect = w ? [x, y, w, h] : [left(x), top(y), left(x + 1) - left(x), top(y + 1) - top(y)]
    const [u, v, a, b] = rect
    if (!a || !b || u + a > width || v + b > height)
      throw Error('Atlas cell outside bitmap: ' + key)
    result.set(key, rect)
  }
  return result
}

// Keep one raster literal per recipe. The result is itself an ordinary, replayable batch.
export function compactRecipe(recipe) {
  const used = new Set(recipe.filter((c) => c[0] === 'atlas').map((c) => c[1]))
  const counts = new Map()
  // Copy the small tuple structures while sharing immutable bitmap strings.
  function copy(value) {
    if (Array.isArray(value)) return value.map(copy)
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]))
    return value
  }
  const commands = copy(recipe)
  for (const row of commands)
    texturePaths(row, (path) => {
      if (path.startsWith('data:')) counts.set(path, (counts.get(path) ?? 0) + 1)
      return path
    })
  const ids = new Map(),
    declarations = []
  let n = 0
  function intern(path) {
    if (!(counts.get(path) > 1)) return path
    if (!ids.has(path)) {
      while (used.has('img' + ++n)) {}
      const id = 'img' + n
      ids.set(path, '$' + id + '.full')
      declarations.push(['atlas', id, path])
    }
    return ids.get(path)
  }
  for (const row of commands) texturePaths(row, intern)
  return [['clear'], ...declarations, ...commands]
}

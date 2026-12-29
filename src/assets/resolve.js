import { check, identifier } from '../animation/schema.js'
import { commandError } from '../api/commands.js'
import { remap } from '../animation/retarget.js'
import { texturePaths } from '../model/materials.js'
import { lookup } from './library.js'
import { cellPath } from '../surface/sheets.js'

const ref = (v) => typeof v === 'string' && v.startsWith('@')
export function slots(row, material, model, bitmap) {
  const [op, , value] = row
  if (op === 'instance') row[1] = model(row[1])
  if (op === 'scatter' && row[3]?.source) row[3].source = model(row[3].source)
  if (op === 'paint' || op === 'layer') row[2] = material(value)
  if (op === 'add' && value === 'terrain' && Array.isArray(row[3]?.surface))
    for (const layer of row[3].surface) if (Array.isArray(layer)) layer[0] = material(layer[0])
  if ((op === 'stamp' || op === 'scatter') && row[3]?.material)
    row[3].material = material(row[3].material)
  if (op === 'image' || op === 'ref' || op === 'light') {
    const i = op === 'light' ? 1 : 2
    row[i] = bitmap(row[i])
  }
  texturePaths(row, bitmap)
}
// Expand once into native replayable commands before the usual atomic commit.
// Versions are pinned in the recipe. A later library change cannot mutate a level.
export function resolveAssets(batch, state, read = lookup, indices) {
  const refs = new Map()
  let index = 0
  const visit = (v) => {
    if (ref(v) && !refs.has(v)) refs.set(v, index)
    return v
  }
  for (const row of batch) {
    slots(row, visit, visit, visit)
    if (row[0] === 'mat') visit(row[2])
    if (row[0] === 'retarget') visit(row[1])
    index++
  }
  if (!refs.size) return batch
  async function fetchAsset([id, i]) {
    try {
      return [id, await read(id.slice(1))]
    } catch (error) {
      throw commandError(i, batch[i], error.message)
    }
  }
  return Promise.all([...refs].map(fetchAsset)).then((entries) => {
    const library = new Map(entries),
      out = []
    let active = state.active
    const loaded = new Set(state.scenes?.keys()),
      materials = new Map()
    const get = (id, ...kinds) => {
      const item = library.get(id)
      check(item && kinds.includes(item.kind), 'Expected ' + kinds.join(' or ') + ' for ' + id)
      return item
    }
    function model(id) {
      if (!ref(id)) return id
      check(active, 'Name the level with scene first')
      const asset = get(id, 'model', 'scene')
      const prefix = 'lib_' + asset.hash.slice(0, 20)
      if (!loaded.has(prefix)) {
        const rows = namespace(asset.data, asset.scene, prefix)
        for (const row of rows) if (row[0] === 'scene') loaded.add(row[1])
        out.push(...rows, ['scene', active])
      }
      return prefix
    }
    function material(id) {
      if (!ref(id)) return id
      const item = get(id, 'material'),
        name = 'mat_' + item.hash.slice(0, 20)
      if (!materials.has(active)) materials.set(active, new Set())
      const seen = materials.get(active)
      if (!seen.has(name)) {
        out.push(['mat', name, item.data])
        seen.add(name)
      }
      return name
    }
    const bitmap = (id) => (ref(id) ? get(id, 'texture').data : id)
    for (const [i, row] of batch.entries()) {
      try {
        const [op, id, value] = row
        if (op === 'clear') {
          active = undefined
          loaded.clear()
          materials.clear()
        }
        if (op === 'scene') {
          active = id
          loaded.add(id)
        }
        if (op === 'unload') loaded.delete(id)
        if (op === 'mat' && ref(value)) row[2] = get(value, 'material').data
        if (op === 'retarget' && ref(id)) {
          const [clip, ...tracks] = get(id, 'animation').data
          out.push(['clip', value, ...clip.slice(2)], ...remap(tracks, row[3] ?? {}, row[4]))
          continue
        }
        slots(row, material, model, bitmap)
        out.push(row)
      } catch (error) {
        throw commandError(i, row, error.message)
      } finally {
        // Count injected scene/material/clip rows against their calling tuple.
        if (indices) while (indices.length < out.length) indices.push(i)
      }
    }
    return out
  })
}
function namespace(recipe, active, prefix) {
  const rows = structuredClone(recipe)
  const names = new Map([[active, prefix]]),
    atlases = new Map()
  for (const [op, id] of rows) {
    if (op === 'scene' && !names.has(id)) names.set(id, prefix + '_' + names.size)
    if (op === 'atlas') atlases.set(id, prefix + '_a' + atlases.size)
  }
  const path = (value) => {
    if (!cellPath(value)) return value
    const end = value.indexOf('.'),
      alias = atlases.get(value.slice(1, end))
    check(alias, 'Missing atlas in saved project')
    return '$' + alias + value.slice(end)
  }
  const scene = (name) => {
    check(names.has(name) && identifier(name), 'Missing dependency in saved project')
    return names.get(name)
  }
  for (const row of rows) {
    const op = row[0]
    check(
      !['clear', 'save', 'open', 'import', 'undo', 'redo'].includes(op),
      'Unsupported library dependency ' + op,
    )
    if (op === 'scene' || op === 'unload') row[1] = scene(row[1])
    if (op === 'atlas') row[1] = atlases.get(row[1])
    slots(row, path, scene, path)
  }
  // Parts may predate the first scene declaration.
  const first = recipe.find((row) => row[0] === 'scene')
  return [['scene', first ? scene(first[1]) : prefix], ...rows]
}

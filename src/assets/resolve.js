import { Behavior } from '../scene/behaviors.js'
import { check, identifier, record } from '../animation/schema.js'
import { commandError } from '../api/commands.js'
import { remap } from '../animation/retarget.js'
import { texturePaths } from '../model/materials.js'
import { lookup, digest } from './library.js'
import { project } from './projects.js'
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
// The editor keeps a small link table alongside the portable, expanded recipe.
export function resolveAssets(
  batch,
  state,
  read = lookup,
  indices,
  links = new Map(state.links),
  refresh = [],
) {
  const refs = new Map()
  let index = 0
  const visit = (v) => {
    if (ref(v) && !refs.has(v)) refs.set(v, index)
    return v
  }
  for (const row of batch) {
    slots(row, visit, visit, visit)
    if (row[0] === 'mat' || row[0] === 'add') visit(row[2])
    if (row[0] === 'retarget') visit(row[1])
    index++
  }
  for (const name of refresh) refs.set('@' + name, 0)
  for (const row of batch) {
    if (row[0] === 'instance' && row.length > 5) {
      const o = row[5]
      check(
        ref(row[1]) && o && typeof o.live === 'boolean' && Object.keys(o).length === 1,
        'Use {live:false} only with @assets',
      )
    }
    if (row[0] === 'scatter' && row[3]?.live !== undefined)
      check(ref(row[3].source) && typeof row[3].live === 'boolean', 'Use boolean live with @assets')
  }
  if (!refs.size) {
    if (batch.some((row) => row[0] === 'clear')) links.clear()
    return batch
  }
  async function fetchAsset([id, i]) {
    try {
      return [id, await read(id.slice(1))]
    } catch (error) {
      if (!batch[i]) throw error
      throw commandError(i, batch[i], error.message)
    }
  }
  return Promise.all([...refs].map(fetchAsset)).then(async (entries) => {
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
    const allocated = new Map()
    const previous = new Map()
    if (refresh.length)
      for (const [id, link] of state.links)
        if (!link.behavior && link.project === project) previous.set(link.name, id)
    async function model(id, live, stack = []) {
      if (!ref(id)) return id
      check(active, 'Name the level with scene first')
      check(stack.length < 32 && !stack.includes(id), 'Prefab cycle or depth limit at ' + id)
      const name = id.slice(1).trim()
      if (!library.has(id)) library.set(id, await read(name))
      const asset = get(id, 'model', 'scene')
      const key = (live ? 'live' : 'pin') + id
      if (allocated.has(key)) return allocated.get(key)
      // Two names with identical geometry must diverge when only one changes.
      let version = asset.hash
      if (live) version = await digest([project, name])
      else if (asset.references?.length) {
        // A pinned parent also pins the currently published child revisions.
        const children = []
        for (const child of asset.references) {
          const key = '@' + child
          if (!library.has(key)) library.set(key, await read(child))
          const dependency = library.get(key)
          children.push(
            dependency.kind === 'behavior'
              ? dependency.hash
              : await model(key, false, [...stack, id]),
          )
        }
        version = await digest([asset.hash, children])
      }
      const base = 'lib_' + version.slice(0, 20)
      // A portable archive may already contain the old source under this ID.
      // Keep that copy frozen, even when the author adds a fresh live instance.
      let prefix = base
      if (live && asset.rev != null) {
        const existing = [...links].find(([, v]) => v.name === name && v.project === project)
        prefix = existing?.[0] ?? previous.get(name)
        if (!prefix) {
          prefix = base
          for (let i = 1; loaded.has(prefix); i++) prefix = base + '_' + i
        }
      }
      if (!loaded.has(prefix)) {
        const rows = namespace(asset.data, asset.scene, prefix)
        const scenes = new Set(),
          sheets = new Set()
        for (const row of rows) {
          if (row[0] === 'scene') scenes.add(row[1])
          if (row[0] === 'atlas') sheets.add(row[1])
          await linkRow(row, live, [...stack, id])
        }
        for (const scene of scenes) {
          check(!loaded.has(scene), 'Reserved library scene ' + scene)
          loaded.add(scene)
        }
        if (live) links.set(prefix, { project, name, rev: asset.rev ?? 0, scenes, sheets })
        out.push(...rows, ['scene', active])
      }
      allocated.set(key, prefix)
      return prefix
    }
    async function linkRow(row, live, stack) {
      if (row[0] === 'add' && ref(row[2])) {
        const id = row[2]
        if (!library.has(id)) library.set(id, await read(id.slice(1)))
        const asset = get(id, 'behavior')
        const options = row[3] === undefined ? {} : row[3]
        check(
          record(options) && (options.live === undefined || typeof options.live === 'boolean'),
          'Expected behavior options with optional boolean live',
        )
        const { live: follow = true, ...patch } = options
        let key
        if (live && follow) {
          const cache = 'behavior:' + id
          key = allocated.get(cache)
          if (!key) {
            key = 'behavior:' + (await digest([project, asset.name])).slice(0, 20)
            allocated.set(cache, key)
          }
          if (!links.has(key))
            links.set(key, {
              project,
              name: asset.name,
              rev: asset.rev,
              behavior: asset.data,
              scenes: new Set(),
              sheets: new Set(),
            })
        }
        row[2] = new Behavior(asset.name, links.get(key)?.behavior ?? asset.data, key)
        row[3] = patch
      } else if (row[0] === 'instance' && ref(row[1])) {
        row[1] = await model(row[1], live && row[5]?.live !== false, stack)
        if (row.length > 5) row.pop()
      } else if (row[0] === 'scatter' && ref(row[3]?.source)) {
        row[3].source = await model(row[3].source, live && row[3].live !== false, stack)
        delete row[3].live
      }
    }
    for (const name of refresh) await model('@' + name, true)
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
          links.clear()
          allocated.clear()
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
        await linkRow(row, true, [])
        slots(row, material, (x) => x, bitmap)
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
    if (ref(name)) return name
    check(names.has(name) && identifier(name), 'Missing dependency in saved project')
    return names.get(name)
  }
  for (const row of rows) {
    const op = row[0]
    check(
      !['clear', 'useProject', 'save', 'open', 'import', 'undo', 'redo'].includes(op),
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

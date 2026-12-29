import { editLand } from '../terrain/schema.js'
import { addSheet } from '../surface/sheets.js'
import { assetOptions } from '../assets/options.js'
import { apply } from '../model/model.js'
import { appendRecipe, commandError } from '../api/commands.js'
import { check, identifier, triple, record } from '../animation/schema.js'
import { addComponent, Behavior, checkSignal, localize, removeBehavior } from './behaviors.js'
import { snapshot } from './snapshot.js'

const empty = () => ({ items: [], palette: new Map(), motion: [], nodes: new Map() })
const ops = new Set([
  'atlas',
  'asset',
  'source',
  'stamp',
  'scatter',
  'scene',
  'unload',
  'instance',
  'override',
  'node',
  'add',
  'on',
  'remove',
])
function editGraph(nodes, scenes, [op, id, a, b, c], model) {
  if (id === '$scene' && (op === 'add' || op === 'remove')) {
    const owner = (model.modules ??= { id, components: {}, signals: [] })
    if (op === 'remove') return removeBehavior(owner, a)
    return addComponent(owner, a, b, nodes)
  }
  const get = (key) => {
    check(nodes.has(key), 'Unknown node ' + key)
    return nodes.get(key)
  }
  if (op === 'instance' || op === 'node') {
    const instance = op === 'instance'
    const name = instance ? a : id,
      parent = (instance ? c : a) ?? null
    if (instance) check(scenes.has(id), 'Unknown scene ' + id)
    check(identifier(name) && !nodes.has(name), 'Invalid or duplicate node ' + name)
    check(nodes.size < 256, 'Scene limit: 256 nodes')
    if (parent !== null) get(parent)
    check(b == null || triple(b), 'Expected local XYZ')
    nodes.set(name, {
      id: name,
      parent,
      p: b ?? [0, 0, 0],
      source: instance ? id : null,
      components: {},
      signals: [],
    })
    return
  }
  const node = get(id)
  if (op === 'override') {
    if (a === null) {
      delete node.override
      return
    }
    check(record(a) && Object.keys(a).length, 'Expected {p,r,s,visible} or null')
    const patch = { ...node.override }
    for (const [key, value] of Object.entries(a)) {
      check(['p', 'r', 's', 'visible'].includes(key), 'Unknown override ' + key)
      if (value === null) delete patch[key]
      else {
        const v = key === 's' && typeof value === 'number' ? [value, value, value] : value
        check(
          key === 'visible'
            ? typeof v === 'boolean'
            : triple(v) && (key !== 's' || v.every((x) => x > 0)),
          'Expected XYZ, positive scale or boolean visibility',
        )
        patch[key] = v
      }
    }
    if (Object.keys(patch).length) node.override = patch
    else delete node.override
    return
  }
  if (op === 'stamp' || op === 'scatter') return editLand(node, op, a, b, scenes)
  if (op === 'remove' && a !== undefined) {
    if (typeof a === 'string' && a.startsWith('@')) return removeBehavior(node, a)
    localize(node, a)
    check(typeof a === 'string' && Object.hasOwn(node.components, a), 'Unknown component ' + a)
    delete node.components[a]
    if (a === 'terrain') {
      delete node.stamp
      delete node.scatter
    }
  } else if (op === 'remove') {
    const removed = new Set([id])
    for (const child of nodes.values()) if (removed.has(child.parent)) removed.add(child.id)
    for (const key of removed) nodes.delete(key)
    for (const item of nodes.values()) {
      for (const binding of [...(item.behaviors ?? [])])
        if (removed.has(binding.options.target)) removeBehavior(item, binding.name)
      item.signals = item.signals.filter(([, action]) => !removed.has(action[1]))
    }
  } else if (op === 'add') {
    addComponent(node, a, b, nodes)
  } else {
    checkSignal(a, b)
    get(b[1])
    node.signals.push([a, b])
  }
}

// Store definitions, never live objects, in the undo stack. Only changed definitions
// are copied. Recipe replay keeps scene switches in the original order.
export function editProject(state, edits, indices) {
  const scenes = new Map(state.scenes)
  const sheets = new Map(state.sheets)
  let active = state.active,
    model = scenes.get(active) ?? {
      items: state.items,
      palette: state.palette,
      motion: state.motion ?? [],
      asset: state.asset,
      nodes: new Map(),
    }
  let recipe = state.recipe.slice(),
    flatten = false,
    last
  function save(next) {
    model = next
    if (active) {
      scenes.set(active, model)
    }
  }
  for (let i = 0; i < edits.length;) {
    const row = edits[i],
      [op, id] = row
    if (model.source && !['scene', 'unload', 'clear', 'atlas'].includes(op))
      throw commandError(
        indices[i],
        row,
        'Imported model is read-only. Open in editable mode or instance it',
      )
    if (!ops.has(op)) {
      let j = i + 1
      while (j < edits.length && !ops.has(edits[j][0])) j++
      const commands = edits.slice(i, j)
      // Preserve "." across asset, atlas and node commands in this batch.
      recipe = appendRecipe({ items: model.items, recipe }, commands, last)
      const result = apply(
        model.items,
        commands,
        model.palette,
        indices.slice(i, j),
        model.motion,
        sheets,
        last,
      )
      if (commands.some((c) => c[0] === 'clear')) {
        active = undefined
        scenes.clear()
        sheets.clear()
        model = empty()
      }
      last = result.last
      save({ ...result, nodes: model.nodes, modules: model.modules, asset: model.asset })
      i = j
      continue
    }
    try {
      if (op === 'atlas') addSheet(sheets, row)
      else if (op === 'source') {
        check(
          active &&
            !model.nodes.size &&
            !model.modules?.behaviors?.length &&
            !model.items.length &&
            !model.motion?.length &&
            !model.asset,
          'Use an empty named scene for an imported model',
        )
        check(
          typeof id?.name === 'string' &&
            typeof id.data === 'string' &&
            id.data.startsWith('data:'),
          'Expected embedded model. See help library',
        )
        save({ ...model, source: id })
      } else if (op === 'asset') {
        if (id !== null)
          check(!model.nodes.size, 'Use asset on the source model, before instancing')
        save({ ...model, asset: id === null ? undefined : assetOptions(id) })
      } else if (op === 'scene') {
        check(identifier(id), 'Invalid scene name')
        if (active && active !== id) {
          model = scenes.get(id) ?? empty()
          last = undefined
        }
        active = id
        save(model)
      } else if (op === 'unload') {
        check(scenes.has(id) && active !== id, 'Choose an inactive scene')
        for (const [name, def] of scenes)
          for (const n of def.nodes.values()) {
            check(
              n.source !== id && ![...(n.scatter?.values() ?? [])].some((s) => s.source === id),
              'Used in ' + name,
            )
          }
        scenes.delete(id)
      } else {
        check(active, 'Name the scene first')
        if (model.nodes === state.scenes?.get(active)?.nodes)
          save({
            ...model,
            nodes: structuredClone(model.nodes),
            modules: structuredClone(model.modules),
          })
        if (model.asset && (op === 'node' || op === 'instance'))
          throw Error('Use asset on a model scene. Start a new scene for instances')
        if (op === 'instance') check(row.length <= 5, 'Only @assets take link options')
        // Replacing an assembly can also remove its signal rows. Keep
        // standalone recipes independent of library revisions and bindings.
        if (
          row[2] instanceof Behavior ||
          ((op === 'remove' || op === 'add') &&
            (id === '$scene' ? model.modules : model.nodes.get(id))?.behaviors?.length)
        )
          flatten = true
        editGraph(model.nodes, scenes, row, model)
        if (op === 'instance') {
          const seen = new Set()
          function visit(name) {
            check(name !== active, 'Scene cycle via ' + id)
            if (seen.has(name)) return
            seen.add(name)
            for (const n of scenes.get(name).nodes.values()) if (n.source) visit(n.source)
          }
          visit(id)
        }
      }
      recipe.push(row)
    } catch (error) {
      throw commandError(indices[i], row, error.message)
    }
    i++
  }
  const result = { ...model, active, scenes, recipe, sheets }
  if (flatten) result.recipe = snapshot(result).slice(1)
  return result
}

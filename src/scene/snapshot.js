import { terrainMaps } from '../terrain/schema.js'
import { cellPath, compactRecipe } from '../surface/sheets.js'
import { maps } from '../model/materials.js'
import { primitive } from '../model/topology.js'
import { shapes } from '../api/commands.js'

// Write ordinary replay tuples, never trust or serialize live Three.js objects.
// Cages preserve face order, vertex numbering and morph/weight targets.
function cage(o) {
  const { shape, vertices, faces, flow } = o
  if (!flow && shapes.includes(shape)) {
    const base = primitive(shape)
    if (JSON.stringify([vertices, faces]) === JSON.stringify([base.vertices, base.faces]))
      return shape
  }
  return { shape, vertices, faces, ...(flow && { flow }) }
}
export function snapshot(state, links) {
  // Library saves keep references. Portable snapshots always inline dependencies.
  const excluded = new Set()
  for (const link of links?.values() ?? []) for (const id of link.scenes) excluded.add(id)
  const source = (id) => (links?.has(id) ? '@' + links.get(id).name : id)
  const rows = [],
    sheets = new Set()
  function track(path) {
    if (cellPath(path)) sheets.add(path.slice(1).split('.')[0])
  }
  function write(model) {
    if (model.source) {
      rows.push(['source', model.source])
      return
    }
    const used = new Set()
    for (const n of model.nodes?.values() ?? []) {
      if (n.components.terrain) {
        for (const key of terrainMaps) track(n.components.terrain[key])
        for (const [mat] of n.components.terrain.surface ?? [
          ['grass'],
          ['rock'],
          ['dirt'],
          ['sand'],
        ])
          used.add(mat)
      }
    }
    for (const o of model.items) {
      if (o.mat) used.add(o.mat)
      track(o.map)
      for (const e of o.effects ?? []) {
        if (e.layer) used.add(e.layer)
        track(e.mask?.mask)
        for (const p of e.project ?? []) track(p.image)
      }
    }
    for (const key of used) {
      track(key)
      const spec = model.palette.get(key)
      if (!spec || cellPath(key)) continue
      for (const k of maps) track(spec[k])
      const props = Object.keys(spec).length ? spec : { color: null }
      rows.push(['mat', key, props])
    }
    const groups = new Set()
    for (const o of model.items) {
      const { id, p, s, r, group } = o
      if (o.mode === 'mesh') {
        rows.push(['mesh', id, cage(o), p, s, r])
        if (o.sub) rows.push(['sub', id, o.sub])
      } else {
        rows.push([o.shape, id, p, s, o.blend, o.subtract ? '-' : '+', r, group])
        if (groups.has(group)) continue
        groups.add(group)
        if (o.res != null) rows.push(['res', group, o.res])
      }
      if (o.mat) rows.push(['paint', id, o.mat])
      if (o.map) rows.push(['map', id, o.map])
      if (o.uv) rows.push(['uv', id, ...o.uv])
      for (const e of o.effects ?? []) {
        if (e.project) rows.push(['project', id, e.project])
        else rows.push(['layer', id, e.layer, { ...e.mask, ...(e.uv && { uv: e.uv }) }])
      }
    }
    for (const m of model.motion ?? []) rows.push(m.tuple)
    if (model.asset) rows.push(['asset', model.asset])
    for (const n of model.nodes?.values() ?? []) {
      rows.push(
        n.source
          ? ['instance', source(n.source), n.id, n.p, n.parent]
          : ['node', n.id, n.parent, n.p],
      )
      if (n.override) rows.push(['override', n.id, n.override])
      const bound = new Set(n.behaviors?.filter((b) => links?.has(b.link)).flatMap((b) => b.keys))
      for (const [type, opts] of Object.entries(n.components))
        if (!bound.has(type)) rows.push(['add', n.id, type, opts])
      for (const op of ['stamp', 'scatter'])
        for (const [key, spec] of n[op] ?? [])
          rows.push([
            op,
            n.id,
            key,
            op === 'scatter' ? { ...spec, source: source(spec.source) } : spec,
          ])
    }
    // Declare targets before bindings. Keep local actions in their original order.
    const owners = [...(model.nodes?.values() ?? [])]
    if (model.modules) owners.push(model.modules)
    for (const n of owners) {
      for (const b of n.behaviors ?? [])
        if (b.js && !links?.has(b.link))
          rows.push(['add', n.id, 'script', { name: b.name, js: b.js, params: b.params }])
      const bound = n.behaviors?.filter((b) => links?.has(b.link)) ?? []
      const emit = (b) => rows.push(['add', n.id, b.name, b.options])
      for (const b of bound) if (!b.signals.length) emit(b)
      for (const signal of n.signals) {
        const owner = bound.find((b) => b.signals.includes(signal))
        if (!owner) rows.push(['on', n.id, ...signal])
        else if (owner.signals[0] === signal) emit(owner)
      }
    }
  }
  if (state.active) {
    // Declare all definitions first, including forward references.
    for (const name of state.scenes.keys()) if (!excluded.has(name)) rows.push(['scene', name])
    for (const [name, model] of state.scenes) {
      if (excluded.has(name)) continue
      rows.push(['scene', name])
      write(model)
    }
    rows.push(['scene', state.active])
  } else write(state)
  const declarations = []
  for (const id of sheets) {
    const sheet = state.sheets.get(id)
    if (!sheet) throw Error('Missing atlas ' + id)
    const row = [
      'atlas',
      id,
      { ...sheet.sources, ...(sheet.normalScale != null && { normalScale: sheet.normalScale }) },
    ]
    if (typeof sheet.columns === 'number') {
      const names = Array(sheet.columns * sheet.rows).fill(null)
      for (const [key, [x, y]] of sheet.cells) names[y * sheet.columns + x] = key
      row.push(sheet.columns, names)
    } else if (sheet.columns) row.push(sheet.columns)
    declarations.push(row)
  }
  return compactRecipe(declarations.concat(rows))
}

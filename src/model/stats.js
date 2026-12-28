import { resolution } from './field.js'
import { Box3 } from 'three'
import { edges } from './topology.js'

// Count actual render buffers once per output, even when many fields share one surface.
export function geometryStats(items, cache, id, top) {
  if (id !== undefined && (typeof id !== 'string' || !id)) throw Error('Expected object id')
  if (top !== undefined && (!Number.isInteger(top) || top < 1 || top > 256 || id !== undefined))
    throw Error('Use top 1–256 for scene stats only')

  const selected = id === undefined ? null : items.find((o) => o.id === id)
  if (id !== undefined && !selected) throw Error('Unknown id ' + id)
  const bounds = new Box3()
  const cage = { vertices: 0, edges: 0, faces: 0 }
  const groups = new Map()
  const rows = []
  let meshes = 0,
    fields = 0,
    surfaces = 0,
    vertices = 0,
    triangles = 0

  function count(key, info) {
    const { obj } = cache.get(key)
    const v = obj?.geometry.attributes.position.count ?? 0
    const tri = obj ? (obj.geometry.index?.count ?? v) / 3 : 0
    if (obj) {
      surfaces++
      bounds.expandByObject(obj, true)
    }
    vertices += v
    triangles += tri
    if (top && obj) rows.push({ ...info, vertices: v, triangles: tri })
  }

  for (const o of items) {
    if (o.mode === 'mesh') {
      if (selected && o !== selected) continue
      meshes++
      cage.vertices += o.vertices.length
      cage.edges += edges(o).length
      cage.faces += o.faces.length
      count('m:' + o.id, { id: o.id, sub: o.sub })
    } else {
      if (selected && (selected.mode !== 'meta' || o.group !== selected.group)) continue
      fields++
      groups.set(o.group, (groups.get(o.group) ?? 0) + 1)
    }
  }
  for (const [group, size] of groups)
    count('g:' + group, {
      group,
      fields: size,
      resolution: resolution(items.find((o) => o.mode === 'meta' && o.group === group)),
    })

  const xyz = (v) => v.toArray().map((x) => +x.toFixed(5))
  const result = {
    vertices,
    triangles,
    bounds: bounds.isEmpty() ? null : [xyz(bounds.min), xyz(bounds.max)],
  }
  if (selected?.mode === 'mesh') return { id, sub: selected.sub, cage, ...result }
  if (selected)
    return { id, group: selected.group, fields, resolution: resolution(selected), ...result }
  if (top) result.top = rows.sort((a, b) => b.triangles - a.triangles).slice(0, top)
  return { n: items.length, meshes, fields, groups: groups.size, surfaces, cage, ...result }
}

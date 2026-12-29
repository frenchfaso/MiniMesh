import { resolution } from './field.js'
import { Box3 } from 'three'
import { scanEdges } from './topology.js'

const edgeCounts = new WeakMap()

// Count actual render buffers once per output, even when many fields share one surface.
export function geometryStats(items, cache, id, top, instances = [], rest = false, imported) {
  if (id !== undefined && (typeof id !== 'string' || !id)) throw Error('Expected object id')
  if (top !== undefined && (!Number.isInteger(top) || top < 1 || top > 256 || id !== undefined))
    throw Error('Use top 1–256 for scene stats only')

  const selected = id === undefined ? null : items.find((o) => o.id === id)
  if (id !== undefined && !selected) throw Error('Unknown id ' + id)
  const bounds = new Box3()
  const cage = { vertices: 0, edges: 0, faces: 0 }
  let groupCount = 0
  const rows = []
  let meshes = 0,
    fields = 0,
    surfaces = 0,
    vertices = 0,
    triangles = 0

  function count(cache, path, key, info) {
    const { obj } = cache.get(key)
    const v = obj?.geometry.attributes.position.count ?? 0
    const tri = obj ? (obj.geometry.index?.count ?? v) / 3 : 0
    if (obj) {
      surfaces++
      bounds.expandByObject(rest ? obj.clone(false) : obj, true)
    }
    vertices += v
    triangles += tri
    if (top && obj) rows.push({ ...(path && { path }), ...info, vertices: v, triangles: tri })
  }

  function model({ items, cache, path, imported }) {
    if (imported) {
      // Imported geometry keeps its own hierarchy. Count each placement once.
      const { info } = imported
      if (rest) bounds.union(imported.bounds)
      else bounds.expandByObject(cache.get('source').obj, true)
      surfaces += imported.surfaces.length
      meshes += imported.surfaces.length
      vertices += info.vertices
      triangles += info.triangles
      if (top)
        rows.push({
          ...(path && { path }),
          imported: true,
          vertices: info.vertices,
          triangles: info.triangles,
        })
      return
    }
    const groups = new Map()
    for (const o of items) {
      if (o.mode === 'mesh') {
        if (selected && o !== selected) continue
        meshes++
        cage.vertices += o.vertices.length
        if (!edgeCounts.has(o.faces)) edgeCounts.set(o.faces, scanEdges(o))
        cage.edges += edgeCounts.get(o.faces)
        cage.faces += o.faces.length
        count(cache, path, 'm:' + o.id, { id: o.id, sub: o.sub })
      } else {
        if (selected && (selected.mode !== 'meta' || o.group !== selected.group)) continue
        fields++
        if (!groups.has(o.group))
          groups.set(o.group, { group: o.group, fields: 0, resolution: resolution(o) })
        groups.get(o.group).fields++
      }
    }
    groupCount += groups.size
    for (const [group, info] of groups) count(cache, path, 'g:' + group, info)
  }
  model({ items, cache, imported })
  if (!selected) for (const instance of instances) model(instance)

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
  return { n: meshes + fields, meshes, fields, groups: groupCount, surfaces, cage, ...result }
}

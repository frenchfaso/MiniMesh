import { InstancedMesh, Matrix4 } from 'three'

// Keep the logical hierarchy intact for picking, stats and controllers. Only
// collapse static opaque leaves, by spatial cell and actual render resources.
export function staticBatches(graph, instances) {
  const { root, dynamic } = graph
  root.updateWorldMatrix(true, true)
  const inverse = new Matrix4().copy(root.matrixWorld).invert()
  const leaves = []
  function candidate(mesh) {
    if (
      !mesh.isMesh ||
      mesh.isInstancedMesh ||
      mesh.isSkinnedMesh ||
      mesh.morphTargetInfluences ||
      mesh.children.length ||
      Array.isArray(mesh.material) ||
      mesh.material.transparent ||
      mesh.material.transmission ||
      mesh.geometry.attributes.skinIndex
    )
      return
    for (let o = mesh; o && o !== root; o = o.parent) if (!o.visible || dynamic.has(o)) return
    const matrix = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)
    if (matrix.determinant() <= 0) return
    const [x, y, z] = matrix.elements.slice(12, 15).map((v) => Math.floor((v + 32) / 64))
    leaves.push({ mesh, matrix, cell: x + ':' + y + ':' + z })
  }
  for (const { cache, imported, animated } of instances) {
    if (animated) continue
    for (const { obj } of cache.values()) {
      if (imported) obj.traverse(candidate)
      else if (obj) candidate(obj)
    }
  }
  // Logical visibility stays true when a batch draws the mesh. Release only
  // branches actually moved by a scene script, including across LOD regrouping.
  const batched = new Set(),
    moving = new Set()
  function release(objects) {
    const before = moving.size
    for (const o of objects)
      if (o !== root && !moving.has(o) && batched.size)
        o.traverse((child) => {
          if (batched.has(child)) moving.add(child)
        })
    if (moving.size !== before) regroup()
  }
  function restore() {
    if (!moving.size) return
    moving.clear()
    regroup()
  }
  let groups = [],
    count = 0
  function dispose() {
    for (const { batch, members } of groups) {
      batch.removeFromParent()
      batch.dispose()
      for (const { mesh } of members) mesh.visible = true
    }
    batched.clear()
    groups = []
    count = 0
  }
  function regroup() {
    dispose()
    const buckets = new Map()
    for (const leaf of leaves) {
      if (moving.has(leaf.mesh)) continue
      const { geometry, material } = leaf.mesh
      if (material.transparent || material.transmission) continue
      const key = leaf.cell + '/' + geometry.id + '/' + material.id
      if (!buckets.has(key)) buckets.set(key, [])
      buckets.get(key).push(leaf)
    }
    for (const members of buckets.values()) {
      if (members.length < 2) continue
      const { geometry, material } = members[0].mesh
      const batch = new InstancedMesh(geometry, material, members.length)
      groups.push({ batch, members })
      members.forEach(({ mesh, matrix }, i) => {
        batch.setMatrixAt(i, matrix)
        batched.add(mesh)
        mesh.visible = false
      })
      batch.computeBoundingSphere()
      root.add(batch)
      count += members.length
    }
  }
  regroup()
  return {
    regroup,
    release,
    restore,
    hidden: (mesh) => batched.has(mesh),
    dispose,
    stats: () => (count ? { instancing: { surfaces: count, batches: groups.length } } : {}),
  }
}

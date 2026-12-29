import { Box3, Vector3 } from 'three'

// Each placement shares LOD buffers and owns its selection. Swap only during
// rendering so picking, rig queries, editing and baking keep source vertex IDs.
export function placement(asset, meshes, parent, path) {
  const bounds = new Box3()
  parent.updateWorldMatrix(true, true)
  for (const mesh of meshes) bounds.expandByObject(mesh, true)
  const center = parent.worldToLocal(bounds.getCenter(new Vector3()))
  const size = bounds.getSize(new Vector3())
  const span = Math.max(size.x, size.y, size.z)
  const viewPoint = new Vector3()
  const source = meshes.map((m) => m.geometry)
  const materials = meshes.map((m) => m.material)
  let level = 0
  function select(camera, forced) {
    const before = level
    const last = asset.levels.length - 1
    if (forced !== null) level = Math.min(last, forced)
    else if (last) {
      parent.updateWorldMatrix(true, false)
      viewPoint
        .copy(center)
        .applyMatrix4(parent.matrixWorld)
        .applyMatrix4(camera.matrixWorldInverse)
      const coverage =
        (span * camera.projectionMatrix.elements[5]) /
        (2 * (camera.isPerspectiveCamera ? Math.max(0.001, -viewPoint.z) : 1))
      while (level < last && coverage < 0.3 / 2 ** level) level++
      while (level > 0 && coverage > 0.36 / 2 ** (level - 1)) level--
    }
    for (let i = 0; i < meshes.length; i++) {
      meshes[i].geometry = asset.levels[level][i]
      if (asset.materials) meshes[i].material = asset.materials[i]
    }
    return before !== level
  }
  function restore() {
    for (let i = 0; i < meshes.length; i++) {
      meshes[i].geometry = source[i]
      if (asset.materials) meshes[i].material = materials[i]
    }
  }
  return {
    select,
    restore,
    levels: asset.levels.length,
    info: () => ({
      ...(path && { path }),
      level,
      triangles: [...asset.triangles],
      ...(asset.textures && { textures: asset.textures, baked: asset.baked }),
    }),
  }
}

export function createAssets() {
  let placements = [],
    batches,
    first,
    forced = null
  return {
    install(next, groups) {
      batches = groups
      first = true
      placements = next
      forced = null
    },
    rebatch(groups) {
      batches = groups
      first = true
    },
    preview(level) {
      if (
        level !== null &&
        (!Number.isInteger(level) || level < 0 || !placements.some((p) => level < p.levels))
      )
        throw Error('LOD unavailable. Check stats.assets or build an asset first')
      forced = level
    },
    summary() {
      if (placements.length > 1) return { assetInstances: placements.length }
      return this.stats()
    },
    stats() {
      return {
        ...batches?.stats(),
        ...(placements.length && { assets: placements.map((p) => p.info()) }),
      }
    },
    draw(camera, render) {
      if (!placements.length) return render()
      camera.updateMatrixWorld()
      try {
        let changed = first
        for (const p of placements) if (p.select(camera, forced)) changed = true
        if (changed) batches?.regroup()
        first = false
        return render()
      } finally {
        for (const p of placements) p.restore()
      }
    },
  }
}

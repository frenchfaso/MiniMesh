import { theme } from './theme.js'
import { channel } from './channels.js'
import * as T from 'three/webgpu'

// Remember polygon boundaries before UV seams split vertices. Neither the edge
// buffers nor the preview materials belong to the editable or exported scene.
const boundaries = new WeakMap()
const wires = new WeakMap()
const staticEdges = new WeakMap()
export function registerPolygons(geometry, faces) {
  boundaries.set(geometry, { faces, position: geometry.attributes.position })
}

function wireGeometry(geometry) {
  const polygon = boundaries.get(geometry)
  if (!polygon) return new T.WireframeGeometry(geometry)
  const { position, faces } = polygon
  const indices = [],
    seen = new Set()
  for (const face of faces) {
    let a = face.at(-1)
    for (const b of face) {
      const key = Math.min(a, b) * position.count + Math.max(a, b)
      if (!seen.has(key)) {
        seen.add(key)
        indices.push(a, b)
      }
      a = b
    }
  }
  boundaries.delete(geometry)
  const edges = new T.BufferGeometry()
  edges.setAttribute('position', position)
  edges.setIndex(indices)
  return edges
}

function wire(obj, material, updated) {
  const g = obj.geometry
  let variants = wires.get(obj)
  if (!variants) wires.set(obj, (variants = new WeakMap()))
  let lines = variants.get(g)
  if (obj.isInstancedMesh) {
    // Share transforms with the scatter batch. A single LineSegments would
    // show only one copy at the origin.
    if (!lines) {
      lines = new T.InstancedMesh(
        g,
        new T.MeshBasicMaterial({ wireframe: true, transparent: true, depthWrite: false }),
        0,
      )
      lines.count = obj.count
      lines.instanceMatrix = obj.instanceMatrix
      lines.matrixAutoUpdate = false
      variants.set(g, lines)
      obj.addEventListener('dispose', () => {
        lines.material.dispose()
        lines.dispose()
      })
    }
    lines.material.color.copy(material.color)
    lines.material.opacity = material.opacity
    lines.matrix.copy(obj.matrixWorld)
    lines.matrixWorldNeedsUpdate = true
    return lines
  }
  if (!lines) {
    let edges
    if (obj.isSkinnedMesh || obj.morphTargetInfluences) {
      edges = new T.BufferGeometry()
      edges.setAttribute('position', g.attributes.position.clone())
      const indices = [],
        seen = new Set(),
        n = g.attributes.position.count
      const a = g.index?.array ?? Array.from({ length: n }, (_, i) => i)
      for (let i = 0; i < a.length; i += 3)
        for (let j = 0; j < 3; j++) {
          const s = a[i + j],
            t = a[i + ((j + 1) % 3)]
          const key = Math.min(s, t) * n + Math.max(s, t)
          if (!seen.has(key)) {
            seen.add(key)
            indices.push(s, t)
          }
        }
      edges.setIndex(indices)
      g.addEventListener('dispose', () => edges.dispose())
    } else {
      // Instances share the edge buffer but each needs its own world matrix.
      edges = staticEdges.get(g)
      if (!edges) {
        edges = wireGeometry(g)
        staticEdges.set(g, edges)
        g.addEventListener('dispose', () => edges.dispose())
      }
    }
    lines = new T.LineSegments(edges, material)
    lines.matrixAutoUpdate = false
    variants.set(g, lines)
  }
  // All viewports share the current pose. Sheet cells sample distinct times.
  if ((obj.isSkinnedMesh || obj.morphTargetInfluences) && !updated?.has(lines)) {
    updated?.add(lines)
    const attr = lines.geometry.attributes.position,
      p = new T.Vector3()
    for (let i = 0; i < attr.count; i++) {
      obj.getVertexPosition(i, p)
      attr.setXYZ(i, p.x, p.y, p.z)
    }
    attr.needsUpdate = true
    lines.frustumCulled = false
  }
  lines.material = material
  lines.matrix.copy(obj.matrixWorld)
  lines.matrixWorldNeedsUpdate = true
  return lines
}

const clay = [false, true].map(
  (flatShading) =>
    new T.MeshStandardMaterial({
      color: 0xbfc1c6,
      roughness: 0.78,
      side: T.DoubleSide,
      flatShading,
    }),
)
const ink = new T.LineBasicMaterial({
  color: 0x111111,
  transparent: true,
  opacity: 0.62,
  depthWrite: false,
})
const lightInk = new T.LineBasicMaterial({
  color: 0xeeeeee,
  transparent: true,
  opacity: 0.52,
  depthWrite: false,
})
const biased = new WeakMap()
function offset(material) {
  if (!biased.has(material)) {
    const copy = material.clone()
    copy.polygonOffset = true
    copy.polygonOffsetFactor = 1
    copy.polygonOffsetUnits = 1
    biased.set(material, copy)
    material.addEventListener('dispose', () => copy.dispose())
  }
  return biased.get(material)
}

export function drawView(renderer, scene, world, v, updatedWires) {
  const { mode, opacity, overlay } = v.style
  if (!opacity) return
  const onlyLines = mode === 'wireframe'
  const drawEdges = onlyLines || (overlay && mode !== 'xray')
  if (['solid', 'slope', 'surface', 'walk'].includes(mode) && !drawEdges)
    return renderer.render(scene, v.camera)
  if (onlyLines) {
    v.wireframe ??= new T.LineBasicMaterial({
      transparent: true,
      depthWrite: false,
    })
    v.wireframe.color.set(theme.palette.ink)
    v.wireframe.opacity = opacity
  } else if (mode === 'xray') {
    v.xray ??= new T.MeshStandardMaterial({
      roughness: 0.52,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    })
    v.xray.color.set(theme.light ? 0x686868 : 0xbababa)
    v.xray.opacity = opacity
  }
  const meshes = []
  world.traverseVisible((o) => {
    if (o.isMesh && o.geometry.attributes.position) meshes.push(o)
  })
  const originals = meshes.map((obj) => obj.material)
  const lines = []
  const visible = world.visible
  try {
    if (drawEdges) world.updateMatrixWorld()
    for (const obj of meshes) {
      if (
        mode === 'uv' ||
        (!obj.geometry.attributes.blend &&
          ['albedo', 'metalness', 'roughness', 'normal', 'ao'].includes(mode))
      )
        obj.material = Array.isArray(obj.material)
          ? obj.material.map((m) => channel(m, mode, !!obj.geometry.attributes.uv))
          : channel(obj.material, mode, !!obj.geometry.attributes.uv)
      if (mode === 'clay') obj.material = clay[Number(obj.material.flatShading)]
      if (mode === 'xray') obj.material = v.xray
      if (drawEdges) {
        const { r, g, b } = (obj.material[0] ?? obj.material).color
        const pen = r + g + b < 0.45 ? lightInk : ink
        const edge = wire(obj, onlyLines ? v.wireframe : pen, updatedWires)
        lines.push(edge)
        scene.add(edge)
        if (!onlyLines)
          obj.material = Array.isArray(obj.material)
            ? obj.material.map(offset)
            : offset(obj.material)
      }
    }
    if (onlyLines) world.visible = false
    renderer.render(scene, v.camera)
  } finally {
    world.visible = visible
    meshes.forEach((obj, i) => (obj.material = originals[i]))
    for (const edge of lines) scene.remove(edge)
  }
}

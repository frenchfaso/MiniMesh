import { progress } from '../api/jobs.js'
import { BufferAttribute, BufferGeometry, CanvasTexture, SRGBColorSpace, Vector3 } from 'three'
import { projectUV } from '../model/uv.js'
import { resolveMaterial } from './recipe.js'
import { projectionMaterial } from './sheets.js'
import { maps as mapKeys } from '../model/materials.js'

// Split every attribute together, including skin and morph streams. Source
// vertex numbers in the editor and animation program never change.
export function remapAtlas(g, { index, xref, uv }, flat = false) {
  function copy(a) {
    const n = a.itemSize,
      bytes = new a.array.constructor(xref.length * n)
    for (let i = 0; i < xref.length; i++)
      for (let j = 0; j < n; j++) bytes[i * n + j] = a.array[xref[i] * n + j]
    const value = new BufferAttribute(bytes, n, a.normalized)
    value.name = a.name
    return value
  }
  const out = new BufferGeometry()
  out.setIndex(new BufferAttribute(index, 1))
  for (const [key, a] of Object.entries(g.attributes))
    if (key !== 'uv') out.setAttribute(key, copy(a))
  out.setAttribute('uv', new BufferAttribute(uv, 2))
  out.morphTargetsRelative = g.morphTargetsRelative
  for (const [key, attrs] of Object.entries(g.morphAttributes))
    out.morphAttributes[key] = attrs.map(copy)
  if (flat) out.computeVertexNormals()
  out.computeTangents()
  // Degenerate triangles have no UV derivative. Keep a finite orthogonal
  // fallback for portable glTF tangents, including unused pole vertices.
  const { normal, tangent } = out.attributes
  for (let i = 0; i < tangent.count; i++) {
    if (Math.hypot(tangent.getX(i), tangent.getY(i), tangent.getZ(i)) > 0.99) continue
    const n = new Vector3().fromBufferAttribute(normal, i)
    const t = (Math.abs(n.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0))
      .cross(n)
      .normalize()
    if (!t.lengthSq()) t.set(1, 0, 0)
    tangent.setXYZW(i, t.x, t.y, t.z, 1)
  }
  return out
}

function pixels(img) {
  const c = document.createElement('canvas')
  c.width = img.naturalWidth ?? img.width
  c.height = img.naturalHeight ?? img.height
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0)
  return ctx.getImageData(0, 0, c.width, c.height)
}
function texture(data, size, color) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  c.getContext('2d').putImageData(new ImageData(data, size, size), 0, 0)
  const map = new CanvasTexture(c)
  if (color) map.colorSpace = SRGBColorSpace
  return map
}
const buffers = (g) => ({
  index: g.index.array,
  position: g.attributes.position.array,
  normal: g.attributes.normal.array,
})
// The shared dispatcher serializes builds. Release the worker after idle time.
let worker,
  timer,
  serial = 0
const imageIds = new WeakMap()
function release() {
  worker?.terminate()
  worker = null
}
async function run(data) {
  clearTimeout(timer)
  worker ??= new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(Error(e.message || 'Texture worker failed'))
      worker.onmessage = ({ data }) =>
        data.phase
          ? progress(data.phase, data.progress)
          : data.error
            ? reject(Error(data.error))
            : resolve(data)
      worker.postMessage(
        data,
        Array.from(data.images.values(), (img) => img.data.buffer),
      )
    })
  } catch (error) {
    release()
    throw error
  } finally {
    timer = setTimeout(release, 120000)
  }
}

export async function makeAtlas(meshes, base, context, requested, density = {}) {
  const { recipes, palette, images } = context
  const size = requested ?? 512
  const priorities = new Set(Object.keys(density))
  const inputs = new Map(),
    ids = new Map()
  // Send one decoded buffer per image. Keep data URLs out of worker messages.
  function image(path) {
    if (!ids.has(path)) {
      // A replacement upload at the same path must invalidate its users.
      const source = images.get(path)
      if (!imageIds.has(source)) imageIds.set(source, 'img' + ++serial)
      const id = imageIds.get(source)
      if (!inputs.has(id)) inputs.set(id, pixels(source))
      ids.set(path, id)
    }
    return ids.get(path)
  }
  function material(spec) {
    const copy = { ...spec }
    for (const k of mapKeys) if (copy[k]) copy[k] = image(copy[k])
    return copy
  }
  const parts = recipes.map(({ o, spec, auto, matrix }, i) => {
    const mesh = meshes[i],
      low = base[i]
    const name = o.mode === 'mesh' ? o.id : o.group
    priorities.delete(name)
    const part = {
      density: Object.hasOwn(density, name) ? density[name] : 1,
      bake: !!requested || auto,
      flat: mesh.material.flatShading,
      matrix: mesh.isSkinnedMesh ? mesh.matrix.toArray() : matrix,
      high: buffers(mesh.geometry),
      low: buffers(low),
    }
    if (!part.bake) return part
    const effects = (o.effects ?? []).map((e) => {
      if (e.project)
        return {
          project: e.project.map((p) => {
            const spec = projectionMaterial(context.sheets, p)
            return {
              ...p,
              image: image(p.image),
              ...(spec && { finish: material(resolveMaterial(spec)) }),
            }
          }),
        }
      const mask = { ...e.mask }
      if (mask.mask) mask.mask = image(mask.mask)
      return {
        mask,
        layer: material(resolveMaterial(palette.get(e.layer) ?? { type: e.layer })),
        mapping: e.uv,
        corners:
          e.uv && !['auto', 'triplanar'].includes(e.uv[0]) ? projectUV(low, e.uv, true) : undefined,
      }
    })
    return {
      ...part,
      base: material(spec),
      effects,
      mapping: o.uv ?? ['box'],
      uv: low.attributes.uv?.array,
    }
  })
  if (priorities.size)
    throw Error('Unknown density target ' + [...priorities][0] + '. Use mesh ID or field group')
  const { charts, output, baked } = await run({ parts, images: inputs, size })
  const maps = Object.fromEntries(
    Object.entries(output).map(([k, data]) => [
      k,
      texture(data, size, k === 'color' || k === 'glow'),
    ]),
  )
  const materials = meshes.map((mesh, i) => {
    if (!charts[i]) return mesh.material
    const m = mesh.material.clone()
    m.color.set(0xffffff)
    m.map = maps.color
    m.normalMap = maps.normal
    m.normalScale.setScalar(1)
    m.aoMap = m.metalnessMap = m.roughnessMap = maps.orm
    m.metalness = m.roughness = 1
    if (maps.glow) {
      m.emissiveMap = maps.glow
      m.emissive.set(0xffffff)
    }
    return m
  })
  const geometries = base.map((g, i) => (charts[i] ? remapAtlas(g, charts[i], parts[i].flat) : g))
  return {
    materials,
    charts: charts.map((chart) => chart?.repaired ?? 0),
    geometries,
    size,
    baked,
    dispose() {
      geometries.forEach((g, i) => {
        if (charts[i]) {
          g.dispose()
          materials[i].dispose()
        }
      })
      for (const map of Object.values(maps)) map.dispose()
    },
  }
}

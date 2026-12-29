import * as T from 'three/webgpu'
import { attribute, float, normalMap, texture, uv, vec3 } from 'three/tsl'
import { cellMaterial, cellPath, rectangles } from '../surface/sheets.js'
import { localURL } from '../viewport/images.js'
import { terrainMaps } from './schema.js'
import { resolveMaterial } from '../surface/recipe.js'
import { round, xyz, check } from '../animation/schema.js'
import { progress } from '../api/jobs.js'
import { gradient, scatter, hash } from './field.js'
import { worldSurface } from './world.js'

// Keep the original bytes even for atlas crops. Browser-decoded thumbnails
// and canvases may have already lost the low bits of a 16-bit heightmap.
export function mapSource(path, images, sheets) {
  let crop
  if (cellPath(path)) {
    const [id, cell, ...extra] = path.slice(1).split('.')
    const sheet = sheets?.get(id)
    check(sheet && !extra.length, 'Unknown terrain atlas ' + path)
    if (cell !== 'full') {
      const img = images.get(sheet.path)
      crop = rectangles(sheet, img.naturalWidth, img.naturalHeight).get(cell)
      check(crop, 'Unknown terrain atlas cell ' + path)
    }
    path = sheet.path
  }
  if (path.startsWith('data:')) {
    check(/^data:image\/(png|jpeg|webp|bmp);base64,/i.test(path), 'Expected a raster terrain map')
    return { url: path, crop }
  }
  return { url: localURL(path), crop }
}

let last
async function evaluate(terrain, stamps, images, sheets) {
  const options = { ...terrain },
    sources = {}
  for (const kind of terrainMaps) {
    if (terrain[kind]) sources[kind] = mapSource(terrain[kind], images, sheets)
    delete options[kind]
  }
  // Keep the sampled grid across stamp and material edits. Compare immutable
  // URLs directly, without serializing embedded files into the cache key.
  const key = JSON.stringify([options, ...stamps])
  const grid = options.size / options.cell
  const reuse =
    grid === last?.grid &&
    terrainMaps.every((kind) => {
      const a = sources[kind],
        b = last.sources[kind]
      return a?.url === b?.url && String(a?.crop) === String(b?.crop)
    })
  if (reuse && last.key === key) return last.field
  progress('terrain')
  const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  try {
    const { field, maps } = await new Promise((resolve, reject) => {
      w.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data))
      w.onerror = (e) => reject(Error(e.message || 'Terrain worker unavailable'))
      if (reuse) {
        const { maps } = last
        last = null
        w.postMessage(
          { options, stamps, maps },
          Object.values(maps).map((m) => m.samples.buffer),
        )
      } else w.postMessage({ options, stamps, sources })
    })
    last = { key, sources, grid, maps, field }
    return field
  } finally {
    w.terminate()
  }
}

// Keep the full perimeter on every patch. Only decimate the interior.
// At a coarse boundary fan triangles from the cell center to the fine edge.
export function patchIndex(n, step) {
  const a = [],
    s = n + 1
  for (let j = 0; j < n; j += step)
    for (let i = 0; i < n; i += step) {
      const k = j * s + i,
        b = k + step,
        c = k + s * step,
        d = c + step
      if (step === 1 || (i && j && i + step < n && j + step < n)) {
        a.push(k, c, b, b, c, d)
        continue
      }
      const center = (k + d) / 2
      for (const [p, q, edge] of [
        [k, c, !i],
        [c, d, j + step === n],
        [d, b, i + step === n],
        [b, k, !j],
      ]) {
        const count = edge ? step : 1,
          delta = (q - p) / count
        for (let t = 0; t < count; t++) a.push(center, p + t * delta, p + (t + 1) * delta)
      }
    }
  return new T.Uint16BufferAttribute(a, 1)
}
const defaults = new Map([
  ['grass', '#819656'],
  ['rock', '#8d877f'],
  ['dirt', '#916346'],
  ['sand', '#e7c688'],
])
function finishes(field, palette, images, own, slope, sheets) {
  const layers = field.surface.map(([name, meters]) => {
    const spec =
      palette.get(name) ??
      cellMaterial(sheets, name) ??
      (defaults.has(name) && { color: defaults.get(name), roughness: 0.93 })
    check(spec, 'Unknown terrain material ' + name)
    return { meters, spec: resolveMaterial(spec) }
  })
  const textures = new Map()
  const weight = attribute('blend', 'vec4')
  const mix = (fn) =>
    layers
      .map(({ spec, meters }, i) => {
        const map = (path, color = false) => {
          const key = (color ? 'color' : 'map') + path
          if (!textures.has(key)) {
            check(images.has(path), 'Missing terrain bitmap')
            const t = own(new T.Texture(images.get(path)))
            if (color) t.colorSpace = T.SRGBColorSpace
            t.wrapS = t.wrapT = T.RepeatWrapping
            t.needsUpdate = true
            textures.set(key, t)
          }
          return texture(textures.get(key), uv().div(meters))
        }
        return fn(spec, map, i).mul(weight[['x', 'y', 'z', 'w'][i]])
      })
      .reduce((a, b) => a.add(b))
  const material = own(new T.MeshStandardNodeMaterial())
  const rgb = (hex) => vec3(...new T.Color(hex).toArray())
  const color = mix((s, map) => (s.map ? rgb(s.color).mul(map(s.map, true).rgb) : rgb(s.color)))
  material.colorNode = color.mul(attribute('tint', 'float'))
  material.roughnessNode = mix((s, map) =>
    s.roughnessMap ? map(s.roughnessMap).g.mul(s.roughness) : float(s.roughness),
  )
  material.metalnessNode = mix((s, map) =>
    s.metalnessMap ? map(s.metalnessMap).b.mul(s.metalness) : float(s.metalness),
  )
  const has = (k) => layers.some(({ spec }) => spec[k])
  const normal = mix((s, map) =>
    s.normalMap
      ? map(s.normalMap)
          .rgb.sub(0.5)
          .mul(vec3(s.normalScale ?? 1, s.normalScale ?? 1, 1))
          .add(0.5)
      : vec3(0.5, 0.5, 1),
  )
  if (has('normalMap')) material.normalNode = normalMap(normal)
  const ao = mix((s, map) => (s.aoMap ? map(s.aoMap).r : float(1)))
  if (has('aoMap')) material.aoNode = ao
  check(textures.size <= 12, 'Use packed ORM channels to stay within 12 terrain textures')
  const debug = (node) => {
    const m = own(new T.MeshBasicNodeMaterial())
    m.colorNode = node
    return m
  }
  const grade = attribute('grade', 'float')
  return {
    solid: material,
    normal: debug(normal),
    ao: debug(vec3(ao)),
    albedo: debug(color),
    roughness: debug(vec3(material.roughnessNode)),
    metalness: debug(vec3(material.metalnessNode)),
    surface: debug(mix((s, m, i) => rgb(['#67bf74', '#c890fe', '#e5a564', '#6fcaff'][i]))),
    slope: debug(vec3(grade.div(55).min(1), float(1).sub(grade.div(60)).max(0), 0.08)),
    walk: debug(grade.lessThanEqual(slope).select(rgb('#45c297'), rgb('#ed675e'))),
  }
}

function patch(d, x, z, side, indices, own) {
  const count = (side + 1) ** 2,
    positions = new Float32Array(count * 3),
    normals = new Float32Array(count * 3),
    coords = new Float32Array(count * 2),
    weights = new Uint8Array(count * 4),
    tint = new Float32Array(count),
    grade = new Float32Array(count)
  let k = 0
  for (let j = z; j <= z + side; j++)
    for (let i = x; i <= x + side; i++, k++) {
      const ix = j * (d.n + 1) + i
      const u = i * d.cell - d.size / 2,
        v = j * d.cell - d.size / 2
      positions.set([u, d.h[ix], v], 3 * k)
      const [dx, dz] = gradient(d, i, j),
        norm = Math.hypot(dx, 1, dz)
      normals.set([-dx / norm, 1 / norm, -dz / norm], 3 * k)
      coords.set([u, -v], 2 * k)
      weights.set(d.weights.subarray(4 * ix, 4 * ix + 4), 4 * k)
      grade[k] = d.slope[ix]
      tint[k] =
        0.86 +
        0.15 * hash(i, j, d.seed) +
        0.06 * Math.sin(u * 0.39 + Math.cos(v * 0.21)) * Math.cos(v * 0.18)
    }
  const g = own(new T.BufferGeometry())
  for (const [name, array, size] of [
    ['position', positions, 3],
    ['normal', normals, 3],
    ['blend', weights, 4],
    ['grade', grade, 1],
    ['tint', tint, 1],
    ['uv', coords, 2],
  ])
    g.setAttribute(name, new T.BufferAttribute(array, size, array === weights))
  g.computeBoundingSphere()
  const levels = indices.map((index) => {
    const geo = index === indices[0] ? g : own(new T.BufferGeometry())
    geo.attributes = g.attributes
    geo.boundingSphere = g.boundingSphere
    geo.setIndex(index)
    return geo
  })
  return levels
}

// Keep the expensive field, materials and patch buffers while only the
// source of a tree/prop changes. Each graph still owns its transforms.
async function terrainLayer(runtime, images, sheets, previous) {
  const { entry, def } = runtime.land
  const slope = runtime.config.motor?.slope ?? 45
  if (previous?.def === def && previous.slope === slope && previous.id === entry.id) {
    previous.refs++
    return previous
  }
  const field = await evaluate(entry.components.terrain, entry.stamp ?? new Map(), images, sheets)
  const side = Math.min(64, field.n)
  const indices = [1, 2, 4, 8].map((s) => patchIndex(side, s))
  const resources = []
  const own = (obj) => {
    resources.push(obj)
    return obj
  }
  const dispose = () => resources.forEach((o) => o.dispose())
  try {
    const materials = finishes(field, def.palette, images, own, slope, sheets)
    const patches = []
    for (let z = 0; z < field.n; z += side)
      for (let x = 0; x < field.n; x += side) patches.push(patch(field, x, z, side, indices, own))
    return { def, id: entry.id, slope, field, side, materials, patches, refs: 1, dispose }
  } catch (e) {
    dispose()
    throw e
  }
}
export async function landscape(runtime, sources, images, sheets, previous) {
  const { entry } = runtime.land
  const rules = entry.stamp ?? new Map()
  const layer = await terrainLayer(runtime, images, sheets, previous)
  const { field, side, materials, patches } = layer
  const owned = [],
    own = (v) => {
      owned.push(v)
      return v
    }
  const dispose = () => {
    owned.forEach((obj) => obj.dispose())
    if (!--layer.refs) layer.dispose()
  }
  try {
    const system = worldSurface(field, runtime)
    const root = entry.object
    const chunks = patches.map((levels) => {
      const mesh = new T.Mesh(levels[0], materials.solid)
      mesh.name = entry.path
      root.add(mesh)
      return { mesh, levels, center: levels[0].boundingSphere.center.clone().add(system.origin) }
    })
    const instances = Object.create(null)
    let planted = 0,
      extraTri = 0,
      extraVertices = 0,
      batches = 0
    for (const [key, rule] of entry.scatter ?? []) {
      const source = sources.get(rule.source)
      const points = scatter(field, key, rule)
      planted += points.length
      check(planted <= 100000, 'Too many instances. Increase spacing')
      const cells = new Map()
      for (const [x, y, z, angle, scale] of points) {
        const id = Math.floor(x / 64) + ':' + Math.floor(z / 64)
        if (!cells.has(id)) cells.set(id, [])
        cells.get(id).push(
          new T.Matrix4()
            .makeRotationY(angle)
            .scale(new T.Vector3(scale, scale, scale))
            .setPosition(x, y, z),
        )
      }
      for (const [i, obj] of source.surfaces.entries()) {
        const geometry = source.asset?.levels[0][i] ?? obj.geometry
        const mat = source.asset?.materials?.[i] ?? obj.material
        extraTri +=
          ((geometry.index?.count ?? geometry.attributes.position.count) / 3) * points.length
        extraVertices += geometry.attributes.position.count * points.length
        check(
          extraTri <= 20000000 && batches + cells.size <= 4096,
          'Scatter too heavy. Reduce source triangles or density',
        )
        for (const transforms of cells.values()) {
          const group = own(new T.InstancedMesh(geometry, mat, transforms.length))
          const matrix = new T.Matrix4()
          transforms.forEach((m, j) =>
            group.setMatrixAt(
              j,
              matrix.multiplyMatrices(m, source.localMatrices?.[i] ?? obj.matrix),
            ),
          )
          group.name = key
          group.computeBoundingSphere()
          root.add(group)
          batches++
        }
      }
      instances[key] = points.length
    }
    root.updateWorldMatrix(true, true)
    const bounds = new T.Box3().setFromObject(root)
    const triangles = 2 * field.n ** 2 + extraTri
    const views = {}
    const projection = new T.Matrix4(),
      frustum = new T.Frustum()
    function select(view) {
      const { camera, h, key } = view
      const scale = (h * camera.projectionMatrix.elements[5] * field.cell) / 2
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      frustum.setFromProjectionMatrix(projection, camera.coordinateSystem)
      let drawn = 0,
        visible = 0
      for (const { mesh, levels, center } of chunks) {
        const dist = camera.isPerspectiveCamera
          ? Math.max(0.1, center.distanceTo(camera.position) - side * field.cell * 0.72)
          : 1
        // Preserve narrow paint strokes and cliff edges when inspecting from above.
        const px = (scale / dist) * (camera.isOrthographicCamera ? 2 : 1)
        mesh.geometry = levels[px >= 4 ? 0 : px >= 2 ? 1 : px >= 1 ? 2 : 3]
        mesh.material = materials[view.style.mode] ?? materials.solid
        if (frustum.intersectsObject(mesh)) {
          drawn += mesh.geometry.index.count / 3
          visible++
        }
      }
      views[key] = [visible, drawn]
    }
    function info(key) {
      if (key !== undefined) {
        const row = rules.get(key) ?? entry.scatter?.get(key)
        check(row, 'Unknown terrain rule ' + key)
        return structuredClone(row)
      }
      return {
        id: entry.path,
        origin: xyz(system.origin),
        size: field.size,
        cell: field.cell,
        ...(field.heightmap && { heightmap: field.heightmap }),
        ...(field.splatmap && { splatmap: field.splatmap }),
        range: [round(field.min + system.origin.y), round(field.max + system.origin.y)],
        surface: field.surface.map((row) => row[0]),
        patches: chunks.length,
        stamp: [...rules.keys()],
        scatter: instances,
        batches,
        views: structuredClone(views),
      }
    }
    return {
      ...system,
      layer,
      triangles,
      vertices: chunks.length * (side + 1) ** 2 + extraVertices,
      bounds,
      select,
      info,
      dispose,
    }
  } catch (e) {
    dispose()
    throw e
  }
}

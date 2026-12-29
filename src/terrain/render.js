import { makeLayer, mountLandscape } from './landscape.js'
export { patchIndex } from './landscape.js'
import { cellMaterial, cellPath, rectangles } from '../surface/sheets.js'
import { localURL } from '../viewport/images.js'
import { terrainMaps } from './schema.js'
import { resolveMaterial } from '../surface/recipe.js'
import { check } from '../animation/schema.js'
import { progress } from '../api/jobs.js'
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

const defaults = new Map([
  ['grass', '#819656'],
  ['rock', '#8d877f'],
  ['dirt', '#916346'],
  ['sand', '#e7c688'],
])
function surfaces(field, palette, sheets) {
  return field.surface.map(([name, meters]) => {
    const spec =
      palette.get(name) ??
      cellMaterial(sheets, name) ??
      (defaults.has(name) && { color: defaults.get(name), roughness: 0.93 })
    check(spec, 'Unknown terrain material ' + name)
    return { meters, spec: resolveMaterial(spec) }
  })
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
  return makeLayer(runtime, field, surfaces(field, def.palette, sheets), images)
}
export async function landscape(runtime, sources, images, sheets, previous) {
  return mountLandscape(runtime, sources, await terrainLayer(runtime, images, sheets, previous))
}

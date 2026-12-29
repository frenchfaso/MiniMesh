import { check } from '../animation/schema.js'
import { decode } from '../viewport/references.js'
import { storeAssets } from './library.js'
import { importedRecipe, unpack } from './package.js'

const channels = new Map(
  Object.entries({
    color: 'map',
    basecolor: 'map',
    diffuse: 'map',
    albedo: 'map',
    normal: 'normalMap',
    normalgl: 'normalMap',
    metallic: 'metalnessMap',
    metalness: 'metalnessMap',
    roughness: 'roughnessMap',
    orm: 'orm',
    ao: 'aoMap',
    height: 'heightMap',
    emissive: 'emissiveMap',
  }),
)
const stem = (name) => name.replace(/\.[^.]*$/, '')
export function groupMaterials(textures) {
  const groups = new Map()
  for (const { name, data, preview } of textures) {
    const match = name.match(/^(.+?)[._ -](base[_ -]?color|[a-z]+)$/i)
    if (!match) continue
    const key = channels.get(match[2].toLowerCase().replace(/[_ -]/, ''))
    if (!key) continue
    const id = match[1]
    if (!groups.has(id)) groups.set(id, { name: id, kind: 'material', data: {} })
    const row = groups.get(id)
    check(!row.data[key], 'Duplicate ' + key + ' for ' + id)
    row.data[key] = data
    if (key === 'map') row.preview = preview
  }
  return [...groups.values()]
    .filter((g) => g.data.map)
    .map((g) => ({ ...g, channels: Object.keys(g.data) }))
}
async function previewOf(src) {
  const img = await decode(src)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 360 / img.width, 240 / img.height)
  canvas.width = Math.max(1, Math.round(img.width * scale))
  canvas.height = Math.max(1, Math.round(img.height * scale))
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/webp', 0.84)
}
function binary(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () =>
      resolve('data:application/octet-stream;base64,' + reader.result.split(',')[1])
    reader.readAsDataURL(file)
  })
}
export async function importSelection(list, replace, thumbnail) {
  check(list.length, 'Stage local files first. See help library')
  const names = new Set(),
    entries = [],
    textures = [],
    sidecars = new Map(),
    used = new Set()
  for (const { file, src, info } of list) {
    const { name } = file
    check(!names.has(name), 'Use unique filenames')
    names.add(name)
    if (src) {
      sidecars.set(name, src)
      textures.push({
        name: stem(name),
        kind: 'texture',
        data: src,
        ...(info.hdr
          ? { hdr: true }
          : { size: [info.width, info.height], preview: await previewOf(src) }),
      })
    } else if (/\.(mtl|bin)$/i.test(name)) sidecars.set(name, await binary(file))
    else if (/\.(json|slopstudio|minimesh)$/i.test(name)) {
      const commands = /\.json$/i.test(name) ? JSON.parse(await file.text()) : await unpack(file)
      entries.push(importedRecipe(commands, stem(name)))
    } else check(/\.(glb|gltf|obj|fbx)$/i.test(name), 'Unsupported file ' + name)
  }
  for (const { file } of list) {
    const name = file.name
    if (!/\.(glb|gltf|obj|fbx)$/i.test(name)) continue
    const { loadModel } = await import('./external.js')
    const bundle = { name, data: await binary(file), files: [...sidecars] }
    const loaded = await loadModel(bundle)
    try {
      bundle.files = bundle.files.filter(([key]) => loaded.used.has(key))
      for (const key of loaded.used) used.add(key)
      entries.push({
        name: stem(name),
        kind: 'model',
        scene: 'Model',
        ...loaded.info,
        preview: thumbnail(loaded.root),
        data: [
          ['scene', 'Model'],
          ['source', bundle],
        ],
      })
    } finally {
      loaded.dispose()
    }
  }
  for (const name of sidecars.keys())
    if (/\.(mtl|bin)$/i.test(name)) check(used.has(name), 'Unused dependency ' + name)
  entries.push(...textures, ...groupMaterials(textures))
  check(entries.length, 'Nothing to import')
  const ids = new Set()
  for (const entry of entries) {
    const base = entry.name.slice(0, 64).trim()
    let id = base
    for (let i = 1; ids.has(id); i++) id = base.slice(0, 45) + '_' + entry.kind + (i === 1 ? '' : i)
    entry.name = id
    ids.add(id)
  }
  const result = await storeAssets(entries, replace, true)
  return result.map(({ name, kind }) => [name, kind])
}

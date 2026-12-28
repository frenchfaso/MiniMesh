import { MeshBasicMaterial, CanvasTexture, DoubleSide, RepeatWrapping, SRGBColorSpace } from 'three'
const previews = new WeakMap()
let checker
function uvGrid() {
  if (checker) return checker
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#a693e1' : '#483b64'
      ctx.fillRect(x * 32, y * 32, 32, 32)
      ctx.fillStyle = '#eeeeff'
      ctx.fillText(String.fromCharCode(65 + y) + (x + 1), x * 32 + 4, y * 32 + 20)
    }
  checker = new CanvasTexture(canvas)
  checker.wrapS = checker.wrapT = RepeatWrapping
  checker.colorSpace = SRGBColorSpace
  return checker
}
// An atlas can be shared by dozens of different materials.
const extracted = new WeakMap()
function extract(source, mode, factor) {
  const canvas = document.createElement('canvas')
  canvas.width = source.image.width
  canvas.height = source.image.height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(source.image, 0, 0)
  if (mode !== 'normal') {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const data = pixels.data,
      k = { ao: 0, roughness: 1, metalness: 2 }[mode]
    for (let i = 0; i < data.length; i += 4)
      data[i] = data[i + 1] = data[i + 2] = data[i + k] * factor
    ctx.putImageData(pixels, 0, 0)
  }
  const owned = new CanvasTexture(canvas)
  owned.wrapS = source.wrapS
  owned.wrapT = source.wrapT
  owned.colorSpace = SRGBColorSpace
  return owned
}
// Use ordinary unlit materials on both backends. Cache channel extraction
// until the owning material is released. Never write into source textures.
export function channel(material, mode, hasUV) {
  let variants = previews.get(material)
  if (!variants) previews.set(material, (variants = new Map()))
  const key = mode + hasUV
  if (variants.has(key)) return variants.get(key)
  const m = new MeshBasicMaterial({ side: DoubleSide, toneMapped: false })
  let release
  if (mode === 'uv') {
    if (hasUV) m.map = uvGrid()
    else m.color.set('#502a38')
  } else if (mode === 'albedo') {
    m.map = material.map
    m.color.copy(material.color)
  } else {
    const source = material[mode + 'Map']
    const factor = material[mode] ?? 1
    if (source) {
      const maps = extracted.get(source) ?? new Map()
      extracted.set(source, maps)
      const id = mode + ':' + factor
      let entry = maps.get(id)
      if (!entry) {
        entry = { map: extract(source, mode, factor), users: 0 }
        maps.set(id, entry)
      }
      entry.users++
      m.map = entry.map
      release = () => {
        if (--entry.users === 0) {
          entry.map.dispose()
          maps.delete(id)
        }
      }
    } else if (mode === 'normal') m.color.set('#8080ff')
    else m.color.setRGB(factor, factor, factor, SRGBColorSpace)
  }
  variants.set(key, m)
  function dispose() {
    material.removeEventListener('dispose', dispose)
    variants.delete(key)
    m.dispose()
    release?.()
  }
  material.addEventListener('dispose', dispose)
  return m
}

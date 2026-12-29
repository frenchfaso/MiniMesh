import { strFromU8, strToU8, zipSync, unzipSync } from 'three/addons/libs/fflate.module.js'

// Disk only. Normal Play uses structured clone directly. Encode data separately
// from the manifest so large terrain and geometry buffers never become JSON.
const types = {
  Float32Array,
  Float64Array,
  Int8Array,
  Int16Array,
  Int32Array,
  Uint8Array,
  Uint8ClampedArray,
  Uint16Array,
  Uint32Array,
}
export async function encodeGame(packet) {
  const files = {},
    ids = new Map()
  const pending = new Set(packet.images.values())
  try {
    for (const image of pending) {
      if (image.data) continue
      const canvas = new OffscreenCanvas(image.width, image.height)
      canvas.getContext('2d').drawImage(image, 0, 0)
      pending.delete(image)
      image.close()
      const id = 'image' + ids.size
      files[id] = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())
      ids.set(image, id)
    }
  } finally {
    for (const image of pending) if (!image.data) image.close()
  }
  function encode(value) {
    if (value === undefined) return ['undefined']
    if (typeof value === 'number' && !Number.isFinite(value)) return ['number', String(value)]
    if (!value || typeof value !== 'object') return value
    if (ArrayBuffer.isView(value)) {
      const type = value.constructor.name
      if (!Object.hasOwn(types, type)) throw Error('Unsupported runtime buffer ' + type)
      if (!ids.has(value)) {
        const id = 'buffer' + ids.size
        files[id] = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        ids.set(value, id)
      }
      return [type, ids.get(value)]
    }
    if (ids.has(value)) return ['image', ids.get(value)]
    if (value instanceof Map) return ['map', Array.from(value, ([k, v]) => [encode(k), encode(v)])]
    if (Array.isArray(value)) return ['array', value.map(encode)]
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]))
  }
  files.scene = strToU8(JSON.stringify(encode(packet)))
  return zipSync(files, { level: 1 })
}

export async function decodeGame(bytes) {
  const files = unzipSync(bytes),
    values = new Map()
  for (const [id, data] of Object.entries(files)) {
    if (id.startsWith('image'))
      values.set(
        id,
        await createImageBitmap(new Blob([data], { type: 'image/png' }), {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        }),
      )
  }
  function decode(row) {
    if (!row || typeof row !== 'object') return row
    if (!Array.isArray(row))
      return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, decode(v)]))
    const [type, data] = row
    if (type === 'undefined') return undefined
    if (type === 'number') return Number(data)
    if (type === 'array') return data.map(decode)
    if (type === 'map') return new Map(data.map(([k, v]) => [decode(k), decode(v)]))
    if (type === 'image') return values.get(data)
    if (!Object.hasOwn(types, type)) throw Error('Unsupported runtime buffer')
    if (!values.has(data)) {
      const bytes = files[data]
      values.set(
        data,
        new types[type](
          bytes.buffer,
          bytes.byteOffset,
          bytes.byteLength / types[type].BYTES_PER_ELEMENT,
        ),
      )
    }
    return values.get(data)
  }
  return decode(JSON.parse(strFromU8(files.scene)))
}

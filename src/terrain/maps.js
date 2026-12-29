// Decode data maps in the terrain worker. PNG samples must never pass through
// canvas color conversion, premultiplication or an 8-bit intermediate.
import { convertIndexedToRgb, decode, hasPngSignature } from 'fast-png'

function dimensions(width, height) {
  if (!width || !height || width * height > 4096 ** 2)
    throw Error('Use up to 16 megapixels per terrain map')
}

async function pixels(url) {
  const response = await fetch(url, { redirect: 'error' })
  if (!response.ok) throw Error('Could not load bitmap')
  const blob = await response.blob()
  const header = new Uint8Array(await blob.slice(0, 24).arrayBuffer())
  if (hasPngSignature(header)) {
    const view = new DataView(header.buffer)
    dimensions(view.getUint32(16), view.getUint32(20))
    const image = decode(await blob.arrayBuffer(), { checkCrc: true })
    if (image.palette) {
      image.data = convertIndexedToRgb(image)
      image.channels = image.palette[0].length
      image.depth = 8
    }
    if (image.depth !== 8 && image.depth !== 16) throw Error('Use an 8 or 16-bit PNG')
    return image
  }
  if (!/^image\/(jpeg|webp|bmp)$/i.test(blob.type)) throw Error('Use PNG, JPEG, WebP or BMP')
  const image = await createImageBitmap(blob)
  try {
    const { width, height } = image
    dimensions(width, height)
    const ctx = new OffscreenCanvas(width, height).getContext('2d')
    ctx.drawImage(image, 0, 0)
    return {
      width,
      height,
      channels: 4,
      depth: 8,
      data: ctx.getImageData(0, 0, width, height).data,
    }
  } finally {
    image.close()
  }
}

// Match the four corners to vertices, not cell centers. The top view looks
// along −Y with +X right and +Z down.
export async function sampleMap({ url, crop }, n, kind) {
  const { width, height, channels, depth, data } = await pixels(url)
  const [x0, y0, w, h] = crop ?? [0, 0, width, height]
  if (x0 + w > width || y0 + h > height) throw Error('Terrain map crop outside image')
  const rgb = kind === 'splatmap'
  if (rgb && channels < 3) throw Error('Expected RGB weights, black for the base layer')
  const stride = rgb ? 3 : 1
  const samples = new Float32Array((n + 1) ** 2 * stride)
  const scale = 1 / (2 ** depth - 1)
  const pixel = (k, c) =>
    rgb
      ? data[k + c]
      : channels < 3
        ? data[k]
        : 0.2126 * data[k] + 0.7152 * data[k + 1] + 0.0722 * data[k + 2]
  let k = 0
  for (let j = 0; j <= n; j++) {
    const v = (j * (h - 1)) / n,
      y = Math.floor(v),
      fy = v - y
    const down = y + 1 < h ? width * channels : 0
    for (let i = 0; i <= n; i++) {
      const u = (i * (w - 1)) / n,
        x = Math.floor(u),
        fx = u - x
      const a = ((y0 + y) * width + x0 + x) * channels,
        b = a + (x + 1 < w ? channels : 0)
      for (let c = 0; c < stride; c++) {
        const top = pixel(a, c) * (1 - fx) + pixel(b, c) * fx
        const bottom = pixel(a + down, c) * (1 - fx) + pixel(b + down, c) * fx
        samples[k++] = (top * (1 - fy) + bottom * fy) * scale
      }
    }
  }
  return { samples, info: [w, h, depth] }
}

import { simplify } from './simplify.js'

self.onmessage = async ({ data: { inputs, options } }) => {
  try {
    const levels = await simplify(inputs, options)
    const buffers = levels
      .flat()
      .filter(Boolean)
      .flatMap(({ index, remap }) => [index.buffer, remap.buffer])
    self.postMessage({ levels }, buffers)
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}

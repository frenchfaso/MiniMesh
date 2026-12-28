import { bakeMaps } from './bake.js'

// Keep the last atlas in this worker. Sending copies leaves the cached buffers attached.
const cache = {}
self.onmessage = async ({ data }) => {
  try {
    self.postMessage(await bakeMaps(data, cache))
  } catch (error) {
    self.postMessage({ error: error.message })
  }
}

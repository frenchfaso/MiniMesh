import { generate } from './field.js'
import { sampleMap } from './maps.js'

self.onmessage = async ({ data: { options, stamps, sources = {}, maps = {} } }) => {
  try {
    for (const [kind, source] of Object.entries(sources)) {
      try {
        maps[kind] = await sampleMap(source, options.size / options.cell, kind)
      } catch (error) {
        throw Error(kind + ': ' + error.message)
      }
    }
    const field = generate(options, stamps, maps)
    self.postMessage({ field, maps }, [
      ...Object.values(maps).map((m) => m.samples.buffer),
      field.h.buffer,
      field.weights.buffer,
      field.slope.buffer,
      field.clear.buffer,
    ])
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}

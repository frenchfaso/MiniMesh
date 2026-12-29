import { generate } from './field.js'

self.onmessage = ({ data: { options, stamps } }) => {
  try {
    const field = generate(options, stamps)
    self.postMessage({ field }, [
      field.h.buffer,
      field.weights.buffer,
      field.slope.buffer,
      field.clear.buffer,
    ])
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}

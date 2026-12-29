import { playBridge } from './bridge.js'

// Keep the opaque origin stable. Adding/removing a frame during Play invalidates
// WebMCP handles in some browsers. Every run gets a new, terminable worker.
const shell = `<!doctype html><meta http-equiv="Content-Security-Policy"
content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; connect-src 'none'">
<script>
addEventListener('message', e => {
  if (e.source !== parent || e.ports.length !== 2) return
  const [control, port] = e.ports
  const url = URL.createObjectURL(new Blob([e.data.code], {type:'text/javascript'}))
  let worker
  control.onmessage = () => {
    worker?.terminate()
    URL.revokeObjectURL(url)
    control.close()
  }
  try {
    worker = new Worker(url)
    worker.onerror = event => control.postMessage(event.message || 'Script worker failed')
    worker.postMessage(e.data.init,[port])
  } catch (error) {control.postMessage(error.message)}
})
</script>`

let sandbox, sources
export function prepareSandbox() {
  sandbox = new Promise((resolve) => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.onload = () => resolve(frame.contentWindow)
    frame.srcdoc = shell
    document.body.append(frame)
  })
}

async function load() {
  const [core, worker] = await Promise.all([
    fetch(new URL('../../node_modules/three/build/three.core.js', import.meta.url)).then((r) => {
      if (!r.ok) throw Error('Cannot load Three.js for Play')
      return r.text()
    }),
    import('./simulation.js?raw'),
  ])
  // Use a classic bootstrap for opaque origins. Modules load inside the worker.
  const code =
    worker.default.replace(/^export /gm, '') + '\nself.onmessage = e => connect(e.ports[0], e.data)'
  return { core, code }
}

export function runScripts(graph, camera, fail) {
  const bridge = playBridge(graph, camera)
  const { port1, port2 } = new MessageChannel()
  const control = new MessageChannel()
  let pending = true,
    stopped = false,
    disposed = false,
    elapsed = 0,
    timer,
    frames = 0
  let controls = {}
  const keys = new Set(),
    pressed = new Set()
  function destroy() {
    if (disposed) return
    disposed = true
    clearTimeout(timer)
    control.port1.postMessage('terminate')
    control.port1.close()
    port1.close()
  }
  function error(message) {
    if (!stopped) fail(String(message).slice(0, 400))
    destroy()
  }
  function timeout(ms) {
    clearTimeout(timer)
    timer = setTimeout(() => error('Script timeout. Play stopped.'), ms)
  }
  control.port1.onmessage = (e) => error(e.data)
  port1.onmessage = ({ data }) => {
    if (stopped) {
      if (data?.done || data?.error) destroy()
      return
    }
    try {
      if (data.error) return error(data.error)
      if (!pending) throw Error('Unexpected Play response')
      controls = bridge.receive(data)
      clearTimeout(timer)
      pending = false
      frames++
    } catch (e) {
      error(e.message)
    }
  }
  Promise.all([sandbox, (sources ??= load())])
    .then(([frame, { core, code }]) => {
      if (!stopped)
        frame.postMessage(
          { code, init: { core, records: bridge.records, entries: bridge.entries } },
          '*',
          [control.port2, port2],
        )
    })
    .catch((e) => {
      sources = null
      error(e.message)
    })
  timeout(8000)
  return {
    info: () => ({ count: bridge.entries.length, frames }),
    tick(dt, input) {
      elapsed = Math.min(0.1, elapsed + dt)
      for (const key of input.keys) keys.add(key)
      for (const key of input.pressed) pressed.add(key)
      if (!pending) {
        port1.postMessage({
          dt: elapsed,
          input: { ...input, keys, pressed },
          events: bridge.events.splice(0),
          changes: bridge.changes(),
        })
        keys.clear()
        pressed.clear()
        elapsed = 0
        pending = true
        timeout(1500)
      }
      return controls
    },
    dispose() {
      if (stopped) return
      stopped = true
      bridge.dispose()
      if (!frames) return destroy()
      port1.postMessage({ stop: true })
      clearTimeout(timer)
      timer = setTimeout(destroy, 200)
    },
  }
}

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
    worker.onerror = event => control.postMessage(event.message || 'Runtime worker failed')
    worker.postMessage(null,[port])
  } catch (error) {control.postMessage(error.message)}
})
</script>`

let sandbox, sources
export function prepareSandbox() {
  if (sandbox) return
  sandbox = new Promise((resolve) => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.tabIndex = -1
    frame.setAttribute('aria-hidden', 'true')
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.onload = () => resolve(frame.contentWindow)
    frame.srcdoc = shell
    document.body.append(frame)
  })
}

const runtimeURL = './slopstudio-runtime.js'
async function load() {
  const response = await fetch(runtimeURL, { cache: 'no-cache' })
  if (!response.ok) throw Error('Cannot load SlopStudio Runtime')
  return response.text()
}

function padState(pad) {
  return (
    pad && {
      axes: Array.from(pad.axes),
      labels: pad.labels,
      buttons: Array.from(pad.buttons, (b) => ({ pressed: b.pressed, value: b.value })),
    }
  )
}

// One owner per frame. The worker transfers the finished bitmap instead of
// sharing a canvas across origins, which can stall the compositor on resize.
export function launchGame(
  canvas,
  capture,
  {
    options = {},
    mode = 'sandbox',
    allowed,
    webgl = false,
    onLoad,
    onError = console.error,
    onTitle = () => {},
  } = {},
) {
  if (typeof OffscreenCanvas === 'undefined') throw Error('Play requires OffscreenCanvas')
  const screen = canvas.getContext('bitmaprenderer')
  if (!screen) throw Error('Play requires ImageBitmap rendering')
  if (!['native', 'sandbox', 'trusted'].includes(mode)) throw Error('Invalid runtime mode')
  const restricted = mode === 'sandbox'
  if (restricted) prepareSandbox()
  if (mode === 'native') allowed = new Set()
  onTitle('Starting Play…')
  const size = () =>
    [canvas.clientWidth, canvas.clientHeight].map((n) =>
      Math.max(1, Math.round(n * Math.min(2, devicePixelRatio))),
    )
  const { port1, port2 } = new MessageChannel(),
    control = restricted ? new MessageChannel() : null
  let worker,
    transfer,
    init,
    phase = 'package'
  let pending = true,
    ready = false,
    stopped = false,
    elapsed = 0,
    timer,
    serial = 0
  const keys = new Set(),
    drag = [0, 0],
    requests = new Map()
  let zoom = 0
  function release() {
    for (const item of transfer ?? []) item.close?.()
    transfer = init = null
  }
  function destroy() {
    clearTimeout(timer)
    release()
    worker?.terminate()
    control?.port1.postMessage('terminate')
    control?.port1.close()
    port1.close()
    port2.close()
  }
  function error(message) {
    if (stopped) return
    current.stop()
    onError(String(message).slice(0, 400))
  }
  function timeout(ms) {
    clearTimeout(timer)
    timer = setTimeout(() => error('Runtime timeout (' + phase + '). Play stopped.'), ms)
  }
  const current = {
    info: { starting: true, time: 0, mode },
    query(query) {
      if (stopped) return Promise.reject(Error('Play stopped'))
      return new Promise((resolve, reject) => {
        const id = ++serial
        requests.set(id, { resolve, reject, query })
        if (ready) port1.postMessage({ id, query })
      })
    },
    tick(dt, pad, codes = [], movement = [0, 0], wheel = 0) {
      if (!ready || stopped) return
      elapsed = Math.max(0, Math.min(0.1, elapsed + dt))
      for (const k of codes) keys.add(k)
      drag[0] += movement[0]
      drag[1] += movement[1]
      zoom += wheel
      if (pending) return
      port1.postMessage({ dt: elapsed, keys, pad: padState(pad), drag, zoom, size: size() })
      keys.clear()
      elapsed = drag[0] = drag[1] = zoom = 0
      pending = true
      timeout(2000)
    },
    stop() {
      if (stopped) return
      stopped = true
      screen.transferFromImageBitmap(null)
      for (const { reject } of requests.values()) reject(Error('Play stopped'))
      requests.clear()
      if (!ready) return destroy()
      port1.postMessage({ stop: true })
      clearTimeout(timer)
      timer = setTimeout(destroy, 250)
    },
  }
  if (control) control.port1.onmessage = (e) => error(e.data)
  port1.onmessageerror = () => error('Cannot read the runtime response')
  port1.onmessage = ({ data }) => {
    if (stopped) {
      data?.bitmap?.close()
      if (data?.done || data?.error) destroy()
      return
    }
    if (data?.error) return error(data.error)
    if (data?.boot) {
      phase = 'transfer'
      init()
      init = null
      return
    }
    if (data?.phase) {
      phase = data.phase
      onTitle('Starting Play · ' + phase)
      return
    }
    if (data?.id) {
      const q = requests.get(data.id)
      requests.delete(data.id)
      if (data.failure) q?.reject(Error(data.failure))
      else q?.resolve(data.result)
      return
    }
    if (data?.bitmap) screen.transferFromImageBitmap(data.bitmap)
    if (data?.ready) {
      phase = 'frame'
      ready = true
      for (const [id, { query }] of requests) port1.postMessage({ id, query })
    }
    if (data?.info) {
      current.info = { ...data.info, mode }
      onTitle(data.title)
    }
    pending = false
    clearTimeout(timer)
  }
  timeout(20000)
  Promise.all([
    restricted && sandbox,
    restricted && (sources ??= load()),
    Promise.resolve().then(async () => {
      if (stopped && typeof capture === 'function') return
      const packet = typeof capture === 'function' ? await capture() : capture
      capture = null
      // Only bitmap copies move from the editor. Release them even if the
      // parallel bundle fetch failed or Play stopped before the worker booted.
      transfer =
        packet instanceof Uint8Array
          ? [packet.buffer]
          : [...new Set([...packet.images.values()].filter((i) => i instanceof ImageBitmap))]
      if (stopped) release()
      return packet
    }),
  ])
    .then(([frame, code, packet]) => {
      if (stopped) return
      onLoad?.()
      phase = 'worker'
      init = () => {
        try {
          port1.postMessage({ packet, options, allowed, size: size(), webgl }, transfer)
          transfer = null
        } catch (e) {
          error(e.message)
        }
      }
      if (restricted) frame.postMessage({ code }, '*', [control.port2, port2])
      else {
        worker = new Worker(runtimeURL, { name: 'SlopStudio Runtime' })
        worker.onerror = (event) => error(event.message || 'Runtime worker failed')
        worker.postMessage(null, [port2])
      }
    })
    .catch((e) => {
      if (restricted) sources = null
      error(e.message)
    })

  return current
}

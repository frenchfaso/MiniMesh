// Runs in the simulation worker. Also imported directly by the headless tests.
// Modules share one Three.js scene but each attachment gets its own factory.
export function simulation(THREE, scene, camera, assets, entries) {
  const time = { elapsed: 0, fixed: 0 }
  const input = {
    pressed: new Set(),
    keys: new Set(),
    move: [0, 0],
    orbit: [0, 0],
    triggers: [0, 0],
  }
  const controls = {}
  const hooks = []
  const step = 1 / 60
  let accumulator = 0

  function call(item, method, dt) {
    try {
      const result = item.hooks[method]?.(dt)
      if (result?.then) throw Error('Hooks must be synchronous')
      return result
    } catch (error) {
      throw Error(item.name + ' ' + method + ': ' + error.message)
    }
  }

  function dispose() {
    let failure
    for (const item of hooks.splice(0).reverse()) {
      try {
        call(item, 'dispose')
      } catch (error) {
        failure ??= error
      }
    }
    if (failure) throw failure
  }

  try {
    for (const { factory, name, object, params } of entries) {
      const ctx = {
        THREE,
        scene,
        camera,
        assets,
        input,
        controls,
        time,
        params,
        object,
      }
      let instance
      try {
        instance = factory(ctx)
      } catch (error) {
        throw Error(name + ': ' + error.message)
      }
      if (!instance || instance.then || typeof instance !== 'object')
        throw Error(name + ' must return a hooks object')
      for (const k of ['start', 'update', 'fixedUpdate', 'dispose'])
        if (instance[k] !== undefined && typeof instance[k] !== 'function')
          throw Error(name + ' invalid ' + k)
      hooks.push({ name, hooks: instance })
    }
    for (const item of hooks) call(item, 'start')
  } catch (error) {
    dispose()
    throw error
  }

  function tick(dt, state) {
    Object.assign(input, state)
    for (const key of Object.keys(controls)) delete controls[key]
    time.elapsed += dt
    accumulator += dt
    while (accumulator >= step) {
      accumulator -= step
      time.fixed += step
      for (const item of hooks) call(item, 'fixedUpdate', step)
    }
    for (const item of hooks) call(item, 'update', dt)
    return controls
  }
  return { tick, dispose }
}

async function load(text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }))
  try {
    return await import(/* @vite-ignore */ url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Only called by the isolated runtime, never by the editor.
export async function behaviors(THREE, scene, camera, graph, allowed) {
  if (!graph?.scripts.length) return
  // Check the entire compiled world before importing even the first module.
  if (allowed && graph.scripts.some(({ js }) => !allowed.has(js)))
    throw Error('Game scripts changed. Review scripts before Play.')
  const assets = new Map([...graph.nodes].map(([path, n]) => [path, n.object]))
  const sources = new Map(),
    entries = []
  for (const { object, js, name, path, params } of graph.scripts) {
    try {
      if (!sources.has(js)) sources.set(js, (await load(js)).default)
      const factory = sources.get(js)
      if (typeof factory !== 'function') throw Error('Expected export default function')
      entries.push({ name: name + ' on ' + path, factory, object, params: structuredClone(params) })
    } catch (error) {
      throw Error(name + ' on ' + path + ': ' + error.message)
    }
  }
  const game = simulation(THREE, scene, camera, assets, entries)
  let frames = 0
  return {
    dispose: game.dispose,
    info: () => ({ count: entries.length, frames }),
    tick(dt, input) {
      const controls = game.tick(dt, input)
      validateControls(controls)
      frames++
      return controls
    },
  }
}
function validateControls(controls) {
  for (const [key, v] of Object.entries(controls)) {
    let valid = false
    if (['boost', 'brake', 'plant', 'chase', 'jump'].includes(key)) valid = typeof v === 'boolean'
    else if (['move', 'orbit'].includes(key))
      valid =
        Array.isArray(v) &&
        v.length === 2 &&
        Number.isFinite(v[0]) &&
        Number.isFinite(v[1]) &&
        Math.hypot(...v) <= 1.00001
    else if (Number.isFinite(v)) {
      if (['direction', 'heading'].includes(key)) valid = true
      if (['steer', 'lift', 'throttle'].includes(key)) valid = Math.abs(v) <= 1
      if (key === 'speed') valid = v >= 0 && v <= 100
    }
    if (!valid) throw Error('Invalid control ' + key)
  }
}

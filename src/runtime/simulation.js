// Runs in the simulation worker. Also imported directly by the headless tests.
// Modules share one Three.js scene but each attachment gets its own factory.
export function simulation(THREE, objects, assets, entries) {
  const [scene, camera] = objects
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
    for (const { factory, name, index, params } of entries) {
      const ctx = {
        THREE,
        scene,
        camera,
        assets,
        input,
        controls,
        time,
        params,
        object: objects[index],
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

  function tick(dt, state, events) {
    Object.assign(input, state)
    for (const key of Object.keys(controls)) delete controls[key]
    for (const [id, type] of events) objects[id].dispatchEvent({ type })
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

// Never run a module in the editor realm, even for syntax checking.
export async function connect(port, { core, records, entries }) {
  let game
  const fail = (error) => port.postMessage({ error: String(error?.message ?? error).slice(0, 400) })
  self.addEventListener('unhandledrejection', (event) => fail(event.reason))
  try {
    const THREE = await load(core)
    const assets = new Map(),
      objects = [],
      known = new Map(),
      last = new Map()
    const sources = new Map()
    for (const [parent, name, path, transform, geometry] of records) {
      const id = objects.length
      let obj
      if (geometry) {
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(geometry.position, 3))
        if (geometry.index) g.setIndex(new THREE.BufferAttribute(geometry.index, 1))
        obj = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: geometry.color }))
        obj.userData.source = id
      } else
        obj =
          id === 0
            ? new THREE.Scene()
            : id === 1
              ? new THREE.PerspectiveCamera()
              : new THREE.Group()
      obj.name = name
      if (path) assets.set(path, obj)
      if (parent >= 0) objects[parent].add(obj)
      objects.push(obj)
      known.set(obj, id)
      receive(id, transform)
    }
    objects[0].updateMatrixWorld(true)
    for (const entry of entries) {
      try {
        if (!sources.has(entry.js)) sources.set(entry.js, (await load(entry.js)).default)
        entry.factory = sources.get(entry.js)
        if (typeof entry.factory !== 'function') throw Error('Expected export default function')
      } catch (error) {
        throw Error(entry.name + ': ' + error.message)
      }
    }
    game = simulation(THREE, objects, assets, entries)
    const extras = new Set()
    let serial = objects.length
    function receive(id, t) {
      const o = objects[id]
      o.position.fromArray(t)
      o.quaternion.fromArray(t, 3)
      o.scale.fromArray(t, 7)
      o.visible = t[10]
      if (o.isCamera) {
        o.fov = t[11]
        o.aspect = t[12]
        o.updateProjectionMatrix()
      }
      last.set(id, t)
    }
    function send(controls) {
      const updates = [],
        add = [],
        remove = [],
        seen = new Set()
      function visit(o) {
        let id = known.get(o)
        if (id === undefined) {
          if (extras.size >= 1024) throw Error('Play limit: 1024 generated objects')
          id = serial++
          known.set(o, id)
          extras.add(o)
          let mesh
          if (o.isMesh) {
            const source = o.userData.source
            const g = o.geometry
            mesh =
              source != null && objects[source]?.geometry === g
                ? { source }
                : {
                    position: g.attributes.position.array,
                    index: g.index?.array,
                    color: o.material.color?.getHex() ?? 0xffffff,
                    normal: g.attributes.normal?.array,
                  }
          } else if (!o.isGroup && o.type !== 'Object3D') throw Error('Spawn groups or meshes')
          add.push([id, known.get(o.parent), mesh])
        }
        seen.add(id)
        const t = [...o.position, ...o.quaternion, ...o.scale, o.visible]
        if (id === 1) t.push(o.fov, o.aspect)
        const prior = last.get(id)
        if (!prior || t.some((v, i) => v !== prior[i])) {
          updates.push([id, t])
          last.set(id, t)
        }
      }
      objects[0].traverse(visit)
      visit(objects[1])
      for (const o of extras) {
        const id = known.get(o)
        if (!seen.has(id)) {
          remove.push(id)
          known.delete(o)
          extras.delete(o)
          last.delete(id)
        }
      }
      port.postMessage({ updates, add, remove, controls })
    }
    port.onmessage = ({ data }) => {
      try {
        if (data.stop) {
          game.dispose()
          port.postMessage({ done: true })
          return
        }
        for (const [id, t] of data.changes) receive(id, t)
        objects[0].updateMatrixWorld(true)
        send(game.tick(data.dt, data.input, data.events))
      } catch (error) {
        fail(error)
      }
    }
    send({})
  } catch (error) {
    fail(error)
  }
}

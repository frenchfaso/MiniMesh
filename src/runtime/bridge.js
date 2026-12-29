import { BufferGeometry, BufferAttribute, Group, Mesh, MeshStandardMaterial } from 'three'

// Copy transforms and static geometry, never editor objects, storage or GPU resources.
// Only the renderer owns materials, and only Play owns generated geometry.
function pose(o, batches) {
  const values = [...o.position, ...o.quaternion, ...o.scale, o.visible || !!batches?.hidden(o)]
  if (o.isCamera) values.push(o.fov, o.aspect)
  return values
}

function apply(o, t, restore = false) {
  if (!restore) {
    if (
      !Array.isArray(t) ||
      t.length !== (o.isCamera ? 13 : 11) ||
      !t.every((v, i) =>
        i === 10 ? typeof v === 'boolean' : Number.isFinite(v) && Math.abs(v) <= 1e7,
      )
    )
      throw Error('Invalid script transform')
    if (o.isCamera && (t[11] < 1 || t[11] > 179)) throw Error('Camera FOV out of range')
  }
  o.position.fromArray(t)
  o.quaternion.fromArray(t, 3).normalize()
  o.scale.fromArray(t, 7)
  o.visible = t[10]
  if (o.isCamera) {
    o.fov = t[11]
    o.updateProjectionMatrix()
  }
}

export function playBridge(graph, camera) {
  const { root, nodes, scripts, batches } = graph
  const paths = new Map([...nodes].map(([path, n]) => [n.object, path]))
  const ids = new Map(),
    objects = [],
    records = [],
    last = [],
    events = []
  const extras = new Map(),
    owned = new Set()
  let budget = 1000000,
    vertices = 0,
    indices = 0

  function track(o, parent) {
    const id = objects.length
    const path = paths.get(o)
    let mesh
    if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh) {
      const g = o.geometry
      const a = g.attributes.position
      if (a && a.count <= budget && !a.isInterleavedBufferAttribute && a.itemSize === 3) {
        mesh = {
          position: a.array,
          index: g.index?.array,
          color: o.material.color?.getHex() ?? 0xffffff,
        }
        budget -= a.count
      }
    }
    objects.push(o)
    ids.set(o, id)
    const t = pose(o, batches)
    records.push([parent, o.name, path, t, mesh])
    last.push(t)
    return id
  }
  track(root, -1)
  track(camera, -1)
  function visit(o) {
    for (const child of o.children) {
      if (child.isInstancedMesh || child.isBone || child.isSkinnedMesh) continue
      track(child, ids.get(o))
      visit(child)
    }
  }
  visit(root)
  const entries = scripts.map(({ object, js, name, path, params }) => ({
    index: ids.get(object),
    js,
    name: name + ' on ' + path,
    params: structuredClone(params),
  }))
  const listen = (e) => events.push([ids.get(e.target), e.type])
  const signals = ['enter', 'exit', 'jump', 'land']
  for (const o of paths.keys()) for (const type of signals) o.addEventListener(type, listen)
  function changes() {
    const result = []
    objects.forEach((o, id) => {
      const t = pose(o, batches)
      if (t.some((v, i) => v !== last[id][i])) {
        result.push([id, t])
        last[id] = t
      }
    })
    return result
  }
  function create(mesh) {
    if (!mesh) return new Group()
    if (mesh.source !== undefined) {
      const original = objects[mesh.source]
      if (!Number.isInteger(mesh.source) || !original?.isMesh || original.isSkinnedMesh)
        throw Error('Invalid asset reference')
      return original.clone(false)
    }
    const { position: p, index, normal, color } = mesh
    if (
      !(p instanceof Float32Array) ||
      p.length % 3 ||
      p.length / 3 + vertices > 300000 ||
      !p.every(Number.isFinite) ||
      !Number.isInteger(color) ||
      (normal &&
        (!(normal instanceof Float32Array) ||
          normal.length !== p.length ||
          !normal.every(Number.isFinite))) ||
      (index &&
        (!(index instanceof Uint16Array || index instanceof Uint32Array) ||
          index.length % 3 ||
          index.length + indices > 1800000 ||
          !index.every((i) => i < p.length / 3)))
    )
      throw Error('Invalid or oversized generated mesh')
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(p, 3))
    if (index) geometry.setIndex(new BufferAttribute(index, 1))
    if (normal) geometry.setAttribute('normal', new BufferAttribute(normal, 3))
    else geometry.computeVertexNormals()
    const o = new Mesh(geometry, new MeshStandardMaterial({ color }))
    owned.add(o)
    indices += index?.length ?? 0
    vertices += p.length / 3
    return o
  }
  function remove(id) {
    const o = extras.get(id)
    if (!o) throw Error('Unknown generated object')
    o.removeFromParent()
    if (owned.delete(o)) {
      indices -= o.geometry.index?.count ?? 0
      vertices -= o.geometry.attributes.position.count
      o.geometry.dispose()
      o.material.dispose()
    }
    extras.delete(id)
  }
  const get = (id) => Number.isSafeInteger(id) && (objects[id] ?? extras.get(id))
  function receive({ add, remove: gone, updates, controls }) {
    if (
      !Array.isArray(add) ||
      !Array.isArray(gone) ||
      !Array.isArray(updates) ||
      extras.size + add.length > 1024 ||
      gone.length > 1024 ||
      updates.length > objects.length + 1024
    )
      throw Error('Invalid Play update')
    for (const [id, parent, mesh] of add) {
      if (
        !Number.isSafeInteger(id) ||
        id < objects.length ||
        get(id) ||
        !get(parent) ||
        parent === 1
      )
        throw Error('Invalid generated object')
      const o = create(mesh)
      extras.set(id, o)
      get(parent).add(o)
    }
    if (updates.length && batches)
      batches.release(updates.flatMap(([id]) => (objects[id] ? [objects[id]] : [])))
    for (const [id, t] of updates) {
      const o = get(id)
      if (!o) throw Error('Unknown Play object')
      apply(o, t)
      if (id < objects.length) last[id] = pose(o, batches)
    }
    for (const id of gone) remove(id)
    if (!controls || Object.getPrototypeOf(controls) !== Object.prototype)
      throw Error('Invalid Play controls')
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
    return controls
  }
  function dispose() {
    for (const o of paths.keys()) for (const type of signals) o.removeEventListener(type, listen)
    for (const key of extras.keys()) remove(key)
    objects.forEach((o, i) => {
      if (!batches?.hidden(o)) apply(o, records[i][3], true)
    })
    batches?.restore()
    root.updateMatrixWorld(true)
  }
  return { records, entries, changes, events, receive, dispose }
}

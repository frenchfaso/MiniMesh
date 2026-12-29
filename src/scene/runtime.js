import { terrainMaps } from '../terrain/schema.js'
import { Group, Vector3 } from 'three'
import { check, xyz, rad, round } from '../animation/schema.js'
import { cameras, motors, controllerType } from './nodes.js'

// Three.js owns the hierarchy. Paths and components are just indices into it.
// Each instance gets fresh groups, animation state and local signal targets.
export function instantiate(state, mount) {
  const root = new Group(),
    nodes = new Map(),
    actors = [],
    zones = [],
    links = []
  const dynamic = new Set()
  const scripts = []
  function collect(owner, path, object) {
    for (const { name, js, params, scope } of owner?.behaviors ?? [])
      if (js) scripts.push({ name, path, object, js, params, scope })
  }
  function place(object, node) {
    const patch = node.override
    object.position.fromArray(node.rest ?? patch?.p ?? node.p)
    const [x, y, z] = patch?.r ?? [0, 0, 0]
    object.rotation.set(x * rad, y * rad, z * rad)
    object.scale.fromArray(patch?.s ?? [1, 1, 1])
    object.visible = patch?.visible ?? true
  }
  const roles = new Map()
  const anchors = [],
    solids = []
  let land
  function build(name, parent, parentPath, depth) {
    const prefix = parentPath ? parentPath + '/' : ''
    check(depth <= 32, 'Scene nesting exceeds 32 levels')
    const def = state.scenes.get(name)
    collect(def.modules, prefix + '$scene', parent)
    const local = new Map()
    const animation = mount(def, parent, parentPath)
    if (animation) actors.push({ object: parent, animation, source: name })
    for (const n of def.nodes.values()) {
      check(nodes.size < 1024, 'Expanded scene exceeds 1024 nodes')
      const path = prefix + n.id
      const object = new Group()
      object.name = n.id
      place(object, n)
      const owner = n.parent ? local.get(n.parent) : parent
      owner.add(object)
      local.set(n.id, object)
      const entry = { ...n, path, object, owner: n.parent ? prefix + n.parent : parentPath }
      nodes.set(path, entry)
      collect(n, path, object)
      for (const type of Object.keys(n.components)) {
        if (type === 'terrain') {
          check(!land, 'One terrain per active level')
          land = { entry, def }
        } else if (type === 'snap') anchors.push(entry)
        else if (type === 'collider') solids.push(entry)
        else if (type === 'trigger') zones.push(entry)
        else {
          check(!roles.has(type), 'Only one active ' + type + ' component')
          roles.set(type, entry)
        }
      }
      for (const [event, action] of n.signals) links.push({ object, event, action, local })
      if (n.source) build(n.source, object, path, depth + 1)
    }
  }
  build(state.active, root, null, 0)
  root.updateMatrixWorld(true)
  for (const script of scripts) dynamic.add(script.object)
  const motor = motors.find((k) => roles.has(k)),
    camera = cameras.find((k) => roles.has(k))
  const body = roles.get(motor),
    course = roles.get('gym')
  check(!land || !course, 'Use terrain or gym in a level')
  let controls
  const inside = (obj, parent) => {
    for (let o = obj; o; o = o.parent) if (o === parent) return true
    return false
  }
  const config = {}
  let actor
  const eye = new Vector3()
  if (body) {
    dynamic.add(body.object)
    const { name, parts: required } = controllerType(motor, camera ?? 'orbit')
    controls = name
    for (const type of required) {
      const part = roles.get(type)
      check(
        part && inside(part.object, body.object),
        'Motor needs ' + type + ' on itself or a child',
      )
      config[type] = part.components[type]
    }
    for (const type of roles.keys())
      check(type === 'gym' || required.includes(type), 'Incompatible component ' + type)
    if (motor === 'motor') {
      const candidates = actors.filter(
        (a) => inside(a.object, roles.get('animator').object) && a.animation.clips.size,
      )
      check(
        candidates.length === 1 || (name === 'firstPerson' && !candidates.length),
        'Animator needs one character with clips',
      )
      actor = candidates[0]
    }
    check(!course || !inside(course.object, body.object), 'Gym must be outside the motor')
    eye.subVectors(
      roles.get(camera).object.getWorldPosition(new Vector3()),
      body.object.getWorldPosition(new Vector3()),
    )
  } else
    check(
      [...roles.keys()].every((k) => k === 'gym'),
      'Add a motor to the player',
    )
  if (land) {
    const unit = new Vector3(1, 1, 1)
    for (let o = land.entry.object; o; o = o.parent)
      check(
        !o.rotation.x && !o.rotation.y && !o.rotation.z && o.scale.equals(unit),
        'Terrain supports translation only',
      )
    check(!body || !inside(land.entry.object, body.object), 'Terrain must be outside player')
    for (const n of anchors)
      check(!inside(land.entry.object, n.object), 'Cannot snap terrain to itself')
    for (const n of solids)
      check(!body || !inside(n.object, body.object), 'Static collider inside motor')
  }
  for (const {
    object,
    event,
    action: [op, id, value],
    local,
  } of links) {
    check(
      ['enter', 'exit'].includes(event)
        ? zones.some((z) => z.object === object)
        : body?.object === object,
      'Signal needs a matching trigger or motor',
    )
    const target = local.get(id)
    dynamic.add(target)
    check(!body || !inside(body.object, target), 'Cannot move or hide the player through a signal')
    check(!course || !inside(course.object, target), 'Cannot move or hide the gym through a signal')
    check(!land || !inside(land.entry.object, target), 'Cannot move or hide terrain via signal')
    object.addEventListener(event, () => {
      if (op === 'show') target.visible = value
      else target.position.add(new Vector3().fromArray(value))
    })
  }
  const point = new Vector3()
  function update(position, from, to, jumped) {
    if (jumped && from === 'ground' && to === 'air') body?.object.dispatchEvent({ type: 'jump' })
    if (from === 'air' && (to === 'ground' || to === 'roll'))
      body?.object.dispatchEvent({ type: 'land' })
    for (const z of zones) {
      const near =
        z.object.getWorldPosition(point).distanceTo(position) <= (z.components.trigger.radius ?? 1)
      if (near !== !!z.inside) {
        z.inside = near
        z.object.dispatchEvent({ type: near ? 'enter' : 'exit' })
      }
    }
  }
  function reset() {
    for (const n of nodes.values()) {
      place(n.object, n)
      n.inside = false
    }
    root.updateMatrixWorld(true)
  }
  function tree(id) {
    if (id) check(nodes.has(id), 'Unknown node ' + id)
    const rows = []
    for (const [path, n] of nodes) {
      if (id && !inside(n.object, nodes.get(id).object)) continue
      rows.push([path, n.owner, n.source, ...Object.keys(n.components)])
    }
    return {
      scene: state.active,
      scenes: [...state.scenes.keys()],
      nodes: rows,
      ...(scripts.length && {
        scripts: scripts
          .filter((s) => !id || inside(s.object, nodes.get(id).object))
          .map((s) => [s.path, s.name]),
      }),
    }
  }
  function components(id) {
    const n = nodes.get(id)
    check(n, 'Unknown node ' + id)
    const parts = { ...n.components }
    if (parts.terrain) {
      parts.terrain = { ...parts.terrain }
      for (const key of terrainMaps)
        if (parts.terrain[key]?.startsWith('data:')) parts.terrain[key] = 'embedded'
    }
    return structuredClone({
      p: xyz(n.object.position),
      ...(scripts.length && {
        rotation: n.object.rotation
          .toArray()
          .slice(0, 3)
          .map((v) => round(v)),
        scale: xyz(n.object.scale),
      }),
      ...(n.override && { override: n.override }),
      visible: n.object.visible,
      ...parts,
      ...(n.behaviors?.length && { behaviors: n.behaviors.map((b) => [b.name, b.options]) }),
      ...(n.stamp?.size && { stamp: [...n.stamp.keys()] }),
      ...(n.scatter?.size && { scatter: [...n.scatter.keys()] }),
      ...(n.signals.length ? { on: n.signals } : {}),
    })
  }
  return {
    root,
    dynamic,
    nodes,
    scripts,
    land,
    anchors,
    solids,
    body,
    controls,
    course,
    actor,
    config,
    eye,
    update,
    reset,
    tree,
    components,
    actors,
  }
}

import {
  Bone,
  Group,
  Box3,
  Vector3,
  Float32BufferAttribute,
  BufferAttribute,
  Skeleton,
  SkinnedMesh,
} from 'three'
import { check, finite, identifier, triple, record, xyz } from './schema.js'
import { autoRig } from './templates.js'

export const position = (node) => node.getWorldPosition(new Vector3())
export const vec = (v) => new Vector3().fromArray(v)

function selection(mesh, ids) {
  const count = mesh.geometry.attributes.position.count
  if (ids === '*') return Array.from({ length: count }, (_, i) => i)
  if (Array.isArray(ids) && ids.length === 2 && ids.every(triple)) {
    const box = new Box3(...ids.map(vec))
    const result = []
    const p = new Vector3()
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(mesh.geometry.attributes.position, i).applyMatrix4(mesh.matrix)
      if (box.containsPoint(p)) result.push(i)
    }
    check(result.length, 'Empty vertex box')
    return result
  }
  check(
    Array.isArray(ids) &&
      ids.length &&
      ids.every((i) => Number.isInteger(i) && i >= 0 && i < count),
    'Expected render vertex indices 0–' + (count - 1),
  )
  return ids
}

function bind(mesh, bones, sharpness, overrides) {
  const g = mesh.geometry,
    count = g.attributes.position.count
  const indices = new Uint16Array(count * 4),
    weights = new Float32Array(count * 4)
  const roots = bones.map((joint) => {
    while (joint.parent?.parent) joint = joint.parent
    return joint
  })
  check(new Set(roots).size === 1, 'Skin joints must share one hierarchy')
  const centers = bones.map(position)
  const radius = Math.max(
    1e-6,
    new Box3().setFromPoints(centers).getSize(new Vector3()).length() * 0.02,
  )
  const p = new Vector3()
  // Skinning needs only four influences. Stable insertion preserves joint
  // order on ties and avoids allocating and sorting a list per vertex.
  const distances = new Float64Array(4)
  const slots = Math.min(4, centers.length)
  for (let i = 0; i < count; i++) {
    p.fromBufferAttribute(g.attributes.position, i)
    const offset = i * 4
    distances.fill(Infinity)
    for (let j = 0; j < centers.length; j++) {
      const d = centers[j].distanceToSquared(p) + radius * radius
      if (d >= distances[slots - 1]) continue
      let k = slots - 1
      while (k && d < distances[k - 1]) {
        distances[k] = distances[k - 1]
        indices[offset + k] = indices[offset + k - 1]
        k--
      }
      distances[k] = d
      indices[offset + k] = j
    }
    let sum = 0
    for (let k = 0; k < slots; k++) {
      const w = (distances[0] / distances[k]) ** (sharpness / 2)
      weights[offset + k] = w
      sum += w
    }
    for (let k = 0; k < slots; k++) weights[offset + k] /= sum
  }
  for (const [ids, values] of overrides) {
    const pairs = Object.entries(values)
    const total = pairs.reduce((s, [, weight]) => s + weight, 0)
    const mapped = pairs.map(([name, w]) => [bones.findIndex((b) => b.name === name), w / total])
    check(
      total > 0 && mapped.every(([j]) => j >= 0),
      'Weights must name bound bones and sum above zero',
    )
    for (const i of ids) {
      for (let k = 0; k < 4; k++) {
        const [j, w] = mapped[k] ?? [0, 0]
        indices[i * 4 + k] = j
        weights[i * 4 + k] = w
      }
    }
  }
  g.setAttribute('skinIndex', new BufferAttribute(indices, 4))
  g.setAttribute('skinWeight', new BufferAttribute(weights, 4))
  mesh.bind(new Skeleton(bones))
  mesh.frustumCulled = false
}

export class Rig {
  root = new Group()
  nodes = new Map()
  origins = new Map()
  source = new Map()
  meshes = new Map()
  parents = new Map()
  rest = new Map()
  skins = new Map()
  overrides = new Map()
  morphs = new Map()
  owned = []
  constructor(sources) {
    for (const [id, obj] of sources) {
      obj.updateMatrix()
      this.source.set(id, obj)
      this.add(id, obj.position.toArray(), false)
    }
  }
  add(id, point, bone = true) {
    check(
      !this.nodes.has(id) && (!bone || identifier(id)) && triple(point),
      'Invalid or duplicate rig node ' + id,
    )
    check(this.nodes.size < 512, 'Maximum 512 rig nodes')
    const node = bone ? new Bone() : new Group()
    node.name = id
    this.nodes.set(id, node)
    this.origins.set(id, vec(point))
  }
  get(id) {
    const node = this.nodes.get(id)
    check(node, 'Unknown rig node ' + id)
    return node
  }
  setParent(id, parent) {
    this.get(id)
    if (parent === null) {
      this.parents.delete(id)
      return
    }
    this.get(parent)
    for (let p = parent; p != null; p = this.parents.get(p))
      check(p !== id, 'Parent cycle on ' + id)
    this.parents.set(id, parent)
  }
  configure([op, id, a, b]) {
    if (op === 'autorig') return autoRig(this, id, a)
    if (op === 'bone') {
      this.add(id, b)
      this.setParent(id, a)
      return
    }
    if (op === 'parent') {
      const ids = Array.isArray(id) ? id : [id]
      check(ids.length, 'Empty child list')
      for (const child of ids) this.setParent(child, a)
      return
    }
    this.get(id)
    if (op === 'pivot') {
      check(triple(a), 'Expected world XYZ pivot')
      this.origins.set(id, vec(a))
      return
    }
    const mesh = this.source.get(id)
    check(mesh, 'Expected a mesh or field group')
    if (op === 'skin') {
      const bones =
        a === '*' ? [...this.nodes.values()].filter((o) => o.isBone).map((o) => o.name) : a
      check(
        Array.isArray(bones) &&
          bones.length &&
          new Set(bones).size === bones.length &&
          bones.every((k) => this.get(k).isBone),
        'Expected a nonempty unique bone list',
      )
      check(b === undefined || (finite(b) && b > 0 && b <= 32), 'Expected sharpness in (0,32]')
      this.skins.set(id, [bones.map((name) => this.get(name)), b ?? 4])
    } else if (op === 'weights') {
      check(
        this.skins.has(id) &&
          record(b) &&
          Object.keys(b).length <= 4 &&
          Object.values(b).every((w) => finite(w) && w >= 0),
        'Bind skin first and provide up to four nonnegative weights',
      )
      if (!this.overrides.has(id)) this.overrides.set(id, [])
      this.overrides.get(id).push([selection(mesh, a), b])
    } else if (op === 'morph') {
      check(identifier(a) && a !== '__proto__', 'Invalid morph name')
      if (!this.morphs.has(id)) this.morphs.set(id, new Map())
      const deltas = new Float32Array(mesh.geometry.attributes.position.count * 3)
      if (record(b)) {
        check(triple(b.delta), 'Expected local delta')
        for (const i of selection(mesh, b.box ?? '*')) deltas.set(b.delta, i * 3)
      } else {
        check(Array.isArray(b) && b.length, 'Expected vertex deltas')
        for (const row of b) {
          check(Array.isArray(row) && triple(row.slice(1)), 'Expected [vertex,dx,dy,dz]')
          selection(mesh, [row[0]])
          deltas.set(row.slice(1), row[0] * 3)
        }
      }
      this.morphs.get(id).set(a, deltas)
    } else throw Error('Unsupported rig operation')
  }
  build() {
    for (const [id, node] of this.nodes) {
      const parent = this.parents.get(id)
      const origin = this.origins.get(id)
      node.position.copy(origin)
      if (parent != null) node.position.sub(this.origins.get(parent))
      this.rest.set(id, node.position.clone())
      ;(parent == null ? this.root : this.get(parent)).add(node)
    }
    this.root.updateMatrixWorld(true)
    for (const [id, source] of this.source) {
      const skin = this.skins.get(id),
        morphs = this.morphs.get(id)
      let mesh = source.clone()
      mesh.name = id + '__surface'
      if (skin || morphs) {
        const g = source.geometry.clone()
        this.owned.push(g)
        if (skin) {
          check(
            !this.parents.has(id) && !this.get(id).children.length,
            'Parent bones rather than a skinned surface',
          )
          g.applyMatrix4(source.matrix)
        }
        if (morphs) {
          g.morphTargetsRelative = true
          g.morphAttributes.position = []
          for (const [name, array] of morphs) {
            const attr = new Float32BufferAttribute(array, 3)
            attr.name = name
            if (skin) {
              const d = new Vector3()
              for (let i = 0; i < attr.count; i++) {
                d.fromBufferAttribute(attr, i)
                  .multiply(source.scale)
                  .applyQuaternion(source.quaternion)
                attr.setXYZ(i, d.x, d.y, d.z)
              }
            }
            g.morphAttributes.position.push(attr)
          }
        }
        if (skin) {
          mesh = new SkinnedMesh(g, source.material)
          mesh.name = id
          this.root.remove(this.get(id))
          this.nodes.delete(id)
          this.root.add(mesh)
          bind(mesh, ...skin, this.overrides.get(id) ?? [])
        } else {
          mesh.geometry = g
          mesh.updateMorphTargets()
        }
      }
      if (!skin) {
        mesh.position.sub(this.origins.get(id))
        this.get(id).add(mesh)
      }
      this.meshes.set(id, mesh)
    }
    this.root.updateMatrixWorld(true)
  }
  describe() {
    return {
      bones: [...this.nodes]
        .filter(([, n]) => n.isBone)
        .map(([id]) => [id, this.parents.get(id) ?? null, xyz(this.origins.get(id))]),
      parents: Object.fromEntries(this.parents),
      skins: Object.fromEntries(
        [...this.skins].map(([id, [bones]]) => [id, bones.map((b) => b.name)]),
      ),
      morphs: Object.fromEntries(
        [...this.morphs].map(([id, targets]) => [id, [...targets.keys()]]),
      ),
    }
  }
  dispose() {
    for (const g of this.owned) g.dispose()
    for (const mesh of this.meshes.values()) mesh.skeleton?.dispose()
  }
}

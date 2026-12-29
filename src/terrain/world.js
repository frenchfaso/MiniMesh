import { Box3, Ray, Vector3 } from 'three'
import { check, finite, round, triple, xyz } from '../animation/schema.js'
import { dominant, gradient, heightAt, nearest } from './field.js'
import { CharacterMotor } from '../animation/motor.js'

const point = (v) => Array.isArray(v) && v.length === 2 && v.every(finite)
const dist = (box, x, z, r) =>
  Math.max(0, box.min.x - x, x - box.max.x) ** 2 + Math.max(0, box.min.z - z, z - box.max.z) ** 2 <=
  r * r

// All public samples and collision queries are in world units. The animation
// motor works in character heights, relative to the spawn point.
export function worldSurface(data, runtime) {
  const { entry } = runtime.land
  const origin = entry.object.getWorldPosition(new Vector3())
  const { cell, n, size } = data
  const height = (x, z) => {
    const y = heightAt(data, x - origin.x, z - origin.z)
    return y === null ? null : y + origin.y
  }
  const index = (x, z) => nearest(data, x - origin.x, z - origin.z)
  const boxes = runtime.solids.map((node) => ({ node, box: new Box3() }))
  const tmp = new Vector3(),
    extentVector = new Vector3()
  function refresh() {
    for (const item of boxes) {
      const { node, box } = item
      item.active = true
      for (let o = node.object; o; o = o.parent) if (!o.visible) item.active = false
      const { offset, box: extent } = node.components.collider
      node.object.updateWorldMatrix(true, false)
      box
        .setFromCenterAndSize(tmp.fromArray(offset), extentVector.fromArray(extent))
        .applyMatrix4(node.object.matrixWorld)
    }
  }
  for (const node of runtime.anchors) {
    const p = node.object.getWorldPosition(tmp)
    const h = height(p.x, p.z)
    check(h !== null, 'Snap outside terrain: ' + node.path)
    p.y = h + (node.override?.p ?? node.p)[1]
    node.object.position.copy(node.object.parent.worldToLocal(p))
    node.rest = node.object.position.toArray()
  }
  refresh()
  function ground(points) {
    check(
      Array.isArray(points) && points.length > 0 && points.length <= 64 && points.every(point),
      'Expected points [[x,z],…] up to 64',
    )
    return points.map(([x, z]) => {
      const y = height(x, z)
      if (y === null) return null
      const k = index(x, z)
      return [round(y), round(data.slope[k]), dominant(data, x - origin.x, z - origin.z)]
    })
  }
  function floor(x, z, limit, radius) {
    let y = height(x, z)
    if (y === null) return null
    for (const { box, active } of boxes)
      if (active && box.max.y <= limit + 1e-6 && dist(box, x, z, radius)) y = Math.max(y, box.max.y)
    return y
  }
  function blocked(x, z, y, h, r) {
    if (Math.max(Math.abs(x - origin.x), Math.abs(z - origin.z)) + r > size / 2) return true
    return boxes.some(
      ({ box, active }) =>
        active && box.max.y > y + 1e-6 && box.min.y < y + h - 1e-6 && dist(box, x, z, r),
    )
  }
  // A segment crosses triangle boundaries on integer x, z or x+z grid lines.
  // Within each such span the signed height difference is linear.
  function ray(from, to) {
    check(triple(from) && triple(to), 'Expected from and to XYZ')
    refresh()
    const a = new Vector3(...from),
      v = new Vector3(...to).sub(a),
      length = v.length()
    check(length > 0, 'Separate ray endpoints')
    const line = new Ray(a, v.clone().normalize())
    let hit = null
    function record(id, t) {
      if (!hit || hit.distance > length * t)
        hit = { id, distance: length * t, point: xyz(a.clone().addScaledVector(v, t)) }
    }
    for (const { node, box, active } of boxes) {
      if (!active) continue
      if (box.containsPoint(a)) record(node.path, 0)
      else if (line.intersectBox(box, tmp) && tmp.distanceTo(a) <= length)
        record(node.path, tmp.distanceTo(a) / length)
    }
    const x = (a.x - origin.x + size / 2) / cell,
      z = (a.z - origin.z + size / 2) / cell
    const times = [0, 1]
    for (const [p, delta, max] of [
      [x, v.x, n],
      [z, v.z, n],
      [x + z, v.x + v.z, 2 * n],
    ]) {
      if (!delta) continue
      for (let i = 0; i <= max; i++) {
        const t = ((i - p) * cell) / delta
        if (t > 0 && t < 1) times.push(t)
      }
    }
    let prev, prior
    for (const t of times.sort((a, b) => a - b)) {
      const u = x + (v.x * t) / cell,
        w = z + (v.z * t) / cell
      if (Math.min(u, w) < -1e-7 || Math.max(u, w) > n + 1e-7) continue
      const limit = (q) => Math.max(-size / 2, Math.min(size / 2, q * cell - size / 2))
      const gap = a.y + v.y * t - origin.y - heightAt(data, limit(u), limit(w))
      if (gap <= 0) {
        record(entry.path, prev === undefined ? t : prior + ((t - prior) * prev) / (prev - gap))
        break
      }
      prev = gap
      prior = t
    }
    if (hit) hit.distance = round(hit.distance)
    return hit
  }
  // Mark the small footprint of each obstacle once, instead of testing
  // every collider at every step of a flood fill. Cover thin walls between samples.
  function walkable(slope) {
    const width = n + 1,
      mask = new Uint8Array(width * width)
    const radius = 0.324,
      pad = Math.ceil(radius / cell)
    for (let j = pad; j <= n - pad; j++)
      for (let i = pad; i <= n - pad; i++) {
        const k = j * width + i
        mask[k] = Number(data.slope[k] <= slope)
      }
    const margin = radius + cell / 2
    const baseX = origin.x - size / 2,
      baseZ = origin.z - size / 2
    for (const { box, active } of boxes) {
      if (!active) continue
      const x0 = Math.max(pad, Math.ceil((box.min.x - baseX - margin) / cell))
      const x1 = Math.min(n - pad, Math.floor((box.max.x - baseX + margin) / cell))
      const z0 = Math.max(pad, Math.ceil((box.min.z - baseZ - margin) / cell))
      const z1 = Math.min(n - pad, Math.floor((box.max.z - baseZ + margin) / cell))
      for (let j = z0; j <= z1; j++)
        for (let i = x0; i <= x1; i++) {
          const k = j * width + i,
            y = data.h[k] + origin.y
          if (box.max.y > y && box.min.y < y + 1.8) mask[k] = 0
        }
    }
    return mask
  }
  function spawn(slope) {
    refresh()
    // Fast path for the common open center, then nearest safe grid point.
    const center = index(origin.x, origin.z)
    const y = origin.y + data.h[center]
    if (data.slope[center] <= slope && !blocked(origin.x, origin.z, y, 1.8, 0.324))
      return new Vector3(origin.x, y, origin.z)
    const mask = walkable(slope)
    let best = Infinity,
      point
    for (let k = 0; k < mask.length; k++) {
      if (!mask[k]) continue
      const dx = (k % (n + 1)) * cell - size / 2,
        dz = Math.floor(k / (n + 1)) * cell - size / 2
      const distance = dx * dx + dz * dz
      if (distance >= best) continue
      best = distance
      point = new Vector3(origin.x + dx, origin.y + data.h[k], origin.z + dz)
    }
    check(point, 'No clear spawn. Add a firstPerson node on open ground')
    return point
  }
  function route(from, to) {
    check(
      point(from) && point(to) && [from, to].every(([x, z]) => height(x, z) !== null),
      'Use from and to XZ inside terrain',
    )
    refresh()
    const slope = runtime.config.motor?.slope ?? 45
    const width = n + 1,
      start = index(...from),
      end = index(...to)
    const walk = walkable(slope)
    if (!walk[start] || !walk[end]) return { reachable: false, reason: 'Blocked endpoint' }
    const queue = new Int32Array(width ** 2),
      depth = new Int32Array(queue.length)
    let count = 1
    queue[0] = start
    depth[start] = 1
    const rise = cell * Math.tan((slope * Math.PI) / 180) + 1e-6
    for (let i = 0; i < count; i++) {
      const k = queue[i]
      if (k === end) return { reachable: true, gridDistance: round((depth[k] - 1) * cell) }
      for (const next of [k - 1, k + 1, k - width, k + width]) {
        if (
          next < 0 ||
          next >= queue.length ||
          depth[next] ||
          Math.abs(data.h[next] - data.h[k]) > rise ||
          !walk[next]
        )
          continue
        depth[next] = depth[k] + 1
        queue[count++] = next
      }
    }
    return { reachable: false, reason: 'No ground path' }
  }
  function motor(center, h, options = {}) {
    const bottom = center.y - h / 2,
      r = 0.18 * h
    const position = (x, z) => [x * h + center.x, z * h + center.z]
    const maxSlope = options.slope ?? 45
    const limit = Math.tan((maxSlope * Math.PI) / 180)
    refresh()
    const initial = floor(center.x, center.z, bottom + h * 0.24, r)
    check(
      initial !== null && !blocked(center.x, center.z, initial, h, r),
      'Player spawn outside terrain or obstructed',
    )
    class LandMotor extends CharacterMotor {
      get ground() {
        const [x, z] = position(this.x, this.z)
        const y = floor(x, z, bottom + (this.y ?? 0) * h + 0.001, r)
        return y === null ? this.y : (y - bottom) / h
      }
      support(x, z) {
        const [a, b] = position(x, z)
        const y = floor(a, b, bottom + (this.y + 0.125) * h, 0)
        if (y === null) return { height: this.y }
        if (y > height(a, b)) return { height: (y - bottom) / h, normal: new Vector3(0, 1, 0) }
        const k = index(a, b)
        const [dx, dz] = gradient(data, k % (n + 1), Math.floor(k / (n + 1)))
        return { height: (y - bottom) / h, normal: new Vector3(-dx, 1, -dz).normalize() }
      }
      move(axis, amount) {
        if (!amount) return
        const [x, z] = position(
          this.x + (axis === 'x' ? amount : 0),
          this.z + (axis === 'z' ? amount : 0),
        )
        const y = bottom + this.y * h
        const step = this.state === 'ground' ? this.assist.step * h : 0
        const next = floor(x, z, y + step, r)
        if (next === null || blocked(x, z, Math.max(y, next), h, r)) return
        if (
          next > y + Math.abs(amount) * h * limit + 1e-6 &&
          (next > y + step || next === height(x, z))
        )
          return
        this[axis] += amount
        if (next > y) this.y = (next - bottom) / h
      }
      tick(dt, ...args) {
        const before = bottom + this.y * h
        super.tick(dt, ...args)
        const [x, z] = position(this.x, this.z)
        for (const { box, active } of boxes)
          if (
            active &&
            before + h <= box.min.y + 1e-6 &&
            bottom + this.y * h + h > box.min.y &&
            dist(box, x, z, r)
          ) {
            this.y = (box.min.y - bottom) / h - 1
            this.vy = Math.min(0, this.vy)
          }
      }
    }
    const m = new LandMotor({}, { ...options, roll: 0 })
    m.y = (initial - bottom) / h
    return m
  }
  return { data, origin, ground, ray, route, height, motor, refresh, spawn }
}

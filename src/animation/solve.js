import { Quaternion, Vector3 } from 'three'
import { position, vec } from './rig.js'
import { rad, check } from './schema.js'

const orientation = (node) => node.getWorldQuaternion(new Quaternion())
export function place(node, point) {
  node.position.copy(node.parent.worldToLocal(point.clone()))
}
function orient(node, q) {
  node.quaternion.copy(orientation(node.parent).invert().multiply(q))
}
function aim(node, end, goal) {
  const at = position(node),
    a = position(end).sub(at),
    b = goal.clone().sub(at)
  if (a.lengthSq() < 1e-14 || b.lengthSq() < 1e-14) return
  const turn = new Quaternion().setFromUnitVectors(a.normalize(), b.normalize())
  orient(node, turn.multiply(orientation(node)))
}

export function chain(root, tip) {
  const path = []
  for (let n = tip; n; n = n.parent) {
    path.unshift(n)
    if (n === root) break
  }
  check(path[0] === root && path.length >= 2, 'IK root must be an ancestor of the tip')
  return path
}

// Analytic two-link solution, with a deterministic fallback bend plane for a straight limb.
export function solve(path, goal, pole) {
  const root = path[0],
    tip = path.at(-1)
  if (path.length === 3) {
    const mid = path[1],
      a = position(root),
      b = position(mid),
      c = position(tip)
    const l = a.distanceTo(b),
      m = b.distanceTo(c)
    const dir = goal.clone().sub(a)
    const d = Math.max(1e-7, Math.min(l + m, Math.max(Math.abs(l - m), dir.length())))
    if (dir.lengthSq() < 1e-14) dir.copy(c).sub(a)
    if (dir.lengthSq() < 1e-14) dir.set(1, 0, 0)
    dir.normalize()
    const up = (pole ? pole.clone() : b.clone()).sub(a).projectOnPlane(dir)
    if (up.lengthSq() < 1e-10)
      up.copy(Math.abs(dir.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1)).projectOnPlane(
        dir,
      )
    const along = (l * l - m * m + d * d) / (2 * d)
    const elbow = a
      .clone()
      .addScaledVector(dir, along)
      .addScaledVector(up.normalize(), Math.sqrt(Math.max(0, l * l - along * along)))
    aim(root, mid, elbow)
    aim(mid, tip, goal)
  } else {
    // Cyclic coordinate descent for longer tentacles and articulated chains.
    for (let i = 0; i < 24; i++) {
      for (let j = path.length - 2; j >= 0; j--) aim(path[j], tip, goal)
      if (position(tip).distanceToSquared(goal) < 1e-10) break
    }
  }
}

export function constrain(rig, rule, time, info) {
  const [op, id, target, param, extra] = rule
  const node = rig.get(id)
  if (op === 'limit') {
    const angle = node.rotation[target] / rad
    if (angle < param - 1e-5 || angle > extra + 1e-5) info.limits.add(id)
    node.rotation[target] = rad * Math.max(param, Math.min(extra, angle))
    return
  }
  if (op === 'grab' && time < param) return
  const ref = typeof target === 'string' ? rig.get(target) : null
  const point = ref ? position(ref) : vec(target)
  if (op === 'copyrot') {
    node.rotation.set(
      ...ref.rotation
        .toArray()
        .slice(0, 3)
        .map((n) => n * (param ?? 1)),
    )
  } else if (op === 'distance') {
    const v = position(node).sub(point)
    if (!v.lengthSq()) v.x = 1
    place(node, point.addScaledVector(v.normalize(), param))
  } else if (op === 'lookat') node.lookAt(point)
  else if (op === 'attach' || op === 'grab') {
    const offset = op === 'grab' ? extra : param
    place(node, ref.localToWorld(vec(offset ?? [0, 0, 0])))
    orient(node, orientation(ref))
  } else place(node, point.add(vec(param ?? [0, 0, 0])))
}

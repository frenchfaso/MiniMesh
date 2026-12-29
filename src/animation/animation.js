import { Vector3 } from 'three'
import { Rig, position, vec } from './rig.js'
import { chain, constrain, solve, place } from './solve.js'
import { driver, poseMap, poseKeys, flipPose } from './curves.js'
import { mappedName, remap } from './retarget.js'
import { check, finite, triple, identifier, record, rad, xyz } from './schema.js'

function take(rig) {
  return {
    transforms: [...rig.nodes.values()].map((n) => [
      n,
      n.position.clone(),
      n.quaternion.clone(),
      n.scale.clone(),
    ]),
    morphs: [...rig.morphs.keys()].map((id) => {
      const w = rig.meshes.get(id).morphTargetInfluences
      return [w, w.slice()]
    }),
  }
}
function blend(pose, w) {
  for (const [n, p, q, s] of pose.transforms) {
    if (w === 1) {
      n.position.copy(p)
      n.quaternion.copy(q)
      n.scale.copy(s)
      continue
    }
    n.position.lerp(p, w)
    n.quaternion.slerp(q, w)
    n.scale.lerp(s, w)
  }
  for (const [weights, values] of pose.morphs)
    values.forEach((v, i) => {
      weights[i] = w === 1 ? v : weights[i] + (v - weights[i]) * w
    })
}
function makeClip(name, duration, repeat = 'once') {
  check(
    identifier(name) &&
      finite(duration) &&
      duration >= 0.01 &&
      duration <= 300 &&
      ['loop', 'once'].includes(repeat),
    'Expected name, duration 0.01–300 s and loop or once',
  )
  return {
    name,
    duration,
    repeat,
    rows: [],
    drivers: new Map(),
    rules: [],
    chains: [],
    poles: new Map(),
    fixes: [],
  }
}

function configure(rig, clip, row) {
  const [op, id, a, b, c] = row
  const get = (key) => rig.get(key)
  const target = (v) => triple(v) || !!get(v)
  const put = (list, key, rule) => {
    const index = list.findIndex((r) => r.key === key)
    if (index >= 0) list[index] = rule
    else list.push(rule)
    rule.key = key
  }
  if (['keys', 'spin', 'path', 'sine', 'spring', 'bounce'].includes(op)) {
    const key = [id, op, op === 'path' ? '' : a].join(':')
    if (op === 'keys' && b === null) clip.drivers.delete(key)
    else clip.drivers.set(key, driver(rig, clip, row))
  } else if (op === 'ik' || op === 'reach') {
    const path = chain(get(id), get(a))
    target(b)
    if (c !== undefined) target(c)
    put(clip.chains, id, { path, goal: b, pole: c, reach: op === 'reach' })
  } else if (op === 'pole') {
    get(id)
    target(a)
    clip.poles.set(id, a)
  } else if (op === 'fix') {
    check(['loop', 'ground', 'slide'].includes(id), 'Expected loop, ground or slide')
    if (id === 'loop') {
      check(finite(a) && a > 0 && a <= clip.duration, 'Expected loop blend window in seconds')
      clip.window = a
    } else {
      get(a)
      if (id === 'ground') {
        check(
          record(b) && Array.isArray(b.feet) && b.feet.length && finite(b.floor ?? 0),
          'Expected {feet:[ids],floor:number}',
        )
        b.feet.forEach(get)
      } else {
        check(
          record(b) &&
            finite(b.start) &&
            finite(b.end) &&
            b.start >= 0 &&
            b.start < b.end &&
            b.end <= clip.duration &&
            triple(b.point),
          'Expected {start,end,point,pole?}',
        )
        chain(get(b.root), get(a))
        if (b.pole !== undefined) target(b.pole)
      }
      clip.fixes.push(row)
    }
  } else {
    get(id)
    switch (op) {
      case 'limit':
        check(
          ['x', 'y', 'z'].includes(a) && finite(b) && finite(c) && b <= c,
          'Expected axis and ordered min/max angles',
        )
        break
      case 'lookat':
        target(a)
        break
      case 'pin':
        check(triple(a), 'Expected a world XYZ point')
        break
      case 'copyrot':
        get(a)
        check(finite(b ?? 1), 'Expected rotation factor')
        break
      case 'follow':
      case 'attach':
        get(a)
        check(b === undefined || triple(b), 'Invalid offset')
        break
      case 'distance':
        get(a)
        check(finite(b) && b >= 0, 'Expected distance')
        break
      case 'grab':
        get(a)
        check(
          finite(b) && b >= 0 && b <= clip.duration && (c === undefined || triple(c)),
          'Expected grab time and optional XYZ offset',
        )
        break
      default:
        throw Error('Unknown motion rule ' + op)
    }
    put(clip.rules, op + ':' + id + (op === 'limit' ? a : ''), { row })
  }
  clip.rows.push(row)
}

function walk(rig, clip, prefix, stride, cycles = 1) {
  check(
    typeof prefix === 'string' &&
      finite(stride) &&
      stride > 0 &&
      Number.isInteger(cycles) &&
      cycles >= 1 &&
      cycles <= 64,
    'Expected prefix, positive stride and 1–64 cycles',
  )
  const root = rig.get(prefix + 'root')
  // Swing legs forward (+Z), flexing only the airborne knee. Counter-rotate
  // the ankle and lower the pelvis at double support to keep the feet level.
  clip.walkSpeed = (2 * stride * cycles) / clip.duration
  clip.walkCycles = cycles
  clip.walkLegs = []
  const steps = cycles * 24
  const pelvis = []
  for (const side of ['_L', '_R']) {
    const leg = prefix + 'leg' + side,
      knee = prefix + 'knee' + side,
      foot = prefix + 'foot' + side
    const l = position(rig.get(leg)).distanceTo(position(rig.get(foot)))
    const amplitude = Math.min(60, Math.atan2(stride * 0.5, l) / rad)
    const outward = amplitude * rad * (side === '_L' ? 1 : -1)
    clip.walkLegs.push([rig.get(leg), rig.get(knee), rig.get(foot), outward])
    const hipKeys = [],
      kneeKeys = [],
      footKeys = []
    for (let i = 0; i <= steps; i++) {
      const t = clip.duration * (i / steps)
      const phase = (i * Math.PI) / 12 + (side === '_L' ? 0 : Math.PI)
      const bend = amplitude * 2.4 * Math.max(0, -Math.cos(phase)) ** 2
      const angle = amplitude * Math.sin(phase)
      hipKeys.push([t, angle - bend * 0.55])
      kneeKeys.push([t, bend])
      footKeys.push([t, -angle - bend * 0.45])
      if (side === '_L') pelvis.push([t, l * (Math.cos(angle * rad) - 1)])
    }
    for (const [id, rows] of [
      [leg, hipKeys],
      [knee, kneeKeys],
      [foot, footKeys],
    ])
      configure(rig, clip, ['keys', id, 'rx', rows])
  }
  configure(rig, clip, ['keys', root.name, 'py', pelvis])
}

export class Animation {
  clips = new Map()
  poses = new Map()
  fps = 30
  tolerance = 1e-5
  constructor(
    sources,
    program,
    commandError = (i, row, message) => Error('#' + (i + 1) + ' ' + row[0] + ' ' + message),
  ) {
    function at(entry, fn) {
      try {
        return fn(entry.tuple)
      } catch (e) {
        throw commandError(entry.index, entry.tuple, e.message)
      }
    }

    const rig = (this.rig = new Rig(sources))
    try {
      const setup = new Set(['bone', 'parent', 'pivot', 'autorig', 'skin', 'weights', 'morph'])
      for (const entry of program) if (setup.has(entry.tuple[0])) at(entry, (t) => rig.configure(t))
      rig.build()
      this.rest = take(rig)
      let current = null
      const globals = []
      for (const entry of program) {
        if (setup.has(entry.tuple[0])) continue
        at(entry, (row) => {
          const [op, id, a, b, c] = row
          if (op === 'clip') {
            if (a === undefined) {
              current = this.clip(id)
              return
            }
            current = makeClip(id, a, b)
            this.clips.set(id, current)
          } else if (op === 'drop') {
            check(this.clips.delete(id), 'Unknown clip ' + id)
            if (current?.name === id) current = null
          } else if (op === 'bake') {
            check(
              Number.isInteger(id) &&
                id >= 1 &&
                id <= 120 &&
                finite(a ?? 0) &&
                (a ?? 0) >= 0 &&
                (a ?? 0) <= 0.1,
              'Expected fps 1–120 and tolerance 0–0.1',
            )
            this.fps = id
            this.tolerance = a ?? 1e-5
          } else if (op === 'pose') {
            check(identifier(id), 'Invalid pose name')
            this.poses.set(id, poseMap(rig, a))
          } else if (op === 'flip') {
            check(identifier(a) && this.poses.has(id), 'Expected source pose and destination name')
            this.poses.set(a, flipPose(rig, this.poses.get(id)))
          } else if (op === 'retarget') {
            const source = this.clip(id)
            check(
              !source.mix && !source.fixes.length && !source.window,
              'Retarget a base clip before mixing or applying contact fixes',
            )
            current = makeClip(a, source.duration, source.repeat)
            for (const cmd of remap(source.rows, b, c)) configure(rig, current, cmd)
            if (source.walkLegs) {
              current.walkSpeed = source.walkSpeed * (c ?? 1)
              current.walkCycles = source.walkCycles
              const joint = (node) => rig.get(mappedName(node.name, b))
              current.walkLegs = source.walkLegs.map(([hip, knee, foot, swing]) => [
                joint(hip),
                joint(knee),
                joint(foot),
                swing,
              ])
            }
            this.clips.set(a, current)
          } else if (op === 'mix') {
            const first = this.clip(a),
              second = this.clip(b)
            check(
              finite(c) && c >= 0 && c <= 1 && !first.mix && !second.mix,
              'Expected two base clips and a weight 0–1',
            )
            current = makeClip(id, Math.max(first.duration, second.duration), first.repeat)
            current.mix = { first, second, weight: c }
            this.clips.set(id, current)
          } else if (!current) {
            check(
              [
                'ik',
                'pole',
                'limit',
                'lookat',
                'follow',
                'pin',
                'copyrot',
                'distance',
                'attach',
              ].includes(op),
              'Create or select a clip first',
            )
            globals.push(entry)
          } else if (op === 'poses') {
            for (const [key, ch, keys] of poseKeys(id, this.poses))
              configure(rig, current, ['keys', key, ch, keys, a ?? 'smooth'])
          } else if (op === 'walk') walk(rig, current, id, a, b)
          else configure(rig, current, row)
        })
      }
      this.globals = makeClip('global', 1)
      for (const entry of globals) at(entry, (t) => configure(rig, this.globals, t))
      check(this.clips.size <= 128, 'Maximum 128 clips')
      this.reset()
    } catch (error) {
      rig.dispose()
      throw error
    }
  }
  clip(name) {
    const clip = this.clips.get(name)
    check(clip, 'Unknown clip ' + name)
    return clip
  }
  reset() {
    blend(this.rest, 1)
    this.rig.root.updateMatrixWorld(true)
  }
  capture(reuse) {
    if (reuse) {
      for (const [node, p, q, scale] of reuse.transforms) {
        p.copy(node.position)
        q.copy(node.quaternion)
        scale.copy(node.scale)
      }
      for (const [weights, values] of reuse.morphs)
        for (let i = 0; i < weights.length; i++) values[i] = weights[i]
      return reuse
    }
    return take(this.rig)
  }
  restore(snapshot, weight = 1) {
    blend(snapshot, weight)
    this.rig.root.updateMatrixWorld(true)
  }
  // Evaluation never integrates previous frames. A seek, a bake and a diagnostic
  // at the same time therefore use the same local transforms.
  sample(name, time, lateral = 0) {
    const clip = this.clip(name)
    check(finite(time) && time >= 0 && time <= clip.duration, 'Time outside clip')
    const info = { limits: new Set(), unreachable: new Set() }
    this.evaluate(clip, time, info, lateral)
    this.rig.root.updateMatrixWorld(true)
    return info
  }
  evaluate(clip, t, info, lateral = 0) {
    const rig = this.rig,
      point = (v) => (typeof v === 'string' ? position(rig.get(v)) : vec(v))
    if (clip.mix) {
      const { first, second, weight } = clip.mix
      this.evaluate(first, first.duration * (t / clip.duration), info)
      clip.scratch = this.capture(clip.scratch)
      this.evaluate(second, second.duration * (t / clip.duration), info)
      blend(clip.scratch, 1 - weight)
    } else {
      // Constraints read through getWorldPosition. Publish world matrices once
      // at the end of sample, after drivers and both IK layers have run.
      blend(this.rest, 1)
    }
    for (const apply of clip.drivers.values()) apply(t)
    // Redirect only the procedural swing before IK. Keep knee flexion and
    // counter-rotate the ankle so planted feet stay flat during side steps.
    if (lateral && clip.walkLegs) {
      const scale = 1 - Math.abs(lateral) * 0.5
      const forward = scale * Math.sqrt(Math.max(0, 1 - lateral * lateral))
      for (const [leg, knee, foot, outward] of clip.walkLegs) {
        const swing = leg.rotation.x + knee.rotation.x * 0.55
        leg.rotation.x += swing * (forward - 1)
        foot.rotation.x -= swing * (forward - 1)
        // Bias the shortened step outward to keep the feet from crossing.
        const side = (swing * lateral + outward * Math.abs(lateral)) * scale
        leg.rotation.z += side
        foot.rotation.z -= side
      }
    }
    const layers = clip.mix ? [clip] : [this.globals, clip]
    for (const layer of layers) {
      for (const { row } of layer.rules)
        if (!['limit', 'attach', 'grab'].includes(row[0])) constrain(rig, row, t, info)
      for (const { path, goal, pole, reach } of layer.chains) {
        const tip = path.at(-1),
          p = point(goal),
          up = clip.poles.get(path[0].name) ?? layer.poles.get(path[0].name) ?? pole
        if (reach) {
          const u = t / clip.duration
          p.lerp(position(tip), 1 - u * u * (3 - 2 * u))
        }
        solve(path, p, up ? point(up) : null)
        if (position(tip).distanceTo(p) > 1e-4) info.unreachable.add(tip.name)
      }
    }
    for (const [, mode, id, opt] of clip.fixes) {
      const n = rig.get(id)
      if (mode === 'ground') {
        const min = Math.min(...opt.feet.map((f) => position(rig.get(f)).y))
        const p = position(n)
        p.y += Math.max(0, (opt.floor ?? 0) - min)
        place(n, p)
      } else if (t >= opt.start && t <= opt.end) {
        solve(chain(rig.get(opt.root), n), point(opt.point), opt.pole ? point(opt.pole) : null)
        if (position(n).distanceTo(point(opt.point)) > 1e-4) info.unreachable.add(id)
      }
    }
    for (const layer of layers)
      for (const { row } of layer.rules) if (row[0] === 'limit') constrain(rig, row, t, info)
    for (const layer of layers)
      for (const { row } of layer.rules)
        if (row[0] === 'attach' || row[0] === 'grab') constrain(rig, row, t, info)
    if (clip.window && t > clip.duration - clip.window) {
      if (!clip.start) {
        const end = take(rig)
        this.evaluate(clip, 0, { limits: new Set(), unreachable: new Set() })
        clip.start = take(rig)
        blend(end, 1)
      }
      const u = 1 - (clip.duration - t) / clip.window
      blend(clip.start, u * u * (3 - 2 * u))
    }
  }
  summary() {
    return {
      clips: [...this.clips.values()].map((c) => [c.name, c.duration, c.repeat]),
      poses: [...this.poses.keys()],
      fps: this.fps,
      tolerance: this.tolerance,
    }
  }
  describe(name) {
    if (name === undefined) return this.summary()
    const c = this.clip(name)
    return {
      name,
      duration: c.duration,
      repeat: c.repeat,
      rows: c.rows,
      global: this.globals.rows,
      ...(c.mix ? { mix: [c.mix.first.name, c.mix.second.name, c.mix.weight] } : {}),
    }
  }
  pose(ids) {
    return Object.fromEntries(
      ids.map((id) => {
        const node = this.rig.get(id)
        return [
          id,
          {
            world: xyz(position(node)),
            p: xyz(node.position.clone().sub(this.rig.rest.get(id))),
            r: xyz(
              new Vector3(node.rotation.x, node.rotation.y, node.rotation.z).divideScalar(rad),
            ),
            s: xyz(node.scale),
          },
        ]
      }),
    )
  }
}

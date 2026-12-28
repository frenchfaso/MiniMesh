import { attachLevels } from '../assets/export.js'
import { Animation } from './animation.js'
import {
  AnimationClip,
  Scene,
  Quaternion,
  QuaternionKeyframeTrack,
  NumberKeyframeTrack,
  VectorKeyframeTrack,
} from 'three'
import { check } from './schema.js'

function timesFor(clip, fps) {
  const times = new Set([0, clip.duration])
  for (let i = 1; i < clip.duration * fps; i++) times.add(i / fps)
  function add(t, step) {
    times.add(t)
    // Represent a discontinuity even when a channel also contains smooth motion.
    if (step && t > 0) times.add(Math.max(0, t - Math.max(1e-6, t * 2e-7)))
  }
  // Source clips may have different durations and discontinuities between
  // grid samples. Include their exact event times in normalized mix time.
  const inputs = clip.mix ? [clip, clip.mix.first, clip.mix.second] : [clip]
  for (const source of inputs) {
    const time = (t) => (source === clip ? t : clip.duration * (t / source.duration))
    for (const [op, id, , data, mode] of source.rows) {
      if (op === 'keys' && data) for (const [t] of data) add(time(t), mode === 'step')
      if (op === 'grab') add(time(data), true)
      if (op === 'fix' && id === 'slide') {
        const end = time(data.end)
        add(time(data.start), true)
        add(end, false)
        add(Math.min(clip.duration, end + Math.max(1e-6, end * 2e-7)), false)
      }
    }
  }
  const sorted = [...times].sort((a, b) => a - b)
  return sorted.filter((t, i) => Math.fround(t) !== Math.fround(sorted[i + 1]))
}

// Split at the worst sample until linear playback (slerp for rotations) fits
// the error budget. Keeping endpoints preserves each clip's duration.
function simplify(times, values, rotation, tolerance) {
  const keep = new Set([0, times.length - 1])
  const stack = [[0, times.length - 1]]
  const q = new Quaternion(),
    goal = new Quaternion()
  while (stack.length) {
    const [l, h] = stack.pop()
    let error = tolerance,
      split = -1
    if (rotation) goal.fromArray(values[h])
    for (let i = l + 1; i < h; i++) {
      const u = (times[i] - times[l]) / (times[h] - times[l])
      const a = values[l],
        b = values[h],
        v = values[i]
      let d = 0
      if (rotation) {
        q.fromArray(a).slerp(goal, u)
        const dot = Math.abs(q.x * v[0] + q.y * v[1] + q.z * v[2] + q.w * v[3])
        d = 2 * Math.acos(Math.min(1, dot))
      } else {
        for (let k = 0; k < v.length; k++)
          d = Math.max(d, Math.abs(a[k] + (b[k] - a[k]) * u - v[k]))
      }
      if (d > error) {
        error = d
        split = i
      }
    }
    if (split !== -1) {
      keep.add(split)
      stack.push([l, split], [split, h])
    }
  }
  return [...keep].sort((a, b) => a - b)
}

function bakeClip(animation, clip) {
  const times = timesFor(clip, animation.fps)
  const channels = []
  const add = (node, key, Kind) => {
    const read = () => (key === 'morphTargetInfluences' ? node[key].slice() : node[key].toArray())
    channels.push({ node, key, Kind, read, initial: read(), values: [] })
  }
  animation.reset()
  for (const node of animation.rig.nodes.values()) {
    add(node, 'position', VectorKeyframeTrack)
    add(node, 'quaternion', QuaternionKeyframeTrack)
    add(node, 'scale', VectorKeyframeTrack)
  }
  for (const id of animation.rig.morphs.keys())
    add(animation.rig.meshes.get(id), 'morphTargetInfluences', NumberKeyframeTrack)
  check(channels.length, 'Cannot export an animation without targets')
  check(channels.length * times.length < 5e6, 'Reduce bake fps, clip duration or node count')
  for (const [i, t] of times.entries()) {
    animation.sample(clip.name, t)
    for (const channel of channels) {
      const value = channel.read()
      check(value.every(Number.isFinite), 'Non-finite animation on ' + channel.node.name)
      const { values, initial } = channel
      if (!values.length) {
        if (value.every((n, k) => Math.abs(n - initial[k]) <= 1e-10)) continue
        for (let j = 0; j < i; j++) values.push(initial)
      }
      if (channel.key === 'quaternion' && values.length) {
        const prev = values.at(-1)
        if (value.reduce((s, n, j) => s + prev[j] * n, 0) < 0)
          for (let k = 0; k < 4; k++) value[k] *= -1
      }
      values.push(value)
    }
  }
  const tracks = []
  for (const { node, key, Kind, values } of channels) {
    if (!values.length) continue
    const keep = simplify(times, values, key === 'quaternion', animation.tolerance)
    tracks.push(
      new Kind(
        node.uuid + '.' + key,
        keep.map((i) => times[i]),
        keep.flatMap((i) => values[i]),
      ),
    )
  }
  if (!tracks.length) {
    const { node, initial } = channels[0]
    tracks.push(
      new VectorKeyframeTrack(
        node.uuid + '.position',
        [0, clip.duration],
        [...initial, ...initial],
      ),
    )
  }
  return new AnimationClip(clip.name, clip.duration, tracks)
}

export function bake(animation) {
  const saved = animation.capture()
  try {
    return [...animation.clips.values()].map((clip) => bakeClip(animation, clip))
  } finally {
    animation.restore(saved)
  }
}

// Export from rest on a detached rig, even during playback. glTF skin nodes
// live directly in the scene so they do not inherit an extra transform.
export async function exportScene(exporter, world, sources, program, binary, asset) {
  if (!sources) {
    if (!asset) return exporter.parseAsync(world, { binary })
    const scene = new Scene()
    const meshes = world.children.map((m) => m.clone())
    scene.add(...meshes)
    attachLevels(exporter, scene, meshes, asset)
    return exporter.parseAsync(scene, { binary })
  }
  const copy = new Animation(sources, program)
  try {
    const animations = bake(copy)
    const scene = new Scene()
    for (const child of copy.rig.root.children.slice()) scene.add(child)
    scene.updateMatrixWorld(true)
    if (asset) attachLevels(exporter, scene, [...copy.rig.meshes.values()], asset)
    return await exporter.parseAsync(scene, { binary, animations })
  } finally {
    copy.rig.dispose()
  }
}

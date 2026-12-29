import { CharacterMotor } from '../animation/motor.js'
import { Box3, Group, Vector3, Spherical } from 'three'
import { configure } from '../scene/nodes.js'
import { Vehicle } from '../scene/vehicle.js'
import { Controller, keys, input } from '../animation/controller.js'
import { round, xyz, record } from '../animation/schema.js'
import { activeGamepad } from './gamepads.js'
import { Gym, stations } from '../animation/gym.js'
import { terrainAnimation } from '../animation/traversal.js'
import { createGymView } from './gym.js'

// A bare terrain can be played without authoring or saving a player.
function visitor(project) {
  const object = new Group()
  const config = configure('firstPerson')
  object.position.copy(project.ground.spawn(config.motor.slope))
  return {
    ...project,
    controls: 'firstPerson',
    body: { object, path: '@visitor' },
    config,
  }
}
class Walker {
  controls = 'firstPerson'
  map = {}
  time = 0
  velocity = 0
  constructor(speed = 5) {
    this.speed = speed
  }
  tick(dt, state) {
    const elapsed = dt * (state.pressed.has('slow') ? 0.25 : 1)
    this.time += elapsed
    return this.speed * elapsed * Math.hypot(...state.move)
  }
}

const stationNames = Object.keys(stations)
const jumpSlot = 'b'
const traversalButtons = new Set(['y', jumpSlot])

// The course node is an anchor. Only Play Mode owns its geometry and textures.
export function createPlayMode({
  views,
  world: sceneRoot,
  graph = () => null,
  layout,
  status,
  invalidate,
  animation,
  onExit,
}) {
  let world = sceneRoot,
    runtime,
    config,
    vehicle,
    lens
  const rest = new Vector3(),
    base = new Vector3(),
    origin = new Vector3(),
    pivot = new Vector3(),
    point = new Vector3()
  const { camera, target } = views[0]
  const toggle = document.querySelector('#controller')
  const label = document.querySelector('#playing')
  const help = document.querySelector('dialog')
  const held = new Set(),
    taps = new Set()
  let player = null,
    saved = null,
    stamp = 0,
    previousStart = false,
    watching = false
  const center = new Vector3(),
    offset = new Vector3()
  let yaw = 0,
    gym,
    stage,
    terrain,
    height,
    jumpHeld,
    stationHeld,
    heading,
    cameraLift,
    previewClip
  const orbit = new Spherical()
  const eye = new Vector3()
  const delta = new Vector3()
  function gamepad() {
    try {
      return activeGamepad(Array.from(navigator.getGamepads?.() ?? []), watch)
    } catch {
      return undefined
    }
  }
  function info() {
    return player
      ? {
          clip: previewClip?.name ?? player.current,
          time: round(previewClip?.time ?? player.time),
          mapping: { ...player.map },
          speed: round(player.speed),
          controls: player.controls,
          ...(runtime && { player: runtime.body.path }),
          velocity: round(player.velocity),
          ...(player.focus && { focus: true }),
          ...(!previewClip &&
            player.mix && { blend: [player.mix[0], player.mix[1], round(player.mix[2])] }),
          offset: xyz(offset),
          facing: round((yaw * 180) / Math.PI),
          orbit: round((cameraAngle() * 180) / Math.PI),
          gamepad: !!gamepad(),
          ...(runtime?.ground && {
            terrain: {
              position: xyz(point.copy(center).add(offset)),
              state: gym?.state ?? 'flight',
            },
          }),
          gym: gym?.station
            ? {
                station: gym.station,
                state: gym.state,
                jump: jumpSlot,
                ...(gym.landing && { impact: round(gym.landing.impact) }),
                ...(gym.edge && { rise: round(gym.edge.height - gym.edge.start) }),
              }
            : false,
        }
      : null
  }
  function exit() {
    if (!player) return
    player = null
    const leavingGym = !!stage || !!gym?.station
    runtime?.reset()
    stage?.dispose()
    terrain = stage = gym = previewClip = null
    held.clear()
    taps.clear()
    world.position.copy(rest)
    world.rotation.set(0, 0, 0)
    world.updateMatrixWorld(true)
    target.copy(saved.target)
    camera.copy(saved.camera)
    if (saved.pose) animation().restore(saved.pose)
    else if (leavingGym) animation()?.reset()
    world.visible = saved.visible
    toggle.setAttribute('aria-pressed', 'false')
    toggle.setAttribute('aria-label', 'Play Mode')
    toggle.title = 'Play (Enter or Start)'
    document.body?.classList.remove('in-play')
    label.hidden = true
    layout(saved.layout)
    saved = null
    runtime = null
    world = sceneRoot
    onExit(leavingGym)
    watch()
  }
  function start(options = true) {
    if (options === false) {
      exit()
      return
    }
    let project = graph()
    if (project?.ground && !project.body) project = visitor(project)
    if (project && !project.body)
      throw Error('Add a controller preset to an instance. See help nodes')
    const actor = project?.body.object ?? sceneRoot
    const parts = project?.config ?? configure('thirdPerson')
    const driving = !!(parts.drive || parts.flight)
    const walking = parts.eyes && !project?.actor
    const a = driving || walking ? null : animation()
    if (a?.external) throw Error('Use play, seek or sheet for imported clips. See help library')
    if (!driving && !walking && !a?.clips.size)
      throw Error('Create a clip before entering Play Mode')
    // Use stable rest bounds even when invoked in the middle of a jump or turn.
    const pose = saved ? saved.pose : a?.capture()
    let bounds = saved?.bounds
    if (!bounds) {
      a?.reset()
      bounds = walking
        ? new Box3().setFromCenterAndSize(
            actor.getWorldPosition(new Vector3()).add(new Vector3(0, 0.9, 0)),
            new Vector3(0.648, 1.8, 0.648),
          )
        : new Box3().setFromObject(actor, true)
      a?.restore(pose)
    }
    if (bounds.isEmpty()) throw Error('Play Mode requires a visible model')
    const size = bounds.getSize(new Vector3())
    if (options !== true && !record(options)) throw Error('Expected controller options or boolean')
    const {
      gym: course = project ? (project.course?.components.gym.station ?? !!project.course) : true,
      controls = project?.controls ?? 'thirdPerson',
      ...bindings
    } = options
    if (
      typeof course !== 'boolean' &&
      !(typeof course === 'string' && Object.hasOwn(stations, course))
    )
      throw Error('Expected gym boolean or ' + stationNames.join(', '))
    if (project && course && !project.course) throw Error('Instance a gym scene first')
    if (controls !== (project?.controls ?? 'thirdPerson'))
      throw Error(
        'Expected controls ' + (project?.controls ?? 'thirdPerson') + '. Set the preset via add',
      )
    if (driving && Object.keys(bindings).length) throw Error('Configure the vehicle via add')
    if (walking && Object.keys(bindings).length)
      throw Error('Use firstPerson animator.speed for an unrigged walker')
    const floor =
      project?.ground && !parts.flight
        ? project.ground.motor(bounds.getCenter(new Vector3()), size.y, parts.motor)
        : null
    const next = walking
      ? new Walker(parts.animator.speed)
      : driving
        ? new Vehicle(parts)
        : new Controller(a, { ...parts.animator, ...bindings }, Math.max(0.01, size.y), controls)
    if (player) exit()
    saved = {
      layout: status().view,
      camera: camera.clone(),
      target: target.clone(),
      pose: course ? null : pose,
      visible: actor.visible,
      bounds,
    }
    layout('perspective')
    runtime = project
    config = parts
    vehicle = driving
    lens = parts.eyes ?? parts.orbit
    world = actor
    rest.copy(world.position)
    world.getWorldPosition(base)
    player = next
    a?.reset()
    bounds.getCenter(center)
    height = Math.max(0.01, size.y)
    gym = course
      ? new Gym(
          course === true ? 'start' : course,
          driving ? { step: 0, mantle: 0, vault: 0 } : config.motor,
        )
      : (floor ?? (walking ? new CharacterMotor({}, config.motor) : null))

    origin.set(0, 0, 0)
    if (course && runtime?.course) {
      stage = createGymView(runtime.course.object, new Vector3(0, center.y, 0), height)
      stage.group.getWorldPosition(origin).sub(center)
      origin.y += height / 2
    } else if (course && world.parent?.isScene) stage = createGymView(world.parent, center, height)
    stamp = performance.now()
    toggle.setAttribute('aria-pressed', 'true')
    toggle.setAttribute('aria-label', 'Stop Play Mode')
    toggle.title = 'Stop (Esc)'
    document.body?.classList.add('in-play')
    label.hidden = false
    spawnPlayer()
  }
  function spawnPlayer() {
    previewClip = null
    if (runtime?.course && gym?.station === 'start')
      gym.spawn(-origin.x / height, -origin.z / height)
    pivot.copy(center).sub(base)
    terrain = player.animation ? terrainAnimation(player, height, pivot) : null
    jumpHeld = stationHeld = false
    offset.set(0, 0, 0)
    yaw = heading = Math.PI
    camera.fov = lens.fov
    camera.updateProjectionMatrix()
    if (gym) offset.set(gym.x, gym.walkHeight, gym.z).multiplyScalar(height).add(origin)
    cameraLift = offset.y
    placeCharacter()
    target.copy(center).add(offset)
    if (gym && !config.eyes) target.y += height * 0.2
    if (runtime) target.add(runtime.eye)
    const half = Math.atan(Math.tan((Math.PI * camera.fov) / 360) * Math.min(camera.aspect, 1))
    const distance = Math.max(
      0.1,
      (0.57 * saved.bounds.getSize(new Vector3()).length()) / Math.sin(half),
    )
    camera.position
      .set(0, gym ? 0.26 : 0.23, 1)
      .normalize()
      .multiplyScalar(runtime || gym ? (config.orbit?.distance ?? 3.55) * height : distance)
      .add(target)
    if (config.eyes) {
      world.visible = false
      camera.position.copy(target)
      camera.position.y += (lens.height - 0.5) * height
      target.copy(camera.position)
      target.z -= height
    }
    camera.lookAt(target)
    camera.updateMatrixWorld()
    if (!vehicle) player.tick(0, input(null, new Set()))
    stage?.update(config.flight ? null : gym, camera)
    updateTitle(gamepad())
    invalidate()
  }
  function toggleMode() {
    if (player) exit()
    else if (!toggle.hidden) {
      try {
        start()
      } catch (e) {
        label.textContent = e.message
        label.hidden = false
        setTimeout(() => {
          if (!player) label.hidden = true
        }, 4000)
      }
    }
  }
  function readStart(pad) {
    const down = !!pad?.buttons[9]?.pressed
    const rising = down && !previousStart
    previousStart = down
    if (rising && !help.open && !document.querySelector('#inspect')?.open && document.hasFocus())
      toggleMode()
  }
  // Wait for Start only while a supported pad and playable scene exist.
  function watch() {
    if (watching || player || toggle.hidden || !gamepad()) return
    watching = true
    requestAnimationFrame(() => {
      watching = false
      if (player || toggle.hidden) return
      readStart(gamepad())
      watch()
    })
  }
  function refresh() {
    toggle.hidden = graph()
      ? !graph().body && !graph().ground
      : animation()?.external || !animation()?.clips.size || !animation().rig.meshes.size
    if (toggle.hidden) previousStart = false
    watch()
  }
  function cameraAngle() {
    return Math.atan2(camera.position.x - target.x, camera.position.z - target.z)
  }
  function placeCharacter() {
    world.rotation.y = yaw
    world.position
      .copy(pivot)
      .applyQuaternion(world.quaternion)
      .negate()
      .add(pivot)
      .add(rest)
      .add(offset)
    world.updateMatrixWorld(true)
  }
  // Recompute from the live orbit even while holding forward. Focus keeps
  // the character facing away from the camera during side and back steps.
  function moveAngle([x, z]) {
    if (!x && !z) return heading
    const bearing = cameraAngle()
    const angle = bearing + Math.atan2(x, z)
    heading = player.focus || config.eyes ? bearing + Math.PI : angle
    return angle
  }
  function traverse(dt, state, distance, angle) {
    const { pressed, move } = state
    const down = pressed.has(jumpSlot)
    const jump = down && !jumpHeld
    jumpHeld = down
    const elapsed = dt * (pressed.has('slow') ? 0.25 : 1)
    const previous = gym.state
    const travel = gym.advance(
      elapsed,
      distance / height,
      angle,
      Math.hypot(...move),
      jump,
      pressed.has('y'),
      !!player.map.rollLand,
    )
    if (gym.edge) {
      player.action = null
      const { axis, sign } = gym.edge
      heading = yaw = Math.atan2(axis === 'x' ? sign : 0, axis === 'z' ? sign : 0)
    }
    if (gym.state === 'roll') {
      player.action = null
      heading = yaw = Math.atan2(gym.landing.dx, gym.landing.dz)
    }
    if (previous === 'air' && gym.state === 'ground') {
      if (player.action === player.map.b) player.action = null
    }
    delta.copy(offset).negate()
    offset.set(gym.x, gym.walkHeight, gym.z).multiplyScalar(height).add(origin)
    delta.add(offset)
    const lift = cameraLift + (offset.y - cameraLift) * (1 - Math.exp(-11 * dt))
    delta.y = lift - cameraLift
    cameraLift = lift
    return travel
  }
  function updateTitle(pad) {
    const keys = pad?.labels
    const jump = pad ? (keys?.b ?? 'East') : 'Space'
    const hints = vehicle
      ? config.drive
        ? [
            'Car',
            pad
              ? (keys?.drive ?? 'RT') + ' drive · ' + (keys?.focus ?? 'LT') + ' brake/reverse'
              : 'W drive · S brake/reverse',
            pad ? 'LS steer' : 'A/D steer',
          ]
        : [
            'Fly',
            pad ? (keys?.shoulders ?? 'LB/RB') + ' altitude' : 'Q/E altitude',
            pad ? (keys?.a ?? 'South') + ' boost' : 'Shift boost',
          ]
      : [gym ? 'Gym' : 'Play', previewClip?.name ?? player.current ?? 'Rest']
    if (gym && !gym.station && !vehicle) {
      hints.splice(
        0,
        hints.length,
        pad ? 'Move · Look' : 'WASD · Drag to look',
        pad ? 'Full tilt run' : 'Shift run',
        jump + ' jump',
      )
    } else if (gym?.state === 'hang')
      hints.push(jump + ' climb', gym.edge.manual ? 'Release to drop' : 'Back to drop')
    else if (gym && !vehicle && !gym.edge && gym.state !== 'roll') {
      const focus = pad ? (keys?.focus ?? 'LT') : 'F'
      if (!player.focus && gym.state === 'ground') hints.push(pad ? 'Full tilt run' : 'Shift run')
      hints.push(
        player.focus && !config.eyes ? jump + ' dodge' : jump + ' jump',
        gym.state === 'air'
          ? (pad ? (keys?.y ?? 'North') : 'L') + ' grab'
          : config.eyes
            ? focus + ' + ' + jump + ' dodge'
            : player.focus
              ? 'Release ' + focus
              : focus + ' strafe',
        (keys?.station ?? (pad?.buttons[8] ? 'View' : 'T')) + ' lane',
      )
    }
    hints.push((pad ? (keys?.start ?? 'Start') : 'Esc') + ' exit')
    const title = hints.join('  ·  ')
    if (label.textContent !== title) label.textContent = title
  }
  function tick() {
    if (!player) return false
    const now = performance.now()
    const dt = Math.max(0, Math.min(0.1, (now - stamp) * 0.001))
    stamp = now
    const pad = gamepad()
    readStart(pad)
    if (!player) return false
    if (help.open || !document.hasFocus()) return true
    const state = input(pad, new Set([...held, ...taps]), config.input, vehicle)
    // Restart at the new spawn before motion, signals and velocity are sampled.
    // Carry across temporary slot overrides, not a previous jump or foot lock.
    const change = state.pressed.has('station')
    if (!vehicle && gym?.station && change && !stationHeld) {
      const station = stationNames[(stationNames.indexOf(gym.station) + 1) % stationNames.length]
      const overrides = player.overrideSpeed === undefined ? {} : { speed: player.overrideSpeed }
      runtime?.reset()
      gym.reset(station)
      player.animation?.reset()
      if (player.animation)
        player = new Controller(
          player.animation,
          { ...player.map, ...overrides },
          height,
          player.controls,
        )
      spawnPlayer()
      taps.clear()
      stationHeld = true
      jumpHeld = state.pressed.has(jumpSlot)
      player.previous = state.pressed
      return true
    }
    stationHeld = change
    runtime?.ground?.refresh()
    const before = gym?.state
    const jumped = !vehicle && state.pressed.has(jumpSlot) && !jumpHeld
    if (gym?.state === 'hang' && state.pressed.delete('dodge')) state.pressed.add(jumpSlot)
    taps.clear()
    // Solve targets in character space even after travelling through the preview.
    world.position.set(0, 0, 0)
    world.rotation.y = 0
    world.updateWorldMatrix(true, false)
    previewClip = null
    // Consume grab and climb presses without restarting a one-shot clip.
    const reserved = gym && gym.state !== 'ground' ? traversalButtons : undefined
    const distance = vehicle ? 0 : player.tick(dt, state, reserved)
    const [rx, ry] = state.orbit
    if (rx || ry) {
      orbit.setFromVector3(eye.copy(camera.position).sub(target))
      const rate = dt * lens.sensitivity
      orbit.theta -= rx * rate * 2.7
      orbit.phi = Math.min(
        gym && !config.eyes && !config.flight ? Math.PI / 2 : Math.PI - 0.05,
        Math.max(0.05, orbit.phi - ry * rate * 2),
      )
      camera.position.setFromSpherical(orbit).add(target)
      camera.lookAt(target)
    }
    if (vehicle) {
      yaw = player.step(
        dt,
        state,
        pad,
        yaw,
        eye.copy(target).sub(camera.position).normalize(),
        delta,
      )
      if (gym && config.drive) {
        gym.tick(dt, delta.x / height, delta.z / height, false, false)
        delta.copy(offset).negate()
        offset.set(gym.x, gym.walkHeight, gym.z).multiplyScalar(height).add(origin)
        delta.add(offset)
        if (dt > 0 && Math.hypot(delta.x, delta.z) < Math.abs(player.velocity) * dt * 0.05)
          player.velocity = 0
      } else offset.add(delta)
      camera.position.add(delta)
      target.add(delta)
      if (config.drive && !rx && Math.abs(player.velocity) > 0.05) {
        orbit.setFromVector3(eye.copy(camera.position).sub(target))
        const arc = yaw + Math.PI - orbit.theta
        orbit.theta += Math.atan2(Math.sin(arc), Math.cos(arc)) * (1 - Math.exp(-5 * dt))
        camera.position.setFromSpherical(orbit).add(target)
        camera.lookAt(target)
      }
    } else if (distance || gym) {
      const angle = moveAngle(state.move)
      const turn = heading - yaw
      // Plant through sharp reversals instead of skating backward mid-turn.
      let travel =
        !player.focus && !config.eyes && (!gym || gym.state === 'ground')
          ? distance * Math.max(0.08, (1 + Math.cos(turn)) / 2)
          : distance
      if (gym) travel = traverse(dt, state, travel, angle)
      else {
        delta.set(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(travel)
        offset.add(delta)
      }
      if (travel && !gym?.edge && gym?.state !== 'roll') {
        const difference = heading - yaw
        yaw +=
          Math.atan2(Math.sin(difference), Math.cos(difference)) *
          (1 - Math.exp(-(config.motor.turn ?? 16) * dt))
      }
      if (dt > 0) player.velocity = Math.hypot(delta.x, delta.z) / dt
      target.add(delta)
      camera.position.add(delta)
    }
    if (config.eyes) {
      eye.copy(target).sub(camera.position).normalize()
      camera.position.copy(center).add(offset).add(runtime.eye)
      camera.position.y += (lens.height - 0.5) * height
      target.copy(camera.position).addScaledVector(eye, height)
      camera.lookAt(target)
      if (!gym?.edge) yaw = cameraAngle() + Math.PI
    }
    if (!vehicle) {
      if (!gym || (before === 'ground' && gym.state === 'ground' && !state.pressed.has('station')))
        player.reconcile?.(distance, Math.hypot(delta.x, delta.z))
      previewClip = terrain?.(
        gym,
        offset,
        origin,
        yaw,
        dt * (state.pressed.has('slow') ? 0.25 : 1),
        delta.z,
      )
    }
    placeCharacter()
    runtime?.update(point.copy(center).add(offset), before, gym?.state, jumped)
    if (
      gym &&
      !config.flight &&
      !config.eyes &&
      camera.position.y < center.y - 0.35 * height + cameraLift
    ) {
      camera.position.y = center.y - 0.35 * height + cameraLift
      camera.lookAt(target)
    }
    stage?.update(config.flight ? null : gym, camera)
    updateTitle(pad)
    invalidate()
    return true
  }
  toggle.addEventListener('click', toggleMode)
  window.addEventListener('gamepadconnected', () => {
    watch()
    invalidate()
  })
  window.addEventListener('gamepaddisconnected', () => {
    previousStart = false
    invalidate()
  })
  window.addEventListener('focus', () => {
    stamp = performance.now()
    watch()
    invalidate()
  })
  window.addEventListener('blur', () => {
    held.clear()
    taps.clear()
  })
  window.addEventListener('keyup', (e) => held.delete(e.code))
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        toggle.hidden ||
        help.open ||
        document.querySelector('#inspect')?.open ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        e.target.isContentEditable ||
        e.target.closest('input, textarea, select, #divider')
      )
        return
      if ((e.code === 'Enter' && !e.target.closest('button')) || (player && e.code === 'Escape')) {
        e.preventDefault()
        if (!e.repeat) toggleMode()
      } else if (player && Object.hasOwn(keys, e.code)) {
        e.preventDefault()
        held.add(e.code)
        if (!e.repeat) taps.add(e.code)
      }
    },
    true,
  )
  help.addEventListener('close', () => {
    stamp = performance.now()
    invalidate()
  })
  refresh()
  return {
    start,
    exit,
    refresh,
    tick,
    info,
    get active() {
      return !!player
    },
  }
}

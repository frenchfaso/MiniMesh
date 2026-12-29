import { validatePlay } from './options.js'
import { standard } from './standard.js'
import { CharacterMotor } from '../animation/motor.js'
import { Box3, Group, Vector3, Spherical } from 'three'
import { configure } from '../scene/nodes.js'
import { Vehicle } from '../scene/vehicle.js'
import { Controller, input } from '../animation/controller.js'
import { round, xyz, record } from '../animation/schema.js'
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
export function createPlayer({
  world: sceneRoot,
  camera,
  target,
  graph,
  animation,
  modules,
  label,
}) {
  let policy, pad
  const context = { input: {}, controls: {} }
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
  let player = null,
    saved = null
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
  function info() {
    if (player && !runtime?.body && modules)
      return {
        controls: 'scripts',
        time: round(player.time),
        scripts: modules.info(),
      }
    return player
      ? {
          clip: previewClip?.name ?? player.current,
          time: round(previewClip?.time ?? player.time),
          mapping: { ...player.map },
          speed: round(player.speed),
          controls: player.controls,
          ...(modules && { scripts: modules.info() }),
          ...(runtime && { player: runtime.body.path }),
          velocity: round(player.velocity),
          ...(player.focus && { focus: true }),
          ...(!previewClip &&
            player.mix && { blend: [player.mix[0], player.mix[1], round(player.mix[2])] }),
          offset: xyz(offset),
          facing: round((yaw * 180) / Math.PI),
          orbit: round((cameraAngle() * 180) / Math.PI),
          gamepad: !!pad,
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
    modules?.dispose()
    policy = null
    const leavingGym = !!stage || !!gym?.station
    runtime?.reset()
    stage?.dispose()
    terrain = stage = gym = previewClip = null
    world.position.copy(rest)
    world.quaternion.copy(saved.rotation)
    world.updateMatrixWorld(true)
    target.copy(saved.target)
    camera.copy(saved.camera)
    if (saved.pose) animation().restore(saved.pose)
    else if (leavingGym) animation()?.reset()
    world.visible = saved.visible
    saved = null
    runtime = null
    world = sceneRoot
  }
  function launch(next, actor, project, pose, bounds) {
    saved = {
      camera: camera.clone(),
      target: target.clone(),
      pose,
      visible: actor.visible,
      rotation: actor.quaternion.clone(),
      bounds,
    }
    player = next
    runtime = project
    world = actor
    rest.copy(world.position)
  }
  function start(options = true) {
    if (options === false) {
      exit()
      return
    }
    let project = graph()
    if (options !== true && !record(options)) throw Error('Expected controller options or boolean')
    const { scriptsOnly, course, controls, settings } = validatePlay(project, animation(), options)
    if (scriptsOnly) {
      if (player) exit()
      config = {}
      vehicle = false
      launch({ time: 0 }, sceneRoot, { ...project, body: null })
      label.textContent = 'Play · Esc exit'
      return
    }
    if (project?.ground && !project.body) project = visitor(project)
    const actor = project?.body.object ?? sceneRoot
    const parts = project?.config ?? configure('thirdPerson')
    const driving = !!(parts.drive || parts.flight)
    const walking = parts.eyes && !project?.actor
    const a = driving || walking ? null : animation()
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
    const floor =
      project?.ground && !parts.flight
        ? project.ground.motor(bounds.getCenter(new Vector3()), size.y, parts.motor)
        : null
    const next = walking
      ? new Walker(parts.animator.speed)
      : driving
        ? new Vehicle(parts)
        : new Controller(a, { ...parts.animator, ...settings }, Math.max(0.01, size.y), controls)
    if (player) exit()
    launch(next, actor, project, course ? null : pose, bounds)
    config = parts
    vehicle = driving
    lens = parts.eyes ?? parts.orbit
    context.controls = {}
    context.camera = camera
    policy = standard[controls](context)
    world.getWorldPosition(base)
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
    updateTitle(pad)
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
  function tick(dt, current, codes, drag = [0, 0], zoom = 0) {
    if (!player) return
    pad = current
    if (drag[0] || drag[1] || zoom) {
      orbit.setFromVector3(eye.copy(camera.position).sub(target))
      orbit.theta -= drag[0]
      orbit.phi = Math.min(Math.PI - 0.05, Math.max(0.05, orbit.phi - drag[1]))
      if (!config.eyes)
        orbit.radius = Math.max(0.025, Math.min(4500, orbit.radius * Math.exp(zoom)))
      camera.position.setFromSpherical(orbit).add(target)
      camera.lookAt(target)
    }
    const state = input(pad, codes, config.input, vehicle)
    state.pressed.delete(undefined)
    state.keys = codes
    state.triggers = [6, 7].map((i) => pad?.buttons[i]?.value ?? Number(!!pad?.buttons[i]?.pressed))
    const overrides = modules?.tick(dt, state)
    if (modules && !runtime.body) {
      player.time += dt
      return true
    }
    if (overrides?.move) state.move = overrides.move
    if (overrides?.orbit) state.orbit = overrides.orbit
    if (overrides?.jump === true) state.pressed.add(jumpSlot)
    if (overrides?.jump === false) state.pressed.delete(jumpSlot)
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
    // Solve targets in character space even after travelling through the preview.
    world.position.set(0, 0, 0)
    world.rotation.y = 0
    world.updateWorldMatrix(true, false)
    previewClip = null
    // Consume grab and climb presses without restarting a one-shot clip.
    const reserved = gym && gym.state !== 'ground' ? traversalButtons : undefined
    const distance = vehicle ? 0 : player.tick(dt, state, reserved) * (overrides?.speed ?? 1)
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
    Object.assign(context.input, state)
    policy.update(dt)
    const intent = { ...context.controls, ...overrides }
    if (vehicle) {
      yaw = player.step(
        dt,
        state,
        pad,
        yaw,
        eye.copy(target).sub(camera.position).normalize(),
        delta,
        intent,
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
      if (config.drive && intent.chase && Math.abs(player.velocity) > 0.05) {
        orbit.setFromVector3(eye.copy(camera.position).sub(target))
        const arc = yaw + Math.PI - orbit.theta
        orbit.theta += Math.atan2(Math.sin(arc), Math.cos(arc)) * (1 - Math.exp(-5 * dt))
        camera.position.setFromSpherical(orbit).add(target)
        camera.lookAt(target)
      }
    } else if (distance || gym) {
      const moving = state.move[0] || state.move[1]
      const angle = moving ? intent.direction : heading
      if (moving) heading = intent.heading
      const turn = heading - yaw
      // Plant through sharp reversals instead of skating backward mid-turn.
      let travel =
        intent.plant && (!gym || gym.state === 'ground')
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
    return true
  }
  return {
    start,
    exit,
    tick,
    info,
    get active() {
      return !!player
    },
  }
}

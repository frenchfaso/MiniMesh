import { Vector3 } from 'three'

const approach = (value, target, step) =>
  value + Math.sign(target - value) * Math.min(step, Math.abs(target - value))

// Kinematic motors share the same normalized input and camera as characters.
// Heading starts along -Z. Distances are in scene units.
export class Vehicle {
  velocity = 0
  time = 0
  map = {}
  momentum = new Vector3()
  wish = new Vector3()
  constructor(config) {
    this.config = config
    this.controls = config.drive ? 'car' : 'fly'
    this.speed = (config.drive ?? config.flight).speed
  }
  step(dt, state, pad, heading, forward, out) {
    const { drive, flight } = this.config
    const {
      move: [x, z],
      pressed,
    } = state
    this.time += dt
    if (flight) {
      const rise = Number(pressed.has('next')) - Number(pressed.has('prev'))
      const angle = Math.atan2(-forward.x, -forward.z)
      this.wish.copy(forward).multiplyScalar(-z)
      this.wish.x += Math.cos(angle) * x
      this.wish.z -= Math.sin(angle) * x
      this.wish.y += rise
      this.wish
        .clampLength(0, 1)
        .multiplyScalar(flight.speed * (pressed.has('fast') || pressed.has('a') ? flight.boost : 1))
      this.momentum.lerp(this.wish, 1 - Math.exp(-flight.response * dt))
      this.velocity = this.momentum.length()
      out.copy(this.momentum).multiplyScalar(dt)
      return angle + Math.PI
    }
    const trigger = (i) => pad?.buttons[i]?.value ?? Number(!!pad?.buttons[i]?.pressed)
    const gas = Math.max(trigger(7), -z),
      brake = Math.max(trigger(6), z)
    const throttle = gas - brake
    const stop = pressed.has('a') || pressed.has('b') || pressed.has('dodge')
    const reverse = this.velocity * throttle < 0
    const target = stop || reverse ? 0 : throttle * (throttle > 0 ? drive.speed : drive.reverse)
    const rate = stop || reverse ? drive.brake : throttle ? drive.accel : drive.coast
    this.velocity = approach(this.velocity, target, rate * dt)
    heading -= x * dt * drive.steer * Math.max(-1, Math.min(1, this.velocity / 3))
    out.set(Math.sin(heading), 0, Math.cos(heading)).multiplyScalar(this.velocity * dt)
    return heading
  }
}

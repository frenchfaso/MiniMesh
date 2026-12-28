import { CharacterMotor, tread } from './motor.js'
export { top } from './motor.js'

// Geometry, traversal and spawn points use one resting character height as a unit.
export const stations = {
  start: [0, 0],
  ramp: [-2.25, -0.55],
  stairs: [0, -0.55],
  jump: [2.25, -0.55],
  grab: [4.6, -0.55],
  walls: [-4.6, -0.55],
  vault: [-2.5, 5.2],
  drop: [6.05, 3.55],
  step: [0, 5.2],
}
export const limits = { left: -7, right: 7, near: 6, far: -8 }
export const blocks = []
function block(type, x, z, width, depth, height) {
  blocks.push({ type, x, z, width, depth, height })
}
block('ramp', -2.25, -3.3, 1.8, 3.6, 1.2)
export const stairs = { start: 1.5, depth: 3.6 / 16, rise: 1.2 / 16, count: 16, width: 1.8 }
for (let i = 0; i < stairs.count; i++) {
  block(
    'stairs',
    0,
    -stairs.start - (i + 0.5) * stairs.depth,
    stairs.width,
    stairs.depth,
    (i + 1) * stairs.rise,
  )
}
block('deck', -1.125, -6.2, 4.05, 2.2, 1.2)
for (let i = 0; i < 3; i++) block('jump', 2.25, -2.05 - i * 1.7, 1.36, 1.18, 0.3 * (i + 1))
block('grab', 2.25, -7.05, 1.36, 1.26, 1.94)
block('grab', 4.6, -2.65, 1.82, 1.7, 1.23)
block('grab', 4.6, -5.35, 1.82, 1.7, 1.64)
block('wall', -4.6, -2.25, 2, 0.3, 1.9)
block('wall', -5.45, -3.6, 0.3, 2.4, 1.9)
block('wall', -4.05, 2.3, 0.3, 2.7, 1.35)
block('wall', -2.5, 3.5, 1.8, 0.3, 0.54)
block('deck', 6.05, 3.55, 1.35, 1.8, 1.55)
block('wall', 4, 3.5, 2.4, 0.32, 1.15)
block('jump', 1.8, 3.5, 1.15, 1.1, 0.4)
block('jump', 0, 3.5, 1.15, 1.1, 0.22)

export const treadHeight = (index) => tread(stairs, index)

// The gym provides geometry and spawn points. The motor owns movement.
export class Gym extends CharacterMotor {
  constructor(station = 'start', options) {
    super({ blocks, limits, stairs }, options)
    this.reset(station)
  }
  reset(station) {
    this.station = station
    this.spawn(...stations[station])
  }
}

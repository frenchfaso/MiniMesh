// Self-contained factories. The exact same JS can be read via nodes inline:true,
// saved as a behavior and run by the module runtime without editor imports.
function thirdPerson({ input, controls, camera }) {
  const forward = camera.position.clone()
  return {
    update() {
      const [x, z] = input.move
      camera.getWorldDirection(forward)
      const bearing = Math.atan2(-forward.x, -forward.z)
      controls.direction = bearing + Math.atan2(x, z)
      controls.heading = input.pressed.has('focus') ? bearing + Math.PI : controls.direction
      controls.plant = !input.pressed.has('focus')
    },
  }
}

function firstPerson({ input, controls, camera }) {
  const forward = camera.position.clone()
  return {
    update() {
      const [x, z] = input.move
      camera.getWorldDirection(forward)
      const bearing = Math.atan2(-forward.x, -forward.z)
      controls.direction = bearing + Math.atan2(x, z)
      controls.heading = bearing + Math.PI
      controls.plant = false
    },
  }
}

function car({ input, controls }) {
  return {
    update() {
      const [x, z] = input.move
      const [brake, gas] = input.triggers
      controls.steer = x
      controls.throttle = Math.max(gas, -z) - Math.max(brake, z)
      controls.brake =
        input.pressed.has('a') || input.pressed.has('b') || input.pressed.has('dodge')
      controls.chase = !input.orbit[0]
    },
  }
}

function fly({ input, controls }) {
  return {
    update() {
      controls.lift = Number(input.pressed.has('next')) - Number(input.pressed.has('prev'))
      controls.boost = input.pressed.has('fast') || input.pressed.has('a')
    },
  }
}

export const standard = { thirdPerson, firstPerson, car, fly }

export function readPolicy(id) {
  return 'export default ' + standard[id].toString()
}

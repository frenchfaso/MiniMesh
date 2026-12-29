import { stations } from '../animation/gym.js'
import { bindings } from '../animation/controller.js'

export function validatePlay(graph, animation, options) {
  const { player = true, gym, controls, ...settings } = options
  if (typeof player !== 'boolean' || (!player && !graph?.scripts.length))
    throw Error('player:false requires a script')
  if (graph?.scripts.length && (!player || (!graph.body && !graph.ground))) {
    if (gym !== undefined || controls !== undefined || Object.keys(settings).length)
      throw Error('Use controller without player options for scripts')
    return { scriptsOnly: true }
  }
  if (graph && !graph.body && !graph.ground)
    throw Error('Add a controller preset to an instance. See help nodes')
  const type = graph?.controls ?? (graph?.ground ? 'firstPerson' : 'thirdPerson')
  if (controls !== undefined && controls !== type)
    throw Error('Expected controls ' + type + '. Set the preset via add')
  if (
    gym !== undefined &&
    typeof gym !== 'boolean' &&
    !(typeof gym === 'string' && Object.hasOwn(stations, gym))
  )
    throw Error('Expected gym boolean or station')
  if (graph && gym && !graph.course) throw Error('Instance a gym scene first')
  if (type === 'fly' || type === 'car' || (type === 'firstPerson' && !graph?.actor)) {
    if (Object.keys(settings).length) throw Error('Configure this controller via add')
  } else {
    if (animation?.external)
      throw Error('Use play, seek or sheet for imported clips. See help library')
    if (!animation?.clips.size) throw Error('Create a clip before entering Play Mode')
    bindings([...animation.clips.keys()], { ...graph?.config.animator, ...settings })
  }
  return {
    course: gym ?? (graph ? (graph.course?.components.gym.station ?? !!graph.course) : true),
    controls: type,
    settings,
  }
}

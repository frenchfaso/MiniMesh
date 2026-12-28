// The same vocabulary drives API validation, dispatch and on-demand help.
export const animationGroups = {
  animation: [
    'clip name seconds? repeat?',
    'keys id channel rows easing?',
    'drop name',
    'bake fps tolerance?',
    'unrig',
  ],
  rig: [
    'bone id parent xyz',
    'parent ids parentOrNull',
    'pivot id xyz',
    'autorig template options?',
  ],
  poses: ['pose name transforms', 'poses rows easing?', 'flip source destination'],
  ik: ['ik root tip target pole?', 'pole root xyz', 'limit id axis min max'],
  constraints: [
    'lookat id target',
    'follow id target offset?',
    'attach id target offset?',
    'pin id xyz',
    'distance id target length',
    'copyrot id target factor?',
  ],
  deformation: [
    'skin id bones sharpness?',
    'weights id vertices influences',
    'morph id name deltas',
  ],
  motion: [
    'sine id channel amplitude hz phase?',
    'spin id axis degreesPerSecond',
    'bounce id channel height hz',
    'spring id channel amplitude hz decay',
    'path id points closed?',
    'mix name first second weight',
    'walk prefix stride cycles?',
    'reach root tip target pole?',
    'grab id target time offset?',
  ],
  retarget: ['retarget source destination mapping scale?'],
  diagnostics: ['fix mode target options?'],
}
export const playbackCommands = [
  'controller options?',
  'play clip speed?',
  'seek clip seconds',
  'pause',
  'stop',
  'sheet clip count? view?',
  'debug options',
]
export const playbackOps = new Set(playbackCommands.map((row) => row.split(' ')[0]))
const ops = new Set(
  Object.values(animationGroups)
    .flat()
    .map((row) => row.split(' ')[0]),
)
export const isMotion = (op) => ops.has(op)
export const check = (ok, reason) => {
  if (!ok) throw Error(reason)
}
export const finite = (value) => Number.isFinite(value) && Math.abs(value) <= 1e6
export const triple = (value) => Array.isArray(value) && value.length === 3 && value.every(finite)
export const identifier = (name) =>
  typeof name === 'string' && /^[\w.-]{1,60}$/.test(name) && name !== '.'
export const record = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
export const round = (x) => +x.toFixed(5)
export const xyz = (v) => v.toArray().map(round)
export const rad = Math.PI / 180

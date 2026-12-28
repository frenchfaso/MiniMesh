// The catalog and remapper are a separate local chunk. Standard pads bypass both.
let resolve, loading, failed
const cache = new Map()
const raw = (pad) => pad?.connected && pad.mapping === ''

function load() {
  return (loading ??= import('./pad-profiles.js').then(
    (module) => {
      resolve = module.resolveProfile
    },
    () => {
      failed = true
    },
  ))
}

function profile(pad) {
  const cached = cache.get(pad.index)
  const { id, buttons, axes } = pad
  if (
    cached &&
    cached.id === id &&
    cached.buttons === buttons.length &&
    cached.axes === axes.length
  )
    return cached.result
  const result = resolve(pad, navigator.userAgent)
  cache.set(pad.index, { id, buttons: buttons.length, axes: axes.length, result })
  return result
}

export function activeGamepad(pads, ready) {
  const standard = pads.find((pad) => pad?.connected && pad.mapping === 'standard')
  if (standard) return standard
  if (!resolve) {
    if (!loading && pads.some(raw)) load().then(ready)
    return
  }
  for (const pad of pads) {
    if (!raw(pad)) continue
    const { read } = profile(pad)
    if (read) return read(pad)
  }
}

export async function inspectGamepads(
  browser = navigator,
  page = document,
  secure = window.isSecureContext,
) {
  const result = {
    secure,
    focused: page.hasFocus(),
    visible: page.visibilityState === 'visible',
    selected: null,
    devices: [],
  }
  if (!browser.getGamepads) return { ...result, error: 'Unavailable' }
  try {
    const pads = Array.from(browser.getGamepads())
    if (pads.some(raw)) await load()
    result.selected = activeGamepad(pads)?.index ?? null
    for (const pad of pads) {
      if (!pad?.connected) continue
      const { index, id, mapping, buttons, axes } = pad
      const info = raw(pad) && resolve ? profile(pad) : {}
      result.devices.push({
        index,
        id,
        mapping,
        profile: mapping === 'standard' ? mapping : (info.profile ?? null),
        reason: raw(pad) && failed ? 'catalog-unavailable' : info.reason,
        buttons: buttons.length,
        pressed: buttons.flatMap((b, i) => (b.pressed ? [i] : [])),
        axes: axes.map((v) => Math.round(v * 100) / 100),
      })
    }
  } catch (error) {
    result.error = error.name
  }
  return result
}

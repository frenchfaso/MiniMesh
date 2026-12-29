import { channels, groups } from './pad-data.js'

const profiles = new Map()
for (const [ids, ...rules] of groups) for (const id of ids.split(' ')) profiles.set(id, rules)

// SlopStudio uses the first ten standard buttons, D-pad and four axes.
const slots = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15]
const pressed = { pressed: true, value: 1 }
const released = { pressed: false, value: 0 }
const hatMasks = [1, 3, 2, 6, 4, 12, 8, 9]

function platform(ua) {
  if (/Android/.test(ua)) return 'a'
  if (/Windows/.test(ua)) return 'w'
  if (/Macintosh/.test(ua)) return 'm'
  if (/Linux/.test(ua)) return 'l'
}

// Compile once per device shape. Native SDL axis numbers are only candidates.
// Reject out-of-range controls, ambiguous variants and unfamiliar hat layouts.
function compile(layout, pad) {
  const tokens = layout.split(' ')
  const count = pad.axes.length
  const indices = tokens.map((token) => parseInt(token.replace(/^[+-]?[ab]/, ''), 10))
  const readers = tokens.map((t, i) => {
    const n = indices[i]
    if (t === '_') return () => (i < slots.length ? undefined : 0)
    if (t.startsWith('b')) return (p) => p.buttons[n]
    if (t.startsWith('h')) {
      const mask = Number(t.at(-1))
      return (p) => {
        const dir = p.axes[count - 1]
        if (dir === 0 || Math.abs(dir) > 1) return released
        return hatMasks[Math.round((dir + 1) * 3.5)] & mask ? pressed : released
      }
    }
    const sign = t.startsWith('-') ? -1 : 1
    if (i >= slots.length) return (p) => sign * p.axes[n]
    return (p) => (sign * p.axes[n] > 0.5 ? pressed : released)
  })
  const frame = { index: pad.index, buttons: [], axes: [] }
  return (p) => {
    for (let i = 0; i < slots.length; i++) frame.buttons[slots[i]] = readers[i](p)
    for (let i = 0; i < 4; i++) frame.axes[i] = readers[i + slots.length](p)
    return frame
  }
}

export function resolveProfile(pad, ua) {
  const chrome = /Vendor: ([\da-f]{4}) Product: ([\da-f]{4})\b/i.exec(pad.id)
  const firefox = /^([\da-f]{1,4})-([\da-f]{1,4})-/i.exec(pad.id)
  const match = chrome || firefox
  if (!match) return { reason: 'unknown-id' }
  const id = match
    .slice(1)
    .map((s) => s.padStart(4, '0'))
    .join('')
    .toLowerCase()
  const os = platform(ua)
  if (chrome && id === '2dc85112' && pad.buttons.length === 20 && pad.axes.length === 10) {
    // Raw Bluetooth report measured in SlopStudio on macOS, including ZL/ZR as buttons.
    const read = compile('b1 b0 b4 b3 b6 b7 b8 b9 b10 b11 h0.1 h0.4 h0.8 h0.2 a0 a1 a2 a5', pad)
    const labels = {
      a: 'B',
      b: 'A',
      x: 'Y',
      y: 'X',
      focus: 'ZL',
      drive: 'ZR',
      shoulders: 'L/R',
      start: '+',
      station: '−',
    }
    return {
      profile: '8BitDo Lite 2',
      read(p) {
        const frame = read(p)
        frame.labels = labels
        return frame
      },
    }
  }
  const exact = firefox && id === '045e028e' && pad.buttons.length === 15 && pad.axes.length === 6
  const web = profiles.get((exact ? 'firefox' : 'web' + os) + id)
  const selector = web ?? profiles.get(os + id)
  if (selector === undefined) return { reason: 'unknown-device' }
  // [axis count, minimum buttons, layout, optional ambiguity threshold]
  const rule = selector.find(([axes, min]) => pad.axes.length === axes && pad.buttons.length >= min)
  if (!rule) return { reason: 'layout-mismatch' }
  const [, , encoded, limit] = rule
  if (!encoded || (limit !== undefined && pad.buttons.length >= limit))
    return { reason: 'ambiguous' }
  const layout = Array.from(encoded, (c) => channels[c.charCodeAt(0) - 40]).join(' ')
  return { profile: web !== undefined ? 'web' : 'sdl', read: compile(layout, pad) }
}

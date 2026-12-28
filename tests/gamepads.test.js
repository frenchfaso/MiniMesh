import test from 'node:test'
import assert from 'node:assert/strict'
import { activeGamepad, inspectGamepads } from '../src/viewport/gamepads.js'
import { input } from '../src/animation/controller.js'

const lite = {
  id: '8BitDo Lite 2 (Vendor: 2dc8 Product: 5112)',
  index: 0,
  connected: true,
  mapping: '',
  buttons: Array.from({ length: 20 }, () => ({ pressed: false })),
  axes: [0, 0, 0, -1, -1, 0, 0, 0, 0, 1.29],
}

await inspectGamepads({ getGamepads: () => [lite] }, { hasFocus: () => true }, true)

function read(pressed = [], axes = lite.axes) {
  const buttons = lite.buttons.map((_, i) => ({ pressed: pressed.includes(i) }))
  return input(activeGamepad([null, { ...lite, buttons, axes }]), new Set())
}

test('Lite 2 maps sticks, face buttons, shoulders, triggers and Start by position', () => {
  const state = read([], [1, 0, 0, -1, -1, 1, 0, 0, 0, 0])
  assert.deepEqual(state.move, [1, 0])
  assert.deepEqual(state.orbit, [0, 1])
  assert.deepEqual(read([8, 9]).orbit, [0, 0])
  const actions = ['a', 'b', 'x', 'y', 'prev', 'next', 'focus', 'slow', 'station', 'start']
  for (const [i, raw] of [1, 0, 4, 3, 6, 7, 8, 9, 10, 11].entries())
    assert.deepEqual([...read([raw]).pressed], [actions[i]])
})

test('third-person actions match standard positions across Bluetooth, browser and SDL reports', async () => {
  const { resolveProfile } = await import('../src/viewport/pad-profiles.js')
  // Standard buttons 0–9 in physical order. Negative entries encode trigger axes.
  const devices = [
    [lite.id, 10, [1, 0, 4, 3, 6, 7, 8, 9, 10, 11], 5],
    ['45e-28e-Xbox 360 Wired Controller', 6, [11, 12, 13, 14, 8, 9, -2, -5, 5, 4], 4],
    [lite.id, 8, [1, 0, 4, 3, 6, 7, -5, -4, 10, 11], 3],
  ]
  for (const [id, count, layout, ry] of devices) {
    const raw = {
      ...lite,
      id,
      axes: Array(count).fill(0),
      buttons: lite.buttons.slice(0, count === 10 ? 20 : 15),
    }
    const { read } = resolveProfile(raw, 'Linux')
    for (const down of [[0], [1], [2], [3], [4], [5], [6], [7], [8], [9], [6, 1]]) {
      const axes = [0.6, -0.7, 0.2, 0.9]
      const standard = { axes, buttons: layout.map((_, i) => ({ pressed: down.includes(i) })) }
      raw.axes.fill(0)
      raw.axes[0] = axes[0]
      raw.axes[1] = axes[1]
      raw.axes[count === 6 ? 3 : 2] = axes[2]
      raw.axes[ry] = axes[3]
      raw.buttons = raw.buttons.map(() => ({ pressed: false }))
      for (const i of down) {
        const channel = layout[i]
        if (channel < 0) raw.axes[-channel] = 1
        else raw.buttons[channel].pressed = true
      }
      assert.deepEqual(input(read(raw), new Set()), input(standard, new Set()), id + ' ' + down)
    }
  }
})

test('Lite 2 hat supports all eight directions and both neutral states', () => {
  const directions = ['up', 'right', 'down', 'left']
  for (let i = 0; i < 8; i++) {
    const state = read([], [...lite.axes.slice(0, 9), (2 * i) / 7 - 1])
    assert.deepEqual(
      state.pressed,
      new Set([directions[Math.floor(i / 2)], directions[Math.ceil(i / 2) % 4]]),
    )
  }
  assert.deepEqual(read().move, [0, 0])
  assert.deepEqual(read([], Array(10).fill(0)).move, [0, 0])
})

test('prefer standard mapping and skip unrelated layouts or disconnected devices', () => {
  const standard = { ...lite, index: 1, mapping: 'standard' }
  assert.equal(activeGamepad([lite, standard]), standard)
  for (const patch of [{ id: 'Unknown' }, { axes: [] }, { buttons: [] }, { connected: false }])
    assert.equal(activeGamepad([null, { ...lite, ...patch }]), undefined)
})

test('gamepad query distinguishes raw devices, unavailable API and blocked access', async () => {
  const page = { hasFocus: () => true, visibilityState: 'visible' }
  const inspect = (browser) => inspectGamepads(browser, page, true)
  const other = { ...lite, index: 2, id: 'Unknown' }
  const report = await inspect({ getGamepads: () => [lite, null, other] })
  assert.equal(report.selected, 0)
  assert.equal(report.devices[0].profile, '8BitDo Lite 2')
  assert.deepEqual(report.devices[0].axes, lite.axes)
  assert.equal(report.devices[1].profile, null)
  assert.equal((await inspect({ getGamepads: () => [other] })).selected, null)
  assert.equal((await inspect({})).error, 'Unavailable')
  const blocked = () => {
    throw new DOMException('Denied', 'SecurityError')
  }
  assert.equal((await inspect({ getGamepads: blocked })).error, 'SecurityError')
})

test('browser overrides take priority and incompatible reports stay unmapped', async () => {
  const { resolveProfile } = await import('../src/viewport/pad-profiles.js')
  const sample = (id, n, b = 15) => ({
    ...lite,
    id,
    axes: Array(n).fill(0),
    buttons: lite.buttons.slice(0, b),
  })
  const xbox = sample('45e-28e-Xbox 360 Wired Controller', 6)
  xbox.buttons[11] = { pressed: true }
  const profile = resolveProfile(xbox, 'Linux')
  assert.equal(profile.profile, 'web')
  assert.equal(profile.read(xbox).buttons[0].pressed, true)
  assert.equal(resolveProfile(sample('Vendor: 2DC8 Product: 310b', 8), 'Linux').profile, 'web')
  const split = sample('Vendor: 2dc8 Product: 5112', 8)
  split.axes[6] = -1
  const linux = resolveProfile(split, 'Linux')
  assert.equal(linux.profile, 'sdl')
  assert.equal(linux.read(split).buttons[14].pressed, true)
  assert.equal(resolveProfile(split, 'Windows').reason, 'layout-mismatch')
  assert.equal(resolveProfile(sample('79-6-Generic', 10), 'Windows').reason, 'ambiguous')
  assert.equal(resolveProfile(sample('79-6-Generic', 5), 'Windows').profile, 'sdl')
})

test('catalog has unique lookup keys and every reachable rule decodes within bounds', async () => {
  const { groups, channels } = await import('../src/viewport/pad-data.js')
  const keys = new Set()
  const layouts = new Set()
  for (const [ids, ...rules] of groups) {
    for (const id of ids.split(' ')) {
      assert.ok(!keys.has(id))
      keys.add(id)
    }
    assert.equal(new Set(rules.map((r) => r[0])).size, rules.length)
    for (const [axes, min, encoded, limit] of rules) {
      if (!encoded) continue
      layouts.add(encoded)
      assert.equal(encoded.length, 18)
      assert.ok(limit === undefined || min < limit)
      for (const c of encoded) {
        const value = channels[c.charCodeAt(0) - 40]
        assert.ok(value)
        if (value.startsWith('b')) assert.ok(+value.slice(1) < min)
        if (value.includes('a')) assert.ok(+value.split('a')[1] < axes)
      }
    }
  }
  assert.ok(keys.size > 1500 && layouts.size > 500)
})

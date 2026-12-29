import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveTheme, themes, watchTheme } from '../src/viewport/theme.js'

test('fresh and obsolete preferences follow the OS with Paper and Ink', () => {
  for (const saved of [null, {}, { mode: 'auto', theme: 'missing' }]) {
    const light = resolveTheme(saved, false)
    assert.equal(light.mode, 'system')
    assert.equal(light.palette.name, 'Paper')
    assert.equal(light.palette.logo, '#202020')
    const dark = resolveTheme(saved, true)
    assert.equal(dark.palette.name, 'Ink')
    assert.equal(dark.palette.logo, '#FFFFFF')
  }
})

test('all seven pairs follow system changes and respect either override', () => {
  assert.equal(new Set(themes.flat().map((p) => p.name)).size, 14)
  for (const [light, dark] of themes) {
    for (const osDark of [false, true]) {
      const current = (mode) => resolveTheme({ theme: light.name, mode }, osDark)
      assert.equal(current('system').palette, osDark ? dark : light)
      assert.equal(current('light').palette, light)
      assert.equal(current('dark').palette, dark)
      assert.deepEqual(current('system').axes, current(osDark ? 'dark' : 'light').axes)
    }
  }
})

test('theme preferences survive reload, track the OS and recover from storage changes', () => {
  const system = Object.assign(new EventTarget(), { matches: false })
  const data = new Map()
  const browser = Object.assign(new EventTarget(), {
    matchMedia: () => system,
    localStorage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
    },
  })
  let current
  const choose = watchTheme(browser, (next) => (current = next.palette.name))
  assert.equal(current, 'Paper')
  choose('theme', 'Sage')
  system.matches = true
  system.dispatchEvent(new Event('change'))
  assert.equal(current, 'Pine')
  choose('mode', 'light')
  assert.equal(current, 'Sage')
  let restored
  watchTheme(browser, (next) => (restored = next))
  assert.equal(restored.palette.name, 'Sage')
  assert.equal(restored.mode, 'light')
  const [key] = data.keys()
  data.set(key, JSON.stringify({ theme: 'Oat', mode: 'system' }))
  browser.dispatchEvent(Object.assign(new Event('storage'), { key }))
  assert.equal(current, 'Olive')
  data.set(key, 'invalid')
  browser.dispatchEvent(Object.assign(new Event('storage'), { key }))
  assert.equal(current, 'Ink')
  delete browser.localStorage
  browser.dispatchEvent(Object.assign(new Event('storage'), { key: null }))
  choose('mode', 'light')
  assert.equal(current, 'Paper')
})

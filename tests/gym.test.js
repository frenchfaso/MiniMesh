import test from 'node:test'
import assert from 'node:assert/strict'
import { Gym } from '../src/animation/gym.js'

function move(g, frames, velocity, jump = false, grab = false) {
  for (let i = 0; i < frames; i++) g.tick(1 / 60, 0, velocity / 60, jump && i === 0, grab)
}

test('stairs and ramp share a landing, descend to the floor and respect walls', () => {
  for (const name of ['stairs', 'ramp']) {
    const g = new Gym(name)
    move(g, 150, -2)
    assert.equal(g.state, 'ground')
    assert.ok(Math.abs(g.y - 1.2) < 1e-6)
    move(g, 150, 2)
    assert.equal(g.y, 0)
    assert.equal(g.state, 'ground')
  }
  const wall = new Gym('walls')
  wall.tick(0.1, 0, -1e6)
  assert.ok(wall.z > -2.1 && wall.z < -1.8)
  const x = wall.x
  wall.tick(0.1, 0.3, -1)
  assert.ok(wall.x > x)
})

test('jump across the three platforms, grab the last edge and mantle', () => {
  const g = new Gym('jump')
  for (let i = 1; i <= 3; i++) {
    move(g, 55, -1.95, true)
    assert.equal(g.state, 'ground')
    assert.equal(g.y, 0.3 * i)
  }
  move(g, 55, -1.95, true, true)
  assert.equal(g.state, 'hang')
  move(g, 40, 0, true, true)
  assert.equal(g.state, 'ground')
  assert.equal(g.y, 1.94)
  assert.equal(g.ground, g.y)
})

test('release a ledge to drop and never grab below the floor', () => {
  const g = new Gym('grab')
  move(g, 55, -1.95, true, true)
  assert.equal(g.state, 'hang')
  move(g, 60, 0)
  assert.equal(g.state, 'ground')
  assert.equal(g.y, 0)
  g.reset('jump')
  move(g, 60, -1.95, true, true)
  assert.ok(g.y >= 0)
  assert.equal(g.state, 'ground')
})

test('a missed jump falls back to the floor and a second airborne press adds no lift', () => {
  const g = new Gym('start')
  g.tick(0.1, 0, 0, true, false)
  const speed = g.vy
  g.tick(0.1, 0, 0, true, false)
  assert.ok(g.vy < speed)
  move(g, 60, 0)
  assert.equal(g.y, 0)
})

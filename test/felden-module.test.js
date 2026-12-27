import test from 'node:test'
import assert from 'node:assert/strict'
import { createForestModule, tagStaticTrunk } from '../src/index.js'

test('createForestModule validates options, ignores non-finite signals and retires after dispose', () => {
  const seen = []
  const mod = createForestModule({
    id: 'grove',
    priority: 4,
    cadence: 2,
    onUpdate(env, dt) {
      seen.push({ ...env, dt })
    },
  })
  const signals = new Map([
    ['windSpeed', 6],
    ['windDir', 1.2],
    ['season', 0.5],
    ['snowDepth', 0.2],
    ['wetness', 0.4],
    ['time', 12],
  ])
  mod.init({ signals })
  mod.update(0.016, { signals })
  assert.equal(seen.length, 1)
  assert.equal(seen[0].windSpeed, 6)
  assert.equal(seen[0].time, 12)

  signals.set('windSpeed', NaN)
  signals.set('time', Infinity)
  signals.set('wetness', null)
  mod.update(0.016, { signals })
  assert.equal(seen.length, 2)
  assert.equal(seen[1].windSpeed, 6)
  assert.equal(seen[1].time, 12)
  assert.equal(seen[1].wetness, 0.4)

  mod.dispose()
  mod.update(0.016, { signals })
  assert.equal(seen.length, 2)

  mod.init({ signals: { windSpeed: 9 } })
  mod.update(0.05)
  assert.equal(seen.length, 3)
  assert.equal(seen[2].windSpeed, 9)

  const tagged = tagStaticTrunk({})
  assert.equal(tagged.userData.staticSubtree, true)
  assert.equal(tagged.userData.staticShadow, true)

  assert.throws(() => createForestModule({ id: '' }), TypeError)
  assert.throws(() => createForestModule({ priority: NaN }), TypeError)
  assert.throws(() => createForestModule({ cadence: 0 }), RangeError)
  assert.throws(() => createForestModule({ onUpdate: 42 }), TypeError)
})

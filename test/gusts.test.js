import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from 'three'
import { windUniforms } from '../src/wind.js'
import { createWebGPUWindUniforms } from '../src/webgpu.js'

test('gusts are opt-in, bounded and reset without retaining forest transforms', () => {
  for (const create of [windUniforms, createWebGPUWindUniforms]) {
    const w = create()
    assert.equal(w.gusts.value, 0)
    const matrix = new Matrix4().makeRotationY(0.8).setPosition(5, 1, 8)
    w.update(2, 1, { gusts: 0.63, direction: 45 }, matrix)
    assert.equal(w.gusts.value, 0.63)
    if (w.clusterFrame) {
      assert.deepEqual(w.clusterFrame.value.elements, matrix.elements)
      assert.notEqual(w.clusterFrame.value, matrix)
    }
    for (const gusts of [-0.01, 1.01, NaN, null, Infinity, '0.5']) {
      assert.throws(() => w.update(3, 1, { gusts }), /Invalid wind/)
      assert.equal(w.clock.value, 2)
      assert.equal(w.gusts.value, 0.63)
    }
    w.update(5, 1)
    assert.equal(w.gusts.value, 0)
    if (w.clusterFrame) assert.deepEqual(w.clusterFrame.value.elements, new Matrix4().elements)
  }
})

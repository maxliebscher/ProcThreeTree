import * as T from 'three'
import { windShader, windUniforms } from '../src/wind.js'
const gl = document.createElement('canvas').getContext('webgl2')
const result = []
for (const instanced of [false, true]) {
  const mat = new T.MeshBasicMaterial(),
    state = windUniforms()
  windShader(mat, state, { value: 10 }, '', true, () => 'rootPin')
  const src = {
    uniforms: {},
    vertexShader:
      'uniform mat4 modelMatrix,instanceMatrix; out vec3 displaced;void main(){vec3 position=vec3(0.,10.,0.);\n#include <begin_vertex>\nmat4 m=modelMatrix;\n#ifdef USE_INSTANCING\n m*=instanceMatrix;\n#endif\n displaced=(m*vec4(transformed-position,0.)).xyz; gl_Position=vec4(0.); }',
  }
  mat.onBeforeCompile(src, {})
  const program = gl.createProgram()
  function compile(type, body) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, '#version 300 es\nprecision highp float;\n' + body)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  compile(
    gl.VERTEX_SHADER,
    (instanced ? '#define USE_INSTANCING\n' : '') +
      src.vertexShader
        .replace('attribute float rootPin;', 'in float rootPin;')
        .replace('#include <begin_vertex>', 'vec3 transformed=position;'),
  )
  compile(gl.FRAGMENT_SHADER, 'out vec4 colour;void main(){colour=vec4(0.);}')
  gl.transformFeedbackVaryings(program, ['displaced'], gl.INTERLEAVED_ATTRIBS)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, buf)
  gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, 12, gl.STREAM_READ)
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, buf)
  const loc = (k) => gl.getUniformLocation(program, k)
  gl.uniform1f(loc('tgHeight'), 10)
  gl.uniform1f(loc('tgStrength'), 1)
  gl.uniform2f(loc('tgBreeze'), 1, 0)
  for (const scales of [
    [1, 1, 1],
    [2, 1, 1],
    [1.1, 1, 0.9],
  ]) {
    const transform = new T.Matrix4().makeRotationY(Math.PI / 4).scale(new T.Vector3(...scales))
    gl.uniformMatrix4fv(loc('modelMatrix'), false, (instanced ? new T.Matrix4() : transform).elements)
    gl.uniformMatrix4fv(loc('instanceMatrix'), false, transform.elements)
    gl.enable(gl.RASTERIZER_DISCARD)
    gl.beginTransformFeedback(gl.POINTS)
    gl.drawArrays(gl.POINTS, 0, 1)
    gl.endTransformFeedback()
    gl.disable(gl.RASTERIZER_DISCARD)
    const d = new Float32Array(3)
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, d)
    if (gl.getError() !== gl.NO_ERROR) throw Error('GL error')
    if (!d.every(Number.isFinite) || d[0] <= 0) throw Error('Missing positive X displacement')
    result.push({
      instanced,
      scales,
      worldDelta: [...d],
      angle: Math.round((Math.atan2(d[2], d[0]) * 18000) / Math.PI) / 100,
    })
  }
  // A second tree five metres downwind receives the same pressure
  // one second later. Measure the shader output, including instanceMatrix.
  const transform = new T.Matrix4()
  const sample = (x, t, loop = 0) => {
    gl.uniformMatrix4fv(loc('modelMatrix'), false, transform.identity().elements)
    gl.uniformMatrix4fv(
      loc(instanced ? 'instanceMatrix' : 'modelMatrix'),
      false,
      transform.makeTranslation(x, 0, 0).elements,
    )
    gl.uniform1f(loc('tgTime'), t)
    gl.uniform1f(loc('tgGusts'), 1)
    gl.uniform1f(loc('tgPeriod'), loop)
    gl.enable(gl.RASTERIZER_DISCARD)
    gl.beginTransformFeedback(gl.POINTS)
    gl.drawArrays(gl.POINTS, 0, 1)
    gl.endTransformFeedback()
    gl.disable(gl.RASTERIZER_DISCARD)
    const d = new Float32Array(3)
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, d)
    if (gl.getError() !== gl.NO_ERROR || !d.every(Number.isFinite)) throw Error('Gust feedback')
    return d[0]
  }
  const pin = gl.getAttribLocation(program, 'rootPin')
  if (pin < 0) throw Error('Missing root support attribute')
  let sync = 0,
    range = 0
  for (let i = 0; i < 16; i++) {
    const t = i * 0.43
    const here = sample(0, t),
      next = sample(5, t + 1)
    sync = Math.max(sync, Math.abs(here - next), Math.abs(sample(3, t, 8) - sample(3, t + 8, 8)))
    range = Math.max(range, Math.abs(here - sample(5, t)))
    gl.vertexAttrib1f(pin, 1)
    if (sample(0, t) !== 0 || sample(5, t + 1) !== 0) throw Error('Root moved in gust')
    gl.vertexAttrib1f(pin, 0.5)
    if (Math.abs(sample(0, t) - 0.25 * here) > 1e-6) throw Error('Root collar lost falloff')
    gl.vertexAttrib1f(pin, 0)
  }
  if (sync > 1e-5 || range < 0.04)
    throw Error('Gust propagation ' + JSON.stringify({ instanced, sync, range }))
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null)
}
fetch('/result', {
  method: 'POST',
  body: (result.every((r) => Math.abs(r.angle) < 0.01) ? 'PASS' : 'FAIL') + ' ' + JSON.stringify(result),
})

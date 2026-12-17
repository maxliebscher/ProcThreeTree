import * as T from 'three'
import { pathX } from './world/layout.js'
const { sin, cos, hypot, min, max, exp, abs } = Math
const clamp = T.MathUtils.clamp
export const body = { radius: 0.31, height: 1.82 }
export const routeLength = 6.39
export const travelTime = 11
export const speed = { brush: 1.42, run: 5.5, pair: 1.42, across: 2.35 }
export function bodies(route, time, ground) {
  const z = 5.35 - time * speed[route]
  if (z < -1.04 || !Number.isFinite(z)) return []
  function actor(id, x, z) {
    return { id, x, z, y: ground(x, z), ...body }
  }
  if (route === 'pair') return [actor(1, 1.88, z), actor(2, 2.62, 6.18 - z)]
  if (route === 'across') return [actor(1, z, 3.1)]
  return [actor(1, 2.4, z)]
}
// Look from the top of the solver capsule. Take out high-frequency surface
// ripples while following the slope. The route and the contact stay in sync.
export function throughBranch(stage, variant, time) {
  const { ground } = stage.world.layout
  const { x, z } = bodies(variant, Math.min(time, (routeLength - 0.0001) / speed[variant]), ground)[0]
  const across = variant === 'across',
    dx = across ? -1 : 0,
    dz = across ? 0 : -1
  const y =
    1.625 +
    0.25 * (ground(x - 0.28 * dx, z - 0.28 * dz) + 2 * ground(x, z) + ground(x + 0.28 * dx, z + 0.28 * dz))
  stage.pose([x, y, z], [x + dx * 2.7, y - 0.145, z + dz * 2.7], 68)
}
// A subtle Fresnel outline around the very same capsule the solver sees.
export function guides(scene) {
  const group = new T.Group()
  const geometry = new T.CapsuleGeometry(body.radius, body.height - body.radius * 2, 12, 32)
  const list = []
  for (const colour of [0xe8faa8, 0xacebfe]) {
    const material = new T.ShaderMaterial({
      uniforms: { c: { value: new T.Color(colour) } },
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec3 n,v;void main(){n=normalMatrix*normal;vec4 p=modelViewMatrix*vec4(position,1.);v=-p.xyz;gl_Position=projectionMatrix*p;}`,
      fragmentShader: `uniform vec3 c;varying vec3 n,v;
       void main(){
         float rim=1.-clamp(dot(normalize(n),normalize(v)),0.,1.);
         gl_FragColor=vec4(c,.068+.76*pow(rim,2.4));
         #include <tonemapping_fragment>
         #include <colorspace_fragment>
       }`,
    })
    const mesh = new T.Mesh(geometry, material)
    group.add(mesh)
    list.push(mesh)
  }
  group.name = 'Contact envelopes'
  group.visible = false
  scene.add(group)
  return {
    show(actors, on = true) {
      group.visible = on && actors.length > 0
      for (let i = 0; i < list.length; i++) {
        const a = actors[i],
          m = list[i]
        m.visible = !!a
        if (a) m.position.set(a.x, a.y + a.height * 0.5, a.z)
      }
    },
    dispose() {
      group.removeFromParent()
      geometry.dispose()
      for (const mesh of list) mesh.material.dispose()
    },
  }
}
// Distance here is a point along the trail. Keep the eye at walking height.
// Damp the horizontal bends in the part of the track used for LOD checks.
export function trailView(stage, z) {
  const ground = stage.world.layout.ground
  // Finish beside the bough. A straight approach ends inside the outermost
  // leaves on the shorter, uphill oak when no player capsule is present.
  const verge = 1 - T.MathUtils.smoothstep(z, 3.55, 7.65)
  const x = pathX(z) * (0.52 + 0.48 * (1 - T.MathUtils.smoothstep(z, 5, 21))) + 1.14 * verge
  const h = 0.25 * ground(x, z - 0.6) + 0.5 * ground(x, z) + 0.25 * ground(x, z + 0.6)
  const u = T.MathUtils.smoothstep(z, 3.6, 12.4)
  stage.pose(
    [x, 1.64 + h, z],
    [(1.3 + 0.16 * verge) * (1 - u), 2.14 + 2.56 * u - 0.43 * verge, 0.16 + 0.91 * verge],
    57,
  )
}
export function walker(stage) {
  const keys = new Set(),
    eye = stage.camera.position
  let moved = false,
    wheel = 0,
    altitude = 1.65,
    blocked = false
  const angles = new T.Euler(0, 0, 0, 'YXZ')
  function turn(dx, dy) {
    stage.clearFocus()
    angles.setFromQuaternion(stage.camera.quaternion, 'YXZ')
    const speed = (0.0035 * stage.camera.fov) / 50
    angles.y -= dx * speed
    angles.x = clamp(angles.x - dy * speed, -1.54, 1.54)
    angles.z = 0
    stage.camera.quaternion.setFromEuler(angles)
    stage.camera.updateMatrixWorld()
  }
  function moving() {
    for (const k of keys) if (k !== 'ShiftLeft' && k !== 'ShiftRight') return true
    return abs(wheel) > 0.0005
  }
  function move(dt) {
    const { hero, layout,solid } = stage.world
    if (moving()) {
      stage.clearFocus()
      if (!moved) altitude = clamp(eye.y - layout.surface(eye.x, eye.z), 0.22, 1.82)
      moved = true
      angles.setFromQuaternion(stage.camera.quaternion, 'YXZ')
      const down = (a, b) => Number(keys.has(a) || keys.has(b))
      const x = down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft')
      const z = down('KeyS', 'ArrowDown') - down('KeyW', 'ArrowUp')
      const stride = ((down('ShiftLeft', 'ShiftRight') ? 5.5 : 1.9) * dt) / max(1, hypot(x, z))
      const forward = wheel * (1 - exp(-20 * dt))
      wheel -= forward
      if (abs(wheel) < 0.0005) wheel = 0
      const c = cos(angles.y),
        s = sin(angles.y)
      let endX = clamp(eye.x + c * x * stride + s * (z * stride + forward), -69, 69)
      let endZ = clamp(eye.z - s * x * stride + c * (z * stride + forward), -68, 109)
      const stayOut = (t, radius) => {
        const dx = endX - t.x,
          dz = endZ - t.z,
          r = radius + body.radius
        if (abs(dx) >= r || abs(dz) >= r) return
        const d = hypot(dx, dz)
        if (d >= r) return
        endX = t.x + (d < 1e-6 ? 1 : dx / d) * r
        endZ = t.z + (d < 1e-6 ? 0 : dz / d) * r
      }
      for (const t of layout.stumps) stayOut(t, 0.34 * t.w)
      for (const t of layout.rocks) if (t.w > 0.46) stayOut(t, 0.41 * t.w)
      const near=stage.settings.woodland?solid.constrain(eye.x,eye.z,endX,endZ,body):{x:endX,z:endZ,blocked:false}
      const hit = Math.abs(eye.x)+Math.abs(eye.z)<10 ? hero.rig.constrain(eye.x, eye.z, near.x, near.z, body) : near
      blocked = hit.blocked || near.blocked
      if (x || z) altitude += (1.63 - altitude) * (1 - exp(-6 * dt))
      const floor = layout.surface(hit.x, hit.z)
      const y = max(floor + 0.19, eye.y + (altitude + floor - eye.y) * (1 - exp(-18 * dt)))
      eye.set(hit.x, y, hit.z)
      stage.camera.updateMatrixWorld()
    }
    return moved ? [{ id: 'viewer', x: eye.x, y: layout.surface(eye.x, eye.z), z: eye.z, ...body }] : []
  }
  return {
    keys,
    move,
    turn,
    moving,
    scroll(delta) {
      wheel = clamp(wheel + delta * 0.0016, -1.25, 1.25)
    },
    get moved() {
      return moved
    },
    get blocked() {
      return blocked
    },
    stop() {
      keys.clear()
      wheel = 0
    },
    reset() {
      keys.clear()
      wheel = 0
      moved = false
      blocked = false
    },
  }
}

import { Vector2, MathUtils } from 'three'
// Accumulate competition from the solid angles of the neighbouring crowns.
// Geometry below the flexible-zone ceiling is unchanged. The same deformation
// is applied after reduction, so parent rings, leaf bases and shadows stay joined.
export function siteForm(layout) {
  const { site, neighbours } = layout
  const opening = new Vector2(),
    axis = new Vector2(),
    wind = new Vector2(0.95, 0.31)
  let wall = 0,
    all = 0
  for (const n of neighbours) {
    const d = Math.hypot(n.x, n.z)
    const light = MathUtils.smoothstep(n.top, 4, 14)
    const width = Math.atan2(n.radius, d)
    const crowd = width * light * (1 - MathUtils.smoothstep(d, 4.6, 14))
    opening.addScaledVector(axis.set(-n.x / d, -n.z / d), crowd)
    all += crowd
  }
  wall = MathUtils.clamp(opening.length() * 0.9, 0.05, 0.85)
  opening.addScaledVector(wind, site.wind * 0.52)
  if (!opening.lengthSq()) opening.set(0, 1)
  opening.normalize()
  const use = { value: 1 },
    shape = { value: [opening.x, opening.y, wall, 0.35 * site.wind + Math.min(0.94, all * 0.29)] }
  const processed = new WeakSet()
  function bind(root) {
    root.traverse((obj) => {
      if (!obj.isMesh) return
      for (const m of [obj.material, obj.customDepthMaterial, obj.customDistanceMaterial]) {
        if (!m || processed.has(m)) continue
        const fn = m.onBeforeCompile,
          key = m.customProgramCacheKey()
        m.customProgramCacheKey = () => key + '-crown-space'
        m.onBeforeCompile = function (s, r) {
          fn.call(this, s, r)
          s.uniforms.shelterShape = shape
          s.uniforms.shelterUse = use
          s.vertexShader =
            'uniform vec4 shelterShape;uniform float shelterUse;\n' +
            s.vertexShader.replace(
              '#include <project_vertex>',
              `
             if (shelterUse>0. && transformed.y>3.) {
               float ageBand=smoothstep(3.,9.85,transformed.y);
               vec2 gap=shelterShape.xy;
               float projection=dot(transformed.xz,gap);
               float pressed=smoothstep(.15,4.4,-projection);
               vec2 away=gap*(.75*shelterShape.z+.24*shelterShape.w+.22*projection*max(0.,sign(projection))*shelterShape.z);
               transformed.xz+=ageBand*(away-(.045+.32*pressed)*shelterShape.w*transformed.xz);
               transformed.y+=ageBand*(.25*shelterShape.w+.24*pressed);
             }
             #include <project_vertex>
          `,
            )
        }
        processed.add(m)
      }
    })
  }
  // Use the very same rest deformation for a static, render-engine independent asset.
  function bake(geometry) {
    const p = geometry.getAttribute('position')
    const [u, v, crowd, push] = shape.value
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i)
      if (y <= 3) continue
      const age = MathUtils.smoothstep(y, 3, 9.85),
        dot = x * u + z * v
      const press = MathUtils.smoothstep(-dot, 0.15, 4.4)
      const reach = 0.75 * crowd + 0.24 * push + 0.22 * Math.max(dot, 0) * crowd
      const drag = (0.045 + 0.32 * press) * push
      p.setXYZ(
        i,
        x + age * (u * reach - drag * x),
        y + age * (0.25 * push + 0.24 * press),
        z + age * (v * reach - drag * z),
      )
    }
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
  }
  return {
    bind,
    bake,
    enable(b) {
      use.value = +b
    },
    stats: { direction: opening.toArray(), crowding: wall, weight: all },
  }
}

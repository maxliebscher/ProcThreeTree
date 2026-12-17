// The same non-uniform grid and diagonal as THREE.PlaneGeometry rotated into XZ.
// Far from the path the height function and its triangulation can differ by
// several decimetres. Feet, bark, roots and grass sample the rendered triangles.
export const nx=288, ny=355
const axis=(count,scale)=>Float32Array.from({length:count+1},(_,i)=>scale(2*i/count-1))
export const X=axis(nx,t=>88*(.091*t+.909*t*t*t))
export const Z=axis(ny,t=>(t<0?79:115)*(.135*t+.865*t*t*t))
function interval(grid,x){
 let lo=0,hi=grid.length-1
 while(hi-lo>1){
  const mid=(lo+hi)>>1
  if(x<grid[mid])hi=mid
  else lo=mid
 }
 return lo
}
export function terrain(ground){
 const stride=nx+1
 const heights=new Float32Array(stride*(ny+1))
 for(let j=0,k=0;j<=ny;j++) for(let i=0;i<=nx;i++)heights[k++]=ground(X[i],Z[j])
 function surface(x,z){
   const i=interval(X,x), j=interval(Z,z), k=j*stride+i
   const u=(x-X[i])/(X[i+1]-X[i]),v=(z-Z[j])/(Z[j+1]-Z[j])
   const a=heights[k], b=heights[k+stride], c=heights[k+stride+1], d=heights[k+1]
   return u+v<=1?a+(b-a)*v+(d-a)*u:c+(b-c)*(1-u)+(d-c)*(1-v)
 }
 return surface
}
export function seatTrees(layout,stand){
 const {surface}=layout
 for(let type=0;type<layout.plots.length;type++){
  const g=stand[type].children[0].geometry, p=g.attributes.position
  const grid=g.lodGrids,links=g.rigLinks
  for(const t of layout.plots[type]){
    // The full root system is draped over the rendered surface on the GPU.
    // Sinking the trunk to its lowest runner would apply the slope twice.
    if(g.attributes.heart && !stand[type].recipe.rootSite){
      t.y=surface(t.x,t.z)-.025
      continue
    }
    const c=Math.cos(t.angle)*t.w, s=Math.sin(t.angle)*t.w
    let low=surface(t.x,t.z)-.064
    // Put the first trunk ring inside the terrain. Ground the last ring of
    // each stock buttress, including on the exposed side of a steep bank.
    let cursor=0
    for(let i=0;i<grid.length;i+=3){
      const rows=grid[i],cols=grid[i+1]
      if(i!==0 && links[i]>=0)break
      const start=cursor+(i===0?0:rows*(cols+1))
      let minEnd=Infinity
      for(let j=0;j<cols;j++){
        const a=start+j,x=p.getX(a),z=p.getZ(a)
        const y=surface(t.x+c*x+s*z,t.z-s*x+c*z)-p.getY(a)*t.h
        if(i===0)low=Math.min(low,y-.02)
        else minEnd=Math.min(minEnd,y)
      }
      if(i!==0)low=Math.min(low,minEnd-.012)
      cursor+=(rows+1)*(cols+1)
    }
    t.y=low
  }
 }
}

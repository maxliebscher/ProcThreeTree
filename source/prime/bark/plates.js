// A field in growth coordinates. One wrapped cell can straddle the bark
// UV seam. The grain follows the rolling axis through the root shoulders.
const {abs, cos, sin, min, max, floor, imul, sqrt, exp} = Math
const tau=2*Math.PI
function hash(x,y,seed){
 let h=imul(x,0x1f123bb5)^imul(y,0x5f356495)^seed
 h=imul(h^(h>>>16),0x7feb352d)
 h=imul(h^(h>>>15),0x846ca68b)
 return ((h^(h>>>16))>>>0)/4294967296
}

function value(x,y,period,seed){
 const a=floor(x),b=floor(y)
 let u=x-a,v=y-b
 u=u*u*(3-2*u);v=v*v*(3-2*v)
 const x0=(a%period+period)%period,x1=(x0+1)%period
 return ((1-u)*hash(x0,b,seed)+u*hash(x1,b,seed))*(1-v)+((1-u)*hash(x0,b+1,seed)+u*hash(x1,b+1,seed))*v
}

// Distance between the two closest cells gives a continuous fracture
// network. Two differently scaled warps break up the straight borders.
function fracture(x,y,period,seed){
 const a=floor(x),b=floor(y)
 let d1=9,d2=9
 for(let j=b-1;j<=b+1;j++)for(let i=a-1;i<=a+1;i++){
   const k=(i%period+period)%period
   const u=x-i-.12-.76*hash(k,j,seed)
   const v=y-j-.10-.8*hash(k,j,seed^0x77219ab)
   const r=u*u+v*v
   if(r<d1){d2=d1;d1=r}
   else if(r<d2)d2=r
 }
 const diff=sqrt(d2)-sqrt(d1)
 return 1/(1+diff*diff*55)
}

export function growthRelief(st,c,sides){
 const trunk=st.level===0,r=st.radius,phase=st.phase
 if(c.forest||!c.skin||!c.relief||!(trunk||st.level===1&&r>.074))return null
 const seed=st.seed^imul(st.serial+1,0x2ad73e1)
 const count=max(5,min(Math.round(sides*.226),Math.round(tau*r/(c.birch?.195:c.spruce?.123:.135))))
 const pitch=c.birch?.166:c.spruce?.262:c.beech?.45:.465
 const force=min(r*(trunk?.082:.079),c.oak?.037:c.spruce?.024:c.birch?.012:c.beech?.011:.019)
 const strength=force*(.31+.69*c.relief)*(trunk?1:.73)
 const cellSeed=seed^0x567ad9
 const rhythm=3+floor(3*hash(13,17,seed))
 // Root flares load the wood above them asymmetrically. Vary their size,
 // reach and course along the trunk. Do not shift the centre of any axis.
 const flutes=[]
 if(trunk)for(let k=0;k<rhythm;k++){
    const tilt=hash(k,1,cellSeed)
    flutes.push({
      a:(k+tilt*.57)*tau/rhythm+phase,
      width:5+16*hash(k,2,seed),lean:.26*(hash(k,4,seed)-.5),
      peak:.67+hash(k,3,seed)*.88, length:.77+1.67*hash(k,7,seed),
      growth:.066+.154*hash(k,5,seed),
    })
 }
 function sample(a,az,d,base,foot){
    const t=az/tau,u=d/pitch
    const grain=value(t*7,u*.64,7,seed)-.5
    const shear=value(t*count,u*1.9,count,seed+7)-.5
    const x=t*count+grain*.82+.16*shear
    const y=u+.47*value(t*9,u*.71,9,cellSeed)+.13*sin(3*a+phase+u)
    const cut=fracture(x,y,count,seed)
    const plate=value(x+.55,y+.18,count,cellSeed)
    const warp=value(t*13+grain,d/(trunk?.77:.31),13,seed+15)-.5
    // Resolve only the low frequencies that fit this ring. Narrower
    // valleys live in the height map and must not invert a mesh face.
    const spacing=tau*base/sides
    let shift=min(strength,.077*base,.54*spacing)*(.27-.89*cut+.92*(plate-.49)+.39*shear+.51*grain)
    let ridge=0
    if(trunk){
      if(foot>.015){
        const h=d/r
        for(const fl of flutes){
          const angle=a-fl.a-fl.lean*h+.09*sin(.91*h+fl.a)
          const b=(h-fl.peak)/fl.length
          ridge+=fl.growth*exp(-b*b+fl.width*(cos(angle)-1))
        }
      }
      shift+=base*(c.flare*(ridge-.053*foot)+(.042+.041*c.flow)*warp)
    }
    return {shift,cut,plate,warp}
 }
 return sample
}

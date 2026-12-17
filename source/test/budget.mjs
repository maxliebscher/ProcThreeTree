import { strict as assert } from 'node:assert'
import { frameBudget } from '../range/timing.js'
let delay=1,used=0,clock=0,ms=5,bad=false,inUse=null
const pending=new Set()
const gl={
  QUERY_RESULT_AVAILABLE:'ready', QUERY_RESULT:'value',
  getExtension(){return {GPU_DISJOINT_EXT:'bad',TIME_ELAPSED_EXT:'begin'}},
  createQuery(){used++;return {}},
  deleteQuery(q){used--;pending.delete(q)},
  getParameter(what){assert.equal(what,'bad');return bad},
  beginQuery(what,q){
    assert.equal(what,'begin');assert.ok(!inUse&&!pending.has(q))
    inUse=q
  },
  endQuery(){
    assert.ok(inUse)
    inUse.value=ms*1e6
    inUse.ready=clock+delay
    pending.add(inUse);inUse=null
  },
  getQueryParameter(q,key){
    assert.ok(pending.has(q))
    if(key==='ready')return clock>=q.ready
    assert.ok(clock>=q.ready,'must not block on an unfinished query')
    pending.delete(q)
    return q.value
  }
}
for(const cap of [3,4]){
  let t=0,cpu=2
  const b=frameBudget(gl,cap,()=>t),s=b.state
  const frames=(n,cost,auto=true,hz=60)=>{
    for(let i=0;i<n;i++){ms=cost;clock++;b.begin(1/hz,auto,hz);t+=cpu;b.end()}
  }
  assert.equal(used,8)
  frames(5,18)
  assert.equal(s.limit,cap)
  frames(1,18)
  assert.equal(s.limit,cap-1)
  frames(20,18)
  assert.equal(s.limit,1)
  frames(120,7)
  assert.equal(s.limit,1)
  frames(1,7)
  assert.equal(s.limit,2)
  frames(500,7)
  assert.equal(s.limit,cap)
  assert.equal(s.recoveries,s.reductions)
  frames(20,18,false)
  assert.equal(s.limit,cap)
  const n=s.samples
  bad=true;frames(30,18);bad=false
  assert.equal(s.samples,n)
  frames(2,7)
  delay=60;frames(30,18)
  assert.equal(pending.size,8);assert.equal(s.limit,cap)
  bad=true;frames(5,7);bad=false
  delay=1;frames(100,7)
  assert.equal(s.limit,cap)
  cpu=16;frames(30,4)
  assert.equal(s.limit,1,'sustained CPU pressure')
  cpu=3;frames(210,5,true,30)
  assert.equal(s.limit,cap)
  frames(30,18,true,30)
  assert.equal(s.limit,cap,'18 ms fits a 30 fps target')
  frames(30,29,true,30)
  assert.equal(s.limit,1)
  // A slow frame every 20 ticks must not trap a recovered device at one.
  for(let i=0;i<36;i++){frames(19,9);frames(1,17)}
  assert.equal(s.limit,cap,'intermittent spikes should not block recovery')
  frames(30,18)
  assert.equal(s.limit,1)
  for(let i=0;i<60;i++){frames(3,10);frames(2,17)}
  assert.equal(s.limit,1,'inadequate headroom must not cause churn')
  b.dispose()
  assert.equal(pending.size,0);assert.equal(used,0)
}
const b=frameBudget({getExtension:()=>null},4)
for(let i=0;i<60;i++)b.begin(1/30,true,30)
assert.equal(b.state.limit,4)
for(let i=0;i<16;i++)b.begin(.026,true)
assert.equal(b.state.limit,1)
for(let i=0;i<360;i++)b.begin(1/60,true)
assert.equal(b.state.limit,4)
b.dispose()
console.log('Frame budget passed · overload, gradual recovery, query latency, disjoint results, fallback, disposal')

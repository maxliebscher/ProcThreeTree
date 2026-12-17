// Time the CPU submission and poll only completed GPU queries. GPU and CPU
// work overlap. Either stage can exhaust the time available for the frame.
export function frameBudget(gl,capacity,now=()=>performance.now()){
 const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
 const queue=[],pool=ext?Array.from({length:8},()=>gl.createQuery()):[]
 const state={limit:capacity,samples:0,gpu:0,cpu:0,reductions:0,recoveries:0,automatic:true,available:!!ext,cap:60}
 let over=0,under=0,current=null,bad=false,start=0
 function record(cost,canRecover){
    if(!state.automatic || !(cost>0 && cost<500))return
    const target=13.25*(60/state.cap)
    over=cost>target?Math.min(5,over+1):Math.max(0,over-1)
    // Banking spare frames avoids a permanent downgrade when an occasional
    // expensive draw interrupts an otherwise healthy two-second window.
    const credit=!canRecover ? 0 : cost<target*.84 ? 1 : cost>target ? -3 : -.5
    under=state.limit===capacity ? 0 : Math.max(0,under+credit)
    if(over>=5 && state.limit>1){
      state.limit--;state.reductions++;over=under=0
    }else if(under>=state.cap*2 && state.limit<capacity){
      state.limit++;state.recoveries++;over=under=0
    }
 }
 function begin(dt,automatic,cap=60){
   cap=cap===30?30:60
   if(state.automatic!==automatic || cap!==state.cap){
     state.automatic=automatic
     state.cap=cap
     if(!automatic)state.limit=capacity
     over=under=0
   }
   start=now()
   if(!ext){
     // Allow regular display cadence at both caps. Long pauses and
     // visibility changes say nothing about the cost of a new frame.
     const missed=dt>1.25/cap && dt<.085
     record(Math.max(state.cpu,missed?1000*dt:1),true)
     return
   }
   if(gl.getParameter(ext.GPU_DISJOINT_EXT))bad=true
   let latest=0
   while(queue.length && gl.getQueryParameter(queue[0],gl.QUERY_RESULT_AVAILABLE)){
     const q=queue.shift(),value=gl.getQueryParameter(q,gl.QUERY_RESULT)*1e-6
     if(!bad && Number.isFinite(value) && value>0){
       state.gpu=value
       state.samples++
       latest=Math.max(latest,value)
     }
     pool.push(q)
   }
   // Multiple results from delayed queries still represent one decision
   // this frame. A long render submission can call for a smaller set
   // even when a GPU result has not arrived yet.
   record(Math.max(state.cpu,latest),latest>0)
   if(bad){if(queue.length)return;bad=false}
   if(!pool.length)return
   current=pool.pop()
   gl.beginQuery(ext.TIME_ELAPSED_EXT,current)
 }
 function end(){
   if(current){
     gl.endQuery(ext.TIME_ELAPSED_EXT)
     queue.push(current)
     current=null
   }
   state.cpu=now()-start
 }
 function dispose(){
   if(current)end()
   for(const q of [...pool,...queue])gl.deleteQuery(q)
 }
 return {state,begin,end,dispose}
}

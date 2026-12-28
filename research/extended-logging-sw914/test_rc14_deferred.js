'use strict';
// No physical I/O. Tests the deferred initialization and synthetic timing.
const assert = require('node:assert/strict');
const {FullInput} = require('./test_wake_rc2');
const {buildRC12} = require('./wake_rc12');
const {buildRC14} = require('./wake_rc14');
const watched = new Set([0x0b4b,0x0b5b,0x75a5,0x1d39,0x6000]);
function trial(m, runs, {pending=false}={}) {
  const w=new FullInput(m.image),c=w.cpu;
  c.invoke(0x1d8e);
  c.xwrites.length=0;
  for(let i=0x110;i<=0x117;i++)c.xdata[i]=0x70+(i-0x110);
  c.putBit(0xac,+pending);
  const hits=[];
  c.onInstruction=(_,pc)=>{if(watched.has(pc))hits.push(pc);};
  w.sample(1,1);
  for(const [b,n] of runs)for(let i=0;i<n;i++)w.sample(b,1);
  c.onInstruction=null;
  return {accepted:!!c.bit(0x4a),hits,diagWrites:c.xwrites.filter(p=>p>=0x110&&p<=0x117),tx:c.tx.slice(),pending:!!c.bit(0xac)};
}
function runsForAddress(a,n=20){
  const bits=[0,...Array.from({length:8},(_,i)=>(a>>i)&1),1];
  const runs=[];
  for(const b of bits){if(runs.length&&runs.at(-1)[0]===b)runs.at(-1)[1]+=n;else runs.push([b,n]);}
  return runs;
}
function test(dir){
  const old=buildRC12(dir),m=buildRC14(dir);
  const bad=[[[0,400],[1,40]],[[0,20],[1,40]],[[0,90],[1,20],[0,60],[1,40]],
    [[0,100],[1,10],[0,60],[1,40]],[[0,100],[1,20],[0,50],[1,40]],
    [[0,100],[1,20],[0,60],[1,4],[0,30]],[[0,100],[1,20],[0,60],[1,18]]];
  const before=trial(old,bad[0]),after=trial(m,bad[0]);
  assert(before.hits.includes(0x0b4b)&&before.hits.includes(0x75a5));
  assert(!after.accepted&&!after.hits.length&&!after.diagWrites.length);
  let malformed=0;
  for(const r of bad){
    const x=trial(m,r);
    assert(!x.accepted&&!x.hits.length&&!x.diagWrites.length,JSON.stringify({r,x}));malformed++;
  }
  let rejectedAddresses=0;
  for(let a=0;a<256;a++)if(a!==0x10){
    const x=trial(m,runsForAddress(a));
    assert(!x.accepted&&!x.hits.length&&!x.diagWrites.length,a.toString(16));rejectedAddresses++;
  }
  const valid=trial(m,runsForAddress(0x10));
  assert(valid.accepted);
  assert.deepEqual(valid.hits,[0x75a5,0x0b5b,0x1d39]);
  assert.equal(valid.tx.length,0);
  const pending=trial(m,runsForAddress(0x10),{pending:true});
  assert(pending.pending&&!pending.accepted&&!pending.hits.length&&!pending.diagWrites.length);
  // Synthetic 5-baud edges with bounded independent edge offsets. The actual
  // receiver sample interval and physical edge latency remain unmeasured.
  let ideal=0,idealAccepted=0,scenarios=0,accepted=0;
  const counts=new Map();
  for(const step of [9500,9750,10000,10250,10500])
    for(let phase=0;phase<step;phase+=1000)
      for(const d0 of [-10000,0,10000])for(const d1 of [-10000,0,10000])
      for(const d2 of [-10000,0,10000])for(const d3 of [-10000,0,10000]){
        const edges=[d0,1000000+d1,1200000+d2,1800000+d3];
        const idx=t=>Math.ceil((t-phase)/step);
        const r=[idx(edges[1])-idx(edges[0]),idx(edges[2])-idx(edges[1]),idx(edges[3])-idx(edges[2])];
        const k=r.join(',');
        if(!counts.has(k))counts.set(k,trial(m,[[0,r[0]],[1,r[1]],[0,r[2]],[1,40]]).accepted);
        const pass=counts.get(k);scenarios++;if(pass)accepted++;
        if(step===10000&&d0===0&&d1===0&&d2===0&&d3===0){ideal++;if(pass)idealAccepted++;}
      }
  assert.equal(idealAccepted,ideal);assert.equal(accepted,scenarios);
  return {scope:'synthetic logical samples only; no physical timing or ECU qualification',
    beforeLongLow:before,afterLongLow:after,malformed,rejectedAddresses,valid,pending,
    syntheticTiming:{scenarios,accepted,rejected:scenarios-accepted,uniqueRunLengths:counts.size,ideal,idealAccepted,
      assumedSampleIntervalUs:[9500,9750,10000,10250,10500],independentEdgeOffsetUs:[-10000,0,10000]},
    vehicle_test_authorized:false};
}
if(require.main===module)console.log(JSON.stringify(test(process.argv[2]||'.'),null,2));
module.exports={test};

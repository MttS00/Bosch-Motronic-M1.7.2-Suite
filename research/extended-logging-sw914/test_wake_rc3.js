'use strict';
const assert=require('node:assert/strict');
const {buildModel,STATE,PENDING,ACTIVE}=require('./wake_rc3');
const {FullInput,word}=require('./test_wake_rc2');
const {CPU}=require('./test_handler_v02');
const {run:compact,gate}=require('./test_compact_v04');
const W=require('./wake_v04');
function checksumRoutine(image,ok){const c=new CPU(image);c.put(0x81,0xd5);c.push(0);c.push(0xa0);c.putBit(0xc2,0);c.putBit(0x2d,0);assert.equal(c.run(0x860e,[0xa000],800000),0xa000);assert.equal(c.bit(0xd5),ok?0:1);assert.equal(c.sp,0xd5);return (c.reg(1)*256+c.reg(0)).toString(16).toUpperCase();}
async function run(dir){
  const m=buildModel(dir),{stock,image}=m;const stats={legacy_addresses:0,k_addresses:0,legacy_state_equivalences:0,simultaneous_start:0,bad_framing:0,reset_tests:0,unexpected_state_filter:0,speed_guard_abort:0};
  for(let address=0;address<256;address++){
    const s=word(stock,'legacy',address),l=word(image,'legacy',address),k=word(image,'k',address);
    assert.deepEqual(l,s);assert.equal(k.accepted,address===0x10);assert.equal(k.tag,address===0x10?ACTIVE:0);stats.legacy_addresses++;stats.k_addresses++;stats.legacy_state_equivalences++;
  }
  const bits=(a,i)=>i<20?0:i>=180?1:(a>>(Math.floor(i/20)-1))&1;
  for(const [l,k] of [[0x10,0x10],[0x10,0x23],[0x23,0x10],[0x00,0x10],[0x10,0xff]]){assert.deepEqual(word(image,'legacy',l,{other:i=>i===-1?0:bits(k,i)}),word(stock,'legacy',l));stats.simultaneous_start++;}
  for(const source of ['k','legacy'])for(const [start,stop] of [[1,1],[0,0],[1,0]]){const r=word(image,source,0x10,{start,stop});assert(!r.accepted);assert([0,PENDING].includes(r.tag));if(source==='legacy')assert.equal(r.tag,0);stats.bad_framing++;}
  for(const entry of [0x21f3,0x60b0])for(const state of [0,PENDING,ACTIVE,0xff]){const m=new FullInput(image),c=m.cpu;c.xdata.set([0x21,0x42,state,0x84],W.STAGE);if(entry===0x21f3)c.invoke(entry);else assert.equal(c.run(entry,[entry+3]),entry+3);assert.deepEqual([...c.xdata.subarray(W.STAGE,W.LISTENER+1)],[0x21,0x42,0,0x84]);stats.reset_tests++;}
  for(let state=1;state<256;state++)if(state!==ACTIVE){for(const title of [1,9,0x0b]){assert.equal(gate(image,title,11,0x36,state),0x853b);stats.unexpected_state_filter++;}}
  const b=new FullInput(image);b.cpu.invoke(0x1d8e);b.sample(1,1);b.sample(0,1);assert.equal(b.cpu.xdata[STATE],PENDING);b.cpu.iram[0x3b]=1;b.sample(0,1);assert.equal(b.cpu.xdata[STATE],0);assert.equal(b.cpu.bit(0x4a),0);stats.speed_guard_abort++;
  // Deliberate gap: the internal high-speed guard returns before external wake hook.
  const h=new FullInput(image);h.cpu.invoke(0x1d8e);h.sample(1,1);h.sample(0,1);assert.equal(h.cpu.xdata[STATE],PENDING);h.cpu.iram[0x3b]=51;h.sample(1,1);const highSpeedBypassPending=h.cpu.xdata[STATE]===PENDING;assert(highSpeedBypassPending);
  const compactTests=await compact(dir,{...m,WakeClass:FullInput});const sum=checksumRoutine(image,true),corrupt=Buffer.from(image);corrupt[0x4316]^=1;checksumRoutine(corrupt,false);
  return {...m.report,stats,compact_regression:compactTests.stats,checksum_routine:{verified:sum,corrupt_negative_control:true},known_gap:{high_speed_internal_bypass_retains_pending:highSpeedBypassPending,description:'Raw speed above stock threshold bypasses external hook; stale pending state needs independent cancellation/recovery audit.'}};
}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={run};


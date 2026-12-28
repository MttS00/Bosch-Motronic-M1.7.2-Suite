'use strict';
// RC14 probe, no physical I/O. Tests stock sync/key output and early closure.
const assert=require('node:assert/strict'), crypto=require('node:crypto'),path=require('node:path');
const {CPU}=require('./test_handler_v02'),{FullInput}=require('./test_wake_rc2');
const {buildRC14}=require('./wake_rc14'),{buildRC9}=require('./wake_rc9');
const {sampling,decoderInterruptTasks}=require('./test_wake_rc14_sampling');
const {interruptTasks9,interruptSweep,checksum}=require('./test_wake_rc9');
const {sweeps}=require('./test_wake_rc10'),{STATE}=require('./wake_rc5');
const STOP=0xa000;
function fresh(m){const w=new FullInput(m.image);w.cpu.xdata[STATE]=0x6d;return w;}
function active(m){const w=fresh(m);assert(w.sampledWord(0x10));return w;}
function gate(c){
 const sp=c.sp;c.push(0);c.push(0xa0);
 const dst=c.run(0x8105,[0x8108,0x0b5b,STOP]);if(dst!==STOP){c.pop();c.pop();}
 assert.equal(c.sp,sp);return dst;
}
function seed(m,{cache=1,speed=0,stage=0,phase=0,key=0,flags=1,bank=0,tx=0}={}){
 const c=new CPU(m.image);c.put(0x81,0xd5);c.dptr=0x4431;c.iram[0x7d]=0x44;c.iram[0x6d]=0x31;c.xdata[STATE]=0x6d;
 c.put(0xd0,bank*8);c.xdata[0x81]=cache;c.xdata[0x9a]=stage;c.xdata[0x9b]=phase;c.xdata[0x9d]=key;c.iram[0x3b]=speed;
 c.putBit(0x4a,flags&1);c.putBit(0x53,flags&2);c.putBit(0xac,tx);return c;
}
function gateMatrix(m){
 let cases=0,permitted=0,deferred=0,stop=0;
 // Active cache=01, both flag combinations, all phase bytes and selected state/key/speed.
 for(let stage=0;stage<256;stage++)for(const phase of [0,1,6,255])for(const key of [0,1,2,255])for(const speed of [0,1,255])for(const tx of [0,1]){
  const c=seed(m,{stage,phase,key,speed,tx});const before=Buffer.from(c.xdata);
  const allow=speed===0&&phase===0&&((stage===0&&key===0)||(stage===1&&key<=1));
  assert.equal(gate(c),tx?STOP:allow?0x8108:0x0b5b);assert(c.xdata.equals(before));assert.equal(c.bit(0x4a),1);
  cases++;if(tx)deferred++;else if(allow)permitted++;else stop++;
 }
 let contextCases=0;
 for(const cache of [0,1,2,3,255])for(const flags of [0,1,2,3])for(const speed of [0,1,255])for(let bank=0;bank<4;bank++){
  const c=seed(m,{cache,flags,speed,bank});let expect;
  if(bank!==0)expect=flags?STOP:0x8108;
  else if(flags&1)expect=(flags&2)||cache!==1||speed!==0?0x0b5b:0x8108;
  else expect=flags&2?STOP:0x8108;
  assert.equal(gate(c),expect,JSON.stringify({cache,flags,speed,bank}));
  const cancel=bank===0&&cache===2&&(flags!==0||speed!==0);
  assert.deepEqual(c.xwrites,cancel?[0x81,0x82,0x83,0x84,0x85]:[]);contextCases++;
 }
 let parserCases=0;
 for(const title of Array.from({length:256},(_,i)=>i)){const c=seed(m);c.xdata[0xa3]=title;assert.equal(c.run(0x8342,[0x853b,0x8345]),0x853b);assert.equal(c.xwrites.length,0);parserCases++;}
 return {cases,permitted,deferred,stop,contextCases,parserCases};
}
function sync(m){
 let received=0,rejectedKeys=0,restarts=0,speedAbort=0;
 function three(w){const t=[];for(let i=0;i<3;i++)t.push(w.ecuByte());assert.deepEqual(t,[0x55,0,0x81]);assert.equal(w.cpu.xdata[0x9d],2);received++;}
 for(let n=0;n<256;n++){const w=active(m);three(w);
  // No key value, including 7E, can progress to identification.
  assert.equal(w.tick(n),undefined);assert.equal(w.cpu.bit(0x4a),0);
  for(let i=0;i<20;i++)assert.equal(w.tick(),undefined);rejectedKeys++;
 }
 const w=active(m);for(let n=0;n<8;n++){three(w);assert.equal(w.tick(),undefined);assert.equal(w.cpu.bit(0x4a),0);assert(w.sampledWord(0x10));restarts++;}
 for(let cut=0;cut<3;cut++)for(let speed=1;speed<256;speed++){
  const w=active(m);for(let i=0;i<cut;i++)assert.equal(w.ecuByte(),[0x55,0,0x81][i]);w.cpu.iram[0x3b]=speed;
  assert.equal(w.tick(),undefined);assert.equal(w.cpu.bit(0x4a),0);speedAbort++;
 }
 // Model a pending final TX completion: block new traffic, then run original
 // UART ISR and permit the stock serial cleanup tail on the next tick.
 const pending=active(m);three(pending);pending.cpu.putBit(0xac,1);
 for(let i=0;i<10;i++){assert.equal(pending.tick(),undefined);assert.equal(pending.cpu.bit(0x4a),1);}
 pending.cpu.invoke(0x0023);assert.equal(pending.tick(),undefined);assert.equal(pending.cpu.bit(0x4a),0);
 return {syncTriples:received,rejectedKeys,restarts,speedAbort,pendingFinalTxClosed:true};
}
function tasks(m){
 const base=interruptTasks9(m).filter(t=>!t.name.startsWith('filter'));
 for(const [name,opts] of [['allow_sync',{}],['allow_key1',{stage:1,key:0}],['allow_key2',{stage:1,key:1}],['stop_after_keys',{stage:1,key:2}],['stop_unexpected',{phase:6,stage:3}],['stop_flag',{flags:3}],['stop_cache',{cache:3}],['stop_partial',{cache:2}],['stop_speed',{speed:1}],['reject_context',{bank:1}]])
  base.push({name,setup:()=>seed(m,opts),run:gate});
 return [...base,...decoderInterruptTasks(m)];
}
function run(dir){
 const m=buildRC14(dir),old=buildRC9(dir),out=Buffer.concat([m.image.subarray(0x8000,0xa000),m.image.subarray(0x2000,0x8000)]);
 const sum=checksum(m.image,true),bad=Buffer.from(m.image);bad[0x4316]^=1;checksum(bad,false);
 const matrix=gateMatrix(m),wire=sync(m),sample=sampling(m,old),ts=tasks(m).filter(t=>t.name!=='reject_context');
 const interrupts=interruptSweep(m,ts),complex=sweeps(m,ts);
 return {scope:'RC14 isolated sync-only candidate, logical emulator only',model:m.report,sha256:crypto.createHash('sha256').update(out).digest('hex'),checksum:sum,corrupt_checksum_rejected:true,matrix,wire,sample,interrupts,complex,release_gates:{physical_rxd_verified:false,physical_timing_verified:false,physical_code_ownership_verified:false,physical_ram_decode_verified:false,interrupt_nesting_verified:false,unobserved_flag_transition_gap:true,vehicle_test_authorized:false}};
}
if(require.main===module)console.log(JSON.stringify(run(process.argv[2]||path.resolve(__dirname,'../../firmware/sw914')),null,2));
module.exports={run};

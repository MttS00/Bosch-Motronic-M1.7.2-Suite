'use strict';
// Strict sampled-pattern qualification; logical samples only, no serial I/O.
const assert=require('node:assert/strict');
const crypto=require('node:crypto'),path=require('node:path');
const {buildRC11}=require('./wake_rc11');
const {buildRC9}=require('./wake_rc9');
const {FullInput}=require('./test_wake_rc2');
const {STATE}=require('./wake_rc5');
const t=require('./test_wake_rc9');
const {sweeps}=require('./test_wake_rc10');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function sampleWord(m,address,lengths,{tail=40}={}){
 const w=new FullInput(m.image),c=w.cpu;c.xdata[STATE]=0x6d;c.invoke(0x1d8e);
 const bits=[0,...Array.from({length:8},(_,i)=>(address>>i)&1),1],counts=[];
 const sample=k=>{const before=c.steps;w.sample(k,1);counts.push(c.steps-before);};
 sample(1);sample(0);for(let i=0;i<10;i++)for(let j=0;j<lengths[i];j++)sample(bits[i]);for(let j=0;j<tail;j++)sample(1);
 assert(!c.xwrites.includes(STATE)&&!c.xreads.includes(STATE));
 return {accepted:!!c.bit(0x4a),max:Math.max(...counts),total:counts.reduce((a,b)=>a+b,0)};
}
function sampling(m,old){
 const configs=[];for(let n=16;n<=24;n++)configs.push({name:'uniform_'+n,lengths:Array(10).fill(n),expected:n>=19&&n<=21});
 for(const par of [0,1])configs.push({name:'alternate_'+par,lengths:Array.from({length:10},(_,i)=>(i+par)&1?21:19),expected:true});
 let cases=0;const results=[];
 for(const v of configs){const accepted=[];for(let addr=0;addr<256;addr++){if(sampleWord(m,addr,v.lengths).accepted)accepted.push(addr);cases++;}assert.deepEqual(accepted,v.expected?[0x10]:[],v.name);results.push({...v,accepted});}
 let perturbations=0;
 for(let bit=0;bit<10;bit++)for(const delta of [-1,1])for(const addr of [0,0x10,0x11,0x20,0xff]){
  const lengths=Array(10).fill(20);lengths[bit]+=delta;assert.equal(sampleWord(m,addr,lengths).accepted,addr===0x10);perturbations++;
 }
 const negative={rc9_88_23:sampleWord(old,0x88,Array(10).fill(23)).accepted,rc11_88_23:sampleWord(m,0x88,Array(10).fill(23)).accepted};
 assert.deepEqual(negative,{rc9_88_23:true,rc11_88_23:false});
 // Independent pulse-run boundaries. First low includes the initial edge.
 let runCases=0;
 for(const lo of [93,94,95,96,100,105,106,107,108])
 for(const hi of [17,18,19,20,21,22,23])
 for(const lo2 of [55,56,57,60,63,64,65]){
  const w=new FullInput(m.image),c=w.cpu;c.invoke(0x1d8e);w.sample(1,1);
  for(const [bit,count] of [[0,lo],[1,hi],[0,lo2],[1,19]])for(let i=0;i<count;i++)w.sample(bit,1);
  const expected=lo>=95&&lo<=106&&hi>=19&&hi<=21&&lo2>=57&&lo2<=63;assert.equal(!!c.bit(0x4a),expected,JSON.stringify([lo,hi,lo2]));runCases++;
 }
 const timing={rc9:sampleWord(old,0x10,Array(10).fill(20)),rc11:sampleWord(m,0x10,Array(10).fill(20))};
 return {scope:'synthetic logical samples only; no physical waveform/time, real ISR cadence or arbitrary nonuniform schedules',cases,results,perturbations,runCases,negative,timing};
}
// Exercise each new state transition, including the stock start/reset and
// successful-wake tail calls. IRQ injection is restricted to patch bytes.
function decoderInterruptTasks(m){
 const cases=[
  ['arm_idle',[],1],['start_low',[[1,1]],0],
  ['stock_start',[[1,1],[0,19]],0],
  ['first_edge',[[1,1],[0,100]],1],
  ['second_edge',[[1,1],[0,100],[1,20]],0],
  ['third_edge',[[1,1],[0,100],[1,20],[0,60]],1],
  ['stop_accept',[[1,1],[0,100],[1,20],[0,60],[1,18]],1],
  ['early_edge_reject',[[1,1],[0,25]],1],
  ['long_low_reject',[[1,1],[0,106]],0],
  ['long_high_reject',[[1,1],[0,100],[1,21]],1],
  ['long_second_low_reject',[[1,1],[0,100],[1,20],[0,63]],0],
  ['bad_stop_reject',[[1,1],[0,100],[1,20],[0,60],[1,4]],0]
 ];
 return cases.map(([name,runs,k])=>({name,setup:()=>{
  const w=new FullInput(m.image),c=w.cpu;c.xdata[STATE]=0x6d;c.invoke(0x1d8e);
  for(const [b,n] of runs)for(let i=0;i<n;i++)w.sample(b,1);return c;
 },run:c=>{c.putBit(0xb0,k);c.xdata[0xa040]=0x9e;c.run(0x85,[0x8f]);c.invoke(0x1c9e);return 0xa000;}}));
}
async function run(dir){
 const m=buildRC11(dir),old=buildRC9(dir);
 const external=Buffer.concat([m.image.subarray(0x8000,0xa000),m.image.subarray(0x2000,0x8000)]);
 assert.equal(external.length,32768);const wake=t.wakeTests(m),filter=t.gateTests(m),wire=await t.sessions(m);
 const checksum=t.checksum(m.image,true),bad=Buffer.from(m.image);bad[0x4316]^=1;t.checksum(bad,false);
 const sample=sampling(m,old),tasks=[...t.interruptTasks9(m),...decoderInterruptTasks(m)],interrupts=t.interruptSweep(m,tasks),complex=sweeps(m,tasks);
 return {scope:'offline-only 32 KiB EPROM image; not validated or approved for a vehicle',model:m.report,sha256:hash(external),checksum,corrupted_checksum_rejected:true,wake,filter,wire,sample,interrupts,complex,release_gates:{physical_rxd_verified:false,physical_timing_verified:false,physical_code_ownership_verified:false,physical_ram_decode_verified:false,interrupt_nesting_verified:false,unobserved_flag_transition_gap:true,vehicle_test_authorized:false}};
}
if(require.main===module)run(process.argv[2]||path.resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={run,sampling,decoderInterruptTasks};

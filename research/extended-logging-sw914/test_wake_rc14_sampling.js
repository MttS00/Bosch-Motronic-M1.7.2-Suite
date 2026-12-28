'use strict';
// Strict sampled-pattern qualification; logical samples only, no serial I/O.
const assert=require('node:assert/strict');
const {FullInput}=require('./test_wake_rc2');
const {STATE}=require('./wake_rc5');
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
 const negative={rc9_88_23:sampleWord(old,0x88,Array(10).fill(23)).accepted,rc14_88_23:sampleWord(m,0x88,Array(10).fill(23)).accepted};
 assert.deepEqual(negative,{rc9_88_23:true,rc14_88_23:false});
 // Independent pulse-run boundaries. First low includes the initial edge.
 let runCases=0;
 for(const lo of [92,93,94,100,106,108,109])
 for(const hi of [16,17,18,20,23,24,25])
 for(const lo2 of [54,55,56,60,65,66,67]){
  const w=new FullInput(m.image),c=w.cpu;c.invoke(0x1d8e);w.sample(1,1);
  for(const [bit,count] of [[0,lo],[1,hi],[0,lo2],[1,19]])for(let i=0;i<count;i++)w.sample(bit,1);
  const expected=lo>=93&&lo<=108&&hi>=17&&hi<=24&&lo2>=55&&lo2<=66;assert.equal(!!c.bit(0x4a),expected,JSON.stringify([lo,hi,lo2]));runCases++;
 }
 const timing={rc9:sampleWord(old,0x10,Array(10).fill(20)),rc14:sampleWord(m,0x10,Array(10).fill(20))};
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
  ['long_low_reject',[[1,1],[0,108]],0],
  ['long_high_reject',[[1,1],[0,100],[1,24]],1],
  ['long_second_low_reject',[[1,1],[0,100],[1,20],[0,66]],0],
  ['bad_stop_reject',[[1,1],[0,100],[1,20],[0,60],[1,4]],0]
 ];
 return cases.map(([name,runs,k])=>({name,setup:()=>{
  const w=new FullInput(m.image),c=w.cpu;c.xdata[STATE]=0x6d;c.invoke(0x1d8e);
  for(const [b,n] of runs)for(let i=0;i<n;i++)w.sample(b,1);return c;
 },run:c=>{c.putBit(0xb0,k);c.xdata[0xa040]=0x9e;c.run(0x85,[0x8f]);c.invoke(0x1c9e);return 0xa000;}}));
}
module.exports={sampling,decoderInterruptTasks};

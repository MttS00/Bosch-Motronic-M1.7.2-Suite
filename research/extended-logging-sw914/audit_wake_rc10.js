'use strict';
// Static decoded CFG evidence and synthetic logical sample experiments only.
const assert=require('node:assert/strict');
const {graph,mnemonic}=require('./diag_disasm');
const {auditPartialXdata}=require('./audit_xdata_rc8');
const {FullInput}=require('./test_wake_rc2');
const {STATE}=require('./wake_rc5');
function flagWrite(stock,d){const o=d.op,a=stock[d.p+1],b=stock[d.p+2];
 if([0x10,0x92,0xb2,0xc2,0xd2].includes(o)&&[0x4a,0x53].includes(a))return {type:'bit',target:a,operation:o===0xd2?'set':o===0xc2||o===0x10?'clear':o===0xb2?'toggle':'assign'};
 let dst=null;if(o===0x85)dst=b;else if([0x05,0x15,0x42,0x43,0x52,0x53,0x62,0x63,0xc5,0xd5,0x75,0x86,0x87,0xd0,0xf5].includes(o)||(o>=0x88&&o<=0x8f))dst=a;
 return [0x29,0x2a].includes(dst)?{type:'whole_byte_may_write',target:dst,operation:'may affect diagnostic flag'}:null;
}
const isIndirectWrite=o=>[0x06,0x07,0x16,0x17,0x76,0x77,0xa6,0xa7,0xc6,0xc7,0xd6,0xd7,0xf6,0xf7].includes(o);
function traceOwners(m){const records=new Map(),cases=[];
 for(const test of [{name:'accepted',addr:0x10},{name:'rejected',addr:0x23},{name:'partial_speed_cancel',addr:0x10,partial:true},{name:'partial_flag_cancel',addr:0x10,flag:true}]){
  const w=new FullInput(m.image),c=w.cpu;c.xdata[STATE]=0x6d;
  for(const [method,access] of [['readx','read'],['writex','write']]){const original=c[method];c[method]=function(addr,...args){if(addr>=0x80&&addr<=0x85){const pc=this.pc,key=pc+':'+addr+':'+access;const r=records.get(key)||{code:pc,address:addr,access,origin:m.modules.some(x=>pc>=x.address&&pc<x.address+x.bytes.length)?'RC9':'stock',scenarios:[],count:0};r.count++;if(!r.scenarios.includes(test.name))r.scenarios.push(test.name);records.set(key,r);}return original.call(this,addr,...args);};}
  if(test.partial||test.flag){c.invoke(0x1d8e);w.sample(1,1);w.sample(0,1);assert.equal(c.xdata[0x81],2);if(test.partial)c.iram[0x3b]=0xff;else c.putBit(0x53,1);const sp=c.sp;c.push(0);c.push(0xa0);const dst=c.run(0x8105,[0x8108,0xa000]);if(dst===0x8108){c.pop();c.pop();}assert.equal(c.sp,sp);assert.equal(c.xdata[0x81],1);}
  else assert.equal(w.sampledWord(test.addr),test.addr===0x10);
  assert(!c.xwrites.includes(STATE)&&!c.xreads.includes(STATE));cases.push(test.name);
 }return {scope:'concrete addresses for four supplied scenarios; observed reads/writes only, not ownership across all execution',scenarios:cases,records:[...records.values()].sort((a,b)=>a.code-b.code||a.address-b.address)};
}
function auditOwnership(m){const stock=m.stock,{seen}=graph(stock),writers=[];for(const d of seen.values()){const f=flagWrite(stock,d);if(f)writers.push({code:d.p,instruction:mnemonic(stock,d.p),...f});}writers.sort((a,b)=>a.code-b.code);
 const writerMap=new Map(writers.map(w=>[w.code,w])),rootVectors=Array.from({length:14},(_,i)=>3+8*i).filter(p=>stock[p]===2),resetBarrier=new Set([0x260b,0x6000,0x0073,0x232b]),vectors=[];
 for(const vector of rootVectors){const todo=[vector],vis=new Set(),hits=[],indirectWrites=[],stackWrites=[],unresolved=[],barriers=[];for(let i=0;i<todo.length;i++){const p=todo[i];if(vis.has(p))continue;vis.add(p);const d=seen.get(p);if(!d){unresolved.push(p);continue;}const o=d.op,a=stock[p+1],b=stock[p+2];const explicitSP=(o===0x85?b===0x81:([0x05,0x15,0x42,0x43,0x52,0x53,0x62,0x63,0xc5,0xd5,0x75,0x86,0x87,0xd0,0xf5].includes(o)||(o>=0x88&&o<=0x8f))&&a===0x81);if(resetBarrier.has(p)||explicitSP){barriers.push(p);continue;}
  if(writerMap.has(p))hits.push(p);if(isIndirectWrite(o))indirectWrites.push(p);if(o===0xc0||d.kind==='call')stackWrites.push(p);if(d.kind==='indirect'&&!d.dest.length)unresolved.push(p);for(const q of d.dest)todo.push(q);
 }vectors.push({vector,known_flag_writers:hits.sort((a,b)=>a-b),possible_indirect_iram_writes:indirectWrites.length,stack_write_sites:stackWrites.length,unresolved,barriers:[...new Set(barriers)]});}
 const audit=auditPartialXdata(stock),fully=audit.sites.filter(x=>x.address>=0x80&&x.address<=0x85),partial=audit.partial_sites.filter(x=>(x.high===null||x.high===0)&&(x.low===null||x.low>=0x80&&x.low<=0x85));
 return {scope:'decoded stock CFG only, including synthetic overapproximation of call/continuation edges; indirect IRAM and stack writes may alias flag bytes, unresolved MOVX may alias cache; not proof of exclusivity or asynchronous reachability',flag_writers:writers,vector_pre_barrier:vectors,cache_static:{resolved_sites:fully,partial_may_match:partial,fully_unknown_sites:audit.fully_unknown_sites.length},cache_dynamic:traceOwners(m)};
}
function sampleWord(m,address,lengths){const w=new FullInput(m.image),c=w.cpu;c.xdata[STATE]=0x6d;c.invoke(0x1d8e);const bits=[0,...Array.from({length:8},(_,i)=>(address>>i)&1),1];w.sample(1,1);w.sample(0,1);for(let i=0;i<10;i++)for(let j=0;j<lengths[i];j++)w.sample(bits[i],1);for(let j=0;j<40;j++)w.sample(1,1);assert(!c.xwrites.includes(STATE)&&!c.xreads.includes(STATE));return !!c.bit(0x4a);}
function differentialTiming(m){
 const rows=[];for(const duration of [19,20,21,23])for(const address of [0x10,0x88])for(const [name,image,source] of [['stock_legacy',m.stock,'legacy'],['RC9_K',m.image,'k']]){
  const w=new FullInput(image),c=w.cpu;c.invoke(0x1d8e);const bits=[0,...Array.from({length:8},(_,i)=>(address>>i)&1),1],counts=[];
  const sample=n=>{const before=c.steps;w.sample(source==='k'?n:1,source==='legacy'?n:1);counts.push(c.steps-before);};
  sample(1);sample(0);for(const n of bits)for(let j=0;j<duration;j++)sample(n);for(let j=0;j<40;j++)sample(1);
  rows.push({name,duration,address,accepted:!!c.bit(0x4a),sample_calls:counts.length,instruction_count:counts.reduce((a,b)=>a+b,0),min_instructions_per_call:Math.min(...counts),max_instructions_per_call:Math.max(...counts)});
 }for(const d of [19,20,21,23])for(const a of [0x10,0x88]){const r=rows.filter(x=>x.duration===d&&x.address===a);assert.equal(r[0].accepted,r[1].accepted);}
 return {cases:rows.length,scope:'differential stock legacy logical input vs RC9 logical K input; instruction counts for entire isolated sample call, not CPU cycles, elapsed time or scheduling margin',rows};
}
function samplingAudit(m){const configurations=[];for(let n=16;n<=24;n++)configurations.push({name:'uniform_'+n,lengths:Array(10).fill(n)});configurations.push({name:'alternate_19_21',lengths:Array.from({length:10},(_,i)=>i&1?21:19)},{name:'alternate_21_19',lengths:Array.from({length:10},(_,i)=>i&1?19:21)});
 let cases=0;const results=[];for(const v of configurations){const accepted=[];for(let addr=0;addr<256;addr++){if(sampleWord(m,addr,v.lengths))accepted.push(addr);cases++;}if(v.name==='uniform_20')assert.deepEqual(accepted,[0x10]);results.push({...v,accepted_address:accepted.includes(0x10),other_input_addresses_accepted:accepted.filter(x=>x!==0x10)});}
 // Per-bit one sample removed/added, selected addresses; label by sample count
 // only (no baud, cycle or wall-clock inference).
 let localCases=0;const localUnexpected=[];for(let bit=0;bit<10;bit++)for(const delta of [-1,1])for(const addr of [0,0x10,0x11,0x20,0xff]){const lengths=Array(10).fill(20);lengths[bit]+=delta;const accepted=sampleWord(m,addr,lengths);if(accepted!==(addr===0x10))localUnexpected.push({bit,delta,address:addr,accepted});localCases++;}
 return {scope:'logical uniform and perturbed samples per transmitted bit; tail held high for 40 additional samples; no actual time units, UART waveform, clock, bus, echo or K+DCAN latency modeled; wrong input words accepted under distorted schedules are limitation witnesses, not ECU observations',configurations:results,uniform_and_alternating_cases:cases,single_sample_perturbation_cases:localCases,single_sample_unexpected:localUnexpected,differential:differentialTiming(m)};
}
module.exports={auditOwnership,samplingAudit,differentialTiming};

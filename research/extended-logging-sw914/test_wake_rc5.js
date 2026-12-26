'use strict';
const assert=require('node:assert/strict');
const {CPU}=require('./test_handler_v02');
const {graph,listing}=require('./diag_disasm');
const {FullInput,word}=require('./test_wake_rc2');
const {buildRC5,STATE,PENDING,ACTIVE,QUARANTINE}=require('./wake_rc5');
const {run:compact,gate}=require('./test_compact_v04');
const {auditLocalXdata}=require('./audit_xdata_rc4');
const {auditFlowXdata}=require('./audit_xdata_rc5');
const {auditInterrupts}=require('./audit_interrupts_rc5');
const W=require('./wake_v04');
const ROUTES=[[0xb2,0xbb],[0x6616,0x661f]];
function checksum(image,ok){const c=new CPU(image);c.put(0x81,0xd5);c.push(0);c.push(0xa0);c.putBit(0xc2,0);c.putBit(0x2d,0);assert.equal(c.run(0x860e,[0xa000],800000),0xa000);assert.equal(c.bit(0xd5),ok?0:1);assert.equal(c.sp,0xd5);return (c.reg(1)*256+c.reg(0)).toString(16).toUpperCase();}
function startPending(image){const w=new FullInput(image),c=w.cpu;c.invoke(0x1d8e);w.sample(1,1);w.sample(0,1);assert.equal(c.xdata[STATE],PENDING);return w;}
function slice(w,[start,end],speed,k=1,l=1){const c=w.cpu;c.iram[0x3b]=speed;c.xdata[0xa040]=0x9e^(!l?8:0);c.putBit(0xb0,k);c.run(0x85,[0x8f]);let sp=c.sp;assert.equal(c.run(start,[end]),end);assert.equal(c.sp,sp);}
function prepare(image,state,flags,speed,bank=0){const c=new CPU(image);c.xdata.fill(0x39);c.xdata[STATE]=state;c.put(0x81,0xd5);c.put(0xd0,0x80|bank*8);c.a=0x5a;c.dptr=0x72a1;c.put(0xa0,5);c.wr(0,0x91);c.iram[0x7d]=0x44;c.iram[0x6d]=0x31;c.iram[0x3b]=speed;c.putBit(0x4a,flags&1);c.putBit(0x53,flags&2);return c;}
function isolated(c,entry,stops){c.push(0);c.push(0xa0);return c.run(entry,stops);}
function schedCase(image,state,flags,speed,bank){const c=prepare(image,state,flags,speed,bank),snap=()=>[c.a,c.dptr,c.get(0xd0),c.get(0xa0),c.reg(0),c.get(0xf0)],before=snap();const dest=isolated(c,0x8105,[0x8108,0xa000]);assert.equal(dest,flags&2?0xa000:0x8108);assert.deepEqual(snap(),before);assert.equal(c.sp,flags&2?0xd5:0xd7);
  const cancel=(state===QUARANTINE&&!flags)||(state===PENDING&&!flags&&speed!==0),quarantine=state===PENDING&&flags!==0;assert.equal(c.xdata[STATE],cancel?0:quarantine?QUARANTINE:state);assert.deepEqual(c.xwrites,cancel?[STATE,0x81,0x82,0x83,0x84,0x85]:quarantine?[STATE]:[]);if(cancel)assert.deepEqual([...c.xdata.subarray(0x81,0x86)],[1,10,0,0,20]);assert.equal(c.xdata[STATE-1],0x39);assert.equal(c.xdata[STATE+1],0x39);return c.maxsp-0xd5;}
function interruptTasks(m){
  const tasks=[
    {name:'cancel',setup:()=>prepare(m.image,QUARANTINE,0,0),run:c=>isolated(c,0x8105,[0x8108,0xa000])},
    {name:'quarantine',setup:()=>prepare(m.image,PENDING,3,0),run:c=>isolated(c,0x8105,[0x8108,0xa000])},
    {name:'active_passthrough',setup:()=>prepare(m.image,ACTIVE,1,100),run:c=>isolated(c,0x8105,[0x8108,0xa000])},
    {name:'filter_window',setup:()=>{const c=prepare(m.image,ACTIVE,1,50);c.put(0xa0,0);c.iram[0x33]=3;c.iram[0x34]=6;c.iram[0x30]=0xa7;c.xdata[0x110]=0;Buffer.from([6,0x12,1,11,0,0x36,3]).copy(c.xdata,0xa1);return c;},run:c=>c.run(0x8342,[0x8345,0x853b])},
    {name:'filter_quarantine',setup:()=>prepare(m.image,QUARANTINE,1,0),run:c=>c.run(0x8342,[0x8345,0x853b])},
    {name:'reset',setup:()=>prepare(m.image,ACTIVE,0,0),run:c=>isolated(c,0x21f3,[0xa000])},
  ];
  // Wake path uses initialized state in a real decoder call; hook callback installed only after preparation.
  for(const name of ['wake_pending','wake_legacy'])tasks.push({name,setup:()=>{const w=new FullInput(m.image);w.cpu.invoke(0x1d8e);w.sample(1,1);if(name==='wake_pending')w.sample(0,1);return w.cpu;},run:c=>{c.putBit(0xb0,name==='wake_pending'?0:1);c.xdata[0xa040]=name==='wake_legacy'?0x96:0x9e;c.run(0x85,[0x8f]);c.invoke(0x1c9e);return 0xa000;}});
  return tasks;
}
// Inject exactly one real stock vector at one patch-instruction boundary, without
// modeling interrupt enables, priorities, peripheral delivery, or cycle time.
function interruptSweep(m){const inPatch=p=>m.modules.some(x=>p>=x.address&&p<x.address+x.bytes.length),vectors=[0x0b,0x13,0x23,0x2b,0x43,0x4b,0x63,0x6b],stats={scenarios:0,boundary_vectors:0,max_stack_growth_from_entry:0,per_vector:{}};
  const tasks=interruptTasks(m);
  for(const t of tasks){let base=t.setup(),points=[];base.onInstruction=(_,pc)=>{if(inPatch(pc))points.push(pc);};const expected=t.run(base);assert(points.length>0,t.name);stats.scenarios++;
    for(const vector of vectors)for(let index=0;index<points.length;index++){const c=t.setup();let n=0,fired=false;c.onInstruction=(cpu,pc)=>{if(!inPatch(pc)||fired)return;if(n++!==index)return;assert.equal(pc,points[index]);fired=true;const callback=cpu.onInstruction;cpu.onInstruction=null;const sp=cpu.sp;cpu.push(pc&255);cpu.push(pc>>8);assert.equal(cpu.run(vector,[pc]),pc);assert.equal(cpu.sp,sp);cpu.onInstruction=callback;};
      const dest=t.run(c);assert(fired);assert.equal(dest,expected);assert.equal(c.sp,base.sp);assert.equal(c.xdata[STATE],base.xdata[STATE]);assert.deepEqual(c.xdata,base.xdata);assert.equal(c.get(0xd0),base.get(0xd0));assert.equal(c.a,base.a);assert.equal(c.dptr,base.dptr);assert.equal(c.get(0xa0),base.get(0xa0));assert.equal(c.reg(0),base.reg(0));assert.equal(c.bit(0x4a),base.bit(0x4a));assert.equal(c.bit(0x53),base.bit(0x53));stats.boundary_vectors++;stats.per_vector[vector.toString(16)]=(stats.per_vector[vector.toString(16)]||0)+1;stats.max_stack_growth_from_entry=Math.max(stats.max_stack_growth_from_entry,c.maxsp-0xd5);
    }
  }return {...stats,scope:'forced single interrupt at patch instruction boundaries, eight short vectors only; no eligibility, nesting, cycles or hardware modeled',complex_vectors_not_executed:[3,0x1b,0x53,0x5b]};
}
async function run(dir){const m=buildRC5(dir),{image,stock}=m,stats={legacy_words:0,k_words:0,legacy_equivalence:0,speed_cases:0,quarantine_recovery:0,quarantine_wake_cases:0,stock_reset_recovery:0,filter_quarantine_titles:0,scheduler_abi:0,max_isolated_stack_growth:0};
  for(let address=0;address<256;address++){assert.deepEqual(word(image,'legacy',address),word(stock,'legacy',address));stats.legacy_words++;stats.legacy_equivalence++;const r=word(image,'k',address);assert.equal(r.accepted,address===0x10);assert.equal(r.tag,address===0x10?ACTIVE:0);stats.k_words++;}
  for(const route of ROUTES){for(let speed=1;speed<256;speed++){const w=startPending(image);slice(w,route,speed);assert.equal(w.cpu.xdata[STATE],0);assert.equal(w.cpu.bit(0x4a),0);stats.speed_cases++;}
    for(const flags of [1,2,3])for(const speed of [0,51,255])for(const source of ['legacy','k']){const w=startPending(image),c=w.cpu;c.putBit(0x4a,flags&1);c.putBit(0x53,flags&2);c.iram[0x3b]=speed;isolated(c,0x8105,[0x8108,0xa000]);if(c.sp===0xd7){c.pop();c.pop();}assert.equal(c.xdata[STATE],QUARANTINE);c.putBit(0x4a,0);c.putBit(0x53,0);slice(w,route,0);assert.equal(c.xdata[STATE],0);assert(w.sampledWord(0x10,{source}));assert.equal(c.xdata[STATE],source==='k'?ACTIVE:0);stats.quarantine_recovery++;}
  }
  for(const flags of [1,2,3]){const w=startPending(image),c=w.cpu;c.putBit(0x4a,flags&1);c.putBit(0x53,flags&2);w.sample(1,1);assert.equal(c.xdata[STATE],QUARANTINE);w.sample(0,1);assert.equal(c.xdata[STATE],QUARANTINE);stats.quarantine_wake_cases++;}
  for(const state of [PENDING,QUARANTINE,ACTIVE])for(const source of ['legacy','k']){const w=startPending(image),c=w.cpu;c.xdata[STATE]=state;c.iram[0x3b]=0x20;c.put(0xa0,0);c.putBit(0x4a,1);c.invoke(0x0b4b);assert.equal(c.xdata[STATE],0);assert.equal(c.bit(0x4a),0);c.iram[0x3b]=0;assert(w.sampledWord(0x10,{source}));assert.equal(c.xdata[STATE],source==='k'?ACTIVE:0);stats.stock_reset_recovery++;}
  for(let title=0;title<256;title++){assert.equal(gate(image,title,11,0x36,QUARANTINE),0x853b);stats.filter_quarantine_titles++;}
  for(const state of [0,PENDING,QUARANTINE,ACTIVE,0xff])for(const speed of [0,1,50,51,255])for(let flags=0;flags<4;flags++)for(let bank=0;bank<4;bank++){stats.max_isolated_stack_growth=Math.max(stats.max_isolated_stack_growth,schedCase(image,state,flags,speed,bank));stats.scheduler_abi++;}
  const regression=await compact(dir,{...m,WakeClass:FullInput});const sum=checksum(image,true),bad=Buffer.from(image);bad[0x4316]^=1;checksum(bad,false);
  const {seen}=graph(stock);const stackWrites=[...seen.values()].filter(d=>d.op===0x75&&stock[d.p+1]===0x81).map(d=>({address:d.p,value:stock[d.p+2],instruction:listing(stock,d.p,d.p+3)[0]}));return {...m.report,stats,compact_regression:regression.stats,interrupt_sweep:interruptSweep(m),stock_stack_immediate_writes:stackWrites,checksum_routine:{verified:sum,corrupt_negative_control:true},ram_audit:auditLocalXdata(stock),flow_ram_audit:auditFlowXdata(stock),interrupt_static:auditInterrupts(stock),release_gates:{global_stack_bound_unknown:true,interrupt_nesting_and_timing_unknown:true,physical_ram_unverified:true,physical_rxd_unverified:true}};
}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={run,interruptTasks};


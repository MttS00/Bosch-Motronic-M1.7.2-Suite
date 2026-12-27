'use strict';
// RC10 qualifies the unchanged, in-memory RC9 K-only model. No live I/O.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {buildRC9}=require('./wake_rc9');
const {run:rc9,interruptTasks9}=require('./test_wake_rc9');
const {STATE}=require('./wake_rc5');
const {auditOwnership,samplingAudit}=require('./audit_wake_rc10');
const snapshot=c=>[c.a,c.get(0xd0),c.dptr,c.get(0xa0),c.reg(0),c.reg(1),c.get(0xf0),c.bit(0x4a),c.bit(0x53),c.xdata[STATE]];
function adc(c,{phase,channel,counter,second}){c.putBit(0x91,phase);c.putBit(0xdc,0);c.putBit(0x60,0);c.putBit(0x6c,second);c.putBit(0x6d,0);c.putBit(0xff,0);c.iram[0x11]=channel;c.iram[0x7a]=channel;c.iram[0x8d]=counter;c.put(0xd9,0x6b);}
function timer(c,{toggle,mode,skip}){c.iram[0x68]=2;c.putBit(0x2f,toggle);c.putBit(0x30,mode);c.putBit(0x3f,skip);}
function context(c,{phase,counter}){c.putBit(0x21,phase);c.putBit(0x20,0);c.iram[0x4a]=2;c.iram[0x48]=counter;c.iram[0x47]=2;c.iram[0x71]=2;c.iram[0x49]=0x20;c.iram[0x4f]=0x90;}
const variants=[
 ...[{name:'001B_timer_a',toggle:0,mode:0,skip:0},{name:'001B_timer_b',toggle:0,mode:1,skip:0},{name:'001B_timer_skip',toggle:1,mode:0,skip:1}].map(v=>({...v,vector:0x1b,setup:c=>timer(c,v)})),
 ...[{name:'005B_timer_normal',phase:0,channel:0,counter:2,second:0},{name:'005B_timer_table_timeout',phase:0,channel:1,counter:1,second:0},{name:'005B_adc_wrap',phase:1,channel:0xf0,counter:2,second:1}].map(v=>({...v,vector:0x5b,setup:c=>adc(c,v),writes:v.phase?[0x400|((0x20+v.channel)&255)]:[]})),
 ...[{name:'0053_counter_only',phase:1,counter:2,ret:0x233e,delta:{0x4a:1,0x48:1,0x47:1,0x71:1}},{name:'0053_counter_reload',phase:1,counter:1,ret:0x233e,delta:{0x4a:1,0x48:4,0x47:1,0x71:1,0x4f:0xd4,0x49:0x1f},bit20:1},{name:'0053_phase_return',phase:0,counter:6,ret:0x260a,delta:{0x48:5}}].map(v=>({...v,vector:0x53,setup:c=>context(c,v)}))
];
const barriers=[
 {name:'0003_reset',vector:3,stop:0x6000,setup:c=>{c.iram[0xd1]=1;for(const a of [0xd4,0xd0,0xcf,0xce])c.iram[a]=0;}},
 {name:'001B_reset',vector:0x1b,stop:0x6000,setup:c=>{c.iram[0x68]=1;}},
 {name:'0053_stack_pivot',vector:0x53,stop:0x232b,setup:c=>{c.putBit(0x21,1);c.iram[0x4a]=2;c.putBit(0x20,1);c.iram[0x4f]=0xd4;c.iram[0x48]=1;c.iram[0x71]=2;c.putBit(0x23,1);}}
];
function sweeps(m){
 const inside=p=>m.modules.some(x=>p>=x.address&&p<x.address+x.bytes.length),stats={return_injections:0,barrier_injections:0,per_variant:{},max_return_stack_growth_from_seed:0,scenarios:0};
 for(const t of interruptTasks9(m))for(const v of variants){const base=t.setup();v.setup(base);const points=[];base.onInstruction=(_,pc)=>{if(inside(pc))points.push(pc);};const expected=t.run(base);assert(points.length);stats.scenarios++;
 for(let i=0;i<points.length;i++){const c=t.setup();v.setup(c);let n=0,fired=false;c.onInstruction=(cpu,pc)=>{if(fired||!inside(pc)||n++!==i)return;fired=true;assert.equal(pc,points[i]);const cb=cpu.onInstruction;const sp=cpu.sp,b=snapshot(cpu),start=cpu.xwrites.length;let last;cpu.onInstruction=(_,p)=>last=p;
  cpu.push(pc&255);cpu.push(pc>>8);assert.equal(cpu.run(v.vector,[pc]),pc);assert.equal(cpu.sp,sp);assert.deepEqual(snapshot(cpu),b);assert.deepEqual(cpu.xwrites.slice(start),v.writes||[]);for(const a of v.writes||[])assert.equal(cpu.xdata[a],0x6b);
  if(v.ret){assert.equal(last,v.ret);for(const [a,b] of Object.entries(v.delta))assert.equal(cpu.iram[a],b);assert.equal(cpu.bit(0x20),v.bit20||0);}cpu.onInstruction=cb;};
  assert.equal(t.run(c),expected);assert(fired);assert.equal(c.sp,base.sp);assert.deepEqual(snapshot(c),snapshot(base));const x=Buffer.from(base.xdata);for(const a of v.writes||[])x[a]=0x6b;assert.deepEqual(c.xdata,x);assert(!c.xwrites.includes(STATE)&&!c.xreads.includes(STATE));stats.return_injections++;stats.per_variant[v.name]=(stats.per_variant[v.name]||0)+1;stats.max_return_stack_growth_from_seed=Math.max(stats.max_return_stack_growth_from_seed,c.maxsp-0xd5);
 }}
 for(const t of interruptTasks9(m))for(const v of barriers){const base=t.setup(),points=[];v.setup(base);base.onInstruction=(_,pc)=>{if(inside(pc))points.push(pc);};t.run(base);assert(points.length);stats.scenarios++;
 for(let i=0;i<points.length;i++){const c=t.setup();v.setup(c);let n=0,fired=false;const STOP=Symbol('nonreturning barrier');c.onInstruction=(cpu,pc)=>{if(fired||!inside(pc)||n++!==i)return;fired=true;assert.equal(pc,points[i]);cpu.onInstruction=null;v.setup(cpu);const before=cpu.xdata[STATE];cpu.push(pc&255);cpu.push(pc>>8);assert.equal(cpu.run(v.vector,[pc,v.stop],10000),v.stop,t.name+' '+v.name+' at '+pc.toString(16));assert.equal(cpu.xdata[STATE],before);assert(!cpu.xwrites.includes(STATE)&&!cpu.xreads.includes(STATE));if(v.stop===0x6000){assert.equal(cpu.bit(0xaf),0);assert.equal(cpu.xdata[0x20c],0xaa);assert.equal(cpu.xdata[0x20b],0);}else assert.equal(cpu.code.subarray(v.stop,v.stop+3).toString('hex'),'7581d5');throw STOP;};try{t.run(c);assert.fail('expected nonreturning stock barrier');}catch(e){if(e!==STOP)throw e;}assert(fired);stats.barrier_injections++;stats.per_variant[v.name]=(stats.per_variant[v.name]||0)+1;}
 }return {...stats,scope:'forced single ISR at reached RC9 patch boundaries; selected registers/flags and exact XDATA effects; reset/pivot never resume patch; no nesting, priority, eligibility, timing or complete branch proof'};
}
async function run(dir){const m=buildRC9(dir),old=await rc9(dir),hash=crypto.createHash('sha256').update(m.image).digest('hex');return {scope:'RC10 offline qualification of unchanged RC9 K-only model, no ECU I/O or image export',model:m.report,model_sha256:hash,prior_rc9_regression:{wake:old.wake,filter:old.filter,wire:old.wire,interrupts:old.interrupts,checksum:old.checksum},complex_interrupts:sweeps(m),ownership:auditOwnership(m),sampling:samplingAudit(m),release_gates:{...old.release_gates,complex_interrupt_remaining_paths:true,unobserved_flag_transition_gap:true,sampling_timing_physical_unverified:true,physical_candidate_authorized:false}};}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={run,sweeps};

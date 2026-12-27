'use strict';
// RC9 qualification, all I/O synthetic. Only in-process image construction.
const assert=require('node:assert/strict');
const {CPU}=require('./test_handler_v02');
const {FullInput}=require('./test_wake_rc2');
const {KLineSession}=require('./kline_session_v03');
const {buildRC9}=require('./wake_rc9');
const {run:rc8}=require('./test_wake_rc8');
const {STATE}=require('./wake_rc5');
const H=require('./handler_v02');
const bits=[0,...Array.from({length:8},(_,i)=>(0x10>>i)&1),1];
const routes=[[0xb2,0xbb],[0x6616,0x661f]];
function noState(c){assert(!c.xwrites.includes(STATE));assert(!c.xreads.includes(STATE));}
function checksum(image,ok){const c=new CPU(image);c.put(0x81,0xd5);c.push(0);c.push(0xa0);c.putBit(0xc2,0);c.putBit(0x2d,0);assert.equal(c.run(0x860e,[0xa000],800000),0xa000);assert.equal(c.bit(0xd5),ok?0:1);assert.equal(c.sp,0xd5);return (c.reg(1)*256+c.reg(0)).toString(16).toUpperCase().padStart(4,'0');}
function fresh(image){const w=new FullInput(image);w.cpu.xdata[STATE]=0x6d;return w;}
function partial(image,cut){const w=fresh(image),c=w.cpu;c.invoke(0x1d8e);w.sample(1,1);w.sample(0,1);for(let n=0;n<cut;n++)for(let j=0;j<20;j++)w.sample(bits[n],1);assert.equal(c.xdata[0x81],2);assert.equal(c.bit(0x4a),0);return w;}
function suffix(w,cut){for(let n=cut;n<bits.length;n++)for(let j=0;j<20;j++)w.sample(bits[n],1);}
function sched(c){const sp=c.sp;c.push(0);c.push(0xa0);const r=c.run(0x8105,[0x8108,0xa000]);if(r===0x8108){c.pop();c.pop();}assert.equal(c.sp,sp);return r;}
function wakeTests(m){const stats={k_addresses:0,legacy_addresses:0,mixed_words:0,bad_frames:0,movement_routes:0,movement_suffix:0,flag_suffix:0,diagnostic_reset_recovery:0,unknown_decoder_guards:0,unobserved_flag_transition_witness:0,direct_context_guards:0,scheduler_abi:0};
 for(const source of ['k','legacy'])for(let n=0;n<256;n++){const w=fresh(m.image);assert.equal(w.sampledWord(n,{source}),source==='k'&&n===0x10);noState(w.cpu);stats[source==='k'?'k_addresses':'legacy_addresses']++;}
 const payload=(addr,i)=>i<20?0:i>=180?1:(addr>>(Math.floor(i/20)-1))&1;
 for(const k of [0,0x10,0x23,0xff])for(const legacy of [0,0x10,0x23,0xff]){const w=fresh(m.image);assert.equal(w.sampledWord(k,{source:'k',other:i=>i===-1?0:payload(legacy,i)}),k===0x10);noState(w.cpu);stats.mixed_words++;}
 for(const [start,stop] of [[1,1],[0,0],[1,0]]){const w=fresh(m.image);assert(!w.sampledWord(0x10,{source:'k',start,stop}));noState(w.cpu);stats.bad_frames++;}
 for(const [start,end] of routes)for(let speed=1;speed<256;speed++){const w=partial(m.image,3),c=w.cpu;c.iram[0x3b]=speed;c.putBit(0xb0,0);c.xdata[0xa040]=0x9e;c.run(0x85,[0x8f]);const sp=c.sp;assert.equal(c.run(start,[end]),end);assert.equal(c.sp,sp);assert.equal(c.xdata[0x81],1);assert.equal(c.bit(0x4a),0);noState(c);stats.movement_routes++;}
 // Interrupt a partial word at every complete-bit boundary; resume its
 // remaining suffix WITHOUT sampledWord's initialization. A new complete
 // word is required to reconnect.
 for(let cut=0;cut<10;cut++)for(const speed of [1,51,255]){const w=partial(m.image,cut),c=w.cpu;c.iram[0x3b]=speed;sched(c);assert.equal(c.xdata[0x81],1);c.iram[0x3b]=0;suffix(w,cut);assert(!c.bit(0x4a));assert(w.sampledWord(0x10));noState(c);stats.movement_suffix++;}
 for(let cut=0;cut<10;cut++)for(const flags of [1,2,3]){const w=partial(m.image,cut),c=w.cpu;c.putBit(0x4a,flags&1);c.putBit(0x53,flags&2);sched(c);assert.equal(c.xdata[0x81],1);assert.equal(c.bit(0x4a),flags&1?1:0);assert.equal(c.bit(0x53),flags&2?1:0);c.putBit(0x4a,0);c.putBit(0x53,0);suffix(w,cut);assert(!c.bit(0x4a));assert(w.sampledWord(0x10));noState(c);stats.flag_suffix++;}
 // Deliberate negative control: a flag that changes and clears entirely
 // between observations cannot be detected by the new stateless scheduler.
 {const w=partial(m.image,3),c=w.cpu;c.putBit(0x53,1);c.putBit(0x53,0);suffix(w,3);assert(c.bit(0x4a));noState(c);stats.unobserved_flag_transition_witness++;}
 for(const bank of [0,1,2,3])for(const page of [0,1,0xa0])if(bank||page){const c=new CPU(m.image);c.put(0x81,0xd5);c.put(0xd0,bank*8);c.put(0xa0,page);c.xdata[0x81]=2;c.putBit(0xb0,0);const x=Buffer.from(c.xdata);c.push(0);c.push(0xa0);assert.equal(c.run(0x80a0,[0xa000]),0xa000);assert.equal(c.sp,0xd5);assert.deepEqual(c.xdata,x);assert.equal(c.xwrites.length,0);noState(c);stats.direct_context_guards++;}
 for(const tag of [0,1,2,0xa5,0xff]){const w=fresh(m.image),c=w.cpu;c.xdata[STATE]=tag;assert(w.sampledWord(0x10));c.iram[0x3b]=0x20;c.invoke(0x0b4b);assert(!c.bit(0x4a));c.iram[0x3b]=0;assert(w.sampledWord(0x10));assert.equal(c.xdata[STATE],tag);noState(c);stats.diagnostic_reset_recovery++;}
 for(let n=0;n<256;n++)if(n!==1&&n!==2){const w=fresh(m.image),c=w.cpu;c.xdata[0x81]=n;c.xwrites=[];w.sample(0,1);assert.equal(c.bit(0x4a),0);assert.equal(c.xdata[0x81],n);noState(c);stats.unknown_decoder_guards++;}
 for(const cache of [0,1,2,3,255])for(let flags=0;flags<4;flags++)for(const speed of [0,1,255])for(let bank=0;bank<4;bank++){
  const c=new CPU(m.image);c.xdata.fill(0x6d);c.xdata[0x81]=cache;c.put(0x81,0xd5);c.put(0xd0,0x80|bank*8);c.a=0x5a;c.dptr=0x72a1;c.put(0xa0,5);c.wr(0,0x91);c.iram[0x7d]=0x44;c.iram[0x6d]=0x31;c.iram[0x3b]=speed;c.putBit(0x4a,flags&1);c.putBit(0x53,flags&2);
  const snap=()=>[c.a,c.dptr,c.get(0xd0),c.get(0xa0),c.reg(0),c.get(0xf0),c.bit(0x4a),c.bit(0x53)];const before=snap();const dest=sched(c);assert.equal(dest,flags&2?0xa000:0x8108);assert.deepEqual(snap(),before);
  const cancel=bank===0&&cache===2&&(flags!==0||speed!==0);assert.deepEqual(c.xwrites,cancel?[0x81,0x82,0x83,0x84,0x85]:[]);if(cancel)assert.deepEqual([...c.xdata.subarray(0x81,0x86)],[1,10,0,0,20]);noState(c);stats.scheduler_abi++;
 }return stats;
}
function gate(image,title,count,address,{flags=1,cache=1,mutate=()=>{}}={}){
 const c=new CPU(image);c.put(0x81,0xd5);c.dptr=0x4431;c.a=3;c.wr(0,0xa7);c.iram[0x33]=3;c.iram[0x34]=6;c.iram[0x30]=0xa7;c.putBit(0x4a,flags&1);c.putBit(0x53,flags&2);c.xdata[0x81]=cache;c.xdata[0x110]=0;c.xdata[STATE]=0x6d;
 Buffer.from([6,0x12,title,count,address>>8,address&255,3]).copy(c.xdata,0xa1);if(title===9){Buffer.from([3,0x12,9,3]).copy(c.xdata,0xa1);c.iram[0x30]=0xa4;}mutate(c);
 const result=c.run(0x8342,[0x8345,0x853b]);assert.equal(c.xwrites.length,0);assert.equal(c.sp,0xd5);noState(c);return result;
}
function gateTests(m){let titleCases=0,windowCases=0,cacheCases=0,malformed=0;
 for(let flags=0;flags<4;flags++)for(let title=0;title<256;title++){assert.equal(gate(m.image,title,2,0x36,{flags}),flags===1&&[1,9].includes(title)?0x8345:0x853b);titleCases++;}
 for(const addr of [0,0x35,0x36,0x37,0x4f,0x50,0x51,0x136,0x150,0xffff])for(let count=0;count<256;count++){assert.equal(gate(m.image,1,count,addr),((addr===0x36&&(count===2||count===11))||(addr===0x50&&count===1))?0x8345:0x853b);windowCases++;}
 for(let cache=0;cache<256;cache++){assert.equal(gate(m.image,1,11,0x36,{cache}),cache===1?0x8345:0x853b);cacheCases++;}
 for(const mutate of [c=>c.iram[0x33]=2,c=>c.iram[0x34]=5,c=>c.iram[0x30]=0xa6,c=>c.xdata[0xa1]=5,c=>c.xdata[0x110]=1,c=>c.put(0xa0,1)]){assert.equal(gate(m.image,1,11,0x36,{mutate}),0x853b);malformed++;}
 return {titleCases,windowCases,cacheCases,malformed};
}
class Adapter{constructor(model,echo){this.model=model;this.echo=echo;this.queue=[];}async writeByte(n,signal){assert(!signal.aborted);const v=this.model.tick(n);if(this.echo)this.queue.push(n);if(v!==undefined)this.queue.push(v);}async readByte(signal){assert(!signal.aborted);return this.queue.length?this.queue.shift():this.model.ecuByte();}abort(){this.queue=[];}}
async function sessions(m){let sessions=0,snapshots=0,disabledE1=0;for(const echo of [false,true]){const model=fresh(m.image);assert(model.sampledWord(0x10));const session=new KLineSession(new Adapter(model,echo),{echo});await session.initializeAfterWake();sessions++;model.cpu.iram[0x3b]=0x20;
 for(let i=0;i<128;i++){for(let j=0;j<H.RAW.length;j++)model.cpu.iram[H.RAW[j]]=(i*17+j*31)&255;const v=await session.stockSnapshot();assert.deepEqual(v.sample,Object.fromEntries(H.RAW.map(a=>['ram'+a.toString(16).toUpperCase(),model.cpu.iram[a]])));snapshots++;}
 const n=(session.counter+1)&255;model.sendBlock(Buffer.from([6,n,H.REQUEST,1,0,0,3]));const nack=model.receiveBlock();assert.equal(nack[2],0x0a);disabledE1++;assert.equal(model.cpu.xdata[STATE],0x6d);noState(model.cpu);
 }return {sessions,snapshots,disabledE1};}
function interruptTasks9(m){
 const seed=()=>{const c=new CPU(m.image);c.put(0x81,0xd5);c.dptr=0x4431;c.iram[0x7d]=0x44;c.iram[0x6d]=0x31;c.xdata[STATE]=0x6d;return c;};
 const gateSeed=flags=>{const c=seed();c.putBit(0x4a,flags);c.xdata[0x81]=1;c.xdata[0x110]=0;c.iram[0x33]=3;c.iram[0x34]=6;c.iram[0x30]=0xa7;Buffer.from([6,0x12,1,11,0,0x36,3]).copy(c.xdata,0xa1);return c;};
 const tasks=[
  {name:'idle_sample',setup:()=>{const w=fresh(m.image);w.cpu.invoke(0x1d8e);return w.cpu;},run:c=>{c.putBit(0xb0,0);c.xdata[0xa040]=0x9e;c.run(0x85,[0x8f]);c.invoke(0x1c9e);return 0xa000;}},
  {name:'partial_sample',setup:()=>partial(m.image,3).cpu,run:c=>{c.putBit(0xb0,0);c.xdata[0xa040]=0x96;c.run(0x85,[0x8f]);c.invoke(0x1c9e);return 0xa000;}},
  {name:'scheduler_speed_cancel',setup:()=>{const c=partial(m.image,3).cpu;c.iram[0x3b]=0xff;return c;},run:sched},
  {name:'scheduler_flag_cancel',setup:()=>{const c=partial(m.image,3).cpu;c.putBit(0x53,1);return c;},run:sched},
  {name:'scheduler_active',setup:()=>{const c=seed();c.xdata[0x81]=1;c.putBit(0x4a,1);c.iram[0x3b]=0xff;return c;},run:sched},
  {name:'filter_window',setup:()=>gateSeed(1),run:c=>c.run(0x8342,[0x8345,0x853b])},
  {name:'filter_reject',setup:()=>gateSeed(0),run:c=>c.run(0x8342,[0x8345,0x853b])}
 ];
 return tasks;
}
function interruptSweep(m,tasks=interruptTasks9(m)){
 const variants=[...([0x0b,0x13,0x23,0x2b,0x43,0x4b,0x63,0x6b].map(vector=>({vector,name:vector.toString(16)}))),{vector:0x5b,name:'5b_adc',adc:true}];
 const configure=(c,v)=>{if(!v.adc)return;c.putBit(0x91,1);c.putBit(0xdc,0);c.putBit(0x60,0);c.putBit(0x6c,0);c.putBit(0x6d,0);c.putBit(0xff,0);c.iram[0x11]=1;c.iram[0x7a]=1;c.iram[0x8d]=2;c.put(0xd9,0x6b);};
 const inside=p=>m.modules.some(x=>p>=x.address&&p<x.address+x.bytes.length),snap=c=>[c.a,c.get(0xd0),c.dptr,c.get(0xa0),c.reg(0),c.reg(1),c.get(0xf0),c.bit(0x4a),c.bit(0x53),c.xdata[STATE]];
 const stats={scenarios:0,injections:0,max_stack_growth_from_seed:0,per_variant:{}};
 for(const t of tasks)for(const v of variants){const base=t.setup();configure(base,v);const points=[];base.onInstruction=(_,pc)=>{if(inside(pc))points.push(pc);};const expected=t.run(base);assert(points.length);stats.scenarios++;
 for(let i=0;i<points.length;i++){const c=t.setup();configure(c,v);let n=0,fired=false;c.onInstruction=(cpu,pc)=>{if(fired||!inside(pc)||n++!==i)return;fired=true;assert.equal(pc,points[i]);const cb=cpu.onInstruction;cpu.onInstruction=null;const b=snap(cpu),sp=cpu.sp,start=cpu.xwrites.length;cpu.push(pc&255);cpu.push(pc>>8);assert.equal(cpu.run(v.vector,[pc]),pc);assert.equal(cpu.sp,sp);assert.deepEqual(snap(cpu),b);assert.deepEqual(cpu.xwrites.slice(start),v.adc?[0x421]:[]);if(v.adc)assert.equal(cpu.xdata[0x421],0x6b);cpu.onInstruction=cb;};assert.equal(t.run(c),expected);assert(fired);assert.equal(c.sp,base.sp);assert.deepEqual(snap(c),snap(base));const x=Buffer.from(base.xdata);if(v.adc)x[0x421]=0x6b;assert.deepEqual(c.xdata,x);noState(c);stats.injections++;stats.per_variant[v.name]=(stats.per_variant[v.name]||0)+1;stats.max_stack_growth_from_seed=Math.max(stats.max_stack_growth_from_seed,c.maxsp-0xd5);}
 }return {...stats,scope:'forced single stock ISR at reached new-code boundaries, selected register/flag and whole XDATA comparison, one synthetic ADC phase only; no IRQ nesting, priority, eligibility, timing or complete register/IRAM proof'};
}
async function run(dir){const m=buildRC9(dir),old=await rc8(dir),wake=wakeTests(m),filter=gateTests(m),wire=await sessions(m),sum=checksum(m.image,true),bad=Buffer.from(m.image);bad[0x4316]^=1;checksum(bad,false);
 return {scope:'RC9 standalone K-only zero-new-state offline model; default RC5/RC8 alternatives retained; no physical I/O or image export',model:m.report,prior_rc8_regression:{firmware_model:old.firmware_model,transfer_primitive_cases:old.transfer_primitive_cases,startup:old.startup,alternative_sessions:old.alternative_sessions,rc7:old.rc7_regression},wake,filter,wire,interrupts:interruptSweep(m),checksum:{value:sum,corrupt_negative_control:true},release_gates:{physical_rxd_unverified:true,physical_code_ownership_unverified:true,stock_ram_decode_unverified:true,stock_decoder_ownership_runtime_unverified:true,interrupt_nesting_and_timing_unknown:true,rc9_remaining_complex_interrupt_qualification_pending:true,unobserved_flag_transition_gap:true,physical_compatibility_unverified:true,full_original_diagnostics_intentionally_not_supported:true,physical_candidate_authorized:false}};
}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={run,interruptTasks9,wakeTests,gateTests,sessions,interruptSweep,checksum};

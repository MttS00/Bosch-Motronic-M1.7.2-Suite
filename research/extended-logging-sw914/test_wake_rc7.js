'use strict';
// RC7: offline only. Retain the RC5 image and all RC6 release gates.
const assert=require('node:assert/strict');
const {CPU,execute:handlerRegression}=require('./test_handler_v02');
const {buildRC5,STATE}=require('./wake_rc5');
const {interruptTasks}=require('./test_wake_rc5');
const {run:rc6}=require('./test_wake_rc6');
const {auditAliases}=require('./audit_alias_rc7');
const variants=[
 {name:'counter_only',phase:1,counter:2,expect:0x233e,delta:{0x4a:1,0x48:1,0x47:1,0x71:1}},
 {name:'counter_reload',phase:1,counter:1,expect:0x233e,delta:{0x4a:1,0x48:4,0x47:1,0x71:1,0x4f:0xd4,0x49:0x1f},bit20:1},
 {name:'phase_return',phase:0,counter:6,expect:0x260a,delta:{0x48:5}}
];
function configure(c,v){c.putBit(0x21,v.phase);c.putBit(0x20,0);c.iram[0x4a]=2;c.iram[0x48]=v.counter;c.iram[0x47]=2;c.iram[0x71]=2;c.iram[0x49]=0x20;c.iram[0x4f]=0x90;}
function snapshot(c){return [c.a,c.get(0xd0),c.dptr,c.get(0xa0),c.reg(0),c.reg(1),c.get(0xf0),c.bit(0x4a),c.bit(0x53),c.xdata[STATE]];}
function force(c,pc,v){const cb=c.onInstruction;const sp=c.sp,before=snapshot(c),x=Buffer.from(c.xdata),n=c.xwrites.length;let last; c.onInstruction=(_,p)=>last=p;
 c.push(pc&255);c.push(pc>>8);assert.equal(c.run(0x53,[pc]),pc);assert.equal(last,v.expect);assert.equal(c.sp,sp);assert.deepEqual(snapshot(c),before);assert.deepEqual(c.xdata,x);assert.equal(c.xwrites.length,n);
 for(const [a,b] of Object.entries(v.delta))assert.equal(c.iram[a],b,'stock counter '+Number(a).toString(16));assert.equal(c.bit(0x20),v.bit20||0);c.onInstruction=cb;
}
function sweep(m){const inside=p=>m.modules.some(x=>p>=x.address&&p<x.address+x.bytes.length);const stats={injections:0,max_stack_growth_from_seed:0,per_variant:{},scenarios:0};
 for(const t of interruptTasks(m))for(const v of variants){const base=t.setup();configure(base,v);const points=[];base.onInstruction=(_,p)=>{if(inside(p))points.push(p);};const expected=t.run(base);assert(points.length);stats.scenarios++;
 for(let i=0;i<points.length;i++){const c=t.setup();configure(c,v);let n=0,fired=false;c.onInstruction=(cpu,p)=>{if(fired||!inside(p)||n++!==i)return;fired=true;assert.equal(p,points[i]);force(cpu,p,v);};assert.equal(t.run(c),expected);assert(fired);assert.equal(c.sp,base.sp);assert.deepEqual(snapshot(c),snapshot(base));assert.deepEqual(c.xdata,base.xdata);stats.injections++;stats.per_variant[v.name]=(stats.per_variant[v.name]||0)+1;stats.max_stack_growth_from_seed=Math.max(stats.max_stack_growth_from_seed,c.maxsp-0xd5);}
 }return {...stats,scope:'forced single 0053 IRQ at reached patch boundaries; selected returning stock branches only; expected stock counter changes, selected register/flag preservation and full XDATA comparison; no timing, nesting, interrupt eligibility or whole-IRAM proof'};
}
// Verify emulator primitives newly needed by the stock paths.
function primitiveTests(){let cases=0;for(const op of [0x94,0x95,0x96,0x97])for(const l of [0,1,15,16,127,128,255])for(const r of [0,1,15,16,127,128,255])for(const ci of [0,1]){
 const code=Buffer.from([op,op===0x94?r:0x40]),c=new CPU(code);c.a=l;c.carry=ci;c.iram[0x40]=r;c.wr(0,0x40);c.wr(1,0x40);c.run(0,[op<=0x95?2:1]);
 const v=l-r-ci,signed=(l<128?l:l-256)-(r<128?r:r-256)-ci;assert.equal(c.a,v&255);assert.equal(c.carry,Number(v<0));assert.equal((c.get(0xd0)>>6)&1,Number((l&15)<(r&15)+ci));assert.equal((c.get(0xd0)>>2)&1,Number(signed<-128||signed>127));cases++;
 }for(const op of [0xc5,0xa6,0xa7]){const c=new CPU(Buffer.from([op,0x40]));c.a=0x5a;c.iram[0x40]=0xa5;c.wr(0,0x90);c.wr(1,0x91);c.run(0,[2]);if(op===0xc5){assert.equal(c.a,0xa5);assert.equal(c.iram[0x40],0x5a);}else{assert.equal(c.iram[0x90+(op&1)],0xa5);assert.equal(c.a,0x5a);}cases++;}return cases;
}
function barriers(m){const inside=p=>m.modules.some(x=>p>=x.address&&p<x.address+x.bytes.length);const variants=[
 {name:'0003_reset',vector:3,stop:0x6000,setup:c=>{c.iram[0xd1]=1;for(const a of [0xd4,0xd0,0xcf,0xce])c.iram[a]=0;}},
 {name:'0053_stack_pivot',vector:0x53,stop:0x232b,setup:c=>{c.putBit(0x21,1);c.iram[0x4a]=2;c.putBit(0x20,1);c.iram[0x4f]=0xd4;c.iram[0x48]=1;c.iram[0x71]=2;c.putBit(0x23,1);}}
 ];const counts={};for(const t of interruptTasks(m))for(const v of variants){const base=t.setup(),points=[];v.setup(base);base.onInstruction=(_,pc)=>{if(inside(pc))points.push(pc);};t.run(base);
 for(let i=0;i<points.length;i++){const c=t.setup();v.setup(c);const STOP=Symbol('stock nonreturning barrier');let index=0,fired=false;c.onInstruction=(cpu,pc)=>{if(fired||!inside(pc)||index++!==i)return;fired=true;assert.equal(pc,points[i]);cpu.onInstruction=null;const tag=cpu.xdata[STATE];cpu.push(pc&255);cpu.push(pc>>8);assert.equal(cpu.run(v.vector,[pc,v.stop],10000),v.stop);assert.equal(cpu.xdata[STATE],tag);if(v.vector===3){assert.equal(cpu.bit(0xaf),0);assert.equal(cpu.xdata[0x20c],0xaa);assert.equal(cpu.xdata[0x20b],0);}else{assert.equal(cpu.code.subarray(v.stop,v.stop+3).toString('hex'),'7581d5');}throw STOP;};try{t.run(c);assert.fail('expected forced barrier');}catch(e){if(e!==STOP)throw e;}assert(fired);counts[v.name]=(counts[v.name]||0)+1;}
 }return {counts,scope:'forced synthetic stock reset path 0003 to untouched startup 6000; 0053 stops BEFORE stock SP pivot 232B; never resumes patch; neither verifies full startup, context transition, physical timing nor remaining paths'};
}
async function run(dir){const m=buildRC5(dir),prev=await rc6(dir);const {complex_vectors_still_unqualified,partially_qualified_vector,...remaining}=prev.release_gates;return {scope:'RC7 offline qualification; no ECU I/O, no binary export, unchanged RC5 image',firmware_model:prev.firmware_model,rc6_regression:{rc5:prev.rc5_regression,complex_interrupt_005b:prev.complex_interrupt_005b,timer_interrupt_001b:prev.timer_interrupt_001b,adc_dynamic_footprint:prev.adc_dynamic_footprint},emulator_primitive_cases:primitiveTests(),handler_regression:handlerRegression(dir).stats,interrupt_0053:sweep(m),stock_barriers:barriers(m),alias_sensitivity:auditAliases(prev.ram_interprocedural),release_gates:{...remaining,complex_vector_0003_returning_paths_unqualified:true,partially_qualified_vectors:[3,0x1b,0x53],physical_ram_unverified:true,physical_rxd_unverified:true}};}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={run,sweep};

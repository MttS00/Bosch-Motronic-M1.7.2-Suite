'use strict';
const assert=require('node:assert/strict');
const {buildRC4,STATE,PENDING,ACTIVE}=require('./wake_rc4');
const {FullInput,word}=require('./test_wake_rc2');
const {CPU}=require('./test_handler_v02');
const {run:compact,gate}=require('./test_compact_v04');
const {graph,listing,mnemonic}=require('./diag_disasm');
const W=require('./wake_v04');
const {auditLocalXdata}=require('./audit_xdata_rc4');
const ROUTES=[[0x00b2,0x00bb],[0x6616,0x661f]];
function checksumRoutine(image,ok){const c=new CPU(image);c.put(0x81,0xd5);c.push(0);c.push(0xa0);c.putBit(0xc2,0);c.putBit(0x2d,0);assert.equal(c.run(0x860e,[0xa000],800000),0xa000);assert.equal(c.bit(0xd5),ok?0:1);assert.equal(c.sp,0xd5);return (c.reg(1)*256+c.reg(0)).toString(16).toUpperCase();}
function startPending(image,phase=0){const w=new FullInput(image),c=w.cpu;c.invoke(0x1d8e);w.sample(1,1);w.sample(0,1);for(let n=0;n<phase;n++)w.sample(n<20?0:((0x10>>Math.floor((n-20)/20))&1),1);assert.equal(c.xdata[STATE],PENDING);assert.equal(c.bit(0x4a),0);return w;}
function resume(w,route,speed){const c=w.cpu;c.iram[0x3b]=speed;c.xdata[0xa040]=0x9e;c.putBit(0xb0,1);assert.equal(c.run(0x0085,[0x008f]),0x008f);const sp=c.sp;assert.equal(c.run(route[0],[route[1]]),route[1]);assert.equal(c.sp,sp);return c;}
function abi(image,{state,speed,flags,bank}){
  const c=new CPU(image);c.xdata.fill(0x39);c.xdata[STATE]=state;c.put(0x81,0xd5);c.put(0xd0,0x80|bank*8);c.a=0x5a;c.dptr=0x72a1;c.put(0xa0,5);c.wr(0,0x91);c.iram[0x7d]=0x44;c.iram[0x6d]=0x31;c.iram[0x3b]=speed;c.putBit(0x4a,flags&1);c.putBit(0x53,flags&2);
  const snapshot=()=>[c.a,c.dptr,c.get(0xd0),c.get(0xa0),c.reg(0),c.get(0xf0)];const before=snapshot();c.push(0);c.push(0xa0);const exit=c.run(0x8105,[0x8108,0xa000]);assert.equal(exit,flags&2?0xa000:0x8108);assert.equal(c.sp,flags&2?0xd5:0xd7);assert.deepEqual(snapshot(),before);
  const cancel=state===PENDING&&speed!==0&&flags===0;assert.equal(c.xdata[STATE],cancel?0:state);assert.deepEqual(c.xwrites,cancel?[STATE,0x81,0x82,0x83,0x84,0x85]:[]);if(cancel)assert.deepEqual([...c.xdata.subarray(0x81,0x86)],[1,10,0,0,20]);assert.equal(c.xdata[STATE-1],0x39);assert.equal(c.xdata[STATE+1],0x39);return c.maxsp-0xd5;
}
function ramAudit(stock){
  const {seen,incoming}=graph(stock),all=[...seen.values()];
  // Count literal direct MOVX accesses with unambiguous adjacent MOV DPTR,#imm.
  // Not an alias analysis: register-computed and nonadjacent accesses stay unknown.
  const direct=new Map();let movx=0,adjacent=0,paged=0;
  for(const d of all){if(![0xe0,0xf0,0xe2,0xe3,0xf2,0xf3].includes(d.op))continue;movx++;if([0xe2,0xe3,0xf2,0xf3].includes(d.op)){paged++;continue;}
    const prev=seen.get(d.p-3),pred=incoming.get(d.p)||[];if(prev?.op!==0x90||pred.length!==1||pred[0].p!==prev.p)continue;
    adjacent++;const address=stock.readUInt16BE(prev.p+1),record=direct.get(address)||{address,read:0,write:0};record[d.op===0xe0?'read':'write']++;direct.set(address,record);
  }
  const pages={};for(const {address,read,write} of direct.values()){const hi=(address>>8).toString(16).padStart(2,'0');pages[hi]??={distinct:0,read:0,write:0};pages[hi].distinct++;pages[hi].read+=read;pages[hi].write+=write;}
  return {scope:'only adjacent DPTR-immediate MOVX with unique decoded predecessor, not a complete memory map',decoded_movx:movx,paged_movx:paged,unambiguous_adjacent_dptr_movx:adjacent,other_movx:movx-adjacent,distinct_addresses:direct.size,pages,adjacent_accesses:[...direct.values()].sort((a,b)=>a.address-b.address),virtual_state_address:STATE,virtual_state_seen:direct.has(STATE),physical_ram_allocated:false};
}
async function run(dir){const m=buildRC4(dir),{image,stock}=m;const stats={legacy_addresses:0,k_addresses:0,legacy_state_equivalence:0,raw_speed_transition_cases:0,midword_high_speed_cases:0,restart_cases:0,abi_cases:0,ambiguous_pending_filter_cases:0,ambiguous_wake_cases:0,max_modeled_stack_bytes:0};
  for(let address=0;address<256;address++){assert.deepEqual(word(image,'legacy',address),word(stock,'legacy',address));stats.legacy_addresses++;stats.legacy_state_equivalence++;const k=word(image,'k',address);assert.equal(k.accepted,address===0x10);assert.equal(k.tag,address===0x10?ACTIVE:0);stats.k_addresses++;}
  for(const route of ROUTES){for(let speed=1;speed<256;speed++){const w=startPending(image),c=resume(w,route,speed);assert.equal(c.xdata[STATE],0);assert.equal(c.bit(0x4a),0);assert.deepEqual([...c.xdata.subarray(0x81,0x86)],[1,10,0,0,20]);stats.raw_speed_transition_cases++;}
    for(const phase of [0,5,20,40,60,80,100,120,140,160,175])for(const speed of [51,100,255]){const w=startPending(image,phase),c=resume(w,route,speed);assert.equal(c.xdata[STATE],0);assert.equal(c.bit(0x4a),0);assert.deepEqual([...c.xdata.subarray(0x81,0x86)],[1,10,0,0,20]);stats.midword_high_speed_cases++;}
    for(const source of ['legacy','k']){const w=startPending(image,80),c=resume(w,route,255);c.iram[0x3b]=0;assert(w.sampledWord(0x10,{source}));assert.equal(c.xdata[STATE],source==='legacy'?0:ACTIVE);stats.restart_cases++;}
  }
  for(const state of [0,PENDING,ACTIVE,0xff])for(const speed of [0,1,50,51,255])for(let flags=0;flags<4;flags++)for(let bank=0;bank<4;bank++){stats.max_modeled_stack_bytes=Math.max(stats.max_modeled_stack_bytes,abi(image,{state,speed,flags,bank}));stats.abi_cases++;}
  for(const speed of [0,1,50,51,255])for(const flags of [1,2,3]){const w=startPending(image),c=w.cpu;c.iram[0x3b]=speed;c.putBit(0x4a,flags&1);c.putBit(0x53,flags&2);w.sample(1,1);assert.equal(c.xdata[STATE],c.bit(0x4a)||c.bit(0x53)?PENDING:0);stats.ambiguous_wake_cases++;}
  for(const title of [1,9,0x0b]){assert.equal(gate(image,title,11,0x36,PENDING),0x853b);stats.ambiguous_pending_filter_cases++;}
  const cc=await compact(dir,{...m,WakeClass:FullInput});const sum=checksumRoutine(image,true),bad=Buffer.from(image);bad[0x4316]^=1;checksumRoutine(bad,false);
  const {incoming}=graph(stock),refs=p=>(incoming.get(p)||[]).map(d=>({address:d.p,instruction:mnemonic(stock,d.p)}));return {...m.report,stats,compact_regression:cc.stats,checksum_routine:{verified:sum,corrupt_negative_control:true},scheduler_evidence:{incoming_8105:refs(0x8105),internal_path:listing(stock,0xb2,0xbb),external_path:listing(stock,0x6616,0x661f),original_entry:listing(stock,0x8105,0x810e)},ram_audit:ramAudit(stock),local_xdata_audit:auditLocalXdata(stock),release_gates:{high_speed_pending_after_tested_scheduler_paths:false,asynchronous_interrupts_unmodeled:true,physical_ram_unverified:true,physical_rxd_unverified:true,extra_code_cave_ownership_unverified:true}};
}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={run,ramAudit};


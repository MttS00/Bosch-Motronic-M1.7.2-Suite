'use strict';
// RC15 sync-only isolated hardware candidate; zero additional RAM. In-memory builder.
// Uses a bounded run-length recognizer and stock diagnostic transport.
// The physical RXD mapping and all real-time assumptions remain open.
const assert=require('node:assert/strict');
const {makeBase,offset,checksum}=require('./bench_v05');
const {graph}=require('./diag_disasm');
const {decode}=require('./audit_serial');
const W=require('./wake_v04');
const layout={wake:0x3ec2,filter:0x4525,filterPayload:0x5fd1,scheduler:0x415a};
function wake(){
 const a=new W.Asm(layout.wake);a.save();
 a.br(0x20,[0x4a],'ignore');a.br(0x20,[0x53],'ignore');
 a.e(0xe5,0xa0);a.br(0x70,[],'ignore');a.e(0xe5,0xd0,0x54,0x18);a.br(0x70,[],'ignore');
 // In the known inactive context, observed pending TX invalidates the sampled word.
 a.br(0x20,[0xac],'reject');
 a.e(0xe5,0x3b);a.br(0x70,[],'reject');
 // Original entry has copied 0080..85 to IRAM 2E..33.
 // 2F = stock idle/partial tag; 30 = run length; 31 = phase.
 a.e(0xe5,0x2f);a.br(0xb4,[1],'partial');
 a.br(0x30,[0xb0],'idle_low');a.e(0x75,0x31,1);a.jump('save_stock');
 a.label('idle_low');a.e(0xe5,0x31);a.br(0xb4,[1],'save_stock');
 a.e(0x75,0x2f,2,0x75,0x30,1,0x75,0x31,1);a.jump('save_stock');
 a.label('partial');a.br(0xb4,[2],'ignore');
 a.e(0xe5,0x30);a.br(0x60,[],'reject');
 a.e(0x75,0x68,0x32,0xe5,0x31);
 a.br(0xb4,[1],'phase2');
 // 5 low bit cells (start + data 0..3).
 a.br(0x20,[0xb0],'edge1');boundedIncrement(108);
 function boundedIncrement(max){a.e(0xe5,0x30,0xc3,0x94,max);a.br(0x50,[],'reject');a.e(0x05,0x30);a.jump('save_stock');}
 function edge(name,min,max,next){
  a.label(name);a.e(0xe5,0x30,0xc3,0x94,min);a.br(0x40,[],'reject');
  a.e(0xe5,0x30,0xc3,0x94,max+1);a.br(0x50,[],'reject');
  a.e(0x75,0x31,next,0x75,0x30,1);a.jump('save_stock');
 }
 edge('edge1',93,108,2);
 a.label('phase2');a.br(0xb4,[2],'phase3');
 a.br(0x30,[0xb0],'edge2');boundedIncrement(24);
 edge('edge2',17,24,3);
 a.label('phase3');a.br(0xb4,[3],'phase4');
 a.br(0x20,[0xb0],'edge3');boundedIncrement(66);
 edge('edge3',55,66,4);
 a.label('phase4');a.br(0xb4,[4],'reject');
 a.br(0x30,[0xb0],'reject');a.e(0xe5,0x30,0xc3,0x94,19);a.br(0x50,[],'reject');a.e(0x05,0x30,0xe5,0x30);a.br(0xb4,[19],'save_stock');
 // Only after a complete valid pattern: stock diagnostic initialization and
 // explicit cleanup tail, without any path through the 0B4B startup branch.
 a.restore();a.call(0x75a5);a.call(0x0b5b);a.jump(0x1d39);
 a.label('reject');a.restore();a.jump(0x1d64);
 a.label('save_stock');a.restore();a.jump(0x1d6e);
 a.label('ignore');a.restore();a.e(0x22);return a.finish();
}
function scheduler(){
 const a=new W.Asm(layout.scheduler);a.save();
 // Unproven context is not permitted to drive the active serial path.
 a.e(0xe5,0xd0,0x54,0x18);a.br(0x70,[],'context');
 a.read(0x81);a.br(0xb4,[2],'active');
 a.br(0x20,[0x4a],'cancel');a.br(0x20,[0x53],'cancel');a.br(0x20,[0xac],'cancel');
 a.e(0xe5,0x3b);a.br(0x60,[],'resume');
 a.label('cancel');
 a.e(0xc0,0xa0,0xe8,0xc0,0xe0,0x75,0xa0,0,0x85,0x7d,0x83,0x85,0x6d,0x82);
 a.call(0x1d8e);a.e(0xd0,0xe0,0xf8,0xd0,0xa0);
 a.br(0x20,[0x4a],'stop');a.br(0x20,[0xac],'ret');a.label('active');a.br(0x30,[0x4a],'resume');
 a.br(0x20,[0xac],'ret');
 // Only original sync/key transmission states. No key complement is
 // accepted and no identification or command handler is reachable here.
 a.br(0x20,[0x53],'stop');
 a.e(0xe5,0x3b);a.br(0x70,[],'stop');
 a.read(0x81);a.br(0xb4,[1],'stop');
 a.read(0x9b);a.br(0x70,[],'stop');
 a.read(0x9a);a.br(0x60,[],'phase0');
 a.br(0xb4,[1],'stop');a.read(0x9d);a.br(0x60,[],'resume');a.br(0xb4,[1],'stop');a.jump('resume');
 a.label('phase0');a.read(0x9d);a.br(0x70,[],'stop');a.jump('resume');
 a.label('stop');
 // Do not truncate a serial transmission with the stock TX interrupt
 // still enabled. No further scheduler traffic is allowed while waiting.
 a.br(0x20,[0xac],'ret');
 // Original serial cleanup tail, deliberately NOT 0B4B (which can
 // tail-jump to the complete stock startup when cache=01 and speed=0).
 a.restore();a.jump(0x0b5b);
 a.label('context');a.br(0x20,[0x4a],'ret');
 a.label('resume');a.restore();a.br(0x20,[0x53],'stock_ret');a.jump(0x8108);
 a.label('ret');a.restore();a.label('stock_ret');a.e(0x22);return a.finish();
}
function buildRC15(dir){
 const {stock,internal,external:base}=makeBase(dir);
 const modules=[{name:'wake',address:layout.wake,bytes:wake()},{name:'scheduler',address:layout.scheduler,bytes:scheduler()}];
 const runs=[[0x415a,0x4240],[0x4525,0x4590],[0x5fd1,0x6000],[0x3ec2,0x4000]],hooks=[{p:0x80a0,expect:'021cc9',target:layout.wake},{p:0x8342,expect:'78a3e2',target:0x853b},{p:0x8105,expect:'205305',target:layout.scheduler}];
 const {seen,incoming}=graph(stock),out=Buffer.from(base),allowed=new Set([0x1f00,0x1f01]),occupied=new Set(),starts=new Set(),placement=[],rawOperandHits=[];
 for(const m of modules){const lo=m.address,hi=lo+m.bytes.length;
  assert(runs.some(([a,b])=>lo>=a&&hi<=b));assert(stock.subarray(lo,hi).every(x=>x===255));
  assert(![...seen].some(([p,d])=>p<hi&&p+d.n>lo));assert(![...incoming.keys()].some(p=>p>=lo&&p<hi));
  for(let p=0;p<stock.length-2;p++)if([2,0x12,0x90].includes(stock[p])){const q=stock.readUInt16BE(p+1);if(q>=lo&&q<hi){const owners=[...seen.values()].filter(d=>d.p<p&&d.p+d.n>p);assert(owners.length===1&&!seen.has(p));rawOperandHits.push({at:p,target:q,owner:owners[0].p});}}
  for(let p=lo;p<hi;p++){assert(!occupied.has(p));occupied.add(p);allowed.add(offset(p));}
  m.bytes.copy(out,offset(lo));placement.push({module:m.name,code_start:lo,code_end:hi-1,bytes:m.bytes.length});
 }
 for(const h of hooks){assert.equal(stock.subarray(h.p,h.p+3).toString('hex'),h.expect);Buffer.from([2,h.target>>8,h.target&255]).copy(out,offset(h.p));for(let n=0;n<3;n++)allowed.add(offset(h.p)+n);}
 out.writeUInt16BE(checksum(out,internal),0x1f00);
 const image=Buffer.concat([internal,out.subarray(0x2000),out.subarray(0,0x2000)]);
 assert.equal(image.length,0xa000);assert(image.subarray(0,0x2000).equals(internal));assert(out.subarray(0x4316,0x431e).equals(Buffer.alloc(8,0x62)));
 for(const p of [0x21f3,0x60b0])assert(image.subarray(p,p+3).equals(stock.subarray(p,p+3)));
 for(let p=0;p<out.length;p++)if(out[p]!==base[p])assert(allowed.has(p));
 for(const m of modules)for(let p=m.address;p<m.address+m.bytes.length;){const d=decode(image,p);assert(p+d.n<=m.address+m.bytes.length);starts.add(p);p+=d.n;}
 const allowedTargets=new Set([0x1d39,0x1d64,0x1d6e,0x75a5,0x1d8e,0x853b,0x8108,0x0b5b]);
 for(const p of starts){const d=decode(image,p);assert(!['indirect','reserved'].includes(d.kind));for(const q of d.dest)assert(starts.has(q)||allowedTargets.has(q));if(d.op===0x90)assert.notEqual(image.readUInt16BE(p+1),W.MODE);}
 return {image,stock,modules,report:{scope:'bounded K-only sampled-pattern wake with widened synthetic run envelope and pre-increment caps; deferred diagnostic initialization; observed pending UART TX cancels partial wake in trusted inactive context; sync/key output only, all parsed services rejected; zero newly allocated persistent bytes, stock diagnostic RAM and stack still used; no physical ownership proof',state_bytes:0,state_address:null,code_bytes:occupied.size,capacity:runs.reduce((n,[a,b])=>n+b-a,0),placement,hook_addresses:hooks.map(x=>x.p),original_reset_hooks_unchanged:true,internal_rom_unchanged:true,injector_base_checksum:'C5B2',raw_operand_hits:rawOperandHits,physical_rxd_verified:false,physical_code_ownership_verified:false}};
}
module.exports={buildRC15};

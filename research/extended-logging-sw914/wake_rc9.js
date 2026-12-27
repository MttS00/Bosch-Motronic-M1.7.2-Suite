'use strict';
// RC9 K-only logical source, zero *additional* RAM. Never exports an image.
// Reuses the original slow-word decoder and stock diagnostic transport.
// The physical RXD mapping and all real-time assumptions remain open.
const assert=require('node:assert/strict');
const {makeBase,offset,checksum}=require('./bench_v05');
const {graph}=require('./diag_disasm');
const {decode}=require('./audit_serial');
const W=require('./wake_v04');
const layout={wake:0x415a,filter:0x4525,filterPayload:0x5fd1,scheduler:0x3ec2};
function wake(){
 const a=new W.Asm(layout.wake);a.save();
 // No fallback to legacy source. Reject active/ambiguous flags, unexpected
 // context, and nonzero raw speed. Original scheduler handles movement.
 a.br(0x20,[0x4a],'ignore');a.br(0x20,[0x53],'ignore');
 a.e(0xe5,0xa0);a.br(0x70,[],'ignore');a.e(0xe5,0xd0,0x54,0x18);a.br(0x70,[],'ignore');
 a.e(0xe5,0x3b);a.br(0x70,[],'cancel');
 a.read(0x81);a.br(0xb4,[1],'partial');a.jump('feed');a.label('partial');a.br(0xb4,[2],'ignore');a.label('feed');
 a.restore();a.br(0x20,[3],'old_one');
 const sample=()=>{a.e(0xc0,0xd0,0xa2,0xb0,0xb3,0x92,3,0xd0,0xd0);a.call(0x1cc9);};
 sample();a.e(0xc2,3,0x22);a.label('old_one');sample();a.e(0xd2,3,0x22);
 a.label('cancel');a.restore();a.call(0x1d8e);a.e(0x22);
 a.label('ignore');a.restore();a.e(0x22);return a.finish();
}
function scheduler(){
 const a=new W.Asm(layout.scheduler);a.save();a.e(0xe5,0xd0,0x54,0x18);a.br(0x70,[],'resume');
 // Only cancel a known partial stock word (81=02), never reset an
 // ordinary active session (81=01). The fixed source cannot change midword.
 a.read(0x81);a.br(0xb4,[2],'resume');a.br(0x20,[0x4a],'cancel');a.br(0x20,[0x53],'cancel');
 a.e(0xe5,0x3b);a.br(0x60,[],'resume');a.label('cancel');
 a.e(0xc0,0xa0,0xe8,0xc0,0xe0,0x75,0xa0,0,0x85,0x7d,0x83,0x85,0x6d,0x82);
 a.call(0x1d8e);a.e(0xd0,0xe0,0xf8,0xd0,0xa0);
 a.label('resume');a.restore();a.br(0x20,[0x53],'stock_ret');a.jump(0x8108);a.label('stock_ret');a.e(0x22);return a.finish();
}
function buildRC9(dir){
 const {stock,internal,external:base}=makeBase(dir);
 const modules=[{name:'wake',address:layout.wake,bytes:wake()},...W.buildMinimalFilterSplit(layout,null,true),{name:'scheduler',address:layout.scheduler,bytes:scheduler()}];
 const runs=[[0x415a,0x4240],[0x4525,0x4590],[0x5fd1,0x6000],[0x3ec2,0x4000]],hooks=[{p:0x80a0,expect:'021cc9',target:layout.wake},{p:0x8342,expect:'78a3e2',target:layout.filter},{p:0x8105,expect:'205305',target:layout.scheduler}];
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
 const allowedTargets=new Set([0x1cc9,0x1d8e,0x8345,0x853b,0x8108]);
 for(const p of starts){const d=decode(image,p);assert(!['indirect','reserved'].includes(d.kind));for(const q of d.dest)assert(starts.has(q)||allowedTargets.has(q));if(d.op===0x90)assert.notEqual(image.readUInt16BE(p+1),W.MODE);}
 return {image,stock,modules,report:{scope:'K-only logical wake and global read-only gate; zero newly allocated persistent bytes, stock diagnostic RAM and stack still used; no physical allocation or export',state_bytes:0,state_address:null,code_bytes:occupied.size,capacity:runs.reduce((n,[a,b])=>n+b-a,0),placement,hook_addresses:hooks.map(x=>x.p),original_reset_hooks_unchanged:true,internal_rom_unchanged:true,injector_base_checksum:'C5B2',raw_operand_hits:rawOperandHits,physical_rxd_verified:false,physical_code_ownership_verified:false}};
}
module.exports={buildRC9};

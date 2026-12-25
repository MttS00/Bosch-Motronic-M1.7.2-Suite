// SW914 Extended Logging 0.1: read-only static evidence, never writes firmware.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const expected = {
  external: 'defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a',
  internal: '7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62'
};
const hex = (n, width=4) => n.toString(16).toUpperCase().padStart(width,'0');
const bytes = b => [...b].map(x=>hex(x,2)).join(' ');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const sum = b => b.reduce((a,x)=>(a+x)&0xffff,0);
const LENS = [...[
 '1231121111111111','3231121111111111','3211221111111111','3211221111111111',
 '2223221111111111','2223221111111111','2223221111111111','2221232222222222',
 '2221132222222222','3221221111111111','2221112222222222','2221333333333333',
 '2221121111111111','2221131122222222','1211121111111111','1211121111111111'
].join('')].map(Number);
assert.equal(LENS.length,256);

function load(dir) {
  const e=fs.readFileSync(path.join(dir,'Original_SW914.bin'));
  const r=fs.readFileSync(path.join(dir,'ROM_0000_1FFF_VERIFIED.bin'));
  assert.equal(e.length,0x8000); assert.equal(r.length,0x2000);
  assert.equal(sha(e),expected.external); assert.equal(sha(r),expected.internal);
  assert.equal((sum(r)+sum(e.subarray(0,0x1f00))+sum(e.subarray(0x2000)))&0xffff,e.readUInt16BE(0x1f00));
  assert.equal(e.readUInt16BE(0x1f00),0xc6a2);
  return Buffer.concat([r,e.subarray(0x2000),e.subarray(0,0x2000)]);
}
function decode(c,p){
  const op=c[p], n=LENS[op], q=p+n, a=c[p+1], b=c[p+2];
  const rel=v=>q+(v<128?v:v-256);
  const direct=a*256+b;
  let dest=[q], kind='linear';
  if([0x22,0x32,0x73,0xa5].includes(op)){
    dest=[];kind=op===0x73?'indirect':op===0xa5?'reserved':'return';
  } else if(op===2||op===0x12){
    kind=op===2?'jump':'call';dest=op===2?[direct]:[direct,q];
  } else if([1,17].includes(op&31)){
    const target=((p+2)&0xf800)|((op&0xe0)<<3)|a;
    kind=(op&31)===1?'jump':'call';dest=kind==='jump'?[target]:[target,q];
  } else if(op===0x80){kind='jump';dest=[rel(a)];}
  else if([0x10,0x20,0x30,0xd5].includes(op)||(op>=0xb4&&op<=0xbf)){
    kind='conditional';dest=[rel(b),q];
  }else if([0x40,0x50,0x60,0x70].includes(op)||(op>=0xd8&&op<=0xdf)){
    kind='conditional';dest=[rel(a),q];
  }
  return {p,op,n,kind,dest};
}
function walk(c,roots){
  const seen=new Map(), incoming=new Map(), covered=new Set(), pending=[...roots];
  const unresolved=new Set();
  for(let i=0;i<pending.length;i++){
    const p=pending[i]; if(p<0||p>=c.length||seen.has(p))continue;
    const d=decode(c,p);if(p+d.n>c.length)throw Error('truncated instruction '+hex(p));
    if(d.kind==='indirect'){
      if(p===0x1db7&&bytes(c.subarray(p-9,p+1))==='E5 2E 54 07 FA 23 90 1D B8 73'){
        d.dest=Array.from({length:8},(_,j)=>0x1db8+2*j);
        assert(d.dest.every(a=>c[a]===0x80));
      }else unresolved.add(p);
    }
    seen.set(p,d);for(let j=p;j<p+d.n;j++)covered.add(j);
    for(const a of d.dest){if(!incoming.has(a))incoming.set(a,[]);incoming.get(a).push(d);pending.push(a);}
  }
  return {seen,incoming,covered,unresolved};
}
function origin(p){return p<0x2000?'internal ROM':'external EPROM';}
function offset(p){return p<0x8000?p:p-0x8000;}
function row(c,d){return {code:hex(d.p),origin:origin(d.p),file_offset:hex(offset(d.p)),bytes:bytes(c.subarray(d.p,d.p+d.n)),kind:d.kind,destinations:d.dest.map(x=>hex(x))};}
function directOperands(c,d){
  const op=d.op,a=c[d.p+1];
  if(op===0x85)return [[a,'read'],[c[d.p+2],'write']];
  if([0x05,0x15,0x42,0x43,0x52,0x53,0x62,0x63,0xc5,0xd5].includes(op))return [[a,'read/write']];
  if([0x75,0x86,0x87,0xd0,0xf5].includes(op)||(op>=0x88&&op<=0x8f))return [[a,'write']];
  if([0x25,0x35,0x45,0x55,0x65,0x95,0xb5,0xc0,0xe5,0xa6,0xa7].includes(op)||(op>=0xa8&&op<=0xaf))return [[a,'read']];
  return [];
}
function analyze(c){
  assert.equal(bytes(c.subarray(0x23,0x26)),'02 20 60');
  assert.equal(bytes(c.subarray(0x2060,0x2063)),'02 0B 68');
  assert.equal(bytes(c.subarray(0x0b68,0x0b74)),'C2 AC 75 98 90 30 4A 03 75 98 FA 32');
  const serial=walk(c,[0x23]);
  assert.deepEqual([...serial.seen.keys()].sort((a,b)=>a-b),[0x23,0xb68,0xb6a,0xb6d,0xb70,0xb73,0x2060]);
  assert.equal(serial.unresolved.size,0);
  const roots=[0,...Array.from({length:14},(_,i)=>3+8*i)].filter(p=>c[p]===2);
  const cfg=walk(c,roots), all=[...cfg.seen.values()].sort((a,b)=>a.p-b.p);
  const refs=[]; const ram=[];
  for(const d of all)for(const [a,access]of directOperands(c,d)){
    if(a===0x98||a===0x99)refs.push({...row(c,d),operand:hex(a,2),access});
    if([0x36,0x37,0x38,0x3b,0x3c,0x40,0x50].includes(a)&&access.includes('write'))ram.push({...row(c,d),operand:hex(a,2),access});
  }
  const reservations=[[0x3ec2,0x4000],[0x7fba,0x8000],[0x9d1c,0x9ee5]];
  const runs=[];
  for(let p=0x2000;p<c.length;){
    if(c[p]!==0xff){p++;continue;}
    const lo=p;while(p<c.length&&c[p]===0xff)p++;
    if(p-lo<16)continue;
    const hi=p;
    const incoming=[];
    for(const d of all)if(d.p<lo||d.p>=hi)for(const a of d.dest)if(a>=lo&&a<hi)incoming.push({from:hex(d.p),to:hex(a),kind:d.kind});
    const dptr=all.filter(d=>d.op===0x90&&c.readUInt16BE(d.p+1)>=lo&&c.readUInt16BE(d.p+1)<hi).map(d=>({from:hex(d.p),to:hex(c.readUInt16BE(d.p+1))}));
    const collisions=reservations.filter(([a,b])=>lo<b&&hi>a).map(([a,b])=>`${hex(a)}-${hex(b-1)}`);
    runs.push({code_start:hex(lo),code_end:hex(hi-1),eprom_offset:hex(offset(lo)),bytes:hi-lo,
      decoded_bytes:[...cfg.covered].filter(x=>x>=lo&&x<hi).length,incoming,dptr_immediates:dptr,mapswitch_reserved_ranges:collisions});
  }
  return {scope:'Stock static direct control flow; no hardware, execution, timing or memory-availability claim',
    firmware_sha256:expected,stock_checksum:'C6A2',serial_vector:[...serial.seen.values()].sort((a,b)=>a.p-b.p).map(d=>row(c,d)),
    serial_interrupt_incoming_to_2060:(cfg.incoming.get(0x2060)||[]).map(d=>row(c,d)),
    global_decoded_instruction_starts:cfg.seen.size,unresolved_indirect_jumps:[...cfg.unresolved].sort((a,b)=>a-b).map(x=>hex(x)),
    candidate_uart_direct_operands:refs,diagnostic_candidate_direct_ram_writes:ram,
    ff_runs_16_bytes_or_more:runs};
}
if(require.main===module){
  const dir=process.argv[2]||path.resolve(__dirname,'../../firmware/sw914');
  console.log(JSON.stringify(analyze(load(dir)),null,2));
}
module.exports={load,analyze,decode};

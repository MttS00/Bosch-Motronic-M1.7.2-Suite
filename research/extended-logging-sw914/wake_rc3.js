'use strict';
// RC3: in-memory relocation and one-byte virtual state. No binary exporter.
const assert=require('node:assert/strict');
const {decode,analyze}=require('./audit_serial');
const {graph}=require('./diag_disasm');
const {makeBase,offset,checksum}=require('./bench_v05');
const W=require('./wake_v04');
const STATE=W.MODE, PENDING=1, ACTIVE=W.TAG;
const layout={wake:0x415a,filter:0x4525,filterPayload:0x5fd1};
function wake(strictPending=false,quarantine=false){
  const a=new W.Asm(layout.wake);a.save();a.read(STATE);a.br(0xb4,[PENDING],'unlocked');
  a.br(0x20,[0x4a],strictPending?'ambiguous':'abort');a.br(0x20,[0x53],strictPending?'ambiguous':'abort');a.e(0xe5,0x3b);a.br(0x70,[],'abort');a.jump('feed');
  a.label('abort');a.write(STATE,0);a.restore();a.call(0x1d8e);a.e(0x22);
  if(strictPending){a.label('ambiguous');if(quarantine)a.write(STATE,2);a.label('hold');a.restore();a.e(0x22);}
  a.label('unlocked');if(quarantine){a.br(0xb4,[2],'normal');a.jump('hold');a.label('normal');}a.br(0x70,[],'legacy'); // retain ACTIVE or unexpected state until reset
  a.br(0x20,[0x4a],'legacy');a.br(0x20,[0x53],'legacy');a.e(0xe5,0x3b);a.br(0x70,[],'legacy');a.e(0xe5,0xa0);a.br(0x70,[],'legacy');
  a.br(0x30,[0x78],'legacy');a.br(0x20,[3],'legacy');a.br(0x20,[0xb0],'legacy');a.write(STATE,PENDING);a.jump('feed');
  a.label('legacy');a.restore();a.jump(0x1cc9);
  a.label('feed');a.restore();a.br(0x20,[3],'legacy_bit_one');
  const sample=()=>{a.e(0xc0,0xd0,0xa2,0xb0,0xb3,0x92,3,0xd0,0xd0);a.call(0x1cc9);};
  sample();a.e(0xc2,3);a.jump('post');a.label('legacy_bit_one');sample();a.e(0xd2,3);
  a.label('post');a.save();a.br(0x30,[0x4a],'not_done');a.write(STATE,ACTIVE);a.jump('return');
  a.label('not_done');a.read(0x81);a.br(0x20,[0xe0],'done');a.write(STATE,PENDING);a.jump('return');
  a.label('done');a.write(STATE,0);a.label('return');a.restore();a.e(0x22);return a.finish();
}
function reset(origin){const a=new W.Asm(origin);a.save();a.dptr(STATE);a.e(0xe4,0xf0);a.restore();a.jump(0x75a5);return a.finish();}
function buildModel(dir,options={}){
  const {stock,internal,external:base}=makeBase(dir),w=wake(options.strictPending,options.quarantine),positions={...layout,reset:layout.wake+w.length};
  const modules=[{name:'wake',address:layout.wake,bytes:w},{name:'reset',address:positions.reset,bytes:reset(positions.reset)},...W.buildMinimalFilterSplit(positions,STATE,options.globalReadOnly===true),...(options.extraModules||[])];
  const runs=[[0x415a,0x4240],[0x4525,0x4590],[0x5fd1,0x6000],...(options.extraRuns||[])],reserved=[...(options.exclusiveLogging?[]:[[0x3ec2,0x4000]]),[0x7fba,0x8000],[0x9d1c,0x9ee5]];
  const {seen,incoming}=graph(stock),out=Buffer.from(base),allowed=new Set([0x1f00,0x1f01]),placement=[],rawOperandHits=[];
  const starts=new Set(),occupied=new Set();
  for(const m of modules){const lo=m.address,hi=lo+m.bytes.length;
    assert(runs.some(([a,b])=>lo>=a&&hi<=b));assert(!reserved.some(([a,b])=>lo<b&&hi>a));
    assert(stock.subarray(lo,hi).every(x=>x===255));assert(![...seen].some(([p,d])=>p<hi&&p+d.n>lo));assert(![...incoming.keys()].some(p=>p>=lo&&p<hi));
    for(let p=0;p<stock.length-2;p++)if([2,0x12,0x90].includes(stock[p])){const q=stock.readUInt16BE(p+1);if(q>=lo&&q<hi){const owners=[...seen.values()].filter(d=>d.p<p&&d.p+d.n>p);assert(owners.length===1&&!seen.has(p),`unresolved raw reference ${p.toString(16)} -> ${q.toString(16)}`);rawOperandHits.push({at:p,target:q,owner:owners[0].p,classification:"operand of decoded instruction, not a decoded reference"});}}
    for(let p=lo;p<hi;p++){assert(!occupied.has(p));occupied.add(p);allowed.add(offset(p));}
    m.bytes.copy(out,offset(lo));placement.push({module:m.name,code_start:lo,code_end:hi-1,bytes:m.bytes.length});
  }
  for(const h of [...W.SAMPLED_HOOKS,...(options.extraHooks||[])]){assert.equal(stock.subarray(h.p,h.p+3).toString('hex'),h.expect);const t=h.address??positions[h.target];Buffer.from([h.op,t>>8,t&255]).copy(out,offset(h.p));for(let n=0;n<3;n++)allowed.add(offset(h.p)+n);}
  out.writeUInt16BE(checksum(out,internal),0x1f00);const image=Buffer.concat([internal,out.subarray(0x2000),out.subarray(0,0x2000)]);
  assert.equal(image.length,0xa000);assert(image.subarray(0,0x2000).equals(internal));assert(out.subarray(0x4316,0x431e).equals(Buffer.alloc(8,0x62)));
  let changed=0;for(let p=0;p<out.length;p++)if(out[p]!==base[p]){assert(allowed.has(p));changed++;}
  for(const m of modules)for(let p=m.address;p<m.address+m.bytes.length;){const d=decode(image,p);assert(p+d.n<=m.address+m.bytes.length);starts.add(p);p+=d.n;}
  const targets=new Set([0x1cc9,0x1d8e,0x75a5,0x8345,0x853b,...(options.extraTargets||[])]);for(const p of starts){const d=decode(image,p);assert(!['indirect','reserved'].includes(d.kind));for(const q of d.dest)assert(starts.has(q)||targets.has(q),`bad target ${p.toString(16)} -> ${q.toString(16)}`);}
  const audit=analyze(stock),pages=[...new Set([...seen.values()].filter(d=>d.op===0x75&&stock[d.p+1]===0xa0).map(d=>stock[d.p+2]))].sort((a,b)=>a-b);
  return {image,stock,modules,report:{scope:'relocated CODE model in process only, unverified virtual XDATA, no export',state_bytes:1,state_address:STATE,physical_ram_verified:false,state_values:{idle_or_legacy:0,pending:PENDING,alternate_active:ACTIVE},code_bytes:occupied.size,capacity:runs.reduce((n,[a,b])=>n+b-a,0),placement,changed_bytes_from_injector_base:changed,internal_rom_unchanged:true,injector_base_checksum:'C5B2',static:{unresolved_indirect_jumps:audit.unresolved_indirect_jumps,p2_immediate_pages:pages,virtual_state_page_observed:pages.includes(STATE>>8),raw_operand_hits:rawOperandHits,ram_aliasing_unknown:true}}};
}
module.exports={buildModel,STATE,PENDING,ACTIVE};



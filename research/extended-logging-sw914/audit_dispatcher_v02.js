// Reproducible, read-only evidence for the diagnostic dispatcher and layout.
'use strict';
const assert=require('node:assert/strict');
const {load}=require('./audit_serial');
const {graph,listing,mnemonic}=require('./diag_disasm');
const h=(n)=>n.toString(16).toUpperCase().padStart(4,'0');
function audit(c){
  const {seen,incoming}=graph(c);
  const points=[0x21c9,0x8105,0x811f,0x8133,0x8136,0x8165,0x8170,0x8176,0x81c0,0x8270,0x82a9,0x831f,0x8335,0x8342,0x8381,0x838f,0x839b,0x83a3,0x8486,0x84b5,0x853b,0x853e,0x083e,0x085a,0x08b5,0x0961,0x0970,0x080a,0x0b21];
  for(const p of points)assert(seen.has(p),`unreached ${h(p)}`);
  const dirs=[[0x21c9,0x21cc],[0x8105,0x818e],[0x818e,0x820e],[0x8270,0x8342],[0x8342,0x83a6],[0x8486,0x84c1],[0x853b,0x8544],[0x083e,0x08b5],[0x08b5,0x08d0],[0x0951,0x09a2],[0x080a,0x0812],[0x0b21,0x0b4b],[0x64e1,0x64fe],[0x640c,0x6424],[0x7252,0x730d],[0x79ab,0x79bb],[0x9548,0x9557],[0x95c5,0x95f6]];
  const layout=[[0x415a,0x4240],[0x424e,0x4290],[0x4525,0x4590],[0x5fd1,0x6000]];
  assert.equal(c.subarray(0x83a3,0x83a6).toString('hex'),'028486');
  assert.deepEqual((incoming.get(0x83a3)||[]).map(d=>d.p),[0x839e]);
  assert(!seen.has(0x83a4)&&!seen.has(0x83a5));
  const direct=[...seen.values()];
  const caves=layout.map(([a,b])=>{
    const overlaps=direct.filter(d=>d.p<b&&d.p+d.n>a).map(d=>h(d.p));
    const pointers=direct.filter(d=>d.op===0x90&&c.readUInt16BE(d.p+1)>=a&&c.readUInt16BE(d.p+1)<b).map(d=>h(d.p));
    assert(c.subarray(a,b).every(x=>x===255));assert.equal(overlaps.length,0);assert.equal(pointers.length,0);
    const nearby=direct.filter(d=>d.op===0x90&&c.readUInt16BE(d.p+1)>=a-256&&c.readUInt16BE(d.p+1)<b+256).map(d=>({source:h(d.p),value:h(c.readUInt16BE(d.p+1))}));
    return {start:h(a),end:h(b-1),bytes:b-a,decoded_overlaps:overlaps,dptr_immediate_inside:pointers,nearby_dptr_immediates:nearby};
  });
  const tables=[[0x9032,0x9033,5],[0x907a,0x907b,5],[0x918a,0x918b,4],[0x91cf,0x91d0,4]].map(([p,base,count])=>{
    assert.equal(c[p],0x73);assert.equal(c.readUInt16BE(p-2),base);
    return {jump:h(p),base:h(base),normal_loop_entry_count:count,entries:Array.from({length:count},(_,i)=>({address:h(base+2*i),instruction:mnemonic(c,base+2*i)})),status:'partial: R0-derived index; direct caller loops bound count but mask/history-dependent callers still open'};
  });
  return {scope:'stock static evidence only; no proved free memory or on-wire service assignment',
    table_4431_first_19_bytes:c.subarray(0x4431,0x4431+19).toString('hex'),
    reachable_instruction_starts:seen.size,hook_incoming:(incoming.get(0x83a3)||[]).map(d=>({from:h(d.p),instruction:mnemonic(c,d.p)})),
    routine_listings:Object.fromEntries(dirs.map(([a,b])=>[h(a),listing(c,a,b)])),caves,indirect_table_candidates:tables,
    descriptor_boundary:{flag_4240:c[0x4240],count_4241:c[0x4241],stock_pairs:Array.from({length:c[0x4241]},(_,i)=>c.readUInt16BE(0x4242+2*i).toString(16).padStart(4,'0').toUpperCase()),stock_last:'424D',clamp_count:20,potential_expanded_last:'4269',control_44c3:c[0x44c3],note:'Stock 7255 routine reads count and successive two-byte descriptors; 424E may be consumed if count is expanded. Do not assign split layout for general builds.'},
    selector_boundary:{base:'4149',last_observed:'4159',pointer_setup:'79AB',last_index_observation:'954A loads R2=0F; 954C and conditional 9554 call 0400. 95CA loads R2=08; 95D6 loads 0A; 95DD–95F3 call 0400 five times.',note:'Other computed pointers and table expansion are still unproven; contiguous candidate excludes 4240 but is not declared free.'}};
}
if(require.main===module)console.log(JSON.stringify(audit(load(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914'))),null,2));
module.exports={audit};

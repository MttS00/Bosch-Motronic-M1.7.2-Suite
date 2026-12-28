'use strict';
// Reconcile published v0.6 candidate intervals with current RC36 study.
// No firmware image creation or patch evaluation; only source/evidence reads.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hex=n=>n.toString(16).toUpperCase().padStart(4,'0'),parse=s=>parseInt(s,16);
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function audit(fw){
 const e=fs.readFileSync(path.join(fw,'Original_SW914.bin')),i=fs.readFileSync(path.join(fw,'ROM_0000_1FFF_VERIFIED.bin'));
 assert.equal(e.length,32768);assert.equal(i.length,8192);
 assert.equal(sha(e),'defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a');
 assert.equal(sha(i),'7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62');
 const stock=Buffer.concat([i,e.subarray(0x2000),e.subarray(0,0x2000)]);
 const reuse=require('./reuse-results-v03.json'),menu=require('./menu-results-v06.json');
 const {HOOK,STUB,STUB_BYTES}=require('../extended-logging-sw914/wake_rc36.js');
 const wake=require('../extended-logging-sw914/wake-hold-results-rc36.json');
 assert.equal(HOOK,0x80a0);assert.equal(STUB,0x41c0);assert.equal(STUB_BYTES.length,9);
 assert.equal(stock.subarray(HOOK,HOOK+3).toString('hex'),'021cc9');
 assert(stock.subarray(STUB,STUB+STUB_BYTES.length).every(b=>b===255));
 const maps=reuse.regions.filter(r=>!r.name.startsWith('synthetic menu')).map(r=>[r.name,parse(r.start),parse(r.end)+1]);
 maps.push(['compact menu v0.6',parse(menu.candidate_code_interval[0]),parse(menu.candidate_code_interval[1])+1]);
 const mapCaveBytes=maps.reduce((n,r)=>n+r[2]-r[1],0);assert.equal(mapCaveBytes,menu.candidate_map_total);
 assert(maps.every(r=>stock.subarray(r[1],r[2]).every(b=>b===255)));
 for(const [a,b] of [[0x379b,0x379e],[0x3b65,0x3b68]])assert.equal(stock.subarray(a,b).toString('hex'),'120400');
 const mapFootprint=[...maps,['fuel/spark hook 1',0x379b,0x379e],['fuel/spark hook 2',0x3b65,0x3b68]];
 for(const g of reuse.alias_groups){
   const b=parse(g.only_raw_big_endian_header_occurrence);mapFootprint.push(['stock pointer alias',b,b+2],['reused calibration block',parse(g.reuse),parse(g.reuse)+g.bytes]);
 }
 const rc=[['RC36 wake hook',HOOK,HOOK+3],['RC36 wake stub',STUB,STUB+STUB_BYTES.length]];
 const overlap=(a,b)=>a[1]<b[2]&&b[1]<a[2];
 assert(!mapFootprint.some(a=>rc.some(b=>overlap(a,b))));
 const restarts=wake.abandoned.filter(a=>a.speed===0);
 assert.equal(restarts.length,3);assert(restarts.every(r=>r.stock.restart&&r.patched.restart));
 assert.equal(wake.physicalTestPerformed,false);
 const ranges=r=>r.map(([name,lo,hi])=>({name,start:hex(lo),end:hex(hi-1),bytes:hi-lo}));
 return {scope:'cross-version published research intervals only; no merged image and no physical qualification',
  map_cave_bytes:mapCaveBytes,rc36_stub_bytes:STUB_BYTES.length,arithmetic_remainder_prior_1229_union:1229-mapCaveBytes-STUB_BYTES.length,
  map_candidate_code:ranges(maps),rc36_code:ranges(rc),observed_interval_overlaps:0,
  stock_original_bytes_checked:true,stock_checksum_field_shared:'external offset 1F00-1F01 (logical CODE 9F00-9F01); not evaluated for a merge',
  rc36_zero_raw_speed_abandoned_session_cases:restarts.length,rc36_both_stock_and_model_restart:true,
  physical_ram_qualified:false,merged_firmware_created:false,hardware_test_performed:false};
}
if(require.main===module)console.log(JSON.stringify(audit(process.argv[2]||path.resolve(__dirname,'../../firmware/sw914')),null,2));
module.exports={audit};

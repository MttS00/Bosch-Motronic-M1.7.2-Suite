'use strict';
// RC2 offline regression: actual ROM input latch and scheduler, synthetic pin levels.
// This script never opens a serial port or writes an EPROM image.
const assert=require('node:assert/strict');
const {load}=require('./audit_serial');
const {graph,listing,mnemonic}=require('./diag_disasm');
const {WakeBench}=require('./wake_model_v04');
const {build}=require('./bench_v05');
const W=require('./wake_v04');
class FullInput extends WakeBench {
  sample(k,legacy){
    const c=this.cpu;
    // The logical legacy input is bit 3 of XDATA A040 after XOR 9E.
    // External electrical behavior is deliberately NOT inferred from this.
    c.xdata[0xa040]=0x9e^(!legacy?8:0);
    c.putBit(0xb0,k);
    assert.equal(c.run(0x0085,[0x008f]),0x008f);
    assert.equal(c.iram[0x20],!legacy?8:0);
    c.invoke(0x1c9e);
    assert.equal(c.bit(3),+!legacy);
  }
}
function word(image,source,address,options={}){
  const w=new FullInput(image);
  const accepted=w.sampledWord(address,{source,...options});
  return {accepted,tag:w.cpu.xdata[W.MODE],legacyState:[...w.cpu.xdata.subarray(0x80,0x86)],tx:[...w.cpu.tx]};
}
function run(dir){
  const stock=load(dir),{image,modules}=W.simulatedWakeImage(stock,'sampled-rxd-stock'),old=build(dir);
  const stats={stock_legacy:0,stock_k:0,virtual_legacy:0,virtual_k:0,legacy_state_equivalence:0,mixed_source_cases:0,framing_cases:0};
  for(let address=0;address<256;address++){
    const s=word(stock,'legacy',address),v=word(image,'legacy',address);
    assert.equal(s.accepted,address===0x10);stats.stock_legacy++;
    assert.equal(v.accepted,s.accepted);assert.equal(v.tag,0);stats.virtual_legacy++;
    assert.deepEqual(v.legacyState,s.legacyState);assert.deepEqual(v.tx,s.tx);stats.legacy_state_equivalence++;
    assert.equal(word(stock,'k',address).accepted,false);stats.stock_k++;
    const k=word(image,'k',address);assert.equal(k.accepted,address===0x10);assert.equal(k.tag,address===0x10?W.TAG:0);stats.virtual_k++;
  }
  // Conflicting complete words with simultaneous start: legacy must win.
  const bits=(a,i)=>i<20?0:i>=180?1:(a>>(Math.floor(i/20)-1))&1;
  for(const [l,k] of [[0x10,0x10],[0x10,0x23],[0x23,0x10],[0x00,0x10],[0x10,0xff]]){
    const s=word(stock,'legacy',l),v=word(image,'legacy',l,{other:i=>i===-1?0:bits(k,i)});
    assert.equal(v.accepted,s.accepted);assert.equal(v.tag,0);assert.deepEqual(v.legacyState,s.legacyState);stats.mixed_source_cases++;
  }
  for(const source of ['k','legacy'])for(const [start,stop] of [[1,1],[0,0],[1,0]]){
    const v=word(image,source,0x10,{start,stop});assert(!v.accepted);assert.equal(v.tag,0);stats.framing_cases++;
  }
  const negative={legacy_at_idle:word(old.code,'legacy',0x10).accepted,k_at_idle:word(old.code,'k',0x10).accepted,legacy_services_restricted:old.report.legacy_services_restricted};
  assert.deepEqual(negative,{legacy_at_idle:false,k_at_idle:true,legacy_services_restricted:true});
  const {seen,incoming}=graph(stock);const refs=p=>(incoming.get(p)||[]).map(d=>({address:d.p,instruction:mnemonic(stock,d.p)}));
  const staticEvidence={latch:listing(stock,0x85,0x8f),wake_entry:listing(stock,0x1c9e,0x1cc9),trampoline:listing(stock,0x223b,0x223e).concat(listing(stock,0x80a0,0x80a3)),trampoline_incoming:refs(0x80a0),unresolved_indirect:[...seen].filter(([,d])=>d.kind==='indirect'&&!d.dest.length).map(([p])=>p)};
  return {scope:'offline MCS-51 subset; scheduled logical input only; no physical ECU access or firmware output',stats,negative_control_v05:negative,virtual_code_bytes:modules.reduce((n,m)=>n+m.bytes.length,0),virtual_scratch:{start:W.STAGE,end:W.LISTENER,physical_mapping_verified:false},validated_injector_base_sha256:old.report.injector_sha256,staticEvidence};
}
if(require.main===module)console.log(JSON.stringify(run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')),null,2));
module.exports={run,FullInput,word};


// Full post-wake stock scheduler and experimental handler, host-byte engine
// and synthetic adapter echo tested together. No actual serial device.
'use strict';
const assert=require('node:assert/strict');
const {load}=require('./audit_serial');
const H=require('./handler_v02');
const {CHANNELS}=require('./snapshot');
const {BenchModel}=require('./serial_session_v03');
const {KLineSession}=require('./kline_session_v03');
class ModelAdapter {
  constructor(image,echo){this.model=new BenchModel(image);this.echo=echo;this.queue=[];this.aborted=false;this.reads=0;this.writes=0;this.mutate=null;}
  async writeByte(value,signal){assert(!this.aborted&&!signal.aborted);this.writes++;const v=this.model.tick(value);if(this.echo)this.queue.push({value,kind:'echo'});if(v!==undefined)this.queue.push({value:v,kind:'ecu'});}
  async readByte(signal){assert(!this.aborted&&!signal.aborted);this.reads++;const item=this.queue.length?this.queue.shift():{value:this.model.ecuByte(),kind:'ecu'};return this.mutate?this.mutate(item,this):item.value;}
  abort(){this.aborted=true;this.queue.length=0;}
}
const cave={gate:0x415a,builder:0x41b1,crc:0x41f3,tail:0x4222};
async function run(dir){
  const stock=load(dir),patched=H.simulatedImage(stock,cave).image;
  const stats={stock_initializations:0,experimental_initializations:0,stock_pair_reads:0,stock_trace_equivalences:0,extended_snapshots:0,echo_modes:2,counter_wraps:0,sequence_wraps:0,negative_cases:0,modeled_snapshot_bytes:null,maximum_modeled_ticks:0};
  for(const echo of [false,true]){
    const orig=new ModelAdapter(stock,echo),mod=new ModelAdapter(patched,echo);
    const os=new KLineSession(orig,{echo}),ms=new KLineSession(mod,{echo,experimental:true});
    assert.deepEqual(await os.initializeAfterWake(),await ms.initializeAfterWake());stats.stock_initializations++;stats.experimental_initializations++;
    assert.equal(os.counter,11);assert.deepEqual(orig.model.events,mod.model.events);stats.stock_trace_equivalences++;
    for(let i=0;i<16;i++){
      for(const a of [orig,mod]){a.model.cpu.iram[0x36]=i;a.model.cpu.iram[0x37]=255-i;}
      assert.deepEqual(await os.readStockPair(),{ram36:i,ram37:255-i});assert.deepEqual(await ms.readStockPair(),{ram36:i,ram37:255-i});
      stats.stock_pair_reads+=2;assert.deepEqual(orig.model.events,mod.model.events);stats.stock_trace_equivalences++;
    }
    await assert.rejects(os.snapshot(0),/experimental service disabled/);assert.equal(os.state,'ready');stats.negative_cases++;
    let prevSeq=65519;
    for(let i=0;i<256;i++){
      const seq=(65520+i)&65535,old=ms.counter,begin=mod.model.events.length,ticks=mod.model.ticks;
      H.RAW.forEach((address,j)=>{mod.model.cpu.iram[address]=(i*19+j*37)&255;});
      const sample=Object.fromEntries(CHANNELS.map((n,j)=>[n,mod.model.cpu.iram[H.RAW[j]]]));
      const x=await ms.snapshot(seq);assert.deepEqual(x.sample,sample);assert.equal(x.sequence,seq);assert.equal(ms.counter,(old+4)&255);
      assert.equal(mod.model.cpu.state.service,3);assert.equal(mod.model.cpu.sp,0xd5);
      if(ms.counter<old)stats.counter_wraps++;if(seq<prevSeq)stats.sequence_wraps++;prevSeq=seq;
      const eventCount=mod.model.events.length-begin;assert.equal(eventCount,62);stats.modeled_snapshot_bytes=eventCount;
      stats.maximum_modeled_ticks=Math.max(stats.maximum_modeled_ticks,mod.model.ticks-ticks);stats.extended_snapshots++;
    }
  }
  async function fault({echo=false,initialize=true,mutate,execute,pattern}){
    const a=new ModelAdapter(patched,echo),s=new KLineSession(a,{echo,experimental:true,timeoutMs:100});
    if(initialize)await s.initializeAfterWake();a.mutate=mutate;
    await assert.rejects(execute(s),pattern);assert.equal(s.state,'failed');assert(a.aborted);const writes=a.writes;
    await assert.rejects(s.snapshot(0),/session state/);assert.equal(a.writes,writes);stats.negative_cases++;
  }
  await fault({initialize:false,mutate:x=>x.value^1,execute:s=>s.initializeAfterWake(),pattern:/sync\/key/});
  await fault({echo:true,mutate:x=>x.kind==='echo'?x.value^1:x.value,execute:s=>s.snapshot(1),pattern:/local echo/});
  await fault({mutate:x=>x.value^1,execute:s=>s.snapshot(1),pattern:/remote complement/});
  for(const [which,value,pattern] of [[7,0x20,/length out of range/],[8,0x00,/incoming counter/],[9,0x00,/CRC|response service|timed out|terminator/]]){
    let n=0;await fault({mutate:x=>++n===which?value:x.value,execute:s=>s.snapshot(1),pattern});
  }
  // Corrupt a remote payload byte after receipt but before acknowledgement.
  // The actual ECU refuses its wrong complement; the host must abort rather
  // than retry/send a new command. The timeout is synthetic scheduler ticks.
  let readCount=0;await fault({mutate:x=>++readCount===13?x.value^1:x.value,execute:s=>s.snapshot(1),pattern:/CPU model timed out|remote complement|CRC|counter|terminator|service/});
  // Backend wall-clock timeout/abort (not an ECU timing measurement).
  const frozen={writes:0,aborted:false,async writeByte(){this.writes++;},readByte(){return new Promise(()=>{});},abort(){this.aborted=true;}};
  const dead=new KLineSession(frozen,{echo:false,timeoutMs:5});await assert.rejects(dead.initializeAfterWake(),/deadline/);assert(frozen.aborted);assert.equal(dead.state,'failed');stats.negative_cases++;
  const a=new ModelAdapter(patched,false),s=new KLineSession(a,{echo:false,experimental:true});await s.initializeAfterWake();
  const active=s.snapshot(1);await assert.rejects(s.snapshot(2),/overlapping/);await active;assert.equal(s.state,'ready');stats.negative_cases++;
  return {scope:'synthetic UART byte events executing original MCS-51 scheduler after wake; no line, timing or physical ECU validation',stats,minimum_wire_bytes:{request:13,reply:35,host_ack:7,ecu_ready:7,total:62}};
}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={ModelAdapter,run};

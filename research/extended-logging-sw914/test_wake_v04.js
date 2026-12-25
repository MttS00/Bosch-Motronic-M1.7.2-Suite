'use strict';
const assert=require('node:assert/strict');
const {load}=require('./audit_serial');
const {CPU}=require('./test_handler_v02');
const {BenchModel}=require('./serial_session_v03');
const {KLineSession}=require('./kline_session_v03');
const {CHANNELS}=require('./snapshot');
const H=require('./handler_v02'),W=require('./wake_v04');
const {WakeCPU,WakeBench}=require('./wake_model_v04');
class Adapter{
  constructor(model,echo){this.model=model;this.echo=echo;this.queue=[];this.aborted=false;}
  async writeByte(n,signal){assert(!this.aborted&&!signal.aborted);const v=this.model.tick(n);if(this.echo)this.queue.push(n);if(v!==undefined)this.queue.push(v);}
  async readByte(signal){assert(!this.aborted&&!signal.aborted);return this.queue.length?this.queue.shift():this.model.ecuByte();}
  abort(){this.aborted=true;this.queue=[];}
}
function directGate(image,profile,stage,n,mark=true,mutate=()=>{}){
  const u=new WakeCPU(image);u.iram[0x3b]=0;u.xdata[W.STAGE]=stage;u.xdata[W.TIMER]=W.TTL;u.put(0xd0,0);u.put(0xa0,1);u.wr(0,0x10);u.a=0;
  const low=profile==='low-rate-listener';u.put(0x87,low?0x80:0);u.put(0x98,(low?0xd0:0x90)|1|(mark?4:0));u.xdata[W.LISTENER]=low?1:0;u.sfr[0x19]=n;mutate(u);
  const pre={a:u.a,sp:u.sp,psw:u.get(0xd0),dptr:u.dptr,b:u.get(0xf0),p2:u.get(0xa0),r0:u.reg(0),xdata:Buffer.from(u.xdata)};
  u.xwrites=[];const exit=u.run(0x747d,[0x7480,0x7493,0x0b42]);return {u,pre,exit};
}
function checkFallback({u,pre,exit}){
  assert.equal(exit,0x7480);assert.equal(u.a,pre.a);assert.equal(u.sp,pre.sp);assert.equal(u.get(0xd0),pre.psw);assert.equal(u.dptr,pre.dptr);assert.equal(u.get(0xf0),pre.b);assert.equal(u.get(0xa0),pre.p2);assert.equal(u.reg(0),pre.r0);
  assert(u.xdata.subarray(0,W.STAGE).equals(pre.xdata.subarray(0,W.STAGE)));assert(u.xdata.subarray(W.LISTENER+1).equals(pre.xdata.subarray(W.LISTENER+1)));
}
function filterCPU(image,service,tag,mutate=()=>{}){
  const c=new CPU(image);c.put(0x81,0xd5);c.dptr=0x4431;c.a=3;c.wr(0,0xa7);c.iram[0x33]=3;c.iram[0x34]=6;c.iram[0x30]=0xa7;
  c.xdata[W.MODE]=tag;c.xdata[0x110]=0;Buffer.from([6,0x12,service,service===1?2:1,0,0x36,3]).copy(c.xdata,0xa1);if(service===9){Buffer.from([3,0x12,9,3]).copy(c.xdata,0xa1);c.iram[0x30]=0xa4;}mutate(c);return c;
}
async function run(dir){const stock=load(dir);const profiles=['stock-listener','low-rate-listener','sampled-rxd'];
  const stats={byte_mutations:0,wrong_mark:0,idle_guard_rejects:0,token_timeout_cases:0,token_successes:0,sampled_addresses:0,sampled_bad_framing:0,source_arbitration:0,source_abort:0,filter_all_titles:0,filter_invalid_payloads:0,stock_dispatch_abi:0,reset_paths:0,legacy_trace_equivalences:0,full_custom_sessions:0,fixed_pair_reads:0,extended_snapshots:0,full_session_rejections:0,max_modeled_stack_bytes:0};const sizes={};
  for(const profile of profiles){const {image,modules}=W.simulatedWakeImage(stock,profile);sizes[profile]={modules:modules.map(m=>({name:m.name,bytes:m.bytes.length})),total:modules.reduce((n,m)=>n+m.bytes.length,0)};
    if(profile!=='sampled-rxd'){
      for(let pos=0;pos<W.TOKEN.length;pos++){
        for(let v=0;v<256;v++)if(v!==W.TOKEN[pos]){checkFallback(directGate(image,profile,pos,v));stats.byte_mutations++;}
        checkFallback(directGate(image,profile,pos,W.TOKEN[pos],false));stats.wrong_mark++;
      }
      for(const mutate of [u=>u.iram[0x3b]=1,u=>u.a=2,u=>u.putBit(0x4a,1),u=>u.putBit(0x53,1),u=>u.put(0xd0,8),u=>u.put(0xa0,2),u=>u.wr(0,0x11),u=>u.xdata[W.MODE]=W.TAG,u=>u.xdata[W.TIMER]=0]){
        const x=directGate(image,profile,3,W.TOKEN[3],true,mutate);checkFallback(x);stats.idle_guard_rejects++;
      }
      const b=new WakeBench(image);b.tick();b.tick(W.TOKEN[0]);for(let i=0;i<W.TTL;i++)b.tick();assert.equal(b.cpu.wakeState.stage,0);for(const v of W.TOKEN.slice(1))b.tick(v);assert.equal(b.cpu.bit(0x4a),0);stats.token_timeout_cases++;
      const good=new WakeBench(image);good.sendWake();stats.token_successes++;
      // Low-rate listener must only switch on a quiet eligible UART, and
      // leave it when the raw speed guard fails without RX pending.
      if(profile==='low-rate-listener'){const w=new WakeBench(image);w.tick();assert.equal(w.cpu.get(0x98),0xd0);assert.equal(w.cpu.get(0x87),0x80);w.cpu.iram[0x3b]=1;w.tick();assert.equal(w.cpu.get(0x98),0x90);assert.equal(w.cpu.get(0x87),0);stats.idle_guard_rejects++;}
    }else{
      for(let address=0;address<256;address++){const w=new WakeBench(image);assert.equal(w.sampledWord(address),address===0x10);assert.equal(w.cpu.xdata[W.MODE],address===0x10?W.TAG:0);stats.sampled_addresses++;}
      for(const [start,stop] of [[1,1],[0,0],[1,0]]){const w=new WakeBench(image);assert(!w.sampledWord(0x10,{start,stop}));stats.sampled_bad_framing++;}
      // Legacy start takes priority when both start low; later K-line
      // changes cannot take over an already selected legacy source.
      for(const other of [i=>i===-1?0:1,i=>i===-1?0:(i&1)]){const w=new WakeBench(image);assert(w.sampledWord(0x10,{source:'legacy',other}));assert.equal(w.cpu.xdata[W.MODE],0);stats.source_arbitration++;}
      const lock=new WakeBench(image);assert(lock.sampledWord(0x10,{source:'k',other:i=>i===-1?1:(i&1)}));assert.equal(lock.cpu.xdata[W.MODE],W.TAG);stats.source_arbitration++;
      const abort=new WakeBench(image);abort.cpu.invoke(0x1d8e);abort.sample(0,1);assert.equal(abort.cpu.xdata[W.STAGE],1);abort.cpu.iram[0x3b]=1;abort.sample(0,1);assert.equal(abort.cpu.xdata[W.STAGE],0);assert.equal(abort.cpu.bit(0x4a),0);stats.source_abort++;
    }
    // At the pre-dispatch hook, all original service titles must retain
    // the original ABI for native ADS; no stock service is executed here.
    for(let v=0;v<256;v++){
      const s=filterCPU(stock,v,0),m=filterCPU(image,v,0);assert.equal(s.run(0x8342,[0x8345]),0x8345);assert.equal(m.run(0x8342,[0x8345]),0x8345);
      assert.equal(s.a,m.a);assert.equal(s.reg(0),m.reg(0));assert.equal(s.get(0xd0),m.get(0xd0));assert.equal(s.dptr,m.dptr);assert.equal(s.sp,m.sp);assert.deepEqual(s.xdata,m.xdata);stats.stock_dispatch_abi++;
      const k=filterCPU(image,v,W.TAG);const allowed=[1,9,H.REQUEST].includes(v);assert.equal(k.run(0x8342,[0x8345,0x853b]),allowed?0x8345:0x853b,`title ${v}`);assert.equal(k.xwrites.length,0);stats.filter_all_titles++;
    }
    for(const [service,mutation] of [[1,c=>c.xdata[0xa4]=1],[1,c=>c.xdata[0xa5]=1],[1,c=>c.xdata[0xa6]=0x37],[1,c=>c.iram[0x33]=2],[1,c=>c.xdata[0xa1]=5],[9,c=>c.xdata[0xa1]=4],[9,c=>c.iram[0x30]=0xa5],[H.REQUEST,c=>c.xdata[0xa4]=2],[H.REQUEST,c=>c.iram[0x34]=5],[H.REQUEST,c=>c.xdata[0x110]=1],[H.REQUEST,c=>c.xdata[W.MODE]=0x99]]){const k=filterCPU(image,service,W.TAG,mutation);assert.equal(k.run(0x8342,[0x8345,0x853b]),0x853b);assert.equal(k.xwrites.length,0);stats.filter_invalid_payloads++;}
    // Diagnostic reset and startup must clear the virtual state. Startup
    // LCALL runs to the next original instruction, not the complete ECU boot.
    const r=new WakeCPU(image);r.xdata.fill(0xa5,W.STAGE,W.LISTENER+1);r.iram[0x3b]=1;r.invoke(0x0b4b);assert(r.xdata.subarray(W.STAGE,W.LISTENER+1).equals(Buffer.alloc(4)));stats.reset_paths++;
    r.xdata.fill(0x5a,W.STAGE,W.LISTENER+1);assert.equal(r.run(0x60b0,[0x60b3]),0x60b3);assert(r.xdata.subarray(W.STAGE,W.LISTENER+1).equals(Buffer.alloc(4)));stats.reset_paths++;
    for(const echo of [false,true]){
      const orig=new Adapter(new BenchModel(stock),echo),legacy=new Adapter(new BenchModel(image),echo);
      const os=new KLineSession(orig,{echo}),ls=new KLineSession(legacy,{echo});assert.deepEqual(await os.initializeAfterWake(),await ls.initializeAfterWake());assert.deepEqual(orig.model.events,legacy.model.events);stats.legacy_trace_equivalences++;
      assert.deepEqual(await os.readStockPair(),await ls.readStockPair());assert.deepEqual(orig.model.events,legacy.model.events);stats.legacy_trace_equivalences++;
      const model=new WakeBench(image);if(profile==='sampled-rxd'){assert(model.sampledWord(0x10));}else model.sendWake();
      const a=new Adapter(model,echo),s=new KLineSession(a,{echo,experimental:true});await s.initializeAfterWake();stats.full_custom_sessions++;
      // Model engine start after the wake; no stock control algorithm runs.
      model.cpu.iram[0x3b]=0x20;
      for(let i=0;i<8;i++){model.cpu.iram[0x36]=i;model.cpu.iram[0x37]=255-i;assert.deepEqual(await s.readStockPair(),{ram36:i,ram37:255-i});stats.fixed_pair_reads++;}
      for(let i=0;i<128;i++){const seq=(65500+i)&65535;H.RAW.forEach((v,j)=>{model.cpu.iram[v]=(i*17+j*31)&255;});const data=await s.snapshot(seq);assert.deepEqual(data.sample,Object.fromEntries(CHANNELS.map((n,j)=>[n,model.cpu.iram[H.RAW[j]]])));assert.equal(data.sequence,seq);assert.equal(model.cpu.xdata[W.MODE],W.TAG);stats.extended_snapshots++;}
      // Execute a few forbidden service headers through the full stock
      // parser ONLY in the synthetic model; expect stock NACK, never a
      // write/actuator path. Do not send these blocks to a real ECU.
      let counter=s.counter;
      for(const denied of [2,3,4,0x0b]){const n=(counter+1)&255;model.sendBlock(Buffer.from([3,n,denied,3]));const nack=model.receiveBlock();assert.equal(nack[2],0x0a);assert.equal(nack[1],(n+1)&255);const ac=(n+2)&255;model.sendBlock(Buffer.from([3,ac,9,3]));const ready=model.receiveBlock();assert.equal(ready[2],9);counter=ready[1];stats.full_session_rejections++;}
      stats.max_modeled_stack_bytes=Math.max(stats.max_modeled_stack_bytes,model.cpu.maxsp-0xd5);
      model.resetStock();assert(model.cpu.stableWake(0x10));assert.equal(model.cpu.xdata[W.MODE],0);stats.reset_paths++;
    }
  }
  return {scope:'virtual CODE/XDATA and logical byte/pin samples only; no physical allocation, actual UART, timing or ECU access',stats,sizes,virtual_scratch_bytes:4};
}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={run};

// Test the *relocated* 32 KiB bench image, not the virtual v0.4 addresses.
'use strict';
const assert=require('node:assert/strict');
const {build,checksum}=require('./bench_v05');
const {CPU}=require('./test_handler_v02');
const {WakeBench}=require('./wake_model_v04');
const {BenchModel}=require('./serial_session_v03');
const {KLineSession}=require('./kline_session_v03');
const {RAW,REQUEST}=require('./handler_v02');
class FullWakeBench extends WakeBench{
  sample(k,legacy){
    const c=this.cpu;c.putBit(3,!legacy);c.putBit(0xb0,k);
    // Actual stock entry, including 0686 state copy and 1DA2 decoder.
    // Logical sample scheduling only; no ISR timing or electrical model.
    c.invoke(0x1c9e);assert.equal(c.bit(3),+!legacy);
  }
}
class Adapter{
  constructor(model,echo){this.model=model;this.echo=echo;this.queue=[];}
  async writeByte(n,signal){assert(!signal.aborted);const v=this.model.tick(n);if(this.echo)this.queue.push(n);if(v!==undefined)this.queue.push(v);}
  async readByte(signal){assert(!signal.aborted);return this.queue.length?this.queue.shift():this.model.ecuByte();}
  abort(){this.queue=[];}
}
function gate(code,title,count,address,mutate=()=>{}){
  const c=new CPU(code);c.put(0x81,0xd5);c.dptr=0x4431;c.a=3;c.iram[0x33]=3;c.iram[0x34]=6;c.iram[0x30]=0xa7;c.wr(0,0xa7);
  c.xdata[0x110]=0;Buffer.from([6,0x12,title,count,address>>8,address&255,3]).copy(c.xdata,0xa1);
  if(title===9){Buffer.from([3,0x12,9,3]).copy(c.xdata,0xa1);c.iram[0x30]=0xa4;c.wr(0,0xa4);}mutate(c);
  const sp=c.sp,dptr=c.dptr,psw=c.get(0xd0),r0=c.reg(0),b=c.get(0xf0);const exit=c.run(0x8342,[0x8345,0x853b]);
  assert.equal(c.xwrites.length,0);assert.equal(c.sp,sp);assert.equal(c.dptr,dptr);assert.equal(c.get(0xf0),b);
  if(exit===0x8345){assert.equal(c.a,title);assert.equal(c.reg(0),0xa3);assert.equal(c.get(0xd0)&0xfe,psw&0xfe);}
  else{assert.equal(c.a,3);assert.equal(c.get(0xd0),psw);assert.equal(c.reg(0),c.iram[0x30]);}
  return exit;
}
function originalChecksum(code,ok){
  const c=new CPU(code);c.put(0x81,0xd5);c.push(0);c.push(0xa0);c.putBit(0xc2,0);c.putBit(0x2d,0);
  assert.equal(c.run(0x860e,[0xa000],800000),0xa000);assert.equal(c.bit(0xd5),ok?0:1);assert.equal(c.sp,0xd5);return {steps:c.steps,computed:(c.reg(1)*256+c.reg(0)).toString(16).toUpperCase()};
}
function deny(model,counter,title,data=[]){
  const n=(counter+1)&255;model.sendBlock(Buffer.from([3+data.length,n,title,...data,3]));const nack=model.receiveBlock();assert.equal(nack[2],0x0a);assert.equal(nack[1],(n+1)&255);
  const ac=(n+2)&255;model.sendBlock(Buffer.from([3,ac,9,3]));const ready=model.receiveBlock();assert.equal(ready[2],9);return ready[1];
}
async function run(dir,inj){
  const b=build(dir,inj);const stats={full_wake_addresses:0,bad_framing:0,source_only_cases:0,stock_speed_fallback_cases:0,service_titles:0,fixed_window_count_cases:0,high_address_cases:0,length_cursor_cases:0,invalid_parser_cases:0,full_custom_sessions:0,stock_ready_trace_equivalences:0,compact_snapshots:0,wire_event_checks:0,full_session_nacks:0,max_modeled_stack_bytes:0};
  const checkStock=originalChecksum(b.stock,true),checkBench=originalChecksum(b.code,true);
  const corrupt=Buffer.from(b.code);corrupt[0x4316]^=1;const checkCorrupt=originalChecksum(corrupt,false);
  assert.equal(checkBench.computed,b.report.checksum);
  assert.equal(checksum(b.out,b.internal),b.out.readUInt16BE(0x1f00));
  for(let address=0;address<256;address++){const w=new FullWakeBench(b.code);assert.equal(w.sampledWord(address),address===0x10);stats.full_wake_addresses++;stats.max_modeled_stack_bytes=Math.max(stats.max_modeled_stack_bytes,w.cpu.maxsp-0xd5);}
  for(const [start,stop] of [[1,1],[0,0],[1,0]]){const w=new FullWakeBench(b.code);assert(!w.sampledWord(0x10,{start,stop}));stats.bad_framing++;}
  for(const source of ['k','legacy']){const w=new FullWakeBench(b.code);assert.equal(w.sampledWord(0x10,{source}),source==='k');stats.source_only_cases++;}
  for(const source of ['k','legacy']){const w=new FullWakeBench(b.code);w.cpu.iram[0x3b]=0x20;assert.equal(w.sampledWord(0x10,{source}),source==='legacy');stats.stock_speed_fallback_cases++;}
  for(let t=0;t<256;t++){assert.equal(gate(b.code,t,11,0x36),[1,9].includes(t)?0x8345:0x853b);stats.service_titles++;}
  for(const addr of [0,0x35,0x36,0x37,0x4f,0x50,0x51,0x136,0x150,0xffff])for(let n=0;n<256;n++){const ok=addr===0x36&&n===11||addr===0x50&&n===1;assert.equal(gate(b.code,1,n,addr),ok?0x8345:0x853b);stats.fixed_window_count_cases++;}
  for(let high=0;high<256;high++)for(const [low,count] of [[0x36,11],[0x50,1]]){assert.equal(gate(b.code,1,count,(high<<8)|low),high===0?0x8345:0x853b);stats.high_address_cases++;}
  for(let len=0;len<256;len++)for(const title of [1,9]){assert.equal(gate(b.code,title,11,0x36,c=>c.xdata[0xa1]=len),len===(title===1?6:3)?0x8345:0x853b);stats.length_cursor_cases++;}
  for(const mutate of [c=>c.iram[0x33]=2,c=>c.iram[0x34]=5,c=>c.iram[0x30]=0xa6,c=>c.xdata[0x110]=1,c=>c.put(0xa0,1)]){assert.equal(gate(b.code,1,11,0x36,mutate),0x853b);stats.invalid_parser_cases++;}
  for(const echo of [false,true]){
    const model=new FullWakeBench(b.code);assert(model.sampledWord(0x10));const s=new KLineSession(new Adapter(model,echo),{echo});
    const orig=new Adapter(new BenchModel(b.stock),echo),os=new KLineSession(orig,{echo});
    assert.deepEqual(await s.initializeAfterWake(),await os.initializeAfterWake());assert.deepEqual(model.events,orig.model.events);stats.stock_ready_trace_equivalences++;stats.full_custom_sessions++;
    for(let i=0;i<128;i++){for(let j=0;j<RAW.length;j++)model.cpu.iram[RAW[j]]=(i*17+j*31)&255;const start=model.events.length;
      const snap=await s.stockSnapshot();assert.deepEqual(snap,{sample:{ram36:model.cpu.iram[0x36],ram37:model.cpu.iram[0x37],ram38:model.cpu.iram[0x38],ram3B:model.cpu.iram[0x3b],ram3C:model.cpu.iram[0x3c],ram40:model.cpu.iram[0x40],ram50:model.cpu.iram[0x50]},source:'two_stock_reads',atomic:false,ecuCrc:false,ecuSequence:false});stats.compact_snapshots++;
      assert.equal(model.events.length-start,92);stats.wire_event_checks++;
    }
    let counter=s.counter;
    for(const [title,data] of [[2,[]],[3,[]],[4,[]],[0x0b,[]],[REQUEST,[1,0,0]],[1,[2,0,0x36]],[1,[11,1,0x36]],[1,[1,0,0x51]]]){counter=deny(model,counter,title,data);stats.full_session_nacks++;}
    stats.max_modeled_stack_bytes=Math.max(stats.max_modeled_stack_bytes,model.cpu.maxsp-0xd5);
  }
  return {...b.report,stats,stock_checksum_routine:{stock:checkStock,bench:checkBench,corrupted_negative_control:checkCorrupt},wire_bytes_per_snapshot:92,notes:'CPU subset model only; no asynchronous interrupt nesting, analog input or physical serial timing modeled.'};
}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914'),process.argv[3]).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={run};

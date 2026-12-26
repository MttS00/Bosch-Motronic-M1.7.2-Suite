'use strict';
const assert=require('node:assert/strict');
const {load}=require('./audit_serial');
const {CPU}=require('./test_handler_v02');
const {WakeBench}=require('./wake_model_v04');
const {KLineSession}=require('./kline_session_v03');
const {BenchModel}=require('./serial_session_v03');
const W=require('./wake_v04'),H=require('./handler_v02');
class Adapter{
  constructor(model,echo){this.model=model;this.echo=echo;this.queue=[];}
  async writeByte(n,signal){assert(!signal.aborted);const v=this.model.tick(n);if(this.echo)this.queue.push(n);if(v!==undefined)this.queue.push(v);}
  async readByte(signal){assert(!signal.aborted);return this.queue.length?this.queue.shift():this.model.ecuByte();}
  abort(){this.queue=[];}
}
function gate(image,title,count,address,tag=W.TAG,mutate=()=>{}){
  const c=new CPU(image);c.put(0x81,0xd5);c.dptr=0x4431;c.a=3;c.wr(0,0xa7);c.iram[0x33]=3;c.iram[0x34]=6;c.iram[0x30]=0xa7;
  c.xdata[W.MODE]=tag;c.xdata[0x110]=0;Buffer.from([6,0x12,title,count,address>>8,address&255,3]).copy(c.xdata,0xa1);
  if(title===9){Buffer.from([3,0x12,9,3]).copy(c.xdata,0xa1);c.iram[0x30]=0xa4;}mutate(c);
  const result=c.run(0x8342,[0x8345,0x853b]);assert.equal(c.xwrites.length,0);assert.equal(c.sp,0xd5);return result;
}
async function run(dir,model){
  const stock=load(dir),{image,modules}=model||W.simulatedWakeImage(stock,'sampled-rxd-stock');
  assert(image.subarray(0x83a3,0x83a6).equals(stock.subarray(0x83a3,0x83a6)));
  const stats={service_titles:0,fixed_window_cases:0,invalid_parser_cases:0,legacy_titles:0,legacy_sessions:0,compact_sessions:0,snapshots:0,wire_event_checks:0,disabled_e1_nacks:0};
  for(let t=0;t<256;t++){assert.equal(gate(image,t,2,0x36),[1,9].includes(t)?0x8345:0x853b);stats.service_titles++;assert.equal(gate(image,t,2,0x36,0),0x8345);stats.legacy_titles++;}
  for(const a of [0,0x35,0x36,0x37,0x4f,0x50,0x51,0x136,0x150,0xffff])for(let n=0;n<256;n++){const ok=(a===0x36&&(n===2||n===11))||(a===0x50&&n===1);assert.equal(gate(image,1,n,a),ok?0x8345:0x853b);stats.fixed_window_cases++;}
  for(const mutate of [c=>c.iram[0x33]=2,c=>c.iram[0x34]=5,c=>c.iram[0x30]=0xa6,c=>c.xdata[0xa1]=5,c=>c.xdata[0x110]=1,c=>c.put(0xa0,1),c=>c.xdata[W.MODE]=0x99]){assert.equal(gate(image,1,11,0x36,W.TAG,mutate),0x853b);stats.invalid_parser_cases++;}
  for(const echo of [false,true]){
    const original=model?.WakeClass?new model.WakeClass(stock):new BenchModel(stock),legacyModel=model?.WakeClass?new model.WakeClass(image):new BenchModel(image);
    if(model?.WakeClass){assert(original.sampledWord(0x10,{source:'legacy'}));assert(legacyModel.sampledWord(0x10,{source:'legacy'}));}
    const orig=new Adapter(original,echo),legacy=new Adapter(legacyModel,echo);
    const os=new KLineSession(orig,{echo}),ls=new KLineSession(legacy,{echo});assert.deepEqual(await os.initializeAfterWake(),await ls.initializeAfterWake());assert.deepEqual(await os.readStockPair(),await ls.readStockPair());assert.deepEqual(orig.model.events,legacy.model.events);stats.legacy_sessions++;
    const session=new (model?.WakeClass||WakeBench)(image);assert(session.sampledWord(0x10));assert.equal(session.cpu.xdata[W.MODE],W.TAG);
    const s=new KLineSession(new Adapter(session,echo),{echo});await s.initializeAfterWake();stats.compact_sessions++;session.cpu.iram[0x3b]=0x20;
    for(let i=0;i<128;i++){for(let j=0;j<H.RAW.length;j++)session.cpu.iram[H.RAW[j]]=(i*17+j*31)&255;const start=session.events.length;
      const snap=await s.stockSnapshot();assert.deepEqual(snap,{sample:{ram36:session.cpu.iram[0x36],ram37:session.cpu.iram[0x37],ram38:session.cpu.iram[0x38],ram3B:session.cpu.iram[0x3b],ram3C:session.cpu.iram[0x3c],ram40:session.cpu.iram[0x40],ram50:session.cpu.iram[0x50]},source:'two_stock_reads',atomic:false,ecuCrc:false,ecuSequence:false});stats.snapshots++;
      assert.equal(session.events.length-start,92);stats.wire_event_checks++;
    }
    const n=(s.counter+1)&255;session.sendBlock(Buffer.from([6,n,H.REQUEST,1,0,0,3]));const nack=session.receiveBlock();assert.equal(nack[2],0x0a);assert.equal(nack[1],(n+1)&255);stats.disabled_e1_nacks++;
  }
  const sizes=Object.fromEntries(modules.map(m=>[m.name,m.bytes.length]));
  const placement=[{candidate:'415A-423F',capacity:230,size:sizes.wake+sizes.reset},{candidate:'4525-458F',capacity:107,size:sizes.filter},{candidate:'5FD1-5FFF',capacity:47,size:sizes['filter-payload']}];
  assert(placement.every(x=>x.size<=x.capacity));
  return {scope:model?'supplied in-memory model, no physical validation':'synthetic only; fragment size fit is not a physical allocation or a relocated image',stats,sizes,total:modules.reduce((n,m)=>n+m.bytes.length,0),placement,modeled_wire_bytes_per_snapshot:92,atomic:false,ecu_crc:false,ecu_sequence:false};
}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});

module.exports={run,gate};


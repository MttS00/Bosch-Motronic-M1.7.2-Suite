// Generate a synthetic replay from the existing stock CPU/byte-session model.
// No serial port or hardware access. Mask IDENT payload and complements.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {load}=require('../audit_serial');
const {ModelAdapter}=require('../test_kline_session_v03');
const {KLineSession}=require('../kline_session_v03');
const {RAW}=require('../handler_v02');
async function replay(stock,echo){
  const a=new ModelAdapter(stock,echo),s=new KLineSession(a,{echo});await s.initializeAfterWake();
  a.model.cpu.iram[0x36]=18;a.model.cpu.iram[0x37]=220;await s.readStockPair();
  for(let n=0;n<120;n++){
    const sample=[Math.round(128+75*Math.sin(n/12)),Math.round(125+65*Math.cos(n/18)),(n*3+30)%256,Math.round(60+50*Math.sin(n/14)),(n*11)%256,Math.round(100+40*Math.sin(n/9)),Math.round(115+60*Math.cos(n/21))];
    RAW.forEach((v,i)=>{a.model.cpu.iram[v]=sample[i];});
    const x=await s.stockSnapshot();assert.deepEqual(Object.values(x.sample),sample);
  }
  const events=a.model.events.map(e=>({t:e.tick,dir:e.dir,byte:e.byte}));
  // The initial four sync events precede five ECU IDENT blocks and host ACKs.
  // Replace only the identification bytes and their corresponding complement
  // events. Preserve the length, counters, service, terminator and directions.
  let at=4;
  for(const size of [13,13,10,6,6]){
    assert.equal(events[at].byte,size);assert.equal(events[at+4].byte,0xf6);
    for(let i=3;i<size;i++){events[at+2*i].byte=0;events[at+2*i+1].byte=255;}
    at+=2*size+1;assert.equal(events[at].byte,3);at+=7;
  }
  return {source:'synthetic',unit:'model_tick',echoRemoved:true,events};
}
async function run(dir){const stock=load(dir),a=await replay(stock,false),b=await replay(stock,true);assert.deepEqual(a,b);return a;}
if(require.main===module)run(process.argv[2]||path.resolve(__dirname,'../../../firmware/sw914')).then(x=>console.log(JSON.stringify(x)),e=>{console.error(e);process.exitCode=1;});
module.exports={run};

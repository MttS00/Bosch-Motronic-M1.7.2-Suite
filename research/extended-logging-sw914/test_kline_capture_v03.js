'use strict';
const assert=require('node:assert/strict');
const {load}=require('./audit_serial');
const H=require('./handler_v02');
const {ModelAdapter}=require('./test_kline_session_v03');
const {KLineSession}=require('./kline_session_v03');
const {inspectCapture}=require('./kline_capture_v03');
async function run(dir){const stock=load(dir),patched=H.simulatedImage(stock,{gate:0x415a,builder:0x41b1,crc:0x41f3,tail:0x4222}).image;
  const a=new ModelAdapter(patched,false),s=new KLineSession(a,{echo:false,experimental:true});await s.initializeAfterWake();await s.readStockPair();await s.snapshot(65535);await s.snapshot(0);
  const c={source:'synthetic',unit:'model_tick',echoRemoved:true,events:a.model.events.map(e=>({t:e.tick,dir:e.dir,byte:e.byte}))};
  const r=inspectCapture(c);assert.equal(r.stock_pairs,1);assert.equal(r.synthetic_snapshots,2);assert.equal(r.blocks.length,23);let rejected=0;
  // Every truncated prefix except complete exchange boundaries must fail.
  const complete=new Set([r.blocks[10].end_event+1,r.blocks[14].end_event+1,r.blocks[18].end_event+1,r.blocks[22].end_event+1]);
  for(let n=0;n<c.events.length;n++){const q={...c,events:c.events.slice(0,n)};if(complete.has(n))assert.equal(inspectCapture(q).events,n);else{assert.throws(()=>inspectCapture(q));rejected++;}}
  // Every single-byte complement mutation with unchanged data is detected.
  for(const b of r.blocks){for(let i=b.start_event+1;i<b.end_event;i+=2){const q=structuredClone(c);q.events[i].byte^=1;assert.throws(()=>inspectCapture(q));rejected++;}}
  for(const mutate of [q=>q.echoRemoved=false,q=>q.events[0].dir='unknown',q=>q.events[1].t=-1,q=>q.source='physical',q=>{q.source='physical';q.unit='us';},q=>q.events[0].byte=256]){const q=structuredClone(c);mutate(q);assert.throws(()=>inspectCapture(q));rejected++;}
  return {scope:'synthetic direction-tagged model events only; no actual captured data',passed_complete_exchanges:4,rejected_cases:rejected,events:c.events.length,blocks:r.blocks.length};
}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x,null,2)),e=>{console.error(e);process.exitCode=1;});

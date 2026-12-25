// Passive, strict analyzer for direction-tagged post-wake byte records.
// It opens no serial port, guesses no direction, and emits no ID/raw payload.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {REQUEST,RESPONSE}=require('./handler_v02');
const {modelRequest,parseModelReply}=require('./host_block_v02');
function inspectCapture(c){
  assert(c&&['physical','synthetic'].includes(c.source),'explicit capture source');
  assert(c.unit==='us'||c.unit==='model_tick','timestamp unit');
  assert(c.source!=='physical'||c.unit==='us','physical timestamps must be microseconds');
  assert(c.echoRemoved===true,'capture must exclude local TX echo');
  assert(Array.isArray(c.events)&&c.events.length>0&&c.events.length<=100000,'event count');
  let prev=-1;for(const e of c.events){assert(e&&(e.dir==='ecu'||e.dir==='host'),'explicit direction required');assert(Number.isInteger(e.byte)&&e.byte>=0&&e.byte<=255,'byte');assert(Number.isSafeInteger(e.t)&&e.t>=0&&e.t>=prev,'ordered timestamp');prev=e.t;}
  let i=0,counter=0;const blocks=[],ackDelays=[],capture=c.events;
  function get(dir,expected){const pos=i,e=capture[i++];assert(e,`missing event ${pos}`);assert.equal(e.dir,dir,`direction at event ${pos}`);if(expected!==undefined)assert.equal(e.byte,expected,`byte at event ${pos}`);return e;}
  const opposite=dir=>dir==='ecu'?'host':'ecu';
  function readBlock(dir,service){
    const start=i,first=get(dir),n=first.byte;assert(n>=3&&n<=(dir==='host'?16:19),`length at event ${start}`);const bytes=[n];let current=first;
    for(let k=0;k<n;k++){const a=get(opposite(dir),current.byte^255);ackDelays.push({from:dir,delay:a.t-current.t});current=get(dir);if(k===0)assert.equal(current.byte,(counter+1)&255,`counter at event ${i-1}`);bytes.push(current.byte);}
    assert.equal(bytes.at(-1),3,`terminator at event ${i-1}`);counter=bytes[1];if(service!==undefined)assert.equal(bytes[2],service,`service at ${start}`);
    blocks.push({dir,counter,service:bytes[2].toString(16).padStart(2,'0').toUpperCase(),length:n,start_event:start,end_event:i-1,duration:current.t-first.t});return Buffer.from(bytes);
  }
  function ack(dir){assert.equal(readBlock(dir,9).length,4,'ACK length');}
  for(const b of [0x55,0x00,0x81])get('ecu',b);get('host',0x7e);
  for(const size of [13,13,10,6,6]){assert.equal(readBlock('ecu',0xf6)[0],size,'stock identification block length');ack('host');}ack('ecu');
  let stockPairs=0,snapshots=0;while(i<capture.length){
    const q=readBlock('host');
    if(q[2]===1){assert(q.length===7&&q[3]===2&&q[4]===0&&q[5]===0x36,'only fixed stock pair captured by this profile');assert.equal(readBlock('ecu',0xfe).length,6,'stock pair response');stockPairs++;}
    else if(q[2]===REQUEST){assert.equal(c.source,'synthetic','no experimental physical captures accepted by this version');assert.deepEqual(q,modelRequest(q[1],q.readUInt16BE(4)));parseModelReply(readBlock('ecu',RESPONSE),q);snapshots++;}
    else throw Error(`unsupported capture service ${q[2]}`);
    ack('host');ack('ecu');
  }
  function summarize(dir){const x=ackDelays.filter(a=>a.from===dir).map(a=>a.delay).sort((a,b)=>a-b);return {count:x.length,min:x[0],median:x[Math.floor(x.length/2)],max:x.at(-1)};}
  return {source:c.source,unit:c.unit,matched_profile:true,events:i,blocks,stock_pairs:stockPairs,synthetic_snapshots:snapshots,complement_delay:{host_byte:summarize('host'),ecu_byte:summarize('ecu')},limitation:'Profile match only; no wake waveform, bit/parity validation, electrical or adapter compatibility inference.'};
}
if(require.main===module){try{const file=process.argv[2];assert(file,'Usage: node kline_capture_v03.js capture.json');const s=fs.statSync(file);assert(s.size<=16*1024*1024,'capture too large');console.log(JSON.stringify(inspectCapture(JSON.parse(fs.readFileSync(file,'utf8'))),null,2));}catch(e){console.error(`Capture rejected: ${e.message}`);process.exitCode=1;}}
module.exports={inspectCapture};

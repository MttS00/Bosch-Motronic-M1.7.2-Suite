'use strict';
const assert=require('node:assert/strict');
const {CHANNELS,encode}=require('./snapshot');
const {modelRequest,parseModelReply}=require('./host_block_v02');
const {RESPONSE}=require('./handler_v02');
let cases=0;
function check(test){test();cases++;}
function reply(counter,seq,values){return Buffer.concat([Buffer.from([17,(counter+1)&255,RESPONSE]),encode(seq,values),Buffer.from([3])]);}
const channels=Object.fromEntries(CHANNELS.map((c,i)=>[c,i*41]));
for(const counter of [0,1,254,255])for(const sequence of [0,1,255,256,65535])check(()=>{
  const req=modelRequest(counter,sequence),rsp=reply(counter,sequence,channels);
  assert.deepEqual(parseModelReply(rsp,req),{version:1,sequence,sample:channels});
});
const req=modelRequest(255,65535),rsp=reply(255,65535,channels);
for(let i=0;i<rsp.length*8;i++)check(()=>{
  const bad=Buffer.from(rsp);bad[i>>3]^=1<<(i&7);assert.throws(()=>parseModelReply(bad,req));
});
for(let i=0;i<rsp.length;i++)check(()=>assert.throws(()=>parseModelReply(rsp.subarray(0,i),req)));
check(()=>assert.throws(()=>parseModelReply(Buffer.concat([rsp,Buffer.from([0])]),req)));
check(()=>assert.throws(()=>parseModelReply(reply(255,0,channels),req)));
check(()=>assert.throws(()=>parseModelReply(reply(0,65535,channels),req)));
for(const [counter,sequence] of [[-1,0],[256,0],[1,-1],[1,65536],[1.5,1]])check(()=>assert.throws(()=>modelRequest(counter,sequence)));
for(const [i,v] of [[0,7],[2,1],[3,2],[6,0]])check(()=>{const bad=Buffer.from(req);bad[i]=v;assert.throws(()=>parseModelReply(rsp,bad));});
console.log(JSON.stringify({scope:'offline model blocks only; no ADS/KWP/OBD wire I/O',passed:cases,request_bytes:7,reply_bytes:18},null,2));

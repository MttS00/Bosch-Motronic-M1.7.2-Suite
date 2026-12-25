'use strict';
const assert=require('node:assert/strict');
const {CHANNELS,LENGTH,crc16,encode,decode,sequenceStatus}=require('./snapshot');
let cases=0;
function check(test){test();cases++;}
check(()=>assert.equal(crc16(Buffer.from('123456789')),0x29b1));
const sequences=[0,1,255,256,65534,65535];
for(const sequence of sequences)for(let mask=0;mask<128;mask++)check(()=>{
  const s={};for(let i=0;i<CHANNELS.length;i++)s[CHANNELS[i]]=mask&(1<<i)?((i*37+sequence)&255):null;
  assert.deepEqual(decode(encode(sequence,s)),{version:1,sequence,sample:s});
});
for(const sequence of [0,65535]){
  const sample=Object.fromEntries(CHANNELS.map((c,i)=>[c,i===0?0:255]));
  const b=encode(sequence,sample);
  for(let i=0;i<LENGTH*8;i++)check(()=>{
    const bad=Buffer.from(b);bad[i>>3]^=1<<(i&7);assert.throws(()=>decode(bad));
  });
  for(let i=0;i<LENGTH;i++)check(()=>assert.throws(()=>decode(b.subarray(0,i))));
  check(()=>assert.throws(()=>decode(Buffer.concat([b,Buffer.alloc(1)]))));
}
function recalc(b){b.writeUInt16BE(crc16(b.subarray(0,LENGTH-2)),LENGTH-2);return b;}
for(const [i,v]of [[0,2],[1,2],[4,128],[5,1]])check(()=>{
  const b=encode(0,{});b[i]=v;assert.throws(()=>decode(recalc(b)));
});
for(const [seq,s]of [[-1,{}],[65536,{}],[1,{ram36:-1}],[2,{ram36:256}],[3,{ram36:1.5}],[4,{rpm:12}]])check(()=>assert.throws(()=>encode(seq,s)));
for(const [a,b,status,missing]of [[65535,0,'next',0],[2,2,'duplicate',0],[10,14,'gap',3],[50,49,'old_or_reset',null],[0,32768,'old_or_reset',null]])check(()=>assert.deepEqual(sequenceStatus(a,b),{status,missing}));
console.log(JSON.stringify({scope:'offline host application payload only; no ECU simulation or wire transport',passed:cases,payload_size_bytes:LENGTH,channels:CHANNELS,crc_check:'29B1'},null,2));

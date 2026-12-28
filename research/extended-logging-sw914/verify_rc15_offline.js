'use strict';
// No hardware I/O; check exact external image and independently emulate checksum.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {buildRC15}=require('./wake_rc15');
const {makeBase}=require('./bench_v05');
const {checksum}=require('./test_wake_rc9');
const qualification=require('./wake-audit-results-rc15.json');
function bytes(m){return Buffer.concat([m.image.subarray(0x8000,0xa000),m.image.subarray(0x2000,0x8000)]);}
function verify(b,dir){
 const m=buildRC15(dir),{internal,external:base}=makeBase(dir);
 assert.equal(b.length,32768);assert(b.equals(bytes(m)),'candidate differs from qualified model');
 const i=Buffer.concat([internal,b.subarray(0x2000),b.subarray(0,0x2000)]);
 assert(i.equals(m.image));assert(b.subarray(0x4316,0x431e).equals(Buffer.alloc(8,0x62)));
 const sum=checksum(i,true),digest=crypto.createHash('sha256').update(b).digest('hex');
 assert.equal(sum,b.readUInt16BE(0x1f00).toString(16).toUpperCase().padStart(4,'0'));
 assert.equal(sum,qualification.checksum);assert.equal(digest,qualification.sha256);
 return {bytes:b.length,sha256:digest,checksum:sum,injectorBytes:b.subarray(0x4316,0x431e).toString('hex'),
  changedFromInjectorBase:b.reduce((n,x,i)=>n+(x!==base[i]),0),offlineOnly:true,vehicleTestAuthorized:false};
}
if(require.main===module){
 const [mode,file,dir='.']=process.argv.slice(2);
 assert(['build','verify'].includes(mode)&&file,'usage: node verify_rc15_offline.js build|verify <file> <firmware-dir>');
 if(mode==='build'){
  assert(/OFFLINE-NOT-FOR-VEHICLE\.bin$/i.test(file),'mandatory offline warning suffix');
  const b=bytes(buildRC15(dir));verify(b,dir);fs.writeFileSync(file,b,{flag:'wx'});
 }
 const b=fs.readFileSync(file),r=verify(b,dir);
 const bad=Buffer.from(b);bad[0x4316]^=1;assert.throws(()=>verify(bad,dir));
 console.log(JSON.stringify({...r,corruptedCandidateRejected:true},null,2));
}
module.exports={verify};



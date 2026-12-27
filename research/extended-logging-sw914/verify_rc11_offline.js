'use strict';
// Verify the exact external EPROM image against the qualified model.
// No serial/ECU access and no programming functionality.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {buildRC11}=require('./wake_rc11');
const {checksum}=require('./test_wake_rc9');
const {makeBase}=require('./bench_v05');
function verify(file,dir){
 const b=fs.readFileSync(file),m=buildRC11(dir),{internal,external:base}=makeBase(dir);
 const expected=Buffer.concat([m.image.subarray(0x8000,0xa000),m.image.subarray(0x2000,0x8000)]);
 assert.equal(b.length,32768);assert(b.equals(expected),'not the exact qualified RC11 candidate');
 const image=Buffer.concat([internal,b.subarray(0x2000),b.subarray(0,0x2000)]);
 assert(image.equals(m.image));assert(b.subarray(0x4316,0x431e).equals(Buffer.alloc(8,0x62)));
 const sum=checksum(image,true);
 assert.equal(sum,b.readUInt16BE(0x1f00).toString(16).toUpperCase().padStart(4,'0'));
 const digest=crypto.createHash('sha256').update(b).digest('hex');
 assert.equal(digest,require('./wake-audit-results-rc11.json').sha256,'does not match published qualification');
 return {size:b.length,sha256:digest,checksum:sum,injector_bytes:b.subarray(0x4316,0x431e).toString('hex'),changed_from_calibrated_base:b.reduce((n,x,i)=>n+(x!==base[i]),0),offline_only:true,vehicle_test_authorized:false};
}
if(require.main===module){
 assert(process.argv[2],'usage: node verify_rc11_offline.js <candidate.bin> [verified-firmware-dir]');
 console.log(JSON.stringify(verify(process.argv[2],process.argv[3]||path.resolve(__dirname,'../../firmware/sw914')),null,2));
}
module.exports={verify};

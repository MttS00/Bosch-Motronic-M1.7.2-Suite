// Experimental APPLICATION payload, transport-agnostic. No serial I/O, no ECU access.
// It is not a BMW/KWP/OBD frame and must not be sent to a stock ECU.
'use strict';
const assert = require('node:assert/strict');

const VERSION=1;
// Names are direct IRAM candidates, NOT claimed physical channels or conversions.
const CHANNELS=Object.freeze(['ram36','ram37','ram38','ram3B','ram3C','ram40','ram50']);
const LENGTH=14; // version, type, 16-bit sequence, validity mask, 7 raw bytes, CRC16
const TYPE=0x01;
function crc16(buffer){
  let crc=0xffff;
  for(const x of buffer){
    crc^=x<<8;
    for(let b=0;b<8;b++)crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
  }
  return crc;
}
function encode(sequence,sample){
  assert(Number.isInteger(sequence)&&sequence>=0&&sequence<=65535,'invalid sequence');
  assert(sample&&typeof sample==='object'&&!Array.isArray(sample),'invalid sample');
  for(const name of Object.keys(sample))assert(CHANNELS.includes(name),'unknown channel');
  const b=Buffer.alloc(LENGTH);b[0]=VERSION;b[1]=TYPE;b.writeUInt16BE(sequence,2);
  for(let i=0;i<CHANNELS.length;i++){
    const v=sample[CHANNELS[i]];
    if(v===null||v===undefined)continue;
    assert(Number.isInteger(v)&&v>=0&&v<=255,'invalid raw byte');
    b[4]|=1<<i;b[5+i]=v;
  }
  b.writeUInt16BE(crc16(b.subarray(0,LENGTH-2)),LENGTH-2);
  return b;
}
function decode(b){
  assert(Buffer.isBuffer(b)&&b.length===LENGTH,'invalid payload length');
  assert.equal(b.readUInt16BE(LENGTH-2),crc16(b.subarray(0,LENGTH-2)),'bad CRC');
  assert.equal(b[0],VERSION,'unknown version');assert.equal(b[1],TYPE,'unknown type');
  assert.equal(b[4]&0x80,0,'reserved validity bit');
  const sample={};
  for(let i=0;i<CHANNELS.length;i++){
    const present=(b[4]&(1<<i))!==0;
    assert(present||b[5+i]===0,'noncanonical absent channel');
    sample[CHANNELS[i]]=present?b[5+i]:null;
  }
  return {version:VERSION,sequence:b.readUInt16BE(2),sample};
}
function sequenceStatus(previous,current){
  for(const v of [previous,current])assert(Number.isInteger(v)&&v>=0&&v<=65535,'invalid sequence');
  const delta=(current-previous)&0xffff;
  if(delta===0)return {status:'duplicate',missing:0};
  if(delta===1)return {status:'next',missing:0};
  if(delta<0x8000)return {status:'gap',missing:delta-1};
  return {status:'old_or_reset',missing:null};
}
module.exports={CHANNELS,LENGTH,crc16,encode,decode,sequenceStatus};

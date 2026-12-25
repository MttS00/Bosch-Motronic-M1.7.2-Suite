// Offline application-block adapter for the experimental handler. No wire I/O.
// It consumes model buffers, not an actual ADS/KWP/OBD captured telegram.
'use strict';
const assert=require('node:assert/strict');
const {decode,LENGTH}=require('./snapshot');
const {REQUEST,RESPONSE,VERSION}=require('./handler_v02');
function bounded(n,max,label){assert(Number.isInteger(n)&&n>=0&&n<=max,label);}
function modelRequest(counter,sequence){
  bounded(counter,255,'counter');bounded(sequence,65535,'sequence');
  return Buffer.from([6,counter,REQUEST,VERSION,sequence>>8,sequence&255,3]);
}
function parseModelReply(block,request){
  assert(Buffer.isBuffer(block)&&block.length===LENGTH+4,'size');
  assert(Buffer.isBuffer(request)&&request.length===7,'request size');
  const expected=modelRequest(request[1],request.readUInt16BE(4));
  assert.deepEqual(request,expected,'request format');
  assert.equal(block[0],LENGTH+3,'length field');
  assert.equal(block[1],(request[1]+1)&255,'transport counter');
  assert.equal(block[2],RESPONSE,'response service');
  assert.equal(block[block.length-1],3,'terminator');
  const data=decode(block.subarray(3,3+LENGTH));
  assert.equal(data.sequence,request.readUInt16BE(4),'echoed sequence mismatch');
  return data;
}
module.exports={modelRequest,parseModelReply};

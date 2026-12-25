// Isolated SW914 diagnostic extension research. It never writes a firmware file.
// Addresses/service IDs are provisional. Do not send requests to an actual ECU.
'use strict';
const assert=require('node:assert/strict');
const REQUEST=0xe1,RESPONSE=0xe2,VERSION=1;
const HOOK=0x83a3,FALLBACK=0x8486,STOCK_SEND=0x080a;
const RAW=[0x36,0x37,0x38,0x3b,0x3c,0x40,0x50];
class Asm{
  constructor(origin){this.origin=origin;this.bytes=[];this.labels={};this.fix=[];}
  e(...bytes){this.bytes.push(...bytes);}
  label(name){assert(!(name in this.labels));this.labels[name]=this.origin+this.bytes.length;}
  rel(op,operands,label){this.e(op,...operands,0);this.fix.push([this.bytes.length-1,label,'rel']);}
  jump(target){this.e(2,target>>8,target&255);}
  finish(){for(const [i,l,k] of this.fix){assert.equal(k,'rel');assert(l in this.labels);const d=this.labels[l]-(this.origin+i+1);assert(d>=-128&&d<=127);this.bytes[i]=d&255;}return Buffer.from(this.bytes);}
}
function gate(origin,builder){
  const a=new Asm(origin);
  // Preserve the original ABI even for every malformed/unsupported request.
  a.e(0xc0,0xe0,0xc0,0xd0,0xc0,0x82,0xc0,0x83);
  a.e(0xe5,0xf0);a.rel(0xb4,[REQUEST],'fallback'); // B = service at validated-entry branch
  a.e(0xe5,0x33);a.rel(0xb4,[3],'fallback');      // conservative post-identification/ACK state; 2 rejects commands
  a.e(0xe5,0x34);a.rel(0xb4,[6],'fallback');      // complete receive state
  a.e(0xe5,0xd0,0x54,0x38,0x45,0xa0);a.rel(0x70,[],'fallback'); // bank 0, PSW.5 clear, XDATA page 0
  a.e(0xe5,0x30);a.rel(0xb4,[0xa7],'fallback');  // final receive-buffer cursor
  a.e(0x90,0,0xa1,0xe0);a.rel(0xb4,[6],'fallback'); // length, excludes trailing 03
  a.e(0xa3,0xe0);a.rel(0xb5,[0x2e],'fallback');  // validated incoming counter
  a.e(0xa3,0xe0);a.rel(0xb4,[REQUEST],'fallback');
  a.e(0xa3,0xe0);a.rel(0xb4,[VERSION],'fallback');
  a.e(0xa3,0xa3,0xa3,0xe0);a.rel(0xb4,[3],'fallback'); // two arbitrary host sequence bytes; terminator
  const restore=()=>a.e(0xd0,0x83,0xd0,0x82,0xd0,0xd0,0xd0,0xe0);
  restore();a.jump(builder);
  a.label('fallback');restore();a.jump(FALLBACK);
  return a.finish();
}
function builder(origin,crcOrigin){
  const a=new Asm(origin);
  a.e(0x78,0xb1); // XDATA response cursor; P2=0 verified by gate
  const emit=()=>a.e(0xf2,0x08);
  const constant=v=>{a.e(0x74,v);emit();};
  constant(0x11); // 3-byte stock block header + 14-byte snapshot, terminator excluded
  a.e(0x05,0x2e,0xe5,0x2e);emit(); // stock response counter increment
  constant(RESPONSE);
  constant(VERSION);emit(); // type=1, same A as version
  a.e(0x79,0xa5,0xe3);emit(); // host-provided sequence high
  a.e(0x09,0xe3);emit();      // host-provided sequence low
  constant(0x7f);             // presence, NOT physical validity or simultaneity
  for(const address of RAW){a.e(0xe5,address);emit();}
  a.jump(crcOrigin);
  return a.finish();
}
function crcLoopBitwise(origin,tailOrigin){
  const a=new Asm(origin);
  a.e(0xc0,0xf0); // preserve B, used as loop count by CRC
  a.e(0x7c,0xff,0x7d,0xff,0x78,0xb4,0x79,12); // R4:R5 CRC, R0 input, R1 count
  a.label('byte');a.e(0xe2,0x6c,0xfc,0x75,0xf0,8);
  a.label('bit');a.e(0xc3,0xed,0x33,0xfd,0xec,0x33,0xfc);
  a.rel(0x50,[],'no_xor');a.e(0xed,0x64,0x21,0xfd,0xec,0x64,0x10,0xfc);
  a.label('no_xor');a.rel(0xd5,[0xf0],'bit');a.e(0x08);a.rel(0xd9,[],'byte');
  a.jump(tailOrigin);
  return a.finish();
}
function crcLoop(origin,tailOrigin){
  // Bytewise CCITT update: x=(old_hi XOR byte); x ^= x>>4;
  // new = (old<<8) XOR (x<<12) XOR (x<<5) XOR x.
  const a=new Asm(origin);
  a.e(0xc0,0xf0,0x7c,0xff,0x7d,0xff,0x78,0xb4,0x79,12);
  a.label('byte');
  a.e(0xe2,0x6c,0xf5,0xf0,0xc4,0x54,0x0f,0x65,0xf0,0xf5,0xf0); // B = x
  a.e(0xc4,0x54,0xf0,0x6d,0xfc); // temporary high = (x<<4) XOR old low
  a.e(0xe5,0xf0,0xc4,0x23,0xfd); // R5 = rotate(x,-3), swap then rotate left one
  a.e(0x54,0x1f,0x6c,0xfc,0xed,0x54,0xe0,0x65,0xf0,0xfd); // final high, final low
  a.e(0x08);a.rel(0xd9,[],'byte');a.jump(tailOrigin);return a.finish();
}
function tail(origin){
  const a=new Asm(origin);
  a.e(0xec,0xf2,0x08,0xed,0xf2,0x08,0x74,3,0xf2); // CRC high/low, then stock terminator
  a.e(0xd0,0xf0,0x75,0x33,5,0x75,0x34,0); // use existing RAM-response post-send state; reset send phase
  a.jump(STOCK_SEND);
  return a.finish();
}
function makeModules(addresses,mode='bytewise'){
  assert(['bytewise','bitwise'].includes(mode));
  const modules=[{name:'gate',address:addresses.gate,bytes:gate(addresses.gate,addresses.builder)},
    {name:'builder',address:addresses.builder,bytes:builder(addresses.builder,addresses.crc)},
    {name:'crc-loop',address:addresses.crc,bytes:(mode==='bitwise'?crcLoopBitwise:crcLoop)(addresses.crc,addresses.tail)},
    {name:'tail',address:addresses.tail,bytes:tail(addresses.tail)}];
  for(const m of modules)assert(m.address>=0x2000&&m.address+m.bytes.length<=0x10000);
  for(let i=0;i<modules.length;i++)for(let j=i+1;j<modules.length;j++){
    const x=modules[i],y=modules[j];assert(x.address+x.bytes.length<=y.address||y.address+y.bytes.length<=x.address,'overlapping module');
  }
  return modules;
}
function simulatedImage(stock,addresses,mode='bytewise'){
  assert.equal(stock.subarray(HOOK,HOOK+3).toString('hex'),'028486');
  const image=Buffer.alloc(65536,0xff);stock.copy(image);
  const modules=makeModules(addresses,mode);
  for(const m of modules){assert(image.subarray(m.address,m.address+m.bytes.length).every(x=>x===255),'module region not all FF');m.bytes.copy(image,m.address);}
  // Only an in-memory image; these bytes are not a validated EPROM patch.
  Buffer.from([2,addresses.gate>>8,addresses.gate&255]).copy(image,HOOK);
  return {image,modules};
}
module.exports={RAW,REQUEST,RESPONSE,VERSION,HOOK,FALLBACK,STOCK_SEND,makeModules,simulatedImage};

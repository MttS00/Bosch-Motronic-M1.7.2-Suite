// Experimental host protocol engine, tested against the isolated CPU model.
// No physical I/O backend, wake-up generator or automatic adapter probing.
// Do not connect this to a car; E1/E2 are unassigned, modeled services.
'use strict';
const assert=require('node:assert/strict');
const {modelRequest,parseModelReply}=require('./host_block_v02');
const ACK=0x09,IDENT=0xf6;
const complement=n=>n^0xff;
function byte(n){assert(Number.isInteger(n)&&n>=0&&n<=255,'invalid byte');return n;}
function block(counter,title,data=Buffer.alloc(0)){
  byte(counter);byte(title);assert(Buffer.isBuffer(data)&&data.length<=13,'host data length');
  return Buffer.concat([Buffer.from([data.length+3,counter,title]),data,Buffer.from([3])]);
}
class KLineSession {
  // Backend contract: async writeByte(value,AbortSignal), readByte(AbortSignal),
  // abort(). Backend must not retain data or continue traffic after abort().
  // A local TX echo is NOT the remote complement. Set echo behavior explicitly.
  constructor(io,{echo,timeoutMs=250,experimental=false}={}){
    assert(io&&typeof io.writeByte==='function'&&typeof io.readByte==='function'&&typeof io.abort==='function','byte backend contract');
    assert(typeof echo==='boolean','choose explicitly whether a local echo exists');
    assert(Number.isInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=5000,'timeout');
    assert(typeof experimental==='boolean');this.io=io;this.echo=echo;this.timeoutMs=timeoutMs;this.experimental=experimental;
    this.state='after-wake';this.counter=0;this.busy=false;this.failure=null;
  }
  async bounded(fn){
    const ctl=new AbortController();let id;
    try {return await Promise.race([Promise.resolve().then(()=>fn(ctl.signal)),new Promise((_,reject)=>{id=setTimeout(()=>{ctl.abort();reject(Error('byte deadline exceeded'));},this.timeoutMs);})]);}
    finally{clearTimeout(id);}
  }
  async read(){return byte(await this.bounded(signal=>this.io.readByte(signal)));}
  async write(value){
    byte(value);await this.bounded(signal=>this.io.writeByte(value,signal));
    if(this.echo)assert.equal(await this.read(),value,'local echo mismatch');
  }
  async exclusive(required,fn){
    assert(!this.busy,'overlapping exchange');assert.equal(this.state,required,'session state');this.busy=true;
    try{return await fn();}catch(e){this.state='failed';this.failure=String(e.message||e);try{await this.io.abort();}catch{}throw e;}finally{this.busy=false;}
  }
  next(){return (this.counter+1)&255;}
  async sendBlock(b){
    assert(Buffer.isBuffer(b)&&b.length===b[0]+1&&b[0]>=3&&b[0]<=16&&b.at(-1)===3,'host block');
    assert.equal(b[1],this.next(),'outgoing counter');
    for(let i=0;i<b.length;i++){await this.write(b[i]);if(i+1<b.length)assert.equal(await this.read(),complement(b[i]),'remote complement mismatch');}
    this.counter=b[1];
  }
  async receiveBlock(){
    const n=await this.read();assert(n>=3&&n<=19,'ECU length out of range');const a=[n];
    for(let i=0;i<n;i++){await this.write(complement(a[i]));const v=await this.read();if(i===0)assert.equal(v,this.next(),'incoming counter');a.push(v);}
    assert.equal(a.at(-1),3,'ECU terminator');this.counter=a[1];return Buffer.from(a);
  }
  async acknowledge(){await this.sendBlock(block(this.next(),ACK));}
  async expectReady(){const ready=await this.receiveBlock();assert.equal(ready.length,4,'ready length');assert.equal(ready[2],ACK,'ready service');}
  async initializeAfterWake(){return this.exclusive('after-wake',async()=>{
    // The wake itself has already occurred externally; these values come
    // from stock 06B0/06D6 and are not an assumed generic KW1281 handshake.
    for(const expected of [0x55,0x00,0x81])assert.equal(await this.read(),expected,'stock sync/key mismatch');
    await this.write(0x7e);
    const ident=[];for(let i=0;i<5;i++){const b=await this.receiveBlock();assert.equal(b[2],IDENT,'ident service');assert.equal(b[0],[13,13,10,6,6][i],'stock ident length');ident.push(Buffer.from(b.subarray(3,-1)));await this.acknowledge();}
    await this.expectReady();this.state='ready';return ident;
  });}
  async readStockPair(){return this.exclusive('ready',async()=>{
    // Fixed read-only reference of two known raw candidate bytes (36,37).
    const req=block(this.next(),1,Buffer.from([2,0,0x36]));await this.sendBlock(req);
    const reply=await this.receiveBlock();assert.equal(reply[2],0xfe,'RAM response service');assert.equal(reply.length,6,'RAM response length');
    await this.acknowledge();await this.expectReady();return {ram36:reply[3],ram37:reply[4]};
  });}
  async stockSnapshot(){return this.exclusive('ready',async()=>{
    // Compact v0.4 alternative: no new ECU snapshot handler required. Two
    // fixed stock reads, sequential/non-atomic; no ECU snapshot CRC/sequence.
    const read=async(count,address)=>{
      await this.sendBlock(block(this.next(),1,Buffer.from([count,0,address])));
      const reply=await this.receiveBlock();assert.equal(reply[2],0xfe,'RAM response service');assert.equal(reply.length,count+4,'RAM response length');
      await this.acknowledge();await this.expectReady();return reply.subarray(3,-1);
    };
    const a=await read(11,0x36),b=await read(1,0x50);
    return {sample:{ram36:a[0],ram37:a[1],ram38:a[2],ram3B:a[5],ram3C:a[6],ram40:a[10],ram50:b[0]},source:'two_stock_reads',atomic:false,ecuCrc:false,ecuSequence:false};
  });}
  async snapshot(sequence){
    assert(this.experimental,'experimental service disabled');return this.exclusive('ready',async()=>{
      const req=modelRequest(this.next(),sequence);await this.sendBlock(req);
      const result=parseModelReply(await this.receiveBlock(),req);await this.acknowledge();await this.expectReady();return result;
    });
  }
}
module.exports={block,complement,KLineSession};

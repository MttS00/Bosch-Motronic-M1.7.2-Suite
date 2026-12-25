// Offline CPU-level serial event model. No real serial port, wire framing,
// oscilloscope capture, cycle timing, or firmware file generation.
'use strict';
const assert=require('node:assert/strict');
const {CPU}=require('./test_handler_v02');
const TABLE=0x4431,STOP=0xa000;
class SerialCPU extends CPU {
  constructor(code){super(code);this.tx=[];this.xdata.fill(0);this.put(0x81,0xd5);this.dptr=TABLE;}
  put(addr,val){super.put(addr,val);if(addr===0x99&&this.tx)this.tx.push(val&255);}
  invoke(entry){const sp=this.sp;this.push(STOP&255);this.push(STOP>>8);assert.equal(this.run(entry,[STOP],20000),STOP);assert.equal(this.sp,sp);}
  stableWake(address,start=0,stop=1){
    assert(Number.isInteger(address)&&address>=0&&address<=255);assert([0,1].includes(start)&&[0,1].includes(stop));
    // Supply stable SAMPLE decisions, not a physical waveform. The stock
    // routine 1D2B performs the bit assembly, start/stop/address checks,
    // original reset/initialization and state-save. No timing is inferred.
    this.iram[0x3b]=0x20;this.iram[0x7d]=TABLE>>8;this.iram[0x6d]=TABLE&255;
    this.invoke(0x1d8e);
    for(const sample of [start,...Array.from({length:8},(_,i)=>(address>>i)&1),stop]){
      this.xdata.copy(this.iram,0x2e,0x80,0x86);this.iram[0x31]=sample;this.invoke(0x1d2b);
    }
    return !!this.bit(0x4a);
  }
  afterWake(){
    assert(this.stableWake(0x10),'stock wake address not recognized');assert.equal(this.bit(0x53),0);assert.equal(this.tx.length,0);
  }
  tick(rx){
    assert.equal(this.tx.length,0);
    // SBUF read and write are distinct UART hardware operations; inject a
    // received byte without treating it as a new outgoing write.
    if(rx!==undefined){assert(Number.isInteger(rx)&&rx>=0&&rx<=255);super.put(0x99,rx);this.putBit(0x98,1);}
    this.invoke(0x8105);
    const tx=this.tx.splice(0);assert(tx.length<=1,'multiple TX in scheduler tick');
    // For an event with an enabled serial interrupt, model completion by
    // executing the real serial vector. No ninth bit, echo or baud modeled.
    if(tx.length&&this.bit(0xac))this.invoke(0x0023);
    assert.equal(this.tx.length,0);return tx[0];
  }
  get state(){return {counter:this.xdata[0x95],service:this.xdata[0x9a],phase:this.xdata[0x9b],cursor:this.xdata[0x97]};}
}
class BenchModel {
  constructor(code,{cpu=new SerialCPU(code),afterWake=true}={}){this.cpu=cpu;this.events=[];this.ticks=0;this.nextByte=undefined;if(afterWake)this.cpu.afterWake();}
  event(dir,byte){this.events.push({tick:this.ticks,dir,byte});}
  tick(input){if(input!==undefined)this.event('host',input);this.ticks++;const b=this.cpu.tick(input);if(b!==undefined)this.event('ecu',b);return b;}
  ecuByte(){for(let i=0;i<1000;i++){const b=this.tick();if(b!==undefined)return b;}throw Error('CPU model timed out');}
  sendHostByte(b){const out=this.tick(b);return out===undefined?this.ecuByte():out;}
  receiveBlock(first){const a=[first===undefined?this.ecuByte():first];assert(a[0]>=3&&a[0]<=19,'stock reply length');for(let i=0;i<a[0];i++){a.push(this.sendHostByte(a[i]^255));}assert.equal(a[a.length-1],3,'block terminator');return Buffer.from(a);}
  sendBlock(block){assert(Buffer.isBuffer(block)&&block.length===block[0]+1&&block[0]>=3&&block[0]<=16&&block.at(-1)===3);
    for(let i=0;i<block.length-1;i++)assert.equal(this.sendHostByte(block[i]),block[i]^255,'ECU complement');
    const out=this.tick(block.at(-1));assert.equal(out,undefined,'unexpected TX immediately after terminator');
  }
  identify(){assert.equal(this.ecuByte(),0x55);assert.equal(this.ecuByte(),0x00);assert.equal(this.ecuByte(),0x81);assert.equal(this.tick(0x7e),undefined);
    const blocks=[];let counter=0;
    for(let i=0;i<5;i++){const b=this.receiveBlock();assert.equal(b[1],++counter);assert.equal(b[2],0xf6);blocks.push(b);this.sendBlock(Buffer.from([3,++counter,9,3]));}
    const ready=this.receiveBlock();assert.equal(ready[1],++counter);assert.equal(ready[2],9);return {blocks,ready};
  }
}
module.exports={SerialCPU,BenchModel};

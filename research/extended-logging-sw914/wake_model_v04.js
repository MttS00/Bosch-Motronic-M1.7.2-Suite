// Virtual byte model only: no serial device access or real UART configuration.
'use strict';
const assert=require('node:assert/strict');
const {SerialCPU,BenchModel}=require('./serial_session_v03');
const W=require('./wake_v04');
class WakeCPU extends SerialCPU {
  constructor(code){super(code);this.iram[0x7d]=0x44;this.iram[0x6d]=0x31;this.iram[0x3b]=0;this.invoke(0x21f3);this.put(0x87,0);this.put(0x98,0x90);this.put(0xd8,0xc0);assert.equal(this.tx.length,0);}
  tick(rx,mark=true){if(rx!==undefined)this.putBit(0x9a,mark);return super.tick(rx);}
  get wakeState(){return {stage:this.xdata[W.STAGE],ttl:this.xdata[W.TIMER],mode:this.xdata[W.MODE],listener:this.xdata[W.LISTENER],ads:this.bit(0x4a)};}
}
class WakeBench extends BenchModel {
  constructor(code){super(code,{cpu:new WakeCPU(code),afterWake:false});}
  sendWake(){assert.equal(this.tick(),undefined);for(const n of W.TOKEN)assert.equal(this.tick(n),undefined);assert.equal(this.cpu.wakeState.mode,W.TAG);assert.equal(this.cpu.bit(0x4a),1);}
  sample(k,legacy){const c=this.cpu;c.xdata.copy(c.iram,0x2e,0x80,0x86);c.dptr=0x4431;c.putBit(3,!legacy);c.putBit(0xb0,k);c.invoke(0x80a0);assert.equal(c.bit(3),+!legacy,'legacy input changed');}
  sampledWord(address,{source='k',start=0,stop=1,other=()=>1}={}){
    this.cpu.invoke(0x1d8e);const bits=[start,...Array.from({length:8},(_,i)=>(address>>i)&1),stop];
    const sample=(n,i)=>this.sample(source==='k'?n:other(i),source==='legacy'?n:other(i));
    this.sample(1,1);sample(0,-1); // start edge decisions, not electrical timing
    for(let i=0;i<bits.length;i++)for(let j=0;j<20;j++)sample(bits[i],i*20+j);
    return !!this.cpu.bit(0x4a);
  }
  resetStock(){this.cpu.iram[0x3b]=0x20;this.cpu.invoke(0x0b4b);this.cpu.iram[0x3b]=0;assert.equal(this.cpu.bit(0x4a),0);assert.deepEqual(this.cpu.wakeState,{stage:0,ttl:0,mode:0,listener:0,ads:0});}
}
module.exports={WakeCPU,WakeBench};

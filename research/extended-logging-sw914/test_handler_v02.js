// Isolated instruction emulator and deterministic tests. No peripheral simulation,
// board communication, real-time guarantees or firmware-file generation.
'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {load}=require('./audit_serial');
const {graph}=require('./diag_disasm');
const {encode,decode,CHANNELS}=require('./snapshot');
const H=require('./handler_v02');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
class CPU {
  constructor(code){this.code=code;this.iram=Buffer.alloc(256);this.sfr=Buffer.alloc(128);this.xdata=Buffer.alloc(65536,0xa5);this.pc=0;this.steps=0;this.maxsp=0;this.xwrites=[];this.xreads=[];}
  get(a){if(a===0xd0){const p=this.sfr[0x50]&0xfe;let v=this.a,n=0;while(v){n^=v&1;v>>=1;}return p|n;}return a<128?this.iram[a]:this.sfr[a-128];}
  put(a,v){(a<128?this.iram:this.sfr)[a<128?a:a-128]=v&255;}
  get a(){return this.sfr[0x60];}set a(v){this.put(0xe0,v);}
  get carry(){return this.get(0xd0)>>7;}set carry(v){this.put(0xd0,(this.get(0xd0)&0x7f)|(v?0x80:0));}
  get dptr(){return this.get(0x82)|(this.get(0x83)<<8);}set dptr(v){this.put(0x82,v);this.put(0x83,v>>8);}
  get sp(){return this.get(0x81);}
  regAddr(r){return (this.get(0xd0)&0x18)+(r&7);}
  reg(r){return this.iram[this.regAddr(r)];}wr(r,v){this.iram[this.regAddr(r)]=v&255;}
  bit(n){return (this.get(n<0x80?0x20+(n>>3):n&0xf8)>>(n&7))&1;}
  putBit(n,v){const addr=n<0x80?0x20+(n>>3):n&0xf8,mask=1<<(n&7);this.put(addr,(this.get(addr)&~mask)|(v?mask:0));}
  push(v){assert(this.sp<255,'stack overflow');this.put(0x81,this.sp+1);this.iram[this.sp]=v;this.maxsp=Math.max(this.maxsp,this.sp);}
  pop(){assert(this.sp>0,'stack underflow');const v=this.iram[this.sp];this.put(0x81,this.sp-1);return v;}
  readx(addr){this.xreads.push(addr);return this.xdata[addr];}writex(addr,v){this.xwrites.push(addr);this.xdata[addr]=v;}
  run(entry,stops,limit=10000){
    this.pc=entry;this.maxsp=Math.max(this.maxsp,this.sp);
    for(let i=0;i<limit;i++){
      if(stops.includes(this.pc))return this.pc;
      if(this.onInstruction)this.onInstruction(this,this.pc);
      const p=this.pc,o=this.code[p],a=this.code[p+1],b=this.code[p+2];this.steps++;
      let n=1;const jump=(q)=>{this.pc=q&0xffff;n=0;};const rel=(v,k)=>jump(p+k+(v<128?v:v-256));
      const cjne=(l,r,v,k)=>{this.carry=l<r;if(l!==r)rel(v,k);else n=k;};
      if(o===2)jump(a*256+b);
      else if(o===0x12){this.push((p+3)&255);this.push((p+3)>>8);jump(a*256+b);}
      else if(o===0x22||o===0x32){const hi=this.pop(),lo=this.pop();jump(hi*256+lo);}
      else if(o===0x00){}
      else if(o===0xc0){this.push(this.get(a));n=2;}
      else if(o===0xd0){this.put(a,this.pop());n=2;}
      else if(o===0x90){this.dptr=a*256+b;n=3;}
      else if(o===0xa3)this.dptr=(this.dptr+1)&0xffff;
      else if(o===0xe5){this.a=this.get(a);n=2;}
      else if(o===0xf5){this.put(a,this.a);n=2;}
      else if(o===0x75){this.put(a,b);n=3;}
      else if(o===0x85){this.put(b,this.get(a));n=3;}
      else if(o===0x86||o===0x87){this.put(a,this.iram[this.reg(o&1)]);n=2;}
      else if(o===0x74){this.a=a;n=2;}
      else if(o>=0x78&&o<=0x7f){this.wr(o&7,a);n=2;}
      else if(o>=0xe8&&o<=0xef)this.a=this.reg(o&7);
      else if(o>=0xf8&&o<=0xff)this.wr(o&7,this.a);
      else if(o>=0x88&&o<=0x8f){this.put(a,this.reg(o&7));n=2;}
      else if(o>=0xa8&&o<=0xaf){this.wr(o&7,this.get(a));n=2;}
      else if(o===0x05){this.put(a,this.get(a)+1);n=2;}
      else if(o>=8&&o<=15)this.wr(o&7,this.reg(o&7)+1);
      else if(o===0x15){this.put(a,this.get(a)-1);n=2;}
      else if(o>=0x18&&o<=0x1f)this.wr(o&7,this.reg(o&7)-1);
      else if(o===0x54){this.a&=a;n=2;}
      else if(o===0x53){this.put(a,this.get(a)&b);n=3;}
      else if(o===0x43){this.put(a,this.get(a)|b);n=3;}
      else if(o===0x45){this.a|=this.get(a);n=2;}
      else if(o>=0x48&&o<=0x4f)this.a|=this.reg(o&7);
      else if(o>=0x28&&o<=0x2f){const v=this.a+this.reg(o&7);this.carry=v>255;this.a=v&255;}
      else if(o>=0x98&&o<=0x9f){const v=this.a-this.reg(o&7)-this.carry;this.carry=v<0;this.a=v&255;}
      else if(o===0x64){this.a^=a;n=2;}
      else if(o===0x65){this.a^=this.get(a);n=2;}
      else if(o>=0x68&&o<=0x6f)this.a^=this.reg(o&7);
      else if(o===0x24){const v=this.a+a;this.carry=v>255;this.a=v;n=2;}
      else if(o===0x25||o===0x35){const l=this.a,r=this.get(a),ci=o===0x35?this.carry:0,v=l+r+ci;const psw=this.get(0xd0);const ac=((l&15)+(r&15)+ci)>15,ov=((l&127)+(r&127)+ci>127)!==(v>255);this.put(0xd0,(psw&0x3b)|(v>255?0x80:0)|(ac?0x40:0)|(ov?4:0));this.a=v;n=2;}
      else if(o>=0x94&&o<=0x97){const l=this.a,r=o===0x94?a:o===0x95?this.get(a):this.iram[this.reg(o&1)],ci=this.carry,v=l-r-ci;const psw=this.get(0xd0),ac=(l&15)<((r&15)+ci),ov=((l&127)<((r&127)+ci))!==(v<0);this.put(0xd0,(psw&0x3b)|(v<0?0x80:0)|(ac?0x40:0)|(ov?4:0));this.a=v;n=o<=0x95?2:1;}
      else if(o===0xe4)this.a=0;
      else if(o===4)this.a++;
      else if(o===0x14)this.a--;
      else if(o===0xc3)this.carry=0;
      else if(o===0xd3)this.carry=1;
      else if(o===0xb3)this.carry=!this.carry;
      else if(o===0xf4)this.a^=255;
      else if(o===0xb2){this.putBit(a,!this.bit(a));n=2;}
      else if(o===0xc2||o===0xd2){this.putBit(a,o===0xd2);n=2;}
      else if(o===0xa2){this.carry=this.bit(a);n=2;}
      else if(o===0x92){this.putBit(a,this.carry);n=2;}
      else if(o===0x33){const v=this.a,ci=this.carry;this.a=(v<<1)|ci;this.carry=v>>7;}
      else if(o===0x13){const v=this.a,ci=this.carry;this.a=(v>>1)|(ci<<7);this.carry=v&1;}
      else if(o===0x03){const v=this.a;this.a=(v>>1)|(v<<7);}
      else if(o===0x23){const v=this.a;this.a=(v<<1)|(v>>7);}
      else if(o===0xc4)this.a=(this.a>>4)|(this.a<<4);
      else if(o===0xc5){const v=this.get(a);this.put(a,this.a);this.a=v;n=2;}
      else if(o>=0xc8&&o<=0xcf){const v=this.reg(o&7);this.wr(o&7,this.a);this.a=v;}
      else if(o===0xe0)this.a=this.readx(this.dptr);
      else if(o===0xf0)this.writex(this.dptr,this.a);
      else if(o===0xe2||o===0xe3)this.a=this.readx((this.get(0xa0)<<8)|this.reg(o&1));
      else if(o===0xf2||o===0xf3)this.writex((this.get(0xa0)<<8)|this.reg(o&1),this.a);
      else if(o===0xe6||o===0xe7)this.a=this.iram[this.reg(o&1)];
      else if(o===0xf6||o===0xf7)this.iram[this.reg(o&1)]=this.a;
      else if(o===0x16||o===0x17){const addr=this.reg(o&1);this.iram[addr]=(this.iram[addr]-1)&255;}
      else if(o===0xa6||o===0xa7){this.iram[this.reg(o&1)]=this.get(a);n=2;}
      else if(o===0x76||o===0x77){this.iram[this.reg(o&1)]=a;n=2;}
      else if(o===0x93)this.a=this.code[(this.a+this.dptr)&0xffff];
      else if(o===0x73)jump((this.a+this.dptr)&0xffff);
      else if(o===0xb4)cjne(this.a,a,b,3);
      else if(o===0xb5)cjne(this.a,this.get(a),b,3);
      else if(o>=0xb8&&o<=0xbf)cjne(this.reg(o&7),a,b,3);
      else if(o===0x70||o===0x60||o===0x50||o===0x40||o===0x80){const yes=o===0x70?this.a!==0:o===0x60?this.a===0:o===0x50?!this.carry:o===0x40?this.carry:true;if(yes)rel(a,2);else n=2;}
      else if(o===0x20||o===0x30){if(this.bit(a)===(o===0x20?1:0))rel(b,3);else n=3;}
      else if(o===0x10){if(this.bit(a)){this.putBit(a,0);rel(b,3);}else n=3;}
      else if(o===0xd5){this.put(a,this.get(a)-1);if(this.get(a))rel(b,3);else n=3;}
      else if(o>=0xd8&&o<=0xdf){this.wr(o&7,this.reg(o&7)-1);if(this.reg(o&7))rel(a,2);else n=2;}
      else throw Error(`unsupported opcode ${o.toString(16)} at ${p.toString(16)}`);
      if(n)this.pc=(p+n)&0xffff;
    }throw Error('instruction limit');
  }
}
let seed=0x914276;function rand(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed&255;}
function initialize(code,{sequence=0,counter=0,service=H.REQUEST,sp=0xdb}={}){
  const c=new CPU(code);for(let n=0;n<256;n++)c.iram[n]=rand();for(let n=0;n<128;n++)c.sfr[n]=rand();
  c.put(0x81,sp);c.put(0xd0,c.get(0xd0)&0xc7);c.put(0xa0,0);c.put(0xf0,service);c.dptr=0x4431;
  c.iram[0x33]=3;c.iram[0x34]=6;c.iram[0x30]=0xa7;c.iram[0x2e]=counter;
  Buffer.from([6,counter,service,1,sequence>>8,sequence&255,3]).copy(c.xdata,0xa1);return c;
}
function state(c){return {iram:Buffer.from(c.iram),sfr:Buffer.from(c.sfr),psw:c.get(0xd0),sp:c.sp,xdata:Buffer.from(c.xdata)};}
function fallback(c,stats){
  const before=state(c);assert.equal(c.run(H.HOOK,[H.FALLBACK,0x080a]),H.FALLBACK);
  assert.equal(c.sp,before.sp);assert.equal(c.get(0xd0),before.psw);assert.equal(c.a,before.sfr[0x60]);
  const normalized=Buffer.from(c.sfr);normalized[0x50]&=0xfe;before.sfr[0x50]&=0xfe;assert.deepEqual(normalized,before.sfr);
  for(let n=0;n<256;n++)if(n<=before.sp||n>c.maxsp)assert.equal(c.iram[n],before.iram[n],`IRAM ${n.toString(16)}`);
  assert.deepEqual(c.xdata,before.xdata);assert.equal(c.xwrites.length,0);stats.fallback++;stats.maxGateStack=Math.max(stats.maxGateStack,c.maxsp-before.sp);
}
function accepted(c,sequence,counter,stats,entry=H.HOOK){
  const before=state(c),sample=Object.fromEntries(CHANNELS.map((n,i)=>[n,c.iram[H.RAW[i]]]));
  assert.equal(c.run(entry,[H.FALLBACK,H.STOCK_SEND,0x0b21]),H.STOCK_SEND,`entry=${entry.toString(16)} counter=${counter} state=${c.iram[0x33]} cursor=${c.iram[0x30]}`);
  const response=Buffer.concat([Buffer.from([17,(counter+1)&255,H.RESPONSE]),encode(sequence,sample),Buffer.from([3])]);
  assert.deepEqual(c.xdata.subarray(0xb1,0xc3),response);assert.deepEqual(decode(c.xdata.subarray(0xb4,0xc2)).sample,sample);
  assert.equal(c.iram[0x33],5);assert.equal(c.iram[0x34],0);assert.equal(c.iram[0x2e],(counter+1)&255);
  assert.equal(c.sp,before.sp);assert.equal(c.get(0xf0),before.sfr[0x70]);assert.equal(c.dptr,0x4431);assert.equal(c.get(0xd0)&0x38,0);
  const clobbers=[0,1,4,5,0x2e,0x33,0x34];if(entry===0x831f)clobbers.push(0x0a); // stock parser clears 0A when 3B=0
  for(let n=0;n<256;n++)if(!clobbers.includes(n)&&(n<=before.sp||n>c.maxsp))assert.equal(c.iram[n],before.iram[n],`IRAM ${n.toString(16)}`);
  assert.deepEqual(c.xwrites,[...Array.from({length:18},(_,i)=>0xb1+i)]);
  for(let n=0;n<65536;n++)if(n<0xb1||n>0xc2)assert.equal(c.xdata[n],before.xdata[n]);
  if(entry===H.HOOK){stats.accepted++;stats.maxHandlerSteps=Math.max(stats.maxHandlerSteps,c.steps);stats.minHandlerSteps=Math.min(stats.minHandlerSteps,c.steps);stats.maxHandlerStack=Math.max(stats.maxHandlerStack,c.maxsp-before.sp);}
  else{stats.parserAccepted++;stats.maxParserSteps=Math.max(stats.maxParserSteps,c.steps);}
  // Follow actual stock common send setup and state-save routine, stopping BEFORE serial decision.
  assert.equal(c.run(H.STOCK_SEND,[0x0b2a]),0x0b2a);
  assert.equal(c.iram[0x34],1);assert.equal(c.iram[0x2f],0xb1);assert.deepEqual(c.xdata.subarray(0x95,0x9d),c.iram.subarray(0x2e,0x36));assert.equal(c.sp,before.sp);
  stats.stockTail++;
}
function stockRam(c,count,address,stats){
  c.iram[0x34]=0;c.iram[0x33]=5;c.iram[0x29]|=4;c.xdata[0xa4]=count;c.xdata[0xa5]=0;c.xdata[0xa6]=address;
  const before=state(c);assert.equal(c.run(0x083e,[H.STOCK_SEND]),H.STOCK_SEND);
  // Stock setup clobbers R0/R1/R4, so avoid their addresses in this isolated proof.
  const expected=Buffer.concat([Buffer.from([count+3,(before.iram[0x2e]+1)&255,0xfe]),before.iram.subarray(address,address+count),Buffer.from([3])]);
  assert.deepEqual(c.xdata.subarray(0xb1,0xb1+expected.length),expected);stats.stockRam++;
}
function stockRom(c,count,address,stats){
  c.iram[0x34]=0;c.iram[0x33]=6;c.iram[0x29]|=4;c.xdata[0xa4]=count;c.xdata[0xa5]=address>>8;c.xdata[0xa6]=address&255;
  const before=state(c);assert.equal(c.run(0x08b5,[H.STOCK_SEND]),H.STOCK_SEND);
  const expected=Buffer.concat([Buffer.from([count+3,(before.iram[0x2e]+1)&255,0xfd]),c.code.subarray(address,address+count),Buffer.from([3])]);
  assert.deepEqual(c.xdata.subarray(0xb1,0xb1+expected.length),expected);stats.stockRom++;
}
function parserBaseline(stock,modified,service,stats,invalid=null){
  const counter=rand(),c=initialize(modified,{counter,service});c.iram[0x2e]=(counter-1)&255;c.xdata[0x110]=0;
  if(service===1||service===3)Buffer.from([6,counter,service,2,0,0x36,3]).copy(c.xdata,0xa1);
  if(service===8){Buffer.from([4,counter,8,4,3]).copy(c.xdata,0xa1);c.iram[0x30]=0xa5;}
  if(invalid==='counter')c.xdata[0xa2]^=1;
  if(invalid==='end')c.xdata[0xa7]=4;
  if(invalid==='version')c.xdata[0xa4]=2;
  const original=new CPU(stock);original.iram.set(c.iram);original.sfr.set(c.sfr);original.xdata.set(c.xdata);
  assert.equal(c.run(0x831f,[0x0b21]),0x0b21);assert.equal(original.run(0x831f,[0x0b21]),0x0b21);
  const expected=invalid?4:({1:5,3:6,8:7})[service];assert.equal(c.iram[0x33],expected);assert.equal(c.iram[0x34],0);
  assert.equal(c.sp,original.sp);assert.equal(c.get(0xd0),original.get(0xd0));assert.equal(c.dptr,original.dptr);assert.equal(c.a,original.a);
  for(let i=0;i<256;i++)if(i<=c.sp||i>Math.max(c.maxsp,original.maxsp))assert.equal(c.iram[i],original.iram[i]);
  assert.deepEqual(c.xdata,original.xdata);assert.equal(c.xwrites.length,0);
  if(invalid)stats.parserRejected++;else stats.stockParserEquivalence++;
}
function repeatedSession(image,stats){
  // Model a completed block receive, then run the actual stock parser/state
  // transitions and ACK builder. UART delivery/byte acknowledgments are omitted.
  const c=initialize(image,{counter:0xfe});c.iram[0x2e]=0xfd;c.iram[0x7d]=0x44;c.iram[0x6d]=0x31;c.xdata[0x110]=0;
  function receive(block){c.put(0xd0,c.get(0xd0)&0xc7);c.put(0xa0,0);c.dptr=0x4431;c.iram[0x34]=6;c.iram[0x30]=0xa1+block.length-1;block.copy(c.xdata,0xa1);}
  for(let i=0;i<256;i++){
    const counter=(c.iram[0x2e]+1)&255,sequence=(65500+i)&65535;
    for(const address of H.RAW)c.iram[address]=rand();
    const sample=Object.fromEntries(CHANNELS.map((n,j)=>[n,c.iram[H.RAW[j]]]));
    receive(Buffer.from([6,counter,H.REQUEST,1,sequence>>8,sequence&255,3]));
    assert.equal(c.run(0x831f,[H.STOCK_SEND,0x0b21]),H.STOCK_SEND);
    const responseCounter=(counter+1)&255;
    assert.deepEqual(c.xdata.subarray(0xb1,0xc3),Buffer.concat([Buffer.from([17,responseCounter,H.RESPONSE]),encode(sequence,sample),Buffer.from([3])]));
    assert.equal(c.run(H.STOCK_SEND,[0x0b2a]),0x0b2a);
    const ackCounter=(responseCounter+1)&255;
    receive(Buffer.from([3,ackCounter,9,3]));assert.equal(c.run(0x831f,[0x0b21]),0x0b21);
    assert.equal(c.iram[0x33],3);assert.equal(c.iram[0x34],0);assert.equal(c.iram[0x2e],ackCounter);
    assert.equal(c.run(0x0b21,[0x0b2a]),0x0b2a);
    assert.equal(c.run(0x07c9,[H.STOCK_SEND]),H.STOCK_SEND);
    assert.deepEqual(c.xdata.subarray(0xb1,0xb5),Buffer.from([3,(ackCounter+1)&255,9,3]));
    assert.equal(c.run(H.STOCK_SEND,[0x0b2a]),0x0b2a);assert.equal(c.sp,0xdb);stats.repeatedSession++;
  }
}
function speedProducer(stock,stats){
  // Isolate actual 64E1-64FD plus captured internal shifter 05A7. The input is
  // a synthetic 24-bit intermediate, not a measured crank speed or timer value.
  const vals=[0,1,0xff,0x100,0x3fff,0x4000,0xffff,0x10000,0x3fffff,0x400000,0x7fffff,0x800000,0xfffffe,0xffffff];
  const sat=v=>Number(v>255n?255n:v);
  function stage(value,exponent){
    let remaining=exponent;
    if(exponent>=128){value=Number(BigInt(value)>>BigInt(256-exponent));remaining=0;}
    else while(remaining&&value<0x800000){value*=2;remaining--;}
    if(remaining)value=(value&0xffff)|0xff0000;
    return {value,remaining,high:value>>>16};
  }
  for(let exponent=0;exponent<256;exponent++)for(const value of vals){
    const c=new CPU(stock);c.put(0x81,0xdb);c.a=exponent;c.wr(7,value>>16);c.wr(6,value>>8);c.wr(5,value);
    assert.equal(c.run(0x64e1,[0x64fe]),0x64fe);
    const a=stage(value,exponent),b=stage(a.value,(a.remaining+1)&255),d=stage(b.value,(b.remaining+1)&255);
    assert.equal(c.iram[0x3b],a.high);assert.equal(c.iram[3],b.high);assert.equal(c.iram[0x3c],d.high);
    // Restrict the coarse/fine relation to a deliberately bounded exponent
    // window. Arbitrary 126/127 synthetic exponents can wrap into signed right shifts.
    if(exponent<=32||exponent>=224){
      const shifted=exponent<128?BigInt(value)<<BigInt(exponent):BigInt(value)>>BigInt(256-exponent);
      assert.equal(c.iram[0x3b],sat(shifted>>16n));assert.equal(c.iram[3],sat(shifted>>15n));assert.equal(c.iram[0x3c],sat(shifted>>14n));stats.speedRatio++;
    }
    assert.equal(c.sp,0xdb);stats.speedProducer++;
  }
}
function execute(dir){
  const stock=load(dir),oldHash=hash(stock);const cfg=graph(stock);
  assert.equal(stock.subarray(0x4431,0x4431+19).toString('hex'),'0102030405060708090a0b0cfefdfcfbfaf9f6');
  assert.deepEqual((cfg.incoming.get(H.HOOK)||[]).map(d=>d.p),[0x839e]);assert(!cfg.seen.has(H.HOOK+1)&&!cfg.seen.has(H.HOOK+2));
  const virtual={gate:0xb000,builder:0xb100,crc:0xb200,tail:0xb300};
  // Prefer one contiguous analysis candidate excluding the known flag at 4240.
  // The split alternative overlaps the possible expansion of the stock descriptor list.
  const candidate={gate:0x415a,builder:0x41b1,crc:0x41f3,tail:0x4222};
  const splitCandidate={gate:0x4525,builder:0x424e,crc:0x5fd1,tail:0x457c};
  const regions=[[0x415a,0x4240],[0x4525,0x4590],[0x424e,0x4290],[0x5fd1,0x6000]];
  const combined=H.simulatedImage(stock,candidate);
  const split=H.simulatedImage(stock,splitCandidate);
  for(const m of [...combined.modules,...split.modules]){assert(regions.some(([a,b])=>m.address>=a&&m.address+m.bytes.length<=b));for(const d of cfg.seen.values())assert(d.p+d.n<=m.address||d.p>=m.address+m.bytes.length);}
  const stats={fallback:0,accepted:0,parserAccepted:0,parserRejected:0,stockParserEquivalence:0,stockTail:0,stockRam:0,stockRom:0,repeatedSession:0,speedProducer:0,speedRatio:0,maxGateStack:0,maxHandlerStack:0,minHandlerSteps:Infinity,maxHandlerSteps:0,maxParserSteps:0};
  for(const layout of [virtual,candidate,splitCandidate]){
    const {image}=H.simulatedImage(stock,layout);
    for(let service=0;service<256;service++)if(service!==H.REQUEST)fallback(initialize(image,{service,counter:rand(),sequence:(rand()<<8)|rand()}),stats);
    const mutations=[c=>c.iram[0x33]=2,c=>c.iram[0x34]=5,c=>c.put(0xa0,1),c=>c.put(0xd0,c.get(0xd0)|8),c=>c.put(0xd0,c.get(0xd0)|0x10),c=>c.put(0xd0,c.get(0xd0)|0x20),c=>c.iram[0x30]=0xa6,c=>c.xdata[0xa1]=5,c=>c.xdata[0xa2]^=1,c=>c.xdata[0xa3]^=1,c=>c.xdata[0xa4]=2,c=>c.xdata[0xa7]=4];
    for(const mutate of mutations)for(let k=0;k<8;k++){const c=initialize(image,{counter:rand()});mutate(c);fallback(c,stats);}
    for(let k=0;k<256;k++){const sequence=(k*257)&65535;accepted(initialize(image,{sequence,counter:k}),sequence,k,stats);}
    for(const sequence of [0,1,255,256,65534,65535])for(const counter of [0,254,255])accepted(initialize(image,{sequence,counter}),sequence,counter,stats);
    for(const sp of [0x52,0xd5,0xdb,0xf5,0xfb]){
      accepted(initialize(image,{sequence:65535,counter:255,sp}),65535,255,stats);
      fallback(initialize(image,{service:1,sp}),stats);
    }
  }
  for(let counter=0;counter<256;counter++){
    const sequence=counter*257,c=initialize(combined.image,{sequence,counter});c.iram[0x2e]=(counter-1)&255;c.xdata[0x110]=0;
    accepted(c,sequence,counter,stats,0x831f);
  }
  for(let k=0;k<32;k++){
    for(const service of [1,3,8])parserBaseline(stock,combined.image,service,stats);
    for(const invalid of ['counter','end','version'])parserBaseline(stock,combined.image,H.REQUEST,stats,invalid);
  }
  repeatedSession(combined.image,stats);
  for(let n=1;n<=16;n++)for(const address of [0x36,0x50,0x60,0x90])stockRam(initialize(stock,{counter:rand()}),n,address,stats);
  for(let n=1;n<=16;n++)for(const address of [0,0x100,0x1ff0,0x2000,0x5000,0x8000])stockRom(initialize(stock,{counter:rand()}),n,address,stats);
  speedProducer(stock,stats);
  const benchmark={bitwise_min:Infinity,bitwise_max:0,bytewise_min:Infinity,bytewise_max:0,cases:0};
  const bitwise=H.simulatedImage(stock,virtual,'bitwise').image;
  for(let k=0;k<256;k++){
    const sequence=k*257,base=initialize(combined.image,{counter:k,sequence}),old=new CPU(bitwise);
    old.iram.set(base.iram);old.sfr.set(base.sfr);old.xdata.set(base.xdata);
    assert.equal(base.run(H.HOOK,[H.STOCK_SEND]),H.STOCK_SEND);assert.equal(old.run(H.HOOK,[H.STOCK_SEND]),H.STOCK_SEND);
    assert.deepEqual(base.xdata,old.xdata);
    benchmark.bitwise_min=Math.min(benchmark.bitwise_min,old.steps);benchmark.bitwise_max=Math.max(benchmark.bitwise_max,old.steps);
    benchmark.bytewise_min=Math.min(benchmark.bytewise_min,base.steps);benchmark.bytewise_max=Math.max(benchmark.bytewise_max,base.steps);benchmark.cases++;
  }
  assert.equal(hash(stock),oldHash); // stock buffer not altered
  const changed=[];for(let p=0;p<stock.length;p++)if(combined.image[p]!==stock[p])changed.push(p);
  assert(changed.every(p=>p>=0x2000));assert(changed.every(p=>p>=H.HOOK&&p<H.HOOK+3||combined.modules.some(m=>p>=m.address&&p<m.address+m.bytes.length)));
  return {scope:'synthetic isolated MCS-51 instructions; no ECU/peripheral/real-time test, no firmware file written',
    hook:'83A3',original_target:'8486',stock_send_reentry:'080A',stats,crc_instruction_comparison:benchmark,
    candidate_layout:combined.modules.map(m=>({name:m.name,code_start:m.address.toString(16).toUpperCase(),code_end:(m.address+m.bytes.length-1).toString(16).toUpperCase(),bytes:m.bytes.length})),
    split_layout_exact_stock_only:split.modules.map(m=>({name:m.name,code_start:m.address.toString(16).toUpperCase(),code_end:(m.address+m.bytes.length-1).toString(16).toUpperCase(),bytes:m.bytes.length})),
    code_module_bytes:combined.modules.reduce((n,m)=>n+m.bytes.length,0),candidate_ff_bytes:230,
    known_flag_4240_unchanged:combined.image[0x4240]===stock[0x4240],stock_descriptor_4241_424d_unchanged:combined.image.subarray(0x4241,0x424e).equals(stock.subarray(0x4241,0x424e)),
    changed_code_bytes_in_simulation:changed.length,internal_rom_identical:true,stock_input_hash_before_and_after:oldHash};
}
if(require.main===module)console.log(JSON.stringify(execute(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')),null,2));
module.exports={execute,CPU};



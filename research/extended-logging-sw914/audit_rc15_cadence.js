'use strict';
// Stock static caller evidence and seeded timer ISR; no wall-clock measurement.
const assert=require('node:assert/strict');
const {load}=require('./audit_serial');
const {graph,listing}=require('./diag_disasm');
const {FullInput}=require('./test_wake_rc2');
function run(dir){
  const stock=load(dir),{incoming}=graph(stock);
  const refs=a=>(incoming.get(a)||[]).map(d=>d.p).sort((a,b)=>a-b);
  assert.deepEqual(refs(0x1c9e),[0x00b2,0x809d]);
  assert.deepEqual(refs(0x809d),[0x6616]);
  assert.deepEqual(refs(0x2624),[0x2055]);
  const raw=(p,s)=>assert.equal(stock.subarray(p,p+s.length/2).toString('hex'),s);
  raw(0x001b,'022050');raw(0x2055,'022624');
  raw(0x0080,'302d4bc22d');raw(0x00b2,'121c9e');raw(0x6616,'12809d');
  raw(0x2645,'d22dd22f');raw(0x2656,'d22dd22f');raw(0x262e,'102f2a');
  raw(0x60d9,'758911');raw(0x63ca,'758911');
  let cases=0,irqCalls=0,coalesced=0;
  for(const a of [0,1,0x55,0xff])for(const b of [0,1,0xaa,0xff])
  for(const mode of [0,1])for(const latch of [0,1]){
    const c=new FullInput(stock).cpu;c.iram[0x68]=64;
    c.iram[0x66]=a;c.iram[0x67]=b;c.iram[0x64]=b;c.iram[0x65]=a;
    c.iram[3]=0x12;c.iram[7]=0x34;c.iram[1]=0x56;c.iram[0]=0x78;
    c.putBit(0x30,mode);c.putBit(0x2f,0);c.putBit(0x2d,latch);
    // 85 01 69 and 85 00 6A are direct-to-direct MOV, NOT immediates.
    const phaseA=mode?[0x12,0x34]:[a,b],phaseB=mode?[0x56,0x78]:[b,a];
    for(let i=0;i<6;i++){
      c.putBit(0x3f,1); // isolate second-phase return from unrelated monitor/reset path
      c.invoke(0x001b);irqCalls++;
      assert.equal(c.bit(0x2f),i%2===0?1:0);
      assert.equal(c.bit(0x2d),1);
      assert.deepEqual([c.get(0x8d),c.get(0x8b)],i%2===0?phaseA:phaseB);
    }
    // Three producer events without a clear still yield only one set bit.
    coalesced++;c.putBit(0x2d,0);
    c.putBit(0x3f,1);c.invoke(0x001b);irqCalls++;assert.equal(c.bit(0x2d),1);
    cases++;
  }
  return {scope:'stock static CFG and seeded logical Timer 1 ISR; not measured cadence',
    wakeIncoming:refs(0x1c9e),alternateCaller:refs(0x809d),
    timerVector:listing(stock,0x001b,0x001e).concat(listing(stock,0x2050,0x2058)),
    gatedCaller:listing(stock,0x007e,0x0085).concat(listing(stock,0x00af,0x00bb)),
    alternateCallerListing:listing(stock,0x6613,0x6625),
    timerProducer:listing(stock,0x2624,0x2669).map(x=>
      x.startsWith('264A ')?'264A 85 03 8D  MOV TH1,03h':
      x.startsWith('264D ')?'264D 85 07 8B  MOV TL1,07h':
      x.startsWith('2650 ')?'2650 85 01 69  MOV 69h,01h':
      x.startsWith('2653 ')?'2653 85 00 6A  MOV 6Ah,00h':x),
    directReloadOperandNote:'opcode 85 is MOV direct,direct. On the update-in-progress branch, source RAM 03h/07h and 01h/00h are copied, not immediate constants.',
    reloadProducer:listing(stock,0x6cc9,0x6ceb),
    timerModeWrites:listing(stock,0x60d9,0x60dc).concat(listing(stock,0x63ca,0x63cd)),
    cases,irqCalls,coalesced,limitations:['alternate call path has no adjacent 2D wait',
      'one-bit producer latch can coalesce events without counting them',
      'timer reload arithmetic depends on earlier state; oscillator, clock divider and execution latency are not established',
      'seeded ISR forces monitor skip; no whole ECU timing or physical sample period claim'],physical_cadence_verified:false};
}
if(require.main===module)console.log(JSON.stringify(run(process.argv[2]||'.'),null,2));
module.exports={run};

'use strict';
// Logical gap witness and cancellation checks. Never accesses hardware.
const assert=require('node:assert/strict');
const {FullInput}=require('./test_wake_rc2');
const {buildRC14}=require('./wake_rc14');
const {buildRC15}=require('./wake_rc15');
function runSamples(w,b,n){for(let i=0;i<n;i++)w.sample(b,1);}
function gapWitness(m){
  const w=new FullInput(m.image),c=w.cpu;c.invoke(0x1d8e);
  w.sample(1,1);runSamples(w,0,50);
  assert.equal(c.xdata[0x81],2);
  c.putBit(0xac,1);runSamples(w,1,25);c.putBit(0xac,0);
  const afterGap={tag:c.xdata[0x81],run:c.xdata[0x82],phase:c.xdata[0x83]};
  runSamples(w,0,50);runSamples(w,1,20);runSamples(w,0,60);runSamples(w,1,40);
  return {afterGap,activated:!!c.bit(0x4a)};
}
function seed(m,phase,count){
  const w=new FullInput(m.image),c=w.cpu;c.invoke(0x1d8e);
  c.xdata[0x81]=2;c.xdata[0x82]=count;c.xdata[0x83]=phase;
  c.xwrites.length=0;c.putBit(0xac,1);
  return w;
}
function gate(c){
  const sp=c.sp;c.push(0);c.push(0xa0);
  const p=c.run(0x8105,[0x8108,0x0b5b,0xa000]);
  if(p!==0xa000){c.pop();c.pop();}
  assert.equal(c.sp,sp);return p;
}
function checkCancelled(c){
  assert.equal(c.xdata[0x81],1);assert.equal(c.bit(0x4a),0);
  assert.equal(c.bit(0xac),1);
  assert(!c.xwrites.some(a=>a>=0x110&&a<=0x117));
  assert.equal(c.tx.length,0);
}
function run(dir){
  const old=buildRC14(dir),m=buildRC15(dir),before=gapWitness(old),after=gapWitness(m);
  assert(before.activated&&!after.activated);
  assert.equal(before.afterGap.tag,2);assert.equal(after.afterGap.tag,1);
  let wake=0,scheduler=0,recovery=0;
  for(let phase=1;phase<=4;phase++)for(let n=0;n<256;n++){
    for(let b=0;b<=1;b++){const w=seed(m,phase,n);w.sample(b,1);checkCancelled(w.cpu);wake++;}
    const w=seed(m,phase,n);assert.equal(gate(w.cpu),0xa000);checkCancelled(w.cpu);scheduler++;
  }
  for(let phase=1;phase<=4;phase++){
    const w=seed(m,phase,5);w.sample(1,1);checkCancelled(w.cpu);
    w.cpu.putBit(0xac,0);assert(w.sampledWord(0x10));recovery++;
  }
  // A pending TX invisible to both hooks cannot be inferred. No assertion
  // is made about gaps caused by unobserved events or an untrusted bank.
  return {scope:'synthetic observed AC transitions only; unobserved gaps remain open',before,after,wake,scheduler,recovery,vehicle_test_authorized:false};
}
if(require.main===module)console.log(JSON.stringify(run(process.argv[2]||'.'),null,2));
module.exports={run};

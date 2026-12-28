'use strict';
// No hardware. Independent interval proof and exhaustive seeded counter checks.
const assert=require('node:assert/strict');
const {FullInput}=require('./test_wake_rc2');
const {buildRC15}=require('./wake_rc15');
const windows=[[93,108],[17,24],[55,66]];
function intervalProof(){
  // For a contiguous run of k 200ms cells, independent endpoint offsets
  // in [-10ms,+10ms] give a duration of k*200ms +/-20ms.
  // For periodic sampling, the number of sample points is floor or ceil.
  const cells=[];
  for(let k=1;k<=10;k++)cells.push({k,min:Math.floor((k*200000-20000)/10500),max:Math.ceil((k*200000+20000)/9500)});
  const possible=windows.map(([lo,hi])=>cells.filter(x=>x.max>=lo&&x.min<=hi).map(x=>x.k));
  assert.deepEqual(possible,[[5],[1],[3]]);
  // A complete 8N1 frame has 10 cells. Only a start-to-stop pattern
  // of 5 low, 1 high, 3 low, then high can contain all three runs.
  const possibleAddresses=[];
  for(let a=0;a<256;a++){
    const b=[0,...Array.from({length:8},(_,i)=>(a>>i)&1),1],r=[];
    for(const x of b){if(r.length&&r.at(-1)[0]===x)r.at(-1)[1]++;else r.push([x,1]);}
    for(let i=0;i+3<r.length;i++)if(r[i][0]===0&&r[i][1]===5&&r[i+1][1]===1&&r[i+2][1]===3&&r[i+3][0]===1)possibleAddresses.push(a);
  }
  assert.deepEqual(possibleAddresses,[0x10]);
  return {assumptions:'single complete 8N1 frame, 200ms cells, bounded edge shifts, periodic sampling; does not cover noise, split frames, missing samples, or asynchronous gaps',cells,possibleRunCells:possible,possibleAddresses};
}
function counterMatrix(m){
  let cases=0,accepted=0,rejected=0,progressed=0;
  for(let phase=1;phase<=4;phase++)for(let n=0;n<256;n++)for(const bit of [0,1]){
    const w=new FullInput(m.image),c=w.cpu;
    c.invoke(0x1d8e);c.xdata[0x81]=2;c.xdata[0x82]=n;c.xdata[0x83]=phase;
    c.xwrites.length=0;w.sample(bit,1);
    const actual=c.bit(0x4a)?'accept':c.xdata[0x81]===2?'progress':'reject';
    let expected='reject',nextPhase=phase,nextCount=n+1;
    if(n>0&&phase<=3){
      const [lo,hi]=windows[phase-1],continueBit=phase===2?1:0;
      if(bit===continueBit&&n<hi)expected='progress';
      if(bit!==continueBit&&n>=lo&&n<=hi){expected='progress';nextPhase++;nextCount=1;}
    }else if(phase===4&&bit===1){
      if(n===18)expected='accept';else if(n>0&&n<18)expected='progress';
    }
    assert.equal(actual,expected,JSON.stringify({phase,n,bit,actual,expected}));
    if(actual==='progress'){assert.equal(c.xdata[0x82],nextCount);assert.equal(c.xdata[0x83],nextPhase);progressed++;}
    else if(actual==='accept')accepted++;
    else rejected++;
    if(actual!=='accept')assert(!c.xwrites.some(a=>a>=0x110&&a<=0x117));
    cases++;
  }
  return {cases,accepted,rejected,progressed};
}
const result=dir=>({scope:'offline-only; no observed receiver cadence or wire data',intervalProof:intervalProof(),counterMatrix:counterMatrix(buildRC15(dir)),vehicle_test_authorized:false});
if(require.main===module)console.log(JSON.stringify(result(process.argv[2]||'.'),null,2));
module.exports={result};

'use strict';
// Fixed-point constant propagation over the existing decoded CFG. A join
// retains a value only if every modeled incoming state agrees. No call-return
// summary or physical mapping inference; unknown effects kill constants.
const {graph}=require('./diag_disasm');
const {transferFactory}=require('./audit_xdata_rc4');
function auditFlowXdata(stock){
  const {seen}=graph(stock),{empty,transfer,killDirect}=transferFactory(stock),states=new Map(),queue=[],keys=Object.keys(empty());
  function offer(p,s){if(!seen.has(p))return;const old=states.get(p);if(!old){states.set(p,{...s});queue.push(p);return;}const next={};for(const k of keys)next[k]=old[k]===s[k]?old[k]:null;if(keys.some(k=>next[k]!==old[k])){states.set(p,next);queue.push(p);}}
  const roots=[0,...Array.from({length:14},(_,i)=>3+8*i)].filter(p=>stock[p]===2);for(const root of roots)offer(root,empty());
  // Conditional branches do not change tracked registers except DJNZ and JBC.
  for(let i=0;i<queue.length;i++){
    const p=queue[i],d=seen.get(p),s={...states.get(p)},o=d.op,a=stock[p+1];
    if(d.kind==='call'){for(const q of d.dest){if(q===p+d.n)offer(q,empty());else offer(q,{...s,r0:null,r1:null});}continue;}
    let next=s;
    if(d.kind==='conditional'){
      if(o===0xd5)killDirect(next,a);
      else if(o===0xd8||o===0xd9){const k=o&1?'r1':'r0';if(next[k]!==null)next[k]=(next[k]-1)&255;}
      else if(o===0x10){if(a>=0xa0&&a<=0xa7)next.p2=null;if(a>=0xd0&&a<=0xd7)next.r0=next.r1=null;}
    }else if(d.kind!=='jump'&&d.kind!=='indirect')next=transfer(next,d);
    for(const q of d.dest)offer(q,next);
  }
  let total=0,dptr=0,paged=0,unresolved=0;const known=new Map(),sites=[];
  for(const d of seen.values()){if(![0xe0,0xf0,0xe2,0xe3,0xf2,0xf3].includes(d.op))continue;total++;const s=states.get(d.p)||empty();let addr=null;if(d.op===0xe0||d.op===0xf0){if(s.lo!==null&&s.hi!==null){addr=s.hi*256+s.lo;dptr++;}}else{const r=d.op&1?s.r1:s.r0;if(s.p2!==null&&r!==null){addr=s.p2*256+r;paged++;}}
    if(addr===null){unresolved++;continue;}const item=known.get(addr)||{address:addr,reads:0,writes:0};item[d.op<0xf0?'reads':'writes']++;known.set(addr,item);sites.push({code:d.p,address:addr,access:d.op<0xf0?'read':'write'});
  }
  return {scope:'fixed point for decoded synchronous CFG; calls kill constants at fallthrough; missing indirect edges and interrupts prevent complete coverage; not a physical RAM map',nodes:states.size,worklist_visits:queue.length,total_movx:total,resolved_dptr:dptr,resolved_paged:paged,unresolved_movx:unresolved,distinct_addresses:known.size,addresses:[...known.values()].sort((a,b)=>a.address-b.address),sites:sites.sort((a,b)=>a.code-b.code),virtual_f002_observed:known.has(0xf002),physical_allocation_verified:false};
}
module.exports={auditFlowXdata};


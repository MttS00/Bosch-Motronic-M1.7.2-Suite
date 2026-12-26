'use strict';
// Interprocedural may-clobber analysis for the five address-carrying registers.
// A call-return edge retains only fields whose callees have NO decoded write
// along any reachable path. Unknown instructions and unresolved jumps kill all.
const {graph}=require('./diag_disasm');
const {transferFactory}=require('./audit_xdata_rc4');
function auditCallsXdata(stock){
  const {seen,incoming}=graph(stock),{empty,transfer,killDirect}=transferFactory(stock),keys=Object.keys(empty()),all=(1<<keys.length)-1,mask=(...names)=>names.reduce((n,k)=>n|(1<<keys.indexOf(k)),0),bank=mask('r0','r1');
  const sent=Object.fromEntries(keys.map((k,i)=>[k,-100-i])); // out-of-byte markers: transfer either preserves or changes to byte/null
  function branch(s,d){const o=d.op,a=stock[d.p+1];if(o===0xd5)killDirect(s,a);else if(o===0xd8||o===0xd9){const k=o&1?'r1':'r0';if(s[k]!==null)s[k]=(s[k]-1)&255;}else if(o===0x10){if(a>=0xa0&&a<=0xa7)s.p2=null;if(a>=0xd0&&a<=0xd7)s.r0=s.r1=null;}return s;}
  function explicitSP(d){const o=d.op,a=stock[d.p+1],b=stock[d.p+2];return o===0x85?b===0x81:([0x75,0xf5,0xd0,0x05,0x15,0x42,0x43,0x52,0x53,0x62,0x63,0x86,0x87,0xd5].includes(o)||(o>=0x88&&o<=0x8f))&&a===0x81;}
  function localMask(d){if(explicitSP(d)||d.op===0x32||d.kind==='reserved'||(d.kind==='indirect'&&!d.dest.length))return all;if(d.kind==='call')return bank;if(d.kind==='return'||d.kind==='jump'||d.kind==='indirect')return 0;const s=d.kind==='conditional'?branch({...sent},d):transfer({...sent},d);return keys.reduce((n,k,i)=>n|(s[k]===sent[k]?0:1<<i),0);}
  // Least fixed point of union of may-writes; direct CFG contains call target
  // AND continuation edges, so a call target summary includes nested calls.
  const clobber=new Map(),queue=[];for(const d of seen.values()){clobber.set(d.p,localMask(d));queue.push(d.p);}
  for(let i=0;i<queue.length;i++){const p=queue[i],d=seen.get(p);let m=clobber.get(p);for(const q of d.dest)m|=clobber.get(q)??all;if(m!==clobber.get(p)){clobber.set(p,m);for(const pred of incoming.get(p)||[])queue.push(pred.p);}}
  const states=new Map(),todo=[],callSites=new Set(),preservedSites=new Set();function offer(p,s){if(!seen.has(p))return;const old=states.get(p);if(!old){states.set(p,{...s});todo.push(p);return;}const next={};for(const k of keys)next[k]=old[k]===s[k]?old[k]:null;if(keys.some(k=>next[k]!==old[k])){states.set(p,next);todo.push(p);}}
  for(const p of [0,...Array.from({length:14},(_,i)=>3+8*i)].filter(p=>stock[p]===2))offer(p,empty());
  for(let i=0;i<todo.length;i++){const p=todo[i],d=seen.get(p),s={...states.get(p)};
    if(d.kind==='call'){callSites.add(p);const fall=p+d.n,targets=d.dest.filter(q=>q!==fall);let m=bank;if(targets.length!==1)m=all;else m|=clobber.get(targets[0])??all;const ret={...s};for(let k=0;k<keys.length;k++)if(m&(1<<k))ret[keys[k]]=null;if(m!==all)preservedSites.add(p);for(const q of d.dest)offer(q,q===fall?ret:{...s,r0:null,r1:null});continue;}
    let next=s;if(explicitSP(d))next=empty();else if(d.kind==='conditional')next=branch(s,d);else if(d.kind!=='jump'&&d.kind!=='indirect')next=transfer(s,d);for(const q of d.dest)offer(q,next);
  }
  let total=0,dptr=0,paged=0,unresolved=0;const known=new Map(),sites=[];
  for(const d of seen.values()){if(![0xe0,0xf0,0xe2,0xe3,0xf2,0xf3].includes(d.op))continue;total++;const s=states.get(d.p)||empty();let address=null;
    if(d.op===0xe0||d.op===0xf0){if(s.lo!==null&&s.hi!==null){address=s.hi*256+s.lo;dptr++;}}else{const r=d.op&1?s.r1:s.r0;if(s.p2!==null&&r!==null){address=s.p2*256+r;paged++;}}
    if(address===null){unresolved++;continue;}const item=known.get(address)||{address,reads:0,writes:0};item[d.op<0xf0?'reads':'writes']++;known.set(address,item);sites.push({code:d.p,address,access:d.op<0xf0?'read':'write'});
  }
  return {scope:'conservative may-clobber summaries on decoded synchronous CFG; preserves only fields with no modeled writes; incomplete indirect graph, interrupts and physical aliases remain unmodeled',nodes:states.size,summary_visits:queue.length,flow_visits:todo.length,call_sites:callSites.size,call_sites_preserving_at_least_one_field:preservedSites.size,total_movx:total,resolved_dptr:dptr,resolved_paged:paged,unresolved_movx:unresolved,distinct_addresses:known.size,addresses:[...known.values()].sort((a,b)=>a.address-b.address),sites:sites.sort((a,b)=>a.code-b.code),virtual_f002_observed:known.has(0xf002),physical_allocation_verified:false};
}
module.exports={auditCallsXdata};


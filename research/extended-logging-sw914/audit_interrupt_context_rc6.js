'use strict';
const {graph,mnemonic}=require('./diag_disasm');
// Separate interrupt-local reachability from stock reset/context pivot paths.
// Calls are conservative target+continuation edges; graph is incomplete.
function auditInterruptContext(stock){const {seen}=graph(stock),roots=Array.from({length:14},(_,i)=>3+8*i).filter(p=>stock[p]===2),hooks=new Set([0x80a0,0x8105,0x8342,0x21f3,0x60b0,0x1c9e]),resetEntries=new Set([0x260b,0x6000,0x0073]);
  function explicitSp(d){const a=stock[d.p+1],b=stock[d.p+2],o=d.op;return o===0x85?b===0x81:([0x75,0xf5,0xd0,0x05,0x15,0x42,0x43,0x52,0x53,0x62,0x63,0x86,0x87,0xd5].includes(o)||(o>=0x88&&o<=0x8f))&&a===0x81;}
  const vectors=[];for(const vector of roots){const todo=[vector],visited=new Set(),barriers=[],reachedHooks=[],unresolved=[],returns=[],pushes=[];for(let i=0;i<todo.length;i++){const p=todo[i];if(visited.has(p))continue;visited.add(p);const d=seen.get(p);if(!d){unresolved.push(p);continue;}
      if(resetEntries.has(p)||explicitSp(d)){barriers.push({code:p,reason:resetEntries.has(p)?'known stock reset entry':'explicit SP write',instruction:mnemonic(stock,p)});continue;}if(hooks.has(p))reachedHooks.push(p);if(d.kind==='indirect'&&!d.dest.length)unresolved.push(p);if(d.op===0x32)returns.push(p);if(d.op===0xc0)pushes.push(p);for(const q of d.dest)todo.push(q);
    }vectors.push({vector,visited:visited.size,barriers,reached_hooks_before_barrier:reachedHooks,unresolved_indirect_or_missing:unresolved,reti_sites:returns.length,push_sites:pushes.length});}
  return {scope:'syntactic decoded reachability before reset or explicit SP pivot; not proof of actual interrupt entry/return, stack bound or non-reentrancy',vectors};}
module.exports={auditInterruptContext};


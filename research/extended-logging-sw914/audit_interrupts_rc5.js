'use strict';
const {graph,mnemonic}=require('./diag_disasm');
// Reachability only: CALL target and continuation both followed; RET/RETI stop.
// This is not a call-stack proof, and a reset-like branch can reach main code.
function auditInterrupts(stock){const {seen}=graph(stock),roots=Array.from({length:14},(_,i)=>3+8*i).filter(p=>stock[p]===2),reports=[];
  for(const vector of roots){const visited=new Set(),todo=[vector],pushes=[],spWrites=[],reti=[],unknown=[],calls=[];
    for(let i=0;i<todo.length;i++){const p=todo[i];if(visited.has(p))continue;visited.add(p);const d=seen.get(p);if(!d)continue;
      if(d.op===0xc0)pushes.push(p);if(d.op===0x32)reti.push(p);if(d.kind==='call')calls.push(p);if(d.kind==='indirect'&&!d.dest.length)unknown.push(p);
      if((d.op===0x75&&stock[p+1]===0x81)||(d.op===0x85&&stock[p+2]===0x81)||([0xf5,0xd0,0x05,0x15,0x42,0x43,0x52,0x53,0x62,0x63,0x86,0x87].includes(d.op)&&stock[p+1]===0x81)||(d.op>=0x88&&d.op<=0x8f&&stock[p+1]===0x81))spWrites.push({at:p,instruction:mnemonic(stock,p)});
      for(const q of d.dest)todo.push(q);
    }reports.push({vector,decoded_reachable:visited.size,explicit_push_sites:pushes.length,call_sites:calls.length,reti_sites:reti,sp_writes:spWrites,unresolved_indirect:unknown});
  }return {scope:'syntactic reachability from interrupt vectors; no stack bound, eligibility, timing or asynchronous safety inferred',vectors:reports};}
module.exports={auditInterrupts};


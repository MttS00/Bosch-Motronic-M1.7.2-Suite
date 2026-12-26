'use strict';
const {graph}=require('./diag_disasm');
// Abstract control-flow stack accounting: individual call returns matched,
// branch predicates not evaluated; resets and explicit SP writes are barriers.
// A mismatch is an analysis limitation, not necessarily a realizable path.
function auditStackPaths(stock,limit=80000){const {seen}=graph(stock),roots=Array.from({length:14},(_,i)=>3+8*i).filter(p=>stock[p]===2),resetEntries=new Set([0x260b,0x6000,0x0073]);
  function explicitSp(d){const a=stock[d.p+1],b=stock[d.p+2],o=d.op;return o===0x85?b===0x81:([0x75,0xf5,0xd0,0x05,0x15,0x42,0x43,0x52,0x53,0x62,0x63,0x86,0x87,0xd5].includes(o)||(o>=0x88&&o<=0x8f))&&a===0x81;}
  const results=[];for(const vector of roots){const queue=[{p:vector,depth:2,frames:[]}],visited=new Set(),barriers=new Set(),issues=new Set();let max=2,returns=0,steps=0;
    function add(p,depth,frames){if(depth<0||depth>255){issues.add('depth outside byte stack model at '+p.toString(16));return;}if(frames.length>32){issues.add('call depth limit at '+p.toString(16));return;}const key=p+':'+depth+':'+frames.map(f=>f.returnTo+'@'+f.depth).join(',');if(!visited.has(key)){visited.add(key);queue.push({p,depth,frames});}}
    while(steps<queue.length&&steps<limit){const {p,depth,frames}=queue[steps++];max=Math.max(max,depth);const d=seen.get(p);if(!d){issues.add('missing decoded target '+p.toString(16));continue;}if(resetEntries.has(p)||explicitSp(d)){barriers.add(p);continue;}
      if(d.op===0x22||d.op===0x32){if(!frames.length){if(depth===2&&d.op===0x32)returns++;else issues.add('unmatched outer return '+p.toString(16)+' depth '+depth);continue;}const frame=frames.at(-1);if(depth!==frame.depth){issues.add('unmatched call return '+p.toString(16)+' depth '+depth);continue;}add(frame.returnTo,depth-2,frames.slice(0,-1));continue;}
      if(d.kind==='call'){const fall=p+d.n,targets=d.dest.filter(q=>q!==fall);if(targets.length!==1){issues.add('ambiguous call '+p.toString(16));continue;}add(targets[0],depth+2,[...frames,{returnTo:fall,depth:depth+2}]);continue;}
      if(d.kind==='indirect'&&!d.dest.length||d.kind==='reserved'){issues.add('unresolved branch '+p.toString(16));continue;}
      const next=depth+(d.op===0xc0?1:d.op===0xd0?-1:0);if(next<(frames.at(-1)?.depth??2)){issues.add('pop crosses return frame '+p.toString(16));continue;}for(const q of d.dest)add(q,next,frames);
    }if(steps<queue.length)issues.add('state budget reached');results.push({vector,states_explored:steps,return_states:returns,max_relative_stack_observed:max,barriers:[...barriers],issues:[...issues].slice(0,40),issue_count:issues.size,abstract_complete_to_barriers:issues.size===0&&steps===queue.length});}
  return {scope:'syntactic stack depth relative to interrupt entry including pushed return address; ignores feasibility and nesting; reset/SP-pivot paths truncated; not a whole-ECU stack bound',vectors:results};}
module.exports={auditStackPaths};


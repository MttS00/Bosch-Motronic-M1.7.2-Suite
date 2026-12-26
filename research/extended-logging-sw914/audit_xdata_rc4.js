'use strict';
// Conservative local constant tracking only. Never labels unobserved RAM free.
const {graph}=require('./diag_disasm');
function transferFactory(stock){
  const empty=()=>({p2:null,lo:null,hi:null,r0:null,r1:null});
  const killDirect=(s,a,v=null)=>{if(a===0xa0)s.p2=v;else if(a===0x82)s.lo=v;else if(a===0x83)s.hi=v;else if(a===0xd0||a<0x20){s.r0=s.r1=null;}};
  function transfer(s,d){const o=d.op,a=stock[d.p+1],b=stock[d.p+2];
    if(o===0x90){s.hi=a;s.lo=b;}
    else if(o===0xa3){if(s.lo!==null&&s.hi!==null){const x=((s.hi<<8|s.lo)+1)&65535;s.hi=x>>8;s.lo=x&255;}else s.lo=s.hi=null;}
    else if(o===0x75)killDirect(s,a,b);
    else if(o===0x85)killDirect(s,b);
    else if([0xf5,0x05,0x15,0x42,0x43,0x52,0x53,0x62,0x63,0xd0,0x86,0x87].includes(o)||(o>=0x88&&o<=0x8f))killDirect(s,a);
    else if(o===0x78||o===0x79)s[o===0x78?'r0':'r1']=a;
    else if([0x08,0x09,0x18,0x19].includes(o)){const k=o&1?'r1':'r0';if(s[k]!==null)s[k]=(s[k]+(o<0x18?1:-1))&255;}
    else if(o===0xc0){s.r0=s.r1=null;} // stack may alias banked registers if SP is unknown
    else if([0xf8,0xf9,0xa8,0xa9,0xc8,0xc9].includes(o))s[o&1?'r1':'r0']=null;
    // These instructions modify only A, flags, nontracked registers, or read/write XDATA.
    else if([0x00,0xe0,0xe2,0xe3,0xf0,0xf2,0xf3,0xe4,0xe5,0x74,0x04,0x14,0xf4,0x13,0x23,0x33,0x03,0xc4,0xc3,0xd3,0xb3,0x54,0x44,0x64,0x24,0x34,0x94,0x93,0xe6,0xe7,0xa2].includes(o)||(o>=0x7a&&o<=0x7f)||(o>=0xea&&o<=0xef)||(o>=0xfa&&o<=0xff)||(o>=0xe8&&o<=0xe9)){}
    else return empty(); // unknown effects: do not infer through this instruction
    return s;
  }
  return {empty,transfer,killDirect};
}
function auditLocalXdata(stock){
  const {seen,incoming}=graph(stock),known=new Map();let total=0,paged=0,dptr=0,unresolved=0;
  const {empty,transfer}=transferFactory(stock);
  for(const d of seen.values()){
    if(![0xe0,0xf0,0xe2,0xe3,0xf2,0xf3].includes(d.op))continue;total++;
    const chain=[];let p=d.p;for(let i=0;i<64;i++){const pred=incoming.get(p)||[];if(pred.length!==1)break;const x=pred[0];if(x.kind!=='linear'||x.p+x.n!==p)break;chain.push(x);p=x.p;}
    let s=empty();for(const x of chain.reverse())s=transfer(s,x);let addr=null;
    if(d.op===0xe0||d.op===0xf0){if(s.lo!==null&&s.hi!==null){addr=s.hi*256+s.lo;dptr++;}}
    else{const r=d.op&1?s.r1:s.r0;if(s.p2!==null&&r!==null){addr=s.p2*256+r;paged++;}}
    if(addr===null){unresolved++;continue;}const item=known.get(addr)||{address:addr,reads:0,writes:0};item[d.op<0xf0?'reads':'writes']++;known.set(addr,item);
  }
  return {scope:'straight-line unique-predecessor constant tracking; kills state on unknown instructions, never infers free or physically mapped RAM',total_movx:total,resolved_dptr:dptr,resolved_paged:paged,unresolved_movx:unresolved,distinct_addresses:known.size,addresses:[...known.values()].sort((a,b)=>a.address-b.address),virtual_f002_observed:known.has(0xf002),physical_allocation_verified:false};
}
module.exports={auditLocalXdata,transferFactory};


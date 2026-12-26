'use strict';
// RC4: cancel unfinished alternate wake at the common external scheduler entry.
// This is an analysis buffer only, with the same unverified virtual scratch.
const assert=require('node:assert/strict');
const {buildModel,STATE,PENDING,ACTIVE}=require('./wake_rc3');
const W=require('./wake_v04');
const SCHED=0x424e;
function scheduler(){
  const a=new W.Asm(SCHED);a.save();
  a.e(0xe5,0x3b);a.br(0x60,[],'resume');
  a.read(STATE);a.br(0xb4,[PENDING],'resume');
  // Do not turn an ambiguous pending session with either stock active flag
  // into an unrestricted legacy session. A pending tag remains fail-closed.
  a.br(0x20,[0x4a],'resume');a.br(0x20,[0x53],'resume');
  a.e(0xe4,0xf0); // clear only the pending tag
  // 1D8E needs P2=0 and the live table pointer. Preserve banked R0 and P2.
  a.e(0xc0,0xa0,0xe8,0xc0,0xe0,0x75,0xa0,0,0x85,0x7d,0x83,0x85,0x6d,0x82);
  a.call(0x1d8e);a.e(0xd0,0xe0,0xf8,0xd0,0xa0);
  a.label('resume');a.restore();
  // Original instruction at 8105 is JB bit53,810D, otherwise 8108.
  a.br(0x20,[0x53],'stock_ret');a.jump(0x8108);a.label('stock_ret');a.e(0x22);return a.finish();
}
function buildRC4(dir){const bytes=scheduler();assert(bytes.length<=0x4290-SCHED, `scheduler size ${bytes.length}`);
  const m=buildModel(dir,{strictPending:true,extraModules:[{name:'scheduler',address:SCHED,bytes}],extraRuns:[[SCHED,0x4290]],extraHooks:[{p:0x8105,expect:'205305',op:2,address:SCHED}],extraTargets:[0x8108,0x810d]});
  return {...m,report:{...m.report,scope:'RC4 relocated offline model; physical placement, RAM, electrical and timing unknown',scheduler:{hook:0x8105,code_address:SCHED,bytes:bytes.length,stock_resume:[0x8108],stock_ret_equivalent:0x810d,state_policy:'cancel pending at nonzero raw speed if both stock active flags clear; retain ambiguous pending/active tags'}}};
}
module.exports={buildRC4,STATE,PENDING,ACTIVE,SCHED};


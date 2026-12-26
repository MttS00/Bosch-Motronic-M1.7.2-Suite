'use strict';
// RC5: exclusive logging model, no MapSwitch composition and no binary output.
const assert=require('node:assert/strict');
const {buildModel,STATE,PENDING,ACTIVE}=require('./wake_rc3');
const W=require('./wake_v04');
const QUARANTINE=2,SCHED=0x3ec2;
function scheduler(){
  const a=new W.Asm(SCHED);a.save();a.read(STATE);a.br(0xb4,[QUARANTINE],'pending');
  // Quarantine must never become legacy while either stock flag is active.
  a.br(0x20,[0x4a],'resume');a.br(0x20,[0x53],'resume');a.jump('cancel');
  a.label('pending');a.br(0xb4,[PENDING],'resume');
  a.br(0x20,[0x4a],'quarantine');a.br(0x20,[0x53],'quarantine');
  a.e(0xe5,0x3b);a.br(0x60,[],'resume');a.jump('cancel');
  a.label('quarantine');a.write(STATE,QUARANTINE);a.jump('resume');
  a.label('cancel');a.write(STATE,0);
  a.e(0xc0,0xa0,0xe8,0xc0,0xe0,0x75,0xa0,0,0x85,0x7d,0x83,0x85,0x6d,0x82);
  a.call(0x1d8e);a.e(0xd0,0xe0,0xf8,0xd0,0xa0);
  a.label('resume');a.restore();a.br(0x20,[0x53],'stock_ret');a.jump(0x8108);a.label('stock_ret');a.e(0x22);return a.finish();
}
// RC8 globalReadOnly is an offline policy experiment; default RC5 unchanged.
function buildRC5(dir,{globalReadOnly=false}={}){const bytes=scheduler();assert(bytes.length<=0x4000-SCHED);
  const m=buildModel(dir,{globalReadOnly,strictPending:true,quarantine:true,exclusiveLogging:true,extraModules:[{name:'scheduler',address:SCHED,bytes}],extraRuns:[[SCHED,0x4000]],extraHooks:[{p:0x8105,expect:'205305',op:2,address:SCHED}],extraTargets:[0x8108,0x810d]});
  return {...m,report:{...m.report,...(globalReadOnly?{diagnostic_policy:'RC8 experimental global read-only filter; not fully qualified'}:{}),scope:'exclusive extended logging offline model; physical RAM/placement/electrical unverified; no export',state_values:{...m.report.state_values,quarantine:QUARANTINE},mapswitch_policy:'exclusive logging; overlaps previously reserved MapSwitch candidate region; no combined image',scheduler:{hook:0x8105,code_address:SCHED,bytes:bytes.length,state_policy:'quarantine pending with active flags; cancel quarantine only when both flags clear, including stationary; normal pending cancelled if speed nonzero'}}};
}
module.exports={buildRC5,STATE,PENDING,ACTIVE,QUARANTINE,SCHED};



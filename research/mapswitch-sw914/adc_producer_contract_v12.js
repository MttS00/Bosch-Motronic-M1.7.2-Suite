"use strict";
// Pure offline contract, NO ECU I/O or hardware instructions. All ownership,
// stop/crank/motion and recovery attestations below are abstract test inputs.
// The contract must remain blocked until a real producer can prove them.
const contexts = Object.freeze(["61C6","61EC","6220","6255"]);
const proofs = Object.freeze(["ignitionOn","engineStopped","vehicleStationary",
    "crankQuiet","signalsFresh","clockQualified","handoffQualified","diagnosticInactive"]);
const MAX_TICKS = 3; // synthetic model units only, NOT physical timeout or cadence
const Initial=()=>({phase:"IDLE",lastTick:null,nextToken:1,pending:null,quarantine:null});
const classify=v=>v<=50?"LOW":v>=200?"HIGH":"MID"; // offline candidates, not fault limits
const int=v=>Number.isSafeInteger(v)&&v>=0;
const validRaw=v=>Number.isInteger(v)&&v>=0&&v<=255;
const admitted=e=>contexts.includes(e.context)&&proofs.every(k=>e.proofs?.[k]===true);
const readyIdle=e=>e.peripheral?.state==="IDLE"&&e.peripheral.owner==="NONE"&&
    e.peripheral.fresh===true&&e.peripheral.grant===true&&int(e.peripheral.epoch);
function transition(previous,event){
    const s={...previous,pending:previous.pending&&{...previous.pending},
        quarantine:previous.quarantine&&{...previous.quarantine}};
    const e=event||{};
    const out=(action="NONE",sample=null,reason="")=>({state:s,action,sample,reason});
    const quarantine=reason=>{
        s.quarantine={epoch:s.pending?.epoch??null,token:s.pending?.token??null,reason};
        s.pending=null;s.phase="QUARANTINE";
        return out("INHIBIT",null,reason);
    };
    const timely=int(e.tick)&&s.lastTick!==null&&e.tick===s.lastTick+1;
    if(!int(e.tick)||s.lastTick!==null&&e.tick<=s.lastTick) {
        return s.phase==="PENDING"?quarantine("nonmonotonic or invalid clock"):
            out(s.phase==="QUARANTINE"?"INHIBIT":"NONE",null,"nonmonotonic or invalid clock");
    }
    // The first observation, or a gap after an idle observation, only
    // establishes a new baseline. A gap during an in-flight conversion
    // quarantines the sampler rather than treating missing time as a hold.
    const baseline=s.lastTick===null;
    s.lastTick=e.tick;
    if(baseline) return out("NONE",null,"baseline only");
    if(!timely&&s.phase==="PENDING")return quarantine("clock gap");
    if(s.phase==="QUARANTINE"){
        // A host timeout, a raw ready bit, or raw diagnostic zero cannot
        // establish recovery. Require a separate fresh recovery attestation
        // for an idle exclusive grant in a NEW peripheral epoch. Do not
        // issue a cancel/reset/restore or a new start on this observation.
        if(timely&&admitted(e)&&readyIdle(e)&&e.recovery?.certified===true&&
            e.recovery.epoch===e.peripheral.epoch&&
            int(s.quarantine.epoch)&&e.peripheral.epoch>s.quarantine.epoch){
            s.phase="IDLE";s.quarantine=null;
            return out("NONE",null,"independently attested recovery; rebaseline");
        }
        return out("INHIBIT",null,"quarantined without recovery proof");
    }
    if(!timely)return out("NONE",null,"clock gap; rebaseline");
    if(s.phase==="IDLE"){
        if(!admitted(e)||!readyIdle(e))return out("NONE",null,"unqualified context or grant");
        if(!int(s.nextToken)||s.nextToken===Number.MAX_SAFE_INTEGER)return out("INHIBIT",null,"token exhausted");
        s.pending={token:s.nextToken++,epoch:e.peripheral.epoch,context:e.context,started:e.tick};
        s.phase="PENDING";
        return out("START",null,"abstract exclusive grant");
    }
    if(s.phase!=="PENDING"||!s.pending)return quarantine("invalid model state");
    const p=s.pending,hw=e.peripheral||{};
    if(!admitted(e)||e.context!==p.context)return quarantine("context or independent condition lost");
    if(hw.fresh!==true||hw.owner!=="SAMPLER"||hw.token!==p.token||hw.epoch!==p.epoch||
        hw.source!=="AUTONOMOUS")return quarantine("ownership, freshness or provenance lost");
    const elapsed=e.tick-p.started;
    if(elapsed>MAX_TICKS)return quarantine("synthetic deadline exceeded");
    if(hw.state==="READY"){
        if(!validRaw(hw.raw))return quarantine("invalid result");
        const sample={raw:hw.raw,zone:classify(hw.raw),tick:e.tick,token:p.token,source:"AUTONOMOUS"};
        s.pending=null;s.phase="IDLE";
        return out("SAMPLE",sample,"single fresh completion");
    }
    if(hw.state!=="BUSY")return quarantine("unknown peripheral state");
    if(elapsed===MAX_TICKS)return quarantine("still busy at synthetic deadline");
    return out("POLL",null,"one synthetic poll decision");
}
module.exports={Initial,transition,contexts,proofs,MAX_TICKS};

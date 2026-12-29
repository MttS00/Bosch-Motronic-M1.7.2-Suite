"use strict";
const assert=require("node:assert/strict");
const {Initial,transition,contexts,proofs,MAX_TICKS}=require("./adc_producer_contract_v12");
const good=Object.fromEntries(proofs.map(k=>[k,true]));
const grant=epoch=>({state:"IDLE",owner:"NONE",fresh:true,grant:true,epoch});
function evt(tick,patch={}){
    return {tick,context:contexts[0],proofs:{...good},peripheral:grant(1),...patch};
}
const step=(s,e)=>transition(s,e);
const baseline=(patch={})=>step(Initial(),evt(0,patch)).state;
function start(context=contexts[0]){
    const r=step(baseline(),evt(1,{context}));
    assert.equal(r.action,"START");assert.equal(r.sample,null);
    return r.state;
}
const pending=(s,state,raw=37,patch={})=>({
    state,owner:"SAMPLER",token:s.pending.token,epoch:s.pending.epoch,
    source:"AUTONOMOUS",fresh:true,raw,...patch});
let eligibility=0,eligible=0,validResults=0,faults=0,recoveryCases=0;
// All affirmative evidence combinations, all named later wait contexts,
// and explicit checksum/early/unknown contexts. Cached diagnostic zeros
// are deliberately present even when independent proofs are missing.
for(const context of [...contexts,"8629","009D","UNKNOWN"]){
    for(let mask=0;mask<2**proofs.length;mask++){
        const p=Object.fromEntries(proofs.map((k,i)=>[k,!!(mask&(1<<i))]));
        for(const hw of [grant(1),{...grant(1),grant:false},{...grant(1),owner:"STOCK"},
                         {...grant(1),state:"BUSY"},{...grant(1),fresh:false}]){
            const r=step(baseline(),evt(1,{context,proofs:p,peripheral:hw,
                rawRpm:0,rawSpeed:0,rawCrank:0}));
            const yes=contexts.includes(context)&&mask===2**proofs.length-1&&
                hw.grant&&hw.owner==="NONE"&&hw.state==="IDLE"&&hw.fresh;
            assert.equal(r.action,yes?"START":"NONE");assert.equal(r.sample,null);
            assert.equal(r.state.phase,yes?"PENDING":"IDLE");
            eligibility++;if(yes)eligible++;
        }
    }
}
assert.equal(eligible,4);
// Every possible raw value, at every synthetic completion delay within the
// budget, across all four candidate contexts. A sample is emitted once,
// never from START or BUSY/POLL, and a delayed duplicate cannot be replayed.
for(const context of contexts) for(let d=1;d<=MAX_TICKS;d++) for(let raw=0;raw<256;raw++){
    let s=start(context);const token=s.pending.token;
    for(let i=1;i<d;i++){
        const r=step(s,evt(1+i,{context,peripheral:pending(s,"BUSY")}));
        assert.equal(r.action,"POLL");assert.equal(r.sample,null);s=r.state;
    }
    const ready=pending(s,"READY",raw);
    const r=step(s,evt(1+d,{context,peripheral:ready}));
    assert.equal(r.action,"SAMPLE");assert.equal(r.state.phase,"IDLE");
    assert.deepEqual(r.sample,{raw,zone:raw<=50?"LOW":raw>=200?"HIGH":"MID",
        tick:1+d,token,source:"AUTONOMOUS"});
    // An old completed token is not an idle grant.
    const duplicate=step(r.state,evt(2+d,{context,peripheral:ready}));
    assert.equal(duplicate.action,"NONE");assert.equal(duplicate.sample,null);
    validResults++;
}
// Every safety/provenance condition is independently lost in flight.
const injections=[
    ...proofs.map(k=>({proofs:{...good,[k]:false}})),
    {context:"8629"},{context:"009D"},{context:contexts[1]},
    {tick:1},{tick:0},{tick:3},{tick:NaN}
];
for(const injection of injections){
    const s=start();
    const r=step(s,evt(2,{peripheral:pending(s,"READY",227),...injection}));
    assert.equal(r.action,"INHIBIT");assert.equal(r.sample,null);assert.equal(r.state.phase,"QUARANTINE");
    faults++;
}
for(const hw of [{fresh:false},{source:"DIAGNOSTIC"},{owner:"STOCK"},{token:13},
                 {epoch:2},{state:"UNKNOWN"},{state:"READY",raw:256},{state:"READY",raw:-1},
                 {state:"READY",raw:0.5},{state:"READY",raw:undefined}]){
    const s=start(),r=step(s,evt(2,{peripheral:pending(s,"READY",227,hw)}));
    assert.equal(r.action,"INHIBIT");assert.equal(r.sample,null);assert.equal(r.state.phase,"QUARANTINE");faults++;
}
// Stuck BUSY: at most two poll decisions after the initial abstract START,
// then explicit quarantine at the deadline. No automatic reset or retry.
let s=start();
for(let i=1;i<=MAX_TICKS;i++){
    const r=step(s,evt(1+i,{peripheral:pending(s,"BUSY")}));
    assert.equal(r.action,i<MAX_TICKS?"POLL":"INHIBIT");
    assert.equal(r.sample,null);s=r.state;
}
assert.equal(s.phase,"QUARANTINE");faults++;
const quarantined=s;
for(const patch of [
    {peripheral:grant(2)}, // idle without certified recovery
    {peripheral:grant(1),recovery:{certified:true,epoch:1}}, // old epoch
    {peripheral:grant(0),recovery:{certified:true,epoch:0}}, // older epoch
    {peripheral:grant(2),recovery:{certified:true,epoch:1}}, // wrong epoch
    {peripheral:{...grant(2),fresh:false},recovery:{certified:true,epoch:2}},
    {peripheral:grant(2),recovery:{certified:false,epoch:2}},
    {peripheral:grant(2),recovery:{certified:true,epoch:2},proofs:{...good,engineStopped:false}},
    {peripheral:grant(2),recovery:{certified:true,epoch:2},context:"8629"},
    {peripheral:{...grant(2),owner:"STOCK"},recovery:{certified:true,epoch:2}}
]){
    const r=step(quarantined,evt(5,patch));
    assert.equal(r.action,"INHIBIT");assert.equal(r.sample,null);
    assert.equal(r.state.phase,"QUARANTINE");recoveryCases++;
}
let recovered=step(quarantined,evt(5,{peripheral:grant(2),recovery:{certified:true,epoch:2}}));
assert.equal(recovered.action,"NONE");assert.equal(recovered.sample,null);
assert.equal(recovered.state.phase,"IDLE");recoveryCases++;
let restarted=step(recovered.state,evt(6,{peripheral:grant(2)}));
assert.equal(restarted.action,"START");assert.equal(restarted.state.pending.token,2);
const stale=step(restarted.state,evt(7,{peripheral:pending(restarted.state,"READY",227,{token:1,epoch:1})}));
assert.equal(stale.action,"INHIBIT");assert.equal(stale.sample,null);faults++;
const gapIdle=step(baseline(),evt(3));assert.equal(gapIdle.action,"NONE");
assert.equal(step(gapIdle.state,evt(4)).action,"START");
console.log(JSON.stringify({scope:"pure synthetic autonomous ADC handoff contract, no real ADC access, clock or firmware",
    eligibility_cases:eligibility,accepted_eligible_contexts:eligible,
    raw_completion_cases:validResults,duplicate_results_rejected:validResults,
    inflight_fault_cases:faults,recovery_cases:recoveryCases,
    synthetic_timeout_ticks:MAX_TICKS,automatic_hardware_reset_or_retry:false,
    actual_ownership_or_recovery_proven:false,independent_stop_crank_motion_proven:false,
    resident_code_created:false,hardware_test_performed:false,all_passed:true},null,2));

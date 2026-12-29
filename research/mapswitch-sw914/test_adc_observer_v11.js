"use strict";
// Read-only stock CPU experiment. No CODE patches, IO, resident RAM allocation,
// timing claims, or serial ports. Peripheral values and interruption effects
// are synthetic, and the optional observer exists only in this test process.
const assert = require("node:assert/strict");
const path = require("node:path");
const crypto = require("node:crypto");
const model = path.resolve(process.argv[3] || path.join(__dirname, "../extended-logging-sw914"));
const firmware = path.resolve(process.argv[2] || path.join(__dirname, "../../firmware/sw914"));
const {load} = require(path.join(model, "audit_serial"));
const {graph} = require(path.join(model, "diag_disasm"));
const {SerialCPU} = require(path.join(model, "serial_session_v03"));
const stock = load(firmware);
const digest = () => crypto.createHash("sha256").update(stock).digest("hex");
const originalDigest = digest();
const {incoming} = graph(stock);
const from = p => (incoming.get(p) || []).map(x => x.p).sort((a,b) => a-b);
const hx = p => p.toString(16).toUpperCase().padStart(4, "0");
const matches = (at, hex) => assert.equal(stock.subarray(at, at + hex.length/2).toString("hex"), hex);

matches(0x0096, "c083c08290be041221eab4b0004004d2448002c244d082d083");
matches(0x21ea, "029d06");
matches(0x9d06, "d22a74f855d84582f5d875da0020dcfde5d9302aeb22");
matches(0x2743, "c22ad26c53d8f843d80075da00");
matches(0x9bc3, "c22a53d8f843d80775da00");
matches(0x9bd7, "c22a53d8f843d80075da00");
assert.deepEqual(from(0x21ea), [0x009d,0x0991,0x0c62,0x1391]);
assert.deepEqual(from(0x9d06), [0x21ea,0x87c2,0x87d9,0x9cce,0x9cdc,0x9ceb,0x9d18]);
assert.deepEqual(from(0x6330), [0x2226,0x61c6,0x61ec,0x6220,0x6255,0x8629]);
assert.deepEqual(from(0x2226), [0x00bb]);
matches(0x8629, "126330"); // also called during stock checksum traversal
matches(0x8637, "e583b502dc");
// 6330 is a shared service. Neither it nor the later prestart calls has the
// ADC04 conversion result from 009D; they are distinct candidate contexts.
for (const p of [0x61c6,0x61ec,0x6220,0x6255]) matches(p,"126330");

// Provisional offline zones only. No fault-range or release calibration claim.
function zone(v) {
    assert(Number.isInteger(v) && v >= 0 && v <= 255);
    return v <= 50 ? "LOW" : v >= 200 ? "HIGH" : "MID";
}
for (let v=0; v<256; v++) {
    assert.equal(zone(v), v < 51 ? "LOW" : v < 200 ? "MID" : "HIGH");
}
for (const v of [36,37,38]) assert.equal(zone(v),"LOW");
for (const v of [106,176]) assert.equal(zone(v),"MID");
for (const v of [226,227]) assert.equal(zone(v),"HIGH");

// Test-only event tagger: a call stack and precise return PC are required,
// rather than channel 04 alone (stock diagnostics and another caller use it).
function enterTag(cpu, pc) {
    if (pc !== 0x21ea || cpu.sp < 2) return null;
    const ret = (cpu.iram[cpu.sp] << 8) | cpu.iram[cpu.sp-1];
    if (ret !== 0x00a0 || cpu.dptr !== 0xbe04) return null;
    return {ret, sp:cpu.sp-2};
}
function finishTag(cpu, pc, tag) {
    if (!tag || pc !== tag.ret || cpu.sp !== tag.sp ||
        cpu.dptr !== 0xbe04 || !cpu.bit(0x2a)) return null;
    return {raw:cpu.a, zone:zone(cpu.a)};
}
const candidateCases=256*4;
let prospectiveTags=0, baselineComparisons=0, excludedCalls=0, retries=0;
const stats = {successful_stock_conversions:0, simulated_poll_decisions:0,
    simulated_preemptions:0, observer_added_instructions:0, observer_added_stack_bytes:0};

// Virtual return adapter for ABI testing only. It lives *past* the stock
// reconstructed CODE range. There is deliberately no physical address,
// storage destination, integration hook, or programmable image. A model
// callback records A at a NOP marker; no storage or output from this code.
// Call original ADC once, inspect the original caller's return address
// without switching banks, then restore ACC, PSW and the current bank's R0.
function buildVirtualProbe() {
    const bytes=[], fix=[];
    const emit=(...v)=>bytes.push(...v);
    const branch=(...v)=>{emit(...v,0);fix.push(bytes.length-1);};
    emit(0x12,0x9d,0x06); // LCALL stock ADC
    emit(0xc0,0xe0,0xc0,0xd0,0xe8,0xc0,0xe0); // PUSH ACC, PSW, MOV A,R0, PUSH ACC
    emit(0xa8,0x81,0x18,0x18,0x18,0xe6); // R0=SP; -3 -> original return high
    branch(0xb4,0x00);
    emit(0x18,0xe6); branch(0xb4,0xa0); // original return low
    emit(0xe5,0x83); branch(0xb4,0xbe); // DPH
    emit(0xe5,0x82); branch(0xb4,0x04); // DPL
    branch(0x30,0x2a); // current stock ADC ownership flag must still be set
    emit(0x08,0x08,0xe6); // saved ADC sample
    const marker=bytes.length; emit(0x00); // NOP, observed only by host model
    const exit=bytes.length;
    emit(0xd0,0xe0,0xf8,0xd0,0xd0,0xd0,0xe0,0x22);
    for (const p of fix) {const rel=exit-p-1;assert(rel>=0&&rel<128);bytes[p]=rel;}
    return {entry:stock.length,marker:stock.length+marker,bytes:Buffer.from(bytes)};
}
const virtual=buildVirtualProbe();
assert.equal(virtual.entry,0xa000);
const extendedModel=Buffer.concat([stock,virtual.bytes]);
assert.deepEqual(extendedModel.subarray(0,stock.length),stock);

function execute({entry=0x0096, stop=0x00af, channel=4, raw=37,
                  initialFlag=0, busy=0, steals=0, observe=true,
                  permanentBusy=false, permanentSteal=false, probe=false, bank=0}) {
    const cpu = new SerialCPU(probe ? extendedModel : stock);
    // Distinct deterministic starting state; no claimed real runtime values.
    for (let i=0;i<256;i++) cpu.iram[i] = (i*37 + raw*13 + initialFlag) & 255;
    for (let i=0;i<128;i++) cpu.sfr[i] = (i*19 + raw*7) & 255;
    cpu.put(0x81,0xd5);
    cpu.put(0xd0,(bank<<3)|(raw&0xe6)); // exercise varying non-bank flags
    cpu.dptr = entry===0x0096 ? 0x6ab3 : 0xbe00+channel;
    cpu.putBit(0x44,initialFlag);
    cpu.put(0xd8,0xc0);
    const result={tags:[],probeSamples:[],attempts:0,polls:0,preemptions:0,shims:0};
    let remaining=0, tag=null;
    cpu.onInstruction = (c,p) => {
        if (observe && p===0x21ea) tag=enterTag(c,p);
        if (probe && p===0x21ea) c.pc=virtual.entry;
        if (probe && p===virtual.marker) result.probeSamples.push(c.a);
        if (observe && p===0x00a0) {
            const sample=finishTag(c,p,tag);
            if (sample) result.tags.push(sample);
            tag=null;
        }
        if (p===0x9d06) {
            result.attempts++;
            remaining=busy;
        }
        // Existing emulator lacks ANL A,direct. Exact verified semantics at
        // this one instruction; stock code is not altered.
        if (p===0x9d0a) {
            assert.equal(c.code[p],0x55); assert.equal(c.code[p+1],0xd8);
            c.a &= c.get(0xd8); c.pc+=2; result.shims++;
        }
        if (p===0x9d10) assert.equal(c.get(0xd8)&7, channel);
        if (p===0x9d13) {
            result.polls++;
            c.putBit(0xdc, permanentBusy || remaining>0);
            if (remaining>0) remaining--;
            else if (!permanentBusy) c.put(0xd9, result.attempts<=steals ? raw^255 : raw);
        }
        // Model the *documented effect* of another ADC user clearing bit
        // 2A and changing mux, not the execution or timing of a whole ISR.
        if (p===0x9d18 && (permanentSteal || result.attempts<=steals)) {
            c.putBit(0x2a,0);
            c.put(0xd8,c.get(0xd8)&0xf8);
            result.preemptions++;
        }
    };
    try { assert.equal(cpu.run(entry,[stop],2000),stop); result.completed=true; }
    catch(e) { if (e.message!=="instruction limit") throw e; result.completed=false; }
    return {cpu,result};
}
function sameOutsideScratch(a,b) {
    assert.equal(a.sp,b.sp);
    assert.equal(a.pc,b.pc);
    assert.equal(a.get(0xd0),b.get(0xd0));
    const x=Buffer.from(a.sfr), y=Buffer.from(b.sfr);
    x[0x50]&=0xfe;y[0x50]&=0xfe; // architecture recomputes accumulator parity
    assert.deepEqual(x,y);
    for(let i=0;i<256;i++) if(i<=a.sp||i>Math.max(a.maxsp,b.maxsp))
        assert.equal(a.iram[i],b.iram[i],`non-stack IRAM ${hx(i)}`);
    assert.deepEqual(a.xdata,b.xdata);
    assert.deepEqual(a.xreads,b.xreads);
    assert.deepEqual(a.xwrites,b.xwrites);
    assert.deepEqual(a.tx,b.tx);
}
function sameMachine(a,b) {
    assert.deepEqual(a.iram,b.iram);
    assert.deepEqual(a.sfr,b.sfr);
    assert.deepEqual(a.xdata,b.xdata);
    assert.deepEqual(a.xreads,b.xreads);
    assert.deepEqual(a.xwrites,b.xwrites);
    assert.deepEqual(a.tx,b.tx);
    assert.equal(a.steps,b.steps);
    assert.equal(a.maxsp,b.maxsp);
    assert.equal(a.pc,b.pc);
}
for (let v=0;v<256;v++) {
    for (const initialFlag of [0,1]) {
        for (const steals of [0,1]) {
            const opts={raw:v,initialFlag,busy:v%4,steals};
            const off=execute({...opts,observe:false}), on=execute(opts);
            assert(off.result.completed && on.result.completed);
            sameMachine(off.cpu,on.cpu); baselineComparisons++;
            assert.equal(on.cpu.dptr,0x6ab3);
            assert.equal(on.cpu.sp,0xd5);
            assert.equal(on.cpu.bit(0x44),Number(v>=0xb0)); // stock threshold, unchanged
            assert.equal(on.result.attempts,1+steals);
            assert.equal(on.result.shims,1+steals);
            assert.equal(on.result.preemptions,steals);
            assert.equal(on.result.tags.length,1);
            assert.deepEqual(on.result.tags[0],{raw:v,zone:zone(v)});
            assert.equal(off.result.tags.length,0);
            prospectiveTags++; retries+=steals;
            stats.successful_stock_conversions++;
            stats.simulated_poll_decisions+=on.result.polls;
            stats.simulated_preemptions+=on.result.preemptions;
        }
    }
}
assert.equal(prospectiveTags,candidateCases);
assert.equal(baselineComparisons,candidateCases);
let virtualAccepted=0, virtualExcluded=0, virtualMaxExtraSteps=0, virtualMaxExtraStack=0;
const compareProbe=(opts,want)=>{
    const off=execute({...opts,observe:false}), on=execute({...opts,observe:false,probe:true});
    assert(off.result.completed&&on.result.completed);
    sameOutsideScratch(off.cpu,on.cpu);
    assert.equal(on.result.attempts,off.result.attempts);
    assert.equal(on.result.polls,off.result.polls);
    assert.equal(on.result.preemptions,off.result.preemptions);
    assert.deepEqual(on.result.probeSamples,want);
    virtualMaxExtraSteps=Math.max(virtualMaxExtraSteps,on.cpu.steps-off.cpu.steps);
    virtualMaxExtraStack=Math.max(virtualMaxExtraStack,on.cpu.maxsp-off.cpu.maxsp);
};
for(let raw=0;raw<256;raw++) for(let bank=0;bank<4;bank++){
    compareProbe({raw,bank,initialFlag:raw&1,busy:raw%4,steals:raw%2},[raw]);
    virtualAccepted++;
}
for(const [site,channel] of [[0x0991,4],[0x0c62,4],[0x1391,5],
                             [0x009d,0],[0x009d,5],[0x009d,7]]){
    for(const raw of [0,37,106,227,255])for(let bank=0;bank<4;bank++){
        compareProbe({entry:site,stop:site+3,channel,raw,bank,busy:2},[]);
        virtualExcluded++;
    }
}
assert.equal(virtualMaxExtraStack,3);
assert(virtualMaxExtraSteps>0);
// Same channel in a diagnostic/other stock caller must not masquerade as
// a prestart sample. All reached external calls outside 009D are excluded.
for (const [site,channel] of [[0x0991,4],[0x0c62,4],[0x1391,5],
                             [0x87c2,0],[0x87d9,0],[0x9cce,4],
                             [0x9cdc,5],[0x9ceb,6]]) {
    for (const raw of [0,37,106,227,255]) {
        const opts={entry:site,stop:site+3,channel,raw,busy:2};
        const off=execute({...opts,observe:false}), on=execute(opts);
        assert(off.result.completed && on.result.completed);
        sameMachine(off.cpu,on.cpu);
        assert.deepEqual(on.result.tags,[]);
        assert.equal(on.cpu.a,raw);
        excludedCalls++;
    }
}
// Reject wrong return address/channel and mismatched or stale completion,
// even if a high raw value would otherwise classify as a full press.
const c=new SerialCPU(stock);
c.dptr=0xbe04; c.push(0xa0); c.push(0x00);
assert(enterTag(c,0x21ea)); const tag=enterTag(c,0x21ea);
for (const bad of [0x21e9,0x9d06,0x00a0]) assert.equal(enterTag(c,bad),null);
for (const bad of [0xbe00,0xbe05,0x0004]) { c.dptr=bad; assert.equal(enterTag(c,0x21ea),null); }
c.dptr=0xbe04; c.iram[c.sp-1]=0x94; c.iram[c.sp]=0x09;
assert.equal(enterTag(c,0x21ea),null);
assert.equal(finishTag(c,0x00a0,tag),null); // stack has not returned
c.pop();c.pop();c.a=227;c.putBit(0x2a,0);
assert.equal(finishTag(c,0x00a0,tag),null);
c.putBit(0x2a,1);c.dptr=0xbe07;
assert.equal(finishTag(c,0x00a0,tag),null);
c.dptr=0xbe04;
assert.equal(finishTag(c,0x0994,tag),null);
assert.equal(finishTag(c,0x00a0,null),null);
assert.deepEqual(finishTag(c,0x00a0,tag),{raw:227,zone:"HIGH"});

// Exercise the real early wait-loop control flow, including its stock call
// to 21EA, using synthetic latch schedules. Four unrelated service calls
// return via their real stacked return address but have no modeled effects.
// The 2226 -> 6330 path is executed as stock. Thus these are bounded
// control-flow experiments, NOT real prestart scheduler or timer simulations.
function returnFromStub(cpu) {
    const hi=cpu.pop(), lo=cpu.pop();
    cpu.pc=(hi<<8)|lo;
}
const earlyWaitStubs=[0x2220,0x1c9e,0x1b32,0x2223];
matches(0x0080,"302d4bc22d");
matches(0x00ce,"75683230c2ac");
let earlyWaitPatterns=0, earlyWaitSamples=0, earlyWaitSkipped=0;
for (let pattern=0;pattern<256;pattern++) {
    const cpu=new SerialCPU(stock); cpu.dptr=0x6ab3;
    cpu.xdata[0x20c]=0xaa;
    let iter=-1, calls=0, observed=0, tag=null, expected=[];
    cpu.onInstruction=(c,p)=>{
        if (p===0x0080) {
            iter++;
            assert(iter<8);
            c.putBit(0x2d,(pattern>>iter)&1);
        }
        if (p===0x21ea) {
            tag=enterTag(c,p); assert(tag);
            calls++;
        }
        if (p===0x9d0a) {assert.equal(c.code[p],0x55);c.a &= c.get(0xd8);c.pc+=2;}
        if (p===0x9d13) {
            c.putBit(0xdc,0);
            const v=[37,227,106,38][iter%4];
            c.put(0xd9,v);expected.push(v);
        }
        if (p===0x00a0) {
            const sample=finishTag(c,p,tag);
            assert.deepEqual(sample,{raw:expected[observed],zone:zone(expected[observed])});
            observed++;tag=null;
        }
        if (earlyWaitStubs.includes(p)) returnFromStub(c);
        if (p===0x00d1) c.putBit(0xc2,iter===7);
    };
    assert.equal(cpu.run(0x007e,[0x00d4],4000),0x00d4);
    const active=pattern.toString(2).replace(/0/g,"").length;
    assert.equal(iter,7);
    assert.equal(calls,active);
    assert.equal(observed,active);
    assert.equal(cpu.sp,0xd5);
    earlyWaitPatterns++;earlyWaitSamples+=observed;earlyWaitSkipped+=8-active;
}
// Later waiting fragments service the diagnostics and 6330, not the
// autonomous 009D ADC route. Stub only the diagnostic trampoline, so this
// proves no ADC04 call in the rest of the fragment; an explicit diagnostic
// request is a separate (excluded) source already covered above.
const waitFragments=[[0x61ba,0x61cd],[0x61e0,0x61f3],[0x620c,0x6227],[0x6241,0x625c]];
let laterWaitCases=0;
for (const [entry,stop] of waitFragments) for(const bit of [0,1]) {
    for (const [marker,count] of [[0x55,1],[0x55,7],[0xaa,0]]) {
        const cpu=new SerialCPU(stock);cpu.dptr=0x6ab3;
        cpu.iram[2]=0xac;cpu.iram[3]=0x19;
        cpu.xdata[0x20b]=count;cpu.xdata[0x20c]=marker;
        cpu.putBit(0x2d,bit);
        let diag=0, service=0, adc=0;
        cpu.onInstruction=(c,p)=>{
            if (p===0x21c9) {diag++;returnFromStub(c);}
            if (p===0x6330) service++;
            if (p===0x21ea || p===0x9d06) adc++;
        };
        assert.equal(cpu.run(entry,[stop],500),stop);
        assert.equal(diag,bit);assert.equal(service,bit);assert.equal(adc,0);
        assert.equal(cpu.dptr,0x6ab3);assert.equal(cpu.sp,0xd5);
        assert.equal(cpu.iram[2],0xac);assert.equal(cpu.iram[3],0x19);
        assert.equal(cpu.xdata[0x20b],bit && marker===0x55 ? (count-1)&255 : count);
        laterWaitCases++;
    }
}

// Original stock routine can exceed the simulator instruction budget if
// readiness never arrives or an intervening user always revokes ownership.
// The budget is NOT a resident timeout: never call 9D06 as a new sampler
// until real ownership, bounded completion, and context are qualified.
const stuck=execute({permanentBusy:true});
assert.equal(stuck.result.completed,false);
assert.equal(stuck.result.attempts,1);
assert.deepEqual(stuck.result.tags,[]);
const contested=execute({permanentSteal:true});
assert.equal(contested.result.completed,false);
assert(contested.result.attempts>1);
assert.deepEqual(contested.result.tags,[]);
for(const fault of [{permanentBusy:true},{permanentSteal:true}]) {
    const probe=execute({...fault,probe:true,observe:false});
    assert.equal(probe.result.completed,false);
    assert.deepEqual(probe.result.probeSamples,[]);
}

// Follow 6330 on original CODE; no call or tagged ADC sample. This shared
// service also has an incoming caller in the checksum iteration (8629).
let sharedServiceCases=0;
for (const marker of [0x55,0xaa]) for (let count=0;count<256;count++) {
    const cpu=new SerialCPU(stock);
    cpu.xdata[0x20b]=count; cpu.xdata[0x20c]=marker;
    const reached=[];
    cpu.onInstruction=(c,p)=>reached.push(p);
    cpu.invoke(0x6330);
    assert(!reached.includes(0x21ea) && !reached.includes(0x9d06));
    if (marker===0x55) {
        assert.equal(cpu.xdata[0x20b],(count-1)&255);
        assert.equal(cpu.xdata[0x20c],count===1?0xaa:0x55);
    } else assert.equal(cpu.xwrites.length,0);
    sharedServiceCases++;
}
assert.equal(digest(),originalDigest);
console.log(JSON.stringify({
    scope:"Original stock CPU fragments; test-process passive observer; synthetic peripheral and preemption effects; no modified firmware",
    callers:{external_adc_trampoline:from(0x21ea).map(hx),
             adc_entry:from(0x9d06).map(hx),shared_wait_service:from(0x6330).map(hx)},
    early_context:{call:"009D",return:"00A0",channel:"BE04",candidate_samples:prospectiveTags,
                   identical_stock_machine_state:baselineComparisons,
                   modeled_single_preemption_recoveries:retries,...stats},
    excluded_other_adc_call_cases:excludedCalls,
    explicit_negative_context_checks:12,
    classification_raw_values_tested:256,
    virtual_code_adapter:{bytes:virtual.bytes.length,accepted:virtualAccepted,excluded:virtualExcluded,
        max_extra_model_instructions:virtualMaxExtraSteps,max_extra_stack_bytes:virtualMaxExtraStack,
        original_conversion_count_unchanged:true,budget_faults_without_sample:2,
        physical_address_assigned:false,persistent_storage:false},
    early_wait_latch_schedules:{patterns:earlyWaitPatterns,iterations:earlyWaitPatterns*8,
        observed_adc04_samples:earlyWaitSamples,iterations_without_sample:earlyWaitSkipped},
    later_wait_fragments:{entry_points:waitFragments.map(x=>hx(x[0])),
        cases:laterWaitCases,autonomous_adc04_calls:0,diagnostic_service_stubbed:true},
    shared_service_cases:sharedServiceCases,
    budget_counterexamples:{permanently_busy:{completed:false,attempts:stuck.result.attempts,
        polls:stuck.result.polls},permanent_preemption:{completed:false,attempts:contested.result.attempts}},
    firmware_changed:false,physical_validation:false,continuous_cadence_proven:false,
    resident_observer_implemented:false,all_passed:true
},null,2));

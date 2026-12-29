"use strict";
// Stock byte-protocol emulator only. Never connect to a serial port.
// The ADC peripheral is mocked: synthetic D9 values and bounded DC busy decisions.
// No hardware timing, concurrent interrupt, analogue voltage or on-car validation.
const assert=require("node:assert/strict");
const path=require("node:path");
const model=path.resolve(process.argv[3]||path.join(__dirname,"../extended-logging-sw914"));
const firmware=path.resolve(process.argv[2]||path.join(__dirname,"../../firmware/sw914"));
const {load}=require(path.join(model,"audit_serial"));
const {BenchModel,SerialCPU}=require(path.join(model,"serial_session_v03"));
const code=load(firmware); // existing loader verifies both original firmware SHA-256 values
assert.equal(code[0x4438],0x08);
assert.equal(code[0x4440],0xFB);
assert.equal(code.subarray(0x84B5,0x84C1).toString("hex"),"740793b5f00675330702853e");
assert.equal(code.subarray(0x8173,0x8179).toString("hex"),"b40703020970");
assert.equal(code.subarray(0x21EA,0x21ED).toString("hex"),"029d06");
const cpu=new SerialCPU(code),bench=new BenchModel(code,{cpu});
let counter=bench.identify().ready[1],wraps=0,adcCalls=0,shimCalls=0,polls=0,remainingBusy=0;
const next=()=>{counter=(counter+1)&255;if(counter===0)wraps++;return counter;};
cpu.iram[0x3B]=cpu.iram[0x3C]=cpu.iram[0x39]=0;
cpu.onInstruction=(c,p)=>{
    if(p===0x9D06){
        adcCalls++; assert.equal(c.dptr,0xBE04);
    }
    // The existing subset CPU omits opcode 55 (ANL A,direct). Execute
    // its exact semantics only at this verified instruction, without changing CODE.
    if(p===0x9D0A){
        assert.equal(c.code[p],0x55);assert.equal(c.code[p+1],0xD8);
        c.a &= c.get(0xD8);c.pc+=2;shimCalls++;
    }
    if(p===0x9D10)c.putBit(0xDC,remainingBusy>0);
    if(p===0x9D13){
        polls++;c.putBit(0xDC,remainingBusy>0);
        if(remainingBusy>0)remainingBusy--;
    }
};
function acknowledge(){
    bench.sendBlock(Buffer.from([3,next(),9,3]));
    assert.deepEqual(bench.receiveBlock(),Buffer.from([3,next(),9,3]));
}
let ramCrossChecks=0;
for(let v=0;v<256;v++){
    cpu.put(0xD9,v);remainingBusy=v%4;
    bench.sendBlock(Buffer.from([4,next(),8,4,3]));
    assert.deepEqual(bench.receiveBlock(),Buffer.from([5,next(),0xFB,0,v,3]));
    acknowledge();
    assert.equal(cpu.iram[0x39],0);assert.equal(cpu.iram[0x3B],0);assert.equal(cpu.iram[0x3C],0);
    assert.equal(cpu.get(0xD8)&7,4);
    if(v%16===0){
        bench.sendBlock(Buffer.from([6,next(),1,1,0,0x39,3]));
        assert.deepEqual(bench.receiveBlock(),Buffer.from([4,next(),0xFE,0,3]));
        acknowledge();ramCrossChecks++;
    }
}
assert.equal(adcCalls,256);assert.equal(shimCalls,256);assert.equal(polls,640);
assert.equal(ramCrossChecks,16);assert(wraps>0);
console.log(JSON.stringify({scope:"stock protocol CPU model, synthetic ADC result and readiness only",
    adc04_values_tested:256,adc04_responses_exact:256,legacy_ram39_cross_checks:ramCrossChecks,
    adc_routine_calls:adcCalls,opcode_55_shim_calls:shimCalls,synthetic_poll_decisions:polls,
    counter_wraps:wraps,all_passed:true,physical_validation:false,firmware_changed:false},null,2));

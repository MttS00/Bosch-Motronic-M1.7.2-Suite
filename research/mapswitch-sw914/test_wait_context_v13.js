"use strict";
// Execute stock and RC39 wait fragments with the real diagnostic CPU model.
// Each scheduling latch, UART completion and ADC result is injected offline.
// No physical transport, modified EPROM, complete startup or timer simulation.
const assert=require("node:assert/strict");
const path=require("node:path");
const crypto=require("node:crypto");
const model=path.resolve(process.argv[3]||path.join(__dirname,"../extended-logging-sw914"));
const firmware=path.resolve(process.argv[2]||path.join(__dirname,"../../firmware/sw914"));
const {load}=require(path.join(model,"audit_serial"));
const {CPU}=require(path.join(model,"test_handler_v02"));
const {SerialCPU,BenchModel}=require(path.join(model,"serial_session_v03"));
const R=require(path.join(model,"rc39_image"));
const stock=load(firmware), rc39=R.patch(stock);
const digest=c=>crypto.createHash("sha256").update(c).digest("hex");
const originals=[digest(stock),digest(rc39)];
const hex=(n,l=4)=>n.toString(16).toUpperCase().padStart(l,"0");
const waits=[
    {entry:0x61ba,diag:0x61bf,service:0x61c6,branch:0x61d0,again:0x61ba,exit:0x61d3,flag:0xc2},
    {entry:0x61e0,diag:0x61e5,service:0x61ec,branch:0x61f3,again:0x61e0,exit:0x61f6,flag:0x8d},
    {entry:0x620c,diag:0x6215,service:0x6220,branch:0x6227,again:0x6205,exit:0x622a,flag:0xc2},
    {entry:0x6241,diag:0x624a,service:0x6255,branch:0x625c,again:0x623a,exit:0x625f,flag:0xc2}
];
class WaitCPU extends SerialCPU {
    constructor(code,w){
        super(code);this.w=w;this.stats={wait_ticks:0,diagnostic_calls:0,shared_service_calls:0,
            adc_calls:0,adc_caller_0991:0,adc_other_callers:0,synthetic_polls:0};
        this.raw=0;this.busy=0;this.remaining=0;this.sampling=false;
        this.onInstruction=(c,p)=>{
            if(p===w.diag)this.stats.diagnostic_calls++;
            if(p===w.service)this.stats.shared_service_calls++;
            if(p===0x9d06){
                this.stats.adc_calls++;
                const ret=c.iram[c.sp]*256+c.iram[c.sp-1];
                if(ret===0x0994)this.stats.adc_caller_0991++;else this.stats.adc_other_callers++;
                assert.equal(ret,0x0994,"only diagnostic ADC04 in this experiment");
                assert.equal(c.dptr,0xbe04);
                assert(this.sampling,"ADC call outside requested diagnostic sample");
                this.remaining=this.busy;
            }
            if(p===0x9d0a){
                assert.equal(c.code.subarray(p,p+2).toString("hex"),"55d8");
                c.a&=c.get(0xd8);c.pc+=2;
            }
            if(p===0x9d13){
                this.stats.synthetic_polls++;
                c.putBit(0xdc,this.remaining>0);
                if(this.remaining>0)this.remaining--;else c.put(0xd9,this.raw);
            }
        };
    }
    // Exactly one observed wait iteration; the scheduler event and exit flag
    // are supplied by the test. No back-edge timing or complete outer loop.
    iteration(latch,exit){
        const w=this.w, sp=this.sp;
        this.putBit(0x2d,latch);this.putBit(w.flag,exit);
        assert.equal(this.run(w.entry,[w.branch],20000),w.branch);
        assert.equal(this.sp,sp);
        assert.equal(this.run(w.branch,[w.again,w.exit],10),exit?w.exit:w.again);
        assert.equal(this.sp,sp);
        assert.equal(this.bit(0x2d),0);
        this.stats.wait_ticks++;
    }
    tick(rx){
        assert.equal(this.tx.length,0);
        if(rx!==undefined){CPU.prototype.put.call(this,0x99,rx);this.putBit(0x98,1);}
        this.iteration(1,0);
        const tx=this.tx.splice(0);assert(tx.length<=1);
        if(tx.length&&this.bit(0xac))this.invoke(0x0023);
        assert.equal(this.tx.length,0);return tx[0];
    }
}
const report=[];
for(const [variant,code] of [["stock",stock],["RC39 model",rc39]])for(const w of waits){
    const cpu=new WaitCPU(code,w), bench=new BenchModel(code,{cpu});
    let counter=bench.identify().ready[1];
    const next=()=>counter=(counter+1)&255;
    cpu.iram[0x39]=cpu.iram[0x3b]=cpu.iram[0x3c]=cpu.iram[0xa4]=0;
    const ack=()=>{
        bench.sendBlock(Buffer.from([3,next(),9,3]));
        assert.deepEqual(bench.receiveBlock(),Buffer.from([3,next(),9,3]));
    };
    const startCalls=cpu.stats.adc_calls;
    for(let raw=0;raw<256;raw++){
        cpu.raw=raw;cpu.busy=raw%4;cpu.sampling=true;
        // Stock bit44 (IRAM28 mask10) is changed by the early wait compare,
        // not by this diagnostic ADC request. Keep it independent of raw ADC.
        cpu.putBit(0x44,raw&1);
        bench.sendBlock(Buffer.from([4,next(),8,4,3]));
        assert.deepEqual(bench.receiveBlock(),Buffer.from([5,next(),0xfb,0,raw,3]));
        cpu.sampling=false;ack();
        assert.equal(cpu.bit(0x44),raw&1);
        assert.equal(cpu.iram[0x39],0);assert.equal(cpu.iram[0x3b],0);
        assert.equal(cpu.iram[0x3c],0);assert.equal(cpu.iram[0xa4],0);
    }
    assert.equal(cpu.stats.adc_calls-startCalls,256);
    assert.equal(cpu.stats.adc_other_callers,0);
    assert.equal(cpu.stats.adc_caller_0991,256);
    assert.equal(cpu.stats.synthetic_polls,640);
    let streams=0;
    if(variant==="RC39 model"){
        for(let i=0;i<16;i++){
            for(let j=0;j<R.SIGNALS.length;j++){
                const a=R.SIGNALS[j],v=(i*17+j*11)&255;
                if(a<0x100)cpu.iram[a]=v;else cpu.xdata[a-0x200]=v;
            }
            const values=R.SIGNALS.map(a=>a<0x100?cpu.iram[a]:cpu.xdata[a-0x200]);
            for(const b of [3,next(),R.TITLE])assert.equal(bench.sendHostByte(b),b^255);
            const bytes=[],first=bench.tick(3);if(first!==undefined)bytes.push(first);
            while(bytes.length<R.COUNT+2){bytes.push(bench.ecuByte());}
            assert.deepEqual(bytes,[R.COUNT,...values,~values.reduce((a,b)=>a+b,0)&255]);
            streams++;
        }
    }
    // A real no-latch iteration bypasses both diagnostics and service even
    // with an open session. Exercise each flag combination without injecting RX.
    const prev={...cpu.stats};
    for(const exit of [0,1])for(const owner of [0,1])for(const busy of [0,1]){
        cpu.putBit(0x2a,owner);cpu.putBit(0xdc,busy);
        cpu.iteration(0,exit);
        assert.equal(cpu.bit(0x2a),owner);assert.equal(cpu.bit(0xdc),busy);
    }
    for(const k of ["diagnostic_calls","shared_service_calls","adc_calls"])
        assert.equal(cpu.stats[k],prev[k]);
    assert.equal(cpu.stats.diagnostic_calls,cpu.stats.shared_service_calls);
    assert.equal(cpu.stats.wait_ticks,cpu.stats.diagnostic_calls+8);
    assert.equal(cpu.stats.adc_calls,256);
    report.push({variant,wait_context:hex(w.service),exact_adc04_replies:256,bit44_preservation_cases:256,fast26_records:streams,
        no_latch_cases:8,maximum_modeled_sp:hex(cpu.maxsp,2),...cpu.stats});
}
assert.deepEqual([digest(stock),digest(rc39)],originals);
console.log(JSON.stringify({scope:"isolated original wait fragments with real protocol CPU code; synthetic latches, exit flags, ADC and UART completion",contexts:report,
    exact_adc04_replies:report.reduce((a,b)=>a+b.exact_adc04_replies,0),
    bit44_preservation_cases:report.reduce((a,b)=>a+b.bit44_preservation_cases,0),
    fast26_records:report.reduce((a,b)=>a+b.fast26_records,0),
    no_latch_cases:report.reduce((a,b)=>a+b.no_latch_cases,0),
    autonomous_adc_calls:report.reduce((a,b)=>a+b.adc_other_callers,0),
    all_passed:true,physical_timing_qualified:false,complete_boot_simulated:false,firmware_changed:false},null,2));

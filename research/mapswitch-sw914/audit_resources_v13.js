"use strict";
// Static operand exclusions and executable stock fragment tests only.
// No ADC/timer driver installed, no device access or hardware timing.
const assert=require("node:assert/strict");
const path=require("node:path");
const crypto=require("node:crypto");
const model=path.resolve(process.argv[3]||path.join(__dirname,"../extended-logging-sw914"));
const firmware=path.resolve(process.argv[2]||path.join(__dirname,"../../firmware/sw914"));
const {load}=require(path.join(model,"audit_serial"));
const {graph}=require(path.join(model,"diag_disasm"));
const {CPU}=require(path.join(model,"test_handler_v02"));
const R=require(path.join(model,"rc39_image"));
const stock=load(firmware),rc39=R.patch(stock);
const digest=c=>crypto.createHash("sha256").update(c).digest("hex");
const initial=[digest(stock),digest(rc39)];
const h=(n,w=4)=>n.toString(16).toUpperCase().padStart(w,"0");
const bitOps=new Set([0x10,0x20,0x30,0x72,0x82,0x92,0xa0,0xa2,0xb0,0xb2,0xc2,0xd2]);
function direct(code,d){
    const o=d.op,a=code[d.p+1],b=code[d.p+2];
    if(o===0x85)return [[a,"R"],[b,"W"]];
    if([0x05,0x15,0x42,0x43,0x52,0x53,0x62,0x63,0xc5,0xd5].includes(o))return [[a,"RW"]];
    if([0x75,0x86,0x87,0xd0,0xf5].includes(o)||o>=0x88&&o<=0x8f)return [[a,"W"]];
    if([0x25,0x35,0x45,0x55,0x65,0x95,0xb5,0xc0,0xe5,0xa6,0xa7].includes(o)||o>=0xa8&&o<=0xaf)return [[a,"R"]];
    return [];
}
const indirectIRAM=new Set([0x06,0x07,0x16,0x17,0x26,0x27,0x36,0x37,
    0x46,0x47,0x56,0x57,0x66,0x67,0x76,0x77,0x86,0x87,0x96,0x97,
    0xa6,0xa7,0xb6,0xb7,0xc6,0xc7,0xd6,0xd7,0xe6,0xe7,0xf6,0xf7]);
function audit(code,variant){
    const {seen}=graph(code),ram=Array.from({length:256},()=>[]),timer={},bitRefs={},stackBases=[],indirect=[];
    const add=(a,p,access)=>ram[a].push({pc:h(p),access});
    const actual=[0x88,0x89,0x8a,0x8b,0x8c,0x8d,0xc0,0xc8,0xca,0xcb,0xcc,0xcd];
    for(const d of [...seen.values()].sort((a,b)=>a.p-b.p)){
        for(const [a,access] of direct(code,d)){
            if(a<0x80)add(a,d.p,access);
            if(actual.includes(a)){
                const k=h(a,2);(timer[k]??=[]).push({pc:h(d.p),access});
            }
        }
        if(bitOps.has(d.op)){
            const b=code[d.p+1],access=[0xc2,0xd2,0x92].includes(d.op)?"W":([0x10,0xb2].includes(d.op)?"RW":"R");
            if(b<0x80)add(0x20+(b>>3),d.p,access+" bit"+h(b,2));
            if([0x2a,0x2d,0x8c,0x8d,0x8e,0x8f,0xc2,0xdc].includes(b)){
                const k=h(b,2);(bitRefs[k]??=[]).push({pc:h(d.p),access});
            }
        }
        if(indirectIRAM.has(d.op))indirect.push(h(d.p));
        if(d.op===0x75&&code[d.p+1]===0x81)stackBases.push({pc:h(d.p),value:h(code[d.p+2],2)});
    }
    const rc39Signals=variant==="RC39 model"?R.SIGNALS.filter(a=>a<0x100):[];
    const reserved=new Set([...Array.from({length:32},(_,i)=>i),...rc39Signals]);
    // Not all addresses in a possible stack range are actually reached.
    // Exclude the union conservatively; the bases are proven literal writes.
    const bases=stackBases.map(x=>parseInt(x.value,16));
    const lowBase=Math.min(...bases);
    for(let i=lowBase+1;i<256;i++)reserved.add(i);
    const observed=ram.flatMap((r,i)=>r.length?[i]:[]);
    observed.forEach(x=>reserved.add(x));
    const notExcluded=Array.from({length:256},(_,i)=>i).filter(i=>!reserved.has(i));
    const abi=[...Array.from({length:5},(_,i)=>0x60+i),...Array.from({length:8},(_,i)=>0x68+i)];
    const abiUses=abi.map(a=>({address:h(a,2),direct_or_bit_references:ram[a].length,
        first_references:ram[a].slice(0,5),possible_stack_range:a>lowBase}));
    assert(abiUses.every(x=>x.direct_or_bit_references>0||x.possible_stack_range));
    assert(indirect.length>0&&bases.includes(0xd5)&&bases.includes(0x52));
    const windows=(n)=>notExcluded.filter(a=>Array.from({length:n},(_,i)=>a+i).every(x=>notExcluded.includes(x))).map(x=>h(x,2));
    return {variant,decoded_instruction_starts:seen.size,direct_or_bit_observed_IRAM_bytes:observed.length,
        indirect_IRAM_instruction_sites:indirect.length,stack_base_literal_writes:stackBases,
        possible_stack_range_conservative_exclusion:h(lowBase+1,2)+"-FF",
        prior_synthetic_menu_ABI:abiUses,rc39_IRAM_reads:rc39Signals.map(x=>h(x,2)),
        not_excluded_by_limited_scan:notExcluded.map(x=>h(x,2)),
        unexcluded_5_byte_windows:windows(5),unexcluded_8_byte_windows:windows(8),
        timer_related_direct_references:timer,selected_bit_references:bitRefs,qualified_IRAM_bytes:0};
}
const scans=[audit(stock,"stock"),audit(rc39,"RC39 model")];
const competitors=[
    {entry:0x2743,stop:0x2750,channel:0,start:0x274d},
    {entry:0x9bc3,stop:0x9bce,channel:7,start:0x9bcb},
    {entry:0x9bd7,stop:0x9be2,channel:0,start:0x9bdf}
];
let competitorCases=0,busyAtStart=0,completedADC=0,clock0Cases=0,clock1Cases=0,countdownCases=0;
const cpuFor=code=>{const c=new CPU(code);c.put(0x81,0xd5);return c;};
for(const code of [stock,rc39]){
    for(const d of competitors)for(let mux=0;mux<256;mux++)for(const owner of [0,1])for(const busy of [0,1]){
        const c=cpuFor(code);
        c.put(0xd8,mux);c.putBit(0xdc,busy);c.putBit(0x2a,owner);c.put(0xda,0x5a);
        // D8 includes the modeled busy bit. Snapshot the high bits after
        // injecting the DC decision, not a fictional independent register.
        const before=c.get(0xd8),starts=[];
        c.onInstruction=(cpu,p)=>{
            if(p===d.start){starts.push({owner:cpu.bit(0x2a),busy:cpu.bit(0xdc),mux:cpu.get(0xd8)&7});}
        };
        assert.equal(c.run(d.entry,[d.stop],20),d.stop);
        assert.deepEqual(starts,[{owner:0,busy,mux:d.channel}]);
        assert.equal(c.get(0xd8),(before&0xf8)|d.channel);
        assert.equal(c.get(0xda),0);assert.equal(c.bit(0x2a),0);
        competitorCases++;busyAtStart+=busy;
    }
    for(let raw=0;raw<256;raw++)for(const owner of [0,1]){
        const c=cpuFor(code);c.dptr=0xbe04;c.putBit(0x2a,owner);c.putBit(0xdc,0);c.put(0xd9,raw);
        c.push(0);c.push(0xa0);
        c.onInstruction=(cpu,p)=>{
            if(p===0x9d0a){assert.equal(code.subarray(p,p+2).toString("hex"),"55d8");cpu.a&=cpu.get(0xd8);cpu.pc+=2;}
        };
        assert.equal(c.run(0x9d06,[0xa000],30),0xa000);
        assert.equal(c.a,raw);assert.equal(c.bit(0x2a),1);
        assert.equal(c.get(0xd8)&7,4);assert.equal(c.sp,0xd5);
        completedADC++;
    }
    // Execute the actual timer-0 register/flag reload and stop around the
    // second wait. DPTR is deliberately varied to test MOVC semantics, not
    // to assert any particular physical calibration or clock frequency.
    for(let i=0;i<256;i++){
        const c=cpuFor(code);c.dptr=0x4431+i;c.put(0x8a,i);c.put(0x8c,i^255);
        c.putBit(0x8c,i&1);c.putBit(0x8d,(i>>1)&1);
        assert.equal(c.run(0x61d3,[0x61e0],20),0x61e0);
        assert.equal(c.get(0x8a),0);assert.equal(c.get(0x8c),code[c.dptr]^255);
        assert.equal(c.bit(0x8c),1);assert.equal(c.bit(0x8d),0);
        c.putBit(0x8d,1);
        assert.equal(c.run(0x61f6,[0x61fa],10),0x61fa);
        assert.equal(c.bit(0x8c),0);assert.equal(c.bit(0x8d),0);
        clock0Cases++;
    }
    // Execute three different reload branches from the real 2624 ISR prefix,
    // up to (but not including) the stock RETI or next complex branch.
    for(let v=0;v<256;v++)for(const phase of [0,1,2]){
        const c=cpuFor(code);c.iram[0x68]=2;c.putBit(0x2f,phase===2);c.putBit(0x30,phase===1);
        c.iram[0x66]=v;c.iram[0x67]=v^255;c.iram[0x03]=v^0x55;c.iram[0x07]=v^0xaa;
        c.iram[0x69]=v^0x37;c.iram[0x6a]=v^0xc8;
        const expected=phase===0?[c.iram[0x66],c.iram[0x67]]:phase===1?[c.iram[3],c.iram[7]]:[c.iram[0x69],c.iram[0x6a]];
        const stop=[0x2649,0x265a,0x2666][phase];
        assert.equal(c.run(0x2624,[stop],40),stop);
        assert.deepEqual([c.get(0x8d),c.get(0x8b)],expected);
        assert.equal(c.iram[0x68],1);
        assert.equal(c.bit(0x2d),phase===2?0:1);
        clock1Cases++;
    }
    for(let v=0;v<256;v++){
        const c=cpuFor(code);c.iram[0x68]=v;
        assert.equal(c.run(0x61cd,[0x61d0],4),0x61d0);
        assert.equal(c.iram[0x68],0x46);countdownCases++;
    }
}
assert.deepEqual([digest(stock),digest(rc39)],initial);
console.log(JSON.stringify({scope:"limited static CFG and stock instruction fragments; no exclusive ADC grant, independent clock or physical RAM proven",
    adc_competitor_fragment_cases:competitorCases,competitor_starts_while_modeled_busy:busyAtStart,
    stock_adc_completions_ownership_bit_remains_set:completedADC,
    timer0_reinitialization_and_stop_cases:clock0Cases,timer1_ISR_reload_cases:clock1Cases,
    shared_countdown_overwrite_cases:countdownCases,resource_scans:scans,
    qualified_physical_RAM_bytes:0,qualified_clock:false,qualified_ADC_handoff:false,
    all_passed:true,firmware_changed:false},null,2));

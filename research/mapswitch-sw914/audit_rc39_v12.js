"use strict";
// Read-only compatibility audit. No merged or programmable image is written.
// The optional local injector base and RC39 candidate are checked in memory;
// never publish their bytes or filenames. No physical RAM claim.
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const root=path.resolve(process.argv[2]||path.join(__dirname,"../../firmware/sw914"));
const model=path.resolve(process.argv[3]||path.join(__dirname,"../extended-logging-sw914"));
const {load}=require(path.join(model,"audit_serial"));
const R=require(path.join(model,"rc39_image"));
const reuse=require("./reuse-results-v03.json"), menu=require("./menu-results-v06.json");
const stock=load(root);
const digest=b=>crypto.createHash("sha256").update(b).digest("hex");
const originalHash=digest(stock);
const hex=n=>n.toString(16).toUpperCase().padStart(4,"0");
const parse=s=>parseInt(s,16);
const sum=b=>b.reduce((a,x)=>(a+x)&0xffff,0);
const overlaps=(a,b)=>a.lo<b.hi&&b.lo<a.hi;
const range=(name,lo,hi)=>({name,lo,hi});
const format=r=>({name:r.name,start:hex(r.lo),end:hex(r.hi-1),bytes:r.hi-r.lo});
const {code,labels}=R.assemble();
assert.equal(R.REGION_START,0x4170);
assert.equal(R.REGION_END,0x4240);
assert.equal(code.length,208);
assert.equal(R.COUNT,26);
assert.equal(R.TITLE,0x42);
const rc=[range("RC39 code and signal table",R.REGION_START,R.REGION_START+code.length),
          range("wake hook",R.WAKE_HOOK,R.WAKE_HOOK+3),
          range("dispatch hook",R.DISPATCH_HOOK,R.DISPATCH_HOOK+5),
          range("state hook",R.STATE_HOOK,R.STATE_HOOK+5)];
const candidate=R.patch(stock);
assert.deepEqual(candidate.subarray(0,0x2000),stock.subarray(0,0x2000));
const changed=[];
for(let p=0;p<stock.length;p++)if(candidate[p]!==stock[p]){
    assert(rc.some(r=>p>=r.lo&&p<r.hi),`unexpected CODE ${hex(p)}`);
    changed.push(p);
}
const maps=reuse.regions.filter(r=>!r.name.startsWith("synthetic menu")).map(r=>range(r.name,parse(r.start),parse(r.end)+1));
maps.push(range("compact menu v0.6",parse(menu.candidate_code_interval[0]),parse(menu.candidate_code_interval[1])+1));
const mapCaveBytes=maps.reduce((n,r)=>n+r.hi-r.lo,0);
assert.equal(mapCaveBytes,523);
assert(maps.every(r=>stock.subarray(r.lo,r.hi).every(b=>b===0xff)));
const footprint=[...maps,range("fuel/spark hook 1",0x379b,0x379e),range("fuel/spark hook 2",0x3b65,0x3b68)];
for(const g of reuse.alias_groups){
    const b=parse(g.only_raw_big_endian_header_occurrence);
    footprint.push(range("stock pointer alias",b,b+2),range("reused calibration block",parse(g.reuse),parse(g.reuse)+g.bytes));
}
const clashes=footprint.flatMap(a=>rc.filter(b=>overlaps(a,b)).map(b=>[a.name,b.name]));
assert.deepEqual(clashes,[]);
// v0.11 candidate ADC path and all known later waiting call sites unchanged.
const evidence=[
    range("early stock ADC caller",0x0096,0x00af),range("ADC trampoline",0x21ea,0x21ed),
    range("stock ADC routine",0x9d06,0x9d1c),range("ADC mux competitor",0x2743,0x2750),
    range("ADC interrupt mux paths",0x9bc3,0x9be5),range("shared wait service",0x6330,0x634f),
    range("checksum service caller",0x8620,0x8630),
    range("later wait 1",0x61ba,0x61d3),range("later wait 2",0x61e0,0x61f6),
    range("later wait 3",0x620c,0x622a),range("later wait 4",0x6241,0x625f)
];
for(const r of evidence)assert.deepEqual(candidate.subarray(r.lo,r.hi),stock.subarray(r.lo,r.hi),r.name);

let localCheck=null;
if(process.argv[4]||process.argv[5]){
    assert(process.argv[4]&&process.argv[5],"supply injector base and candidate together");
    const base=fs.readFileSync(process.argv[4]),local=fs.readFileSync(process.argv[5]);
    const rom=stock.subarray(0,0x2000);
    const checked=b=>{
        assert.equal(b.length,32768);
        assert.equal((sum(rom)+sum(b.subarray(0,0x1f00))+sum(b.subarray(0x2000)))&0xffff,b.readUInt16BE(0x1f00));
        return Buffer.concat([rom,b.subarray(0x2000),b.subarray(0,0x2000)]);
    };
    const baseCode=checked(base),localCode=checked(local);
    const checkWord=p=>p===0x9f00||p===0x9f01;
    let calibrationChanged=0;
    for(let p=0;p<stock.length;p++){
        if(baseCode[p]!==stock[p]&&!checkWord(p)){
            assert(p>=0x4316&&p<0x431e,`unexpected base byte ${hex(p)}`);
            calibrationChanged++;
        }
    }
    const expected=R.patch(baseCode);
    let matched=0;
    for(let p=0;p<expected.length;p++)if(!checkWord(p)){assert.equal(localCode[p],expected[p],hex(p));matched++;}
    assert.deepEqual(localCode.subarray(0x4316,0x431e),baseCode.subarray(0x4316,0x431e));
    localCheck={both_external_images_32_KiB:true,both_checksums_valid:true,
        matching_reconstructed_bytes_excluding_checksum:matched,
        calibration_bytes_differing_from_stock:calibrationChanged,
        candidate_injector_calibration_matches_existing_base:true,
        private_bytes_or_hashes_exported:false};
}
assert.equal(digest(stock),originalHash);
console.log(JSON.stringify({scope:"read-only RC39/MapSwitch interval and optional local candidate verification; no merge or hardware",
    rc39_code:rc.map(format),rc39_signals:R.COUNT,rc39_title:hex(R.TITLE),
    rc39_signal_addresses:R.SIGNALS.map(hex),rc39_changed_code_bytes:changed.length,
    map_candidate_intervals:maps.map(format),map_cave_bytes:mapCaveBytes,
    map_rc39_observed_interval_overlaps:clashes.length,
    unchanged_ADC_and_wait_fragments:evidence.map(format),
    remaining_arithmetic_1229_union_before_unplaced_adapter:1229-mapCaveBytes-code.length,
    remaining_arithmetic_after_49_byte_virtual_adapter:1229-mapCaveBytes-code.length-49,
    common_checksum_word:"EPROM 1F00-1F01; CODE 9F00-9F01",
    optional_local_validation:localCheck,original_code_unchanged:true,
    physical_RAM_qualified:false,merged_image_created:false,hardware_test_performed:false},null,2));

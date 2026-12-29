"use strict";
// Offline aggregate-only audit of the published RC35 Windows/Android RAM CSV.
// No serial port, ECU connection, ADC service, raw log publication or threshold inference.
const fs = require("node:fs");
const path = require("node:path");
const REQUIRED = ["time_ms", "session", "mark", "ram_36", "ram_39", "ram_3B", "ram_3C", "ram_A4",
    "throttle_v_prg", "rpm_wide", "rpm_prg", "speed_kmh_prg"];
const CONVERSIONS = [["throttle_v_prg","ram_39",0.0196], ["rpm_wide","ram_3B",40],
    ["rpm_prg","ram_3C",10], ["speed_kmh_prg","ram_A4",1.102]];
const ADC_CACHES = ["ram_36","ram_37","ram_38","ram_39","ram_3A","ram_43"];
function integer(s, min, max) {
    if (!/^\d+$/.test(s)) throw Error("non-integer");
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n < min || n > max) throw Error("integer bounds");
    return n;
}
function parse(csv) {
    const lines = csv.replace(/^\uFEFF/, "").trimEnd().split(/\r?\n/);
    const headers = lines.shift().split(",");
    if (new Set(headers).size !== headers.length || REQUIRED.some(k => !headers.includes(k)))
        throw Error("duplicate or missing required column");
    const raws = headers.filter(k => /^ram_(?:[0-9A-F]{2}|[0-9A-F]{4})$/.test(k));
    if (headers.some(k => k.startsWith("ram_") && !raws.includes(k)))
        throw Error("invalid RAM column");
    const rows = [];
    for (const [i,line] of lines.entries()) {
        const fields = line.split(",");
        if (fields.length !== headers.length) throw Error("row width at data row " + (i+1));
        const f = Object.fromEntries(headers.map((k,j) => [k,fields[j]]));
        const r = {};
        for (const k of ["time_ms","session","mark"])
            r[k] = integer(f[k], k === "session" ? 1 : 0, Number.MAX_SAFE_INTEGER);
        for (const k of raws) r[k] = integer(f[k],0,255);
        for (const [k,raw,factor] of CONVERSIONS) {
            if (!/^\d+(?:\.\d+)?$/.test(f[k]) || Math.abs(Number(f[k])-r[raw]*factor)>0.00050001)
                throw Error("raw/converted mismatch at data row " + (i+1));
        }
        const prev = rows.at(-1);
        if (prev && (r.time_ms <= prev.time_ms || r.session < prev.session || r.mark < prev.mark))
            throw Error("non-monotone row order");
        rows.push(r);
    }
    return {rows, raw_columns:raws.length,
        profile:raws.length===29 ? "complete_like_29_raw" : raws.length===768 ? "dump_like_768_raw" : "other"};
}
function range(values) {
    if (!values.length) return null;
    const s = values.slice().sort((a,b)=>a-b);
    const q = p=>s[Math.floor((s.length-1)*p)];
    return {n:s.length,min:s[0],max:s.at(-1),median:q(0.5),p95:q(0.95),
        distinct:new Set(s).size,mean:Math.round(s.reduce((a,b)=>a+b,0)/s.length*100)/100};
}
function rawZero(r) { return r.ram_3B===0 && r.ram_3C===0; }
function summarize(rows) {
    const zero = rows.filter(rawZero), nonzero=rows.filter(r=>!rawZero(r));
    const within = [], gaps = [];
    for (let i=1;i<rows.length;i++) {
        const a=rows[i-1],b=rows[i];
        (a.session===b.session ? within:gaps).push(b.time_ms-a.time_ms);
    }
    const allZero = zero.filter(r=>ADC_CACHES.every(k=>r[k]===0)).length;
    return {rows:rows.length,sessions:new Set(rows.map(r=>r.session)).size,
        within_session_ms:range(within),between_session_ms:range(gaps),
        raw_rpm_zero:zero.length,raw_rpm_nonzero:nonzero.length,
        zero_rpm_tps:range(zero.map(r=>r.ram_39)),
        nonzero_rpm_tps:range(nonzero.map(r=>r.ram_39)),
        zero_rpm_zero_all_six_adc_caches:allZero,
        raw_3B:range(rows.map(r=>r.ram_3B)),raw_3C:range(rows.map(r=>r.ram_3C)),
        raw_A4:range(rows.map(r=>r.ram_A4)),
        nonzero_A4:rows.filter(r=>r.ram_A4!==0).length,
        raw_3C_minus_min255_4x3B:range(nonzero.map(r=>r.ram_3C-Math.min(255,4*r.ram_3B)))};
}
function traceErrors(trace) {
    const out={wake_sync:0,block_terminator:0,block_byte_timeout:0,block_length_timeout:0,complement_timeout:0,other:0};
    for(const l of trace.split(/\r?\n/)) {
        if(!l.startsWith("===")) continue;
        const k =
            l.includes("Nessuna sincronizzazione dalla centralina") ? "wake_sync" :
            l.includes("Terminatore del blocco mancante") ? "block_terminator" :
            l.includes("Tempo scaduto in attesa di: byte del blocco") ? "block_byte_timeout" :
            l.includes("Tempo scaduto in attesa di: lunghezza del blocco") ? "block_length_timeout" :
            l.includes("Tempo scaduto in attesa di: complemento") ? "complement_timeout" : "other";
        out[k]++;
    }
    return out;
}
function analyze(inputs) {
    const runs=[], totalErrors=traceErrors(""), allZero=[],allNonzero=[],completeDeltas=[],dumpDeltas=[],otherDeltas=[];
    let rows=0,successful=0,sessions=0,zeroAllSix=0,vssNonzero=0,traceFiles=0;
    for(const [i,input] of inputs.entries()){
        const p=parse(input.csv), a=p.rows, s=summarize(a);
        rows+=s.rows;successful+=+(s.rows>0);sessions+=s.sessions;
        zeroAllSix+=s.zero_rpm_zero_all_six_adc_caches;vssNonzero+=s.nonzero_A4;
        for(const r of a)(rawZero(r)?allZero:allNonzero).push(r.ram_39);
        for(let j=1;j<a.length;j++) if(a[j].session===a[j-1].session){
            (p.profile.startsWith("complete")?completeDeltas:p.profile.startsWith("dump")?dumpDeltas:otherDeltas).push(a[j].time_ms-a[j-1].time_ms);
        }
        const marks={};
        for(const r of a)(marks[r.mark]??=[]).push(r);
        const detailedMarks=Object.entries(marks).map(([mark,m])=>({mark:Number(mark),rows:m.length,
            raw_rpm_zero:m.filter(rawZero).length,tps:range(m.map(r=>r.ram_39))}));
        const err=input.trace===undefined?null:traceErrors(input.trace);
        if(err){traceFiles++;for(const k of Object.keys(totalErrors))totalErrors[k]+=err[k];}
        runs.push({run:i+1,profile:p.profile,raw_columns:p.raw_columns,...s,marks:detailedMarks,trace_error_headers:err});
    }
    return {scope:"user-provided RC35 RAM CSV observations; host row completion only",
        files:inputs.length,files_with_rows:successful,header_only:inputs.length-successful,
        rows,sessions,raw_rpm_zero:allZero.length,raw_rpm_nonzero:allNonzero.length,
        zero_rpm_tps:range(allZero),nonzero_rpm_tps:range(allNonzero),
        zero_rpm_zero_all_six_adc_caches:zeroAllSix,nonzero_A4:vssNonzero,
        complete_within_session_ms:range(completeDeltas),dump_within_session_ms:range(dumpDeltas),
        other_within_session_ms:range(otherDeltas),trace_files:traceFiles,trace_error_headers:totalErrors,
        thresholds_qualified:false,adc04_direct_observed:false,physical_safety_gates_qualified:false,
        limitations:["raw zero RPM is not proof of no crank or fresh physical stop","slow values can be cached across rows",
        "marker numbers are not physical position annotations","trace files are failure-only, not complete wire evidence",
        "CSV conversion checks verify arithmetic, not sensor calibration"],runs};
}
function fromDir(dir) {
    return analyze(fs.readdirSync(dir).filter(n=>/\.csv$/i.test(n)).sort().map(n=>{
        const csv=fs.readFileSync(path.join(dir,n),"utf8");
        const tracePath=path.join(dir,n.replace(/\.csv$/i,".trace.txt"));
        return {csv,trace:fs.existsSync(tracePath)?fs.readFileSync(tracePath,"utf8"):undefined};
    }));
}
module.exports={parse,summarize,analyze,traceErrors,fromDir};
if(require.main===module){
    if(process.argv.length!==3){console.error("Usage: node analyze_kdcan_v09.js <private-log-directory>");process.exit(2);}
    try {console.log(JSON.stringify(fromDir(process.argv[2]),null,2));}
    catch(e){console.error("Capture rejected: "+e.message);process.exit(1);}
}

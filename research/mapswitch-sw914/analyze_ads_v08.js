'use strict';
// Host-only, read-only capture quality analyzer for the published ADS Logger v1.2.
// No serial access, calibration editing, raw-value inversion, or ECU writes.
const fs = require('node:fs');
const HEADER = 'mode;timestamp;elapsed_ms;cycle;job;result;value_ediabas;unit;job_status;quality;duration_ms;error;raw_status;raw_value_dec;raw_value_hex;raw_bytes_hex;raw_payload_hex;raw_source;raw_address;raw_byte_order;raw_mask_hex;raw_bit_value;raw_request_hex;raw_response_hex;raw_trace_file;raw_trace_start;raw_trace_end'.split(';');
const PROFILES = Object.freeze({
  STATUS_DKP_VOLT: {source:'ADC',address:4,order:'HL',request:'04 00 08 04',width:2},
  STATUS_MOTORDREHZAHL: {source:'RAM',address:0x3c,order:'--',request:'06 00 01 02 00 3C',width:1},
  STATUS_GESCHWINDIGKEIT: {source:'RAM',address:0xa4,order:'--',request:'06 00 01 02 00 A4',width:1}
});
const JOBS=Object.keys(PROFILES);
function parseCSV(input) {
  input=input.replace(/^\uFEFF/,'');
  const records=[]; let row=[],field='',quoted=false,closed=false;
  function endField(){row.push(field);field='';closed=false;}
  function endRow(){endField();records.push(row);row=[];}
  for(let i=0;i<input.length;i++){
    const c=input[i];
    if(quoted){
      if(c==='"'){if(input[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}
      else field+=c;
    }else if(c==='"'&&!closed&&field===''){quoted=true;}
    else if(c===';'){endField();}
    else if(c==='\r'||c==='\n'){if(c==='\r'&&input[i+1]==='\n')i++;endRow();}
    else if(closed||c==='"'){throw new Error('Malformed CSV quoting');}
    else field+=c;
  }
  if(quoted)throw new Error('Unclosed CSV quote');
  if(row.length||field!==''||closed)endRow();
  if(!records.length||JSON.stringify(records[0])!==JSON.stringify(HEADER))throw new Error('Expected exact ADS Logger v1.2 CSV header');
  if(records.length>1000001)throw new Error('CSV row limit exceeded');
  return records.slice(1).map((r,i)=>{
    if(r.length!==HEADER.length)throw new Error('Invalid column count at record '+(i+2));
    return Object.fromEntries(HEADER.map((k,j)=>[k,r[j]]));
  });
}
function digits(s){return /^(0|[1-9]\d*)$/.test(s)&&Number.isSafeInteger(Number(s))?Number(s):null;}
function number(s){return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)&&Number.isFinite(Number(s))?Number(s):null;}
function hexNum(s){return /^0x[0-9a-f]{1,4}$/i.test(s)?parseInt(s.slice(2),16):null;}
function bytes(s){return /^[0-9a-f]{2}(?: [0-9a-f]{2})*$/i.test(s)?Buffer.from(s.replace(/ /g,''),'hex'):null;}
function tokenBytes(s){
  if(!s.trim())return Buffer.alloc(0);
  const ts=s.split(',').map(t=>/^\$([0-9a-f]{1,2})\.B$/i.exec(t.trim()));
  return ts.every(Boolean)?Buffer.from(ts.map(t=>parseInt(t[1],16))):null;
}
function traceMatch(buf,start,end,request,response){
  if(end>buf.length)return false;
  const text=buf.subarray(start,end).toString('utf8');
  const regex=/^<[0-9a-f]{8}:\s+xsend\s+S[0-9a-f]+:\s*\{([^}]*)\},\s*(?:S[0-9a-f]+:\s*|#)\{([^}]*)\}\s*$/gmi;
  let count=0,exact=false;
  for(const m of text.matchAll(regex)){
    const tx=tokenBytes(m[2]),rx=tokenBytes(m[1]);
    if(tx&&tx.equals(request)){count++;exact=!!rx&&rx.equals(response);}
  }
  return count===1&&exact;
}
function identity(rows){
  const valid=rows.filter(r=>r.mode==='ADS'&&r.cycle==='0'&&r.job==='IDENT'&&r.job_status==='OKAY'&&r.quality==='ECU_REPORTED');
  const one=(key,value)=>{const a=valid.filter(r=>r.result===key);return a.length===1&&a[0].value_ediabas===value;};
  return rows.length>0&&rows.every(r=>r.mode==='ADS')&&one('ID_BMW_NR','1739134')&&one('ID_HW_ZULIEFERER','0261203276');
}
function validate(r,p,trace){
  const fail=(reason)=>({reason});
  if(r.mode!=='ADS'||r.job_status!=='OKAY'||r.quality!=='ECU_REPORTED'||r.raw_status!=='CAPTURED')return fail('status_or_quality');
  if(r.result!==r.job+'_WERT'||r.raw_source!==p.source||hexNum(r.raw_address)!==p.address||r.raw_byte_order!==p.order||r.raw_mask_hex!==''||r.raw_bit_value!=='')return fail('profile_mismatch');
  const cycle=digits(r.cycle),t=digits(r.elapsed_ms),duration=digits(r.duration_ms),converted=number(r.value_ediabas);
  if(cycle===null||cycle<1||t===null||duration===null||duration>t||converted===null||!Number.isFinite(Date.parse(r.timestamp)))return fail('invalid_time_or_value');
  const raw=digits(r.raw_value_dec),hx=hexNum(r.raw_value_hex),part=bytes(r.raw_bytes_hex),payload=bytes(r.raw_payload_hex),request=bytes(r.raw_request_hex),response=bytes(r.raw_response_hex);
  if(!request||!request.equals(bytes(p.request))||!response||response.length<3+p.width||![0xfb,0xfd,0xfe].includes(response[2])||!payload||!payload.equals(response.subarray(3))||!part||part.length!==p.width||!part.equals(response.subarray(3,3+p.width)))return fail('request_response_mismatch');
  const decoded=p.width===2?part.readUInt16BE():part[0];
  if(raw!==decoded||hx!==decoded)return fail('raw_encoding_mismatch');
  if(p.source==='ADC'&&decoded>255)return fail('adc04_high_byte_unexpected');
  const start=digits(r.raw_trace_start),end=digits(r.raw_trace_end);
  if(start===null||end===null||end<=start||end-start>8*1024*1024||!r.raw_trace_file)return fail('trace_window_invalid');
  if(trace!==null&&!traceMatch(trace,start,end,request,response))return fail('trace_window_mismatch');
  return {cycle,t,duration,converted,raw,start,end,traceName:r.raw_trace_file};
}
function stats(values){
  if(!values.length)return null;
  const v=values.slice().sort((a,b)=>a-b),q=x=>v[Math.max(0,Math.ceil(x*v.length)-1)];
  return {count:v.length,min:v[0],median:q(.5),p95:q(.95),max:v[v.length-1]};
}
function normalizeSegments(s){
  if(!Array.isArray(s)||s.length>100)throw new Error('Segments must be an array of at most 100 records');
  let prior=-1;
  for(const a of s){
    if(!a||!['released','pressed'].includes(a.label)||!Number.isSafeInteger(a.start_ms)||!Number.isSafeInteger(a.end_ms)||a.start_ms<0||a.start_ms<prior||a.end_ms<=a.start_ms)throw new Error('Invalid or overlapping segment');
    prior=a.end_ms;
  }
  return s;
}
function analyze(input,{trace=null,segments=[]}={}){
  const rows=parseCSV(input),id=identity(rows),regions=normalizeSegments(segments);
  const picked=rows.filter(r=>JOBS.includes(r.job));
  const counts=new Map();
  for(const r of picked){const key=r.cycle+'|'+r.job;counts.set(key,(counts.get(key)||0)+1);}
  const samples=Object.fromEntries(JOBS.map(j=>[j,[]])),reasons=Object.fromEntries(JOBS.map(j=>[j,{}])),totals=Object.fromEntries(JOBS.map(j=>[j,0]));
  const reject=(j,reason)=>{reasons[j][reason]=(reasons[j][reason]||0)+1;};
  let lastTime=-1,lastEnd=-1,lastCycle=0,traceName=null;
  for(const r of picked){
    const j=r.job;totals[j]++;
    const v=validate(r,PROFILES[j],trace);
    if(!id){reject(j,'identity_or_mode_unqualified');continue;}
    if(counts.get(r.cycle+'|'+j)>1){reject(j,'duplicate_cycle_job');continue;}
    if(v.reason){reject(j,v.reason);continue;}
    if(v.t<lastTime||v.cycle<lastCycle||v.start<lastEnd||traceName!==null&&v.traceName!==traceName){reject(j,'order_or_trace_provenance');continue;}
    samples[j].push(v);lastTime=v.t;lastEnd=v.end;lastCycle=v.cycle;traceName=v.traceName;
  }
  const channels={};
  for(const j of JOBS){
    const vs=samples[j],intervals=[],adjacent=[];
    for(let i=1;i<vs.length;i++){const gap=vs[i].t-vs[i-1].t;intervals.push(gap);if(vs[i].cycle===vs[i-1].cycle+1)adjacent.push(gap);}
    const freq=new Map();for(const v of vs)freq.set(v.raw,(freq.get(v.raw)||0)+1);
    channels[j]={rows:totals[j],accepted:vs.length,rejected:totals[j]-vs.length,reasons:reasons[j],
      raw:stats(vs.map(v=>v.raw)),raw_distinct:freq.size,top_raw_levels:[...freq].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,8),
      raw_nonzero_count:vs.filter(v=>v.raw!==0).length,converted_nonzero_count:vs.filter(v=>v.converted!==0).length,
      observed_host_interval_ms:stats(intervals),adjacent_cycle_interval_ms:stats(adjacent),job_duration_ms:stats(vs.map(v=>v.duration))};
  }
  const byCycle=new Map();
  for(const j of JOBS)for(const v of samples[j]){if(!byCycle.has(v.cycle))byCycle.set(v.cycle,[]);byCycle.get(v.cycle).push(v.t);}
  const complete=[...byCycle.values()].filter(v=>v.length===3);
  const cycleIds=picked.map(r=>digits(r.cycle)).filter(n=>n!==null&&n>0);
  let minCycle=null,maxCycle=null;
  for(const n of cycleIds){minCycle=minCycle===null?n:Math.min(minCycle,n);maxCycle=maxCycle===null?n:Math.max(maxCycle,n);}
  const span=minCycle===null?0:maxCycle-minCycle+1;
  const tps=samples.STATUS_DKP_VOLT;
  const segmentReports=regions.map(r=>{const accepted=tps.filter(v=>v.t>=r.start_ms&&v.t<r.end_ms);const total=picked.filter(v=>v.job==='STATUS_DKP_VOLT'&&digits(v.elapsed_ms)!==null&&Number(v.elapsed_ms)>=r.start_ms&&Number(v.elapsed_ms)<r.end_ms).length;return {label:r.label,start_ms:r.start_ms,end_ms:r.end_ms,raw:stats(accepted.map(v=>v.raw)),rejected:total-accepted.length};});
  const released=segmentReports.filter(r=>r.label==='released'),pressed=segmentReports.filter(r=>r.label==='pressed');
  let separation='not_assessed';
  if(released.length>=2&&pressed.length>=2&&segmentReports.every(r=>r.raw&&r.raw.count>=3&&r.rejected===0)){
    const a=stats(released.flatMap(r=>[r.raw.min,r.raw.max])),b=stats(pressed.flatMap(r=>[r.raw.min,r.raw.max]));
    separation=a.max<b.min?'pressed_higher':b.max<a.min?'pressed_lower':'overlap';
  }
  const observations=JOBS.every(j=>channels[j].accepted>=3)&&id&&trace!==null;
  return {scope:'host diagnostic observations only; never qualifies physical ECU control or firmware timing',identity_matches_logger_target:id,exact_firmware_hash_verified:false,
    trace_supplied:trace!==null,raw_evidence:trace!==null?'explicit_trace_crosscheck':'CSV consistency only; trace not independently verified',
    channels,cycle_span:span,complete_observed_cycles:complete.length,incomplete_or_missing_cycles:span-complete.length,
    same_cycle_host_completion_skew_ms:stats(complete.map(v=>Math.max(...v)-Math.min(...v))),
    throttle_annotated_segments:segmentReports,observed_endpoint_separation:separation,
    basic_observation_available:observations,physical_tps_thresholds_qualified:false,engine_stop_qualified:false,vehicle_stop_qualified:false,crank_exclusion_qualified:false,ecu_tick_qualified:false,
    limitations:['ADS jobs are sequential; completion timestamps are host observations, not acquisition timestamps.','Even exact observed raw zeros do not prove physical stationarity, crank exclusion, or speed freshness.','A raw TPS change is not a validated physical pedal threshold or polarity without labelled observations.','No automatic reading of paths embedded in CSV; explicit trace only.']};
}
function readBound(path,max){const st=fs.statSync(path);if(!st.isFile()||st.size>max)throw new Error('Input is not a regular file or exceeds size limit');return fs.readFileSync(path);}
function main(args){
  if(args.length<1)throw new Error('Usage: node analyze_ads_v08.js session.csv [--trace ifh.trc] [--segments segments.json]');
  const csv=args[0];let trace=null,segments=[],seen=new Set();
  for(let i=1;i<args.length;i+=2){
    let flag=args[i];if(!args[i+1]||seen.has(flag)||!['--trace','--segments'].includes(flag))throw new Error('Invalid CLI arguments');
    seen.add(flag);if(flag==='--trace')trace=readBound(args[i+1],256*1024*1024);else segments=JSON.parse(readBound(args[i+1],65536).toString('utf8').replace(/^\uFEFF/,''));
  }
  console.log(JSON.stringify(analyze(readBound(csv,64*1024*1024).toString('utf8'),{trace,segments}),null,2));
}
if(require.main===module){try{main(process.argv.slice(2));}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={HEADER,PROFILES,JOBS,parseCSV,analyze,traceMatch};

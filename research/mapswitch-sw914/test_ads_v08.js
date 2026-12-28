'use strict';
const assert=require('node:assert/strict');
const {HEADER,PROFILES,JOBS,parseCSV,analyze}=require('./analyze_ads_v08');
function serialize(rows){return '\uFEFF'+HEADER.join(';')+'\r\n'+rows.map(r=>HEADER.map(k=>'"'+String(r[k]??'').replace(/"/g,'""')+'"').join(';')).join('\r\n')+'\r\n';}
const hex=b=>Buffer.from(b).toString('hex').toUpperCase().match(/../g).join(' ');
const tokens=b=>[...b].map(x=>'$'+x.toString(16).toUpperCase()+'.B').join(', ');
function fixture(){
  const rows=[],chunks=[];let offset=0;
  const base={mode:'ADS',timestamp:'2026-12-29T08:00:00.0000000+01:00',job_status:'OKAY',quality:'ECU_REPORTED'};
  for(const [result,value] of [['ID_BMW_NR','1739134'],['ID_HW_ZULIEFERER','0261203276']])rows.push({...base,cycle:0,job:'IDENT',result,value_ediabas:value});
  const order=['STATUS_MOTORDREHZAHL','STATUS_GESCHWINDIGKEIT','STATUS_DKP_VOLT'];
  for(let n=1;n<=16;n++)for(const [i,job] of order.entries()){
    const p=PROFILES[job],raw=job==='STATUS_DKP_VOLT'?(Math.floor((n-1)/4)%2?220:40):0;
    const req=Buffer.from(p.request.replace(/ /g,''),'hex'),part=p.width===2?Buffer.from([0,raw]):Buffer.from([raw]);
    const resp=Buffer.concat([Buffer.from([5,0,0xfe]),part]);
    const trace=Buffer.from('<00000001: xsend S0: {'+tokens(resp)+'}, S1: {'+tokens(req)+'}\r\n');
    const end=offset+trace.length;
    rows.push({...base,elapsed_ms:n*1000+i*100,cycle:n,job,result:job+'_WERT',value_ediabas:String(raw),unit:'fixture',duration_ms:50,
      raw_status:'CAPTURED',raw_value_dec:raw,raw_value_hex:'0x'+raw.toString(16),raw_bytes_hex:hex(part),raw_payload_hex:hex(part),
      raw_source:p.source,raw_address:'0x'+p.address.toString(16).padStart(4,'0'),raw_byte_order:p.order,raw_request_hex:hex(req),raw_response_hex:hex(resp),
      raw_trace_file:'fictional.csv.raw/ifh.trc',raw_trace_start:offset,raw_trace_end:end});
    chunks.push(trace);offset=end;
  }
  return {rows,trace:Buffer.concat(chunks),segments:[{label:'released',start_ms:1000,end_ms:5000},{label:'pressed',start_ms:5000,end_ms:9000},{label:'released',start_ms:9000,end_ms:13000},{label:'pressed',start_ms:13000,end_ms:17000}]};
}
let cases=0;
function check(name,fn){fn();cases++;}
const opts=f=>({trace:f.trace,segments:f.segments});
const run=f=>analyze(serialize(f.rows),opts(f));
const target=f=>f.rows.find(r=>r.job==='STATUS_DKP_VOLT');
check('clean capture',()=>{let f=fixture(),r=run(f);assert(r.identity_matches_logger_target&&r.basic_observation_available);assert.equal(r.complete_observed_cycles,16);assert.equal(r.same_cycle_host_completion_skew_ms.max,200);assert.equal(r.observed_endpoint_separation,'pressed_higher');assert.equal(r.channels.STATUS_DKP_VOLT.observed_host_interval_ms.median,1000);assert.equal(r.channels.STATUS_DKP_VOLT.raw_distinct,2);assert.equal(r.channels.STATUS_DKP_VOLT.accepted,16);assert(!r.engine_stop_qualified&&!r.crank_exclusion_qualified&&!r.vehicle_stop_qualified&&!r.ecu_tick_qualified&&!r.physical_tps_thresholds_qualified);});
check('no trace',()=>{let f=fixture(),r=analyze(serialize(f.rows));assert(!r.trace_supplied&&!r.basic_observation_available);assert.equal(r.channels.STATUS_DKP_VOLT.accepted,16);assert.equal(r.observed_endpoint_separation,'not_assessed');});
for(const [k,v,reason] of [
 ['job_status','TIMEOUT','status_or_quality'],['quality','NO_RESULT','status_or_quality'],['raw_status','TRACE_MISSING','status_or_quality'],
 ['result','STATUS_DKP_WERT','profile_mismatch'],['raw_source','RAM','profile_mismatch'],['raw_address','0x0005','profile_mismatch'],['raw_byte_order','--','profile_mismatch'],['raw_mask_hex','0x01','profile_mismatch'],
 ['raw_request_hex','04 00 08 05','request_response_mismatch'],['raw_response_hex','05 00 FF 00 28','request_response_mismatch'],['raw_response_hex','05 00 FE 01','request_response_mismatch'],['raw_payload_hex','00 29','request_response_mismatch'],['raw_bytes_hex','00 29','request_response_mismatch'],
 ['raw_value_dec','41','raw_encoding_mismatch'],['raw_value_hex','0x29','raw_encoding_mismatch'],
 ['elapsed_ms','-1','invalid_time_or_value'],['duration_ms','999999','invalid_time_or_value'],['value_ediabas','NaN','invalid_time_or_value'],['timestamp','invalid','invalid_time_or_value'],['cycle','00','invalid_time_or_value'],
 ['raw_trace_end','0','trace_window_invalid'],['raw_trace_file','','trace_window_invalid'],['raw_trace_start','999999999','trace_window_invalid']
])check(k+' '+v,()=>{let f=fixture();target(f)[k]=v;const r=run(f);assert.equal(r.channels.STATUS_DKP_VOLT.reasons[reason],1);assert.equal(r.channels.STATUS_DKP_VOLT.accepted,15);});
check('adc>255',()=>{const f=fixture(),t=target(f);Object.assign(t,{raw_value_dec:256,raw_value_hex:'0x100',raw_bytes_hex:'01 00',raw_payload_hex:'01 00',raw_response_hex:'05 00 FE 01 00'});assert.equal(run(f).channels.STATUS_DKP_VOLT.reasons.adc04_high_byte_unexpected,1);});
check('missing identity',()=>{const f=fixture();f.rows.shift();const r=run(f);assert(!r.identity_matches_logger_target);assert.equal(r.channels.STATUS_DKP_VOLT.accepted,0);});
check('wrong identity',()=>{const f=fixture();f.rows[1].value_ediabas='0261203660';assert.equal(run(f).channels.STATUS_DKP_VOLT.accepted,0);});
check('duplicate identity',()=>{const f=fixture();f.rows.unshift({...f.rows[0]});assert(!run(f).identity_matches_logger_target);});
check('demo rejected',()=>{const f=fixture();target(f).mode='DEMO';assert.equal(run(f).channels.STATUS_DKP_VOLT.accepted,0);});
check('duplicate job excluded both',()=>{const f=fixture(),t=target(f);f.rows.splice(f.rows.indexOf(t)+1,0,{...t});const r=run(f);assert.equal(r.channels.STATUS_DKP_VOLT.reasons.duplicate_cycle_job,2);assert.equal(r.channels.STATUS_DKP_VOLT.accepted,15);});
check('missing cycle',()=>{const f=fixture();f.rows=f.rows.filter(r=>r.cycle!==4);const r=run(f);assert.equal(r.incomplete_or_missing_cycles,1);assert.equal(r.channels.STATUS_DKP_VOLT.observed_host_interval_ms.max,2000);assert.equal(r.channels.STATUS_DKP_VOLT.adjacent_cycle_interval_ms.max,1000);});
check('truncated trace',()=>{const f=fixture();f.trace=f.trace.subarray(0,f.trace.length-5);const r=run(f);assert.equal(r.channels.STATUS_DKP_VOLT.reasons.trace_window_mismatch,1);});
check('inconsistent trace response',()=>{const f=fixture(),t=target(f);const start=t.raw_trace_start;const pos=f.trace.indexOf(Buffer.from('$28.B'),start);assert(pos>=start&&pos<t.raw_trace_end);f.trace[pos+2]=0x39;assert.equal(run(f).channels.STATUS_DKP_VOLT.reasons.trace_window_mismatch,1);});
check('wrong trace path filename not opened',()=>{const f=fixture();target(f).raw_trace_file='other-path';assert.equal(run(f).channels.STATUS_DKP_VOLT.reasons.order_or_trace_provenance,1);});
check('order regression',()=>{const f=fixture();target(f).elapsed_ms=1;target(f).duration_ms=0;assert.equal(run(f).channels.STATUS_DKP_VOLT.reasons.order_or_trace_provenance,1);});
check('quoted multiline and semicolon',()=>{const f=fixture();f.rows[0].error='a;"b"\nline';assert.equal(parseCSV(serialize(f.rows))[0].error,f.rows[0].error);});
check('malformed quote',()=>assert.throws(()=>parseCSV(HEADER.join(';')+'\n"bad')));
check('header required',()=>assert.throws(()=>parseCSV('mode;time\nADS;0')));
check('columns required',()=>assert.throws(()=>parseCSV(HEADER.join(';')+'\nADS;0')));
check('overlap invalid',()=>{const f=fixture();f.segments[1].start_ms=4999;assert.throws(()=>run(f));});
check('unlabelled end points',()=>{const f=fixture();f.segments=[];assert.equal(run(f).observed_endpoint_separation,'not_assessed');});
check('insufficient segment samples',()=>{const f=fixture();f.segments[0].end_ms=1100;assert.equal(run(f).observed_endpoint_separation,'not_assessed');});
check('swapped annotation observation',()=>{const f=fixture();f.segments.forEach(s=>s.label=s.label==='released'?'pressed':'released');assert.equal(run(f).observed_endpoint_separation,'pressed_lower');});
check('overlapping level observation',()=>{const f=fixture();f.segments[1].label='released';f.segments[2].label='pressed';assert.equal(run(f).observed_endpoint_separation,'overlap');});
check('trace windows not followed',()=>{const f=fixture();for(const r of f.rows)if(r.raw_trace_file)r.raw_trace_file='nonexistent-secret-path';const r=analyze(serialize(f.rows));assert.equal(r.channels.STATUS_DKP_VOLT.accepted,16);assert(!JSON.stringify(r).includes('secret-path'));});
check('ambiguous exact request trace',()=>{const f=fixture(),t=target(f);const chunk=f.trace.subarray(t.raw_trace_start,t.raw_trace_end);const {traceMatch}=require('./analyze_ads_v08');const both=Buffer.concat([chunk,chunk]);assert(!traceMatch(both,0,both.length,Buffer.from('04000804','hex'),Buffer.from('0500FE0028','hex')));});
check('ports and capture paths not disclosed',()=>{const f=fixture();f.rows[0].error='private serial metadata';const r=run(f);assert(!JSON.stringify(r).includes('private serial metadata'));});
check('rejected observation prevents annotated separation',()=>{const f=fixture();target(f).raw_status='TRACE_MISSING';const r=run(f);assert.equal(r.observed_endpoint_separation,'not_assessed');assert.equal(r.throttle_annotated_segments[0].rejected,1);});
check('nonzero stored RPM and vehicle observations',()=>{const f=fixture();for(const job of ['STATUS_MOTORDREHZAHL','STATUS_GESCHWINDIGKEIT']){const r=f.rows.find(x=>x.job===job);Object.assign(r,{value_ediabas:'1',raw_value_dec:1,raw_value_hex:'0x01',raw_bytes_hex:'01',raw_payload_hex:'01',raw_response_hex:'05 00 FE 01'});}const r=analyze(serialize(f.rows));assert.equal(r.channels.STATUS_MOTORDREHZAHL.raw_nonzero_count,1);assert.equal(r.channels.STATUS_GESCHWINDIGKEIT.raw_nonzero_count,1);assert(!r.engine_stop_qualified&&!r.vehicle_stop_qualified);});

console.log(JSON.stringify({scope:'synthetic CSV/XSEND fixtures, not a physical capture',test_cases:cases,all_passed:true,physical_validation:false},null,2));

'use strict';
// Offline analyzer for host observations, no serial I/O and no firmware operation.
const fs=require('node:fs'),assert=require('node:assert/strict');
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const allowedStatus=new Set(['completed','unexpected_rx_before_break','unexpected_rx_after_break','break_error','break_release_error','port_error','close_error','rx_limit_reached','aborted']);
const nullableInt=x=>x===null||integer(x);
function analyze(j) {
 assert(j && j.schema==='sw914-kline-probe-usb-v1' && j.version==='0.1.0','schema/version');
 assert(j.source==='host_usb_only'&&j.isolation_confirmed_by_operator===true&&j.physical_isolation_verified===false,'isolation declaration');
 assert(j.ecu_transport_enabled===false&&j.byte_tx_count===0&&j.wire_timing_verified===false&&j.adapter_identity_verified_on_bus===false,'scope');
 assert(j.timestamp_origin==='host_monotonic_per_port_open'&&j.timestamp_unit==='us','clock');
 assert(/^COM[1-9][0-9]*$/.test(j.port)&&j.vid==='0403'&&j.pid==='6001','identity format');
 assert(['1','2','unknown'].includes(j.selector)&&['listen','break'].includes(j.mode),'mode/selector');
 assert(j.sync_origin==='unknown'&&typeof j.sync_pattern_host_rx==='boolean','origin');
 assert(integer(j.selftests_passed)&&j.selftests_passed===10,'selftest record');
 assert(allowedStatus.has(j.status)&&Array.isArray(j.runs)&&j.runs.length<=2,'runs/status');
 let pattern=false,count=0,assertions=0;
 const summaries=[];
 for(const [index,r] of j.runs.entries()) {
  assert(r.baud===[9600,10400][index]&&r.framing==='8N1','baud/framing');
  assert(allowedStatus.has(r.status)&&r.status!=='aborted'&&r.byte_tx_count===0,'run status/scope');
  assert(typeof r.open_ok==='boolean'&&typeof r.close_ok==='boolean'&&typeof r.rx_truncated==='boolean'&&typeof r.release_retry_attempted==='boolean','run flags');
  assert(Array.isArray(r.rx)&&r.rx.length<=64&&Array.isArray(r.pulses)&&r.pulses.length<=(j.mode==='listen'?0:3),'bounds');
  assert(integer(r.attempted_assertions)&&r.attempted_assertions===r.pulses.length,'assertions');
  assert(Array.isArray(r.errors)&&r.errors.every(e=>typeof e==='string'),'errors');
  if(index>0) assert(j.runs[index-1].status==='completed','continued after failure');
  if(r.status==='completed') assert(r.open_ok&&r.close_ok&&r.rx.length===0&&r.pulses.length===(j.mode==='listen'?0:3)&&r.errors.length===0,'completed consistency');
  if(r.rx_truncated) assert(r.rx.length===64&&r.status==='rx_limit_reached','RX cap');
  if(r.status==='unexpected_rx_before_break') assert(r.pulses.length===0&&r.rx.length>0&&r.rx.every(x=>x.phase==='before_break'),'pre-RX stop');
  if(r.status==='unexpected_rx_after_break') assert(r.pulses.length>0&&r.rx.length>0&&r.rx.every(x=>x.phase==='after_break'),'post-RX stop');
  let last=-1,phase='before_break';
  for(const [i,e] of r.rx.entries()){
   assert(integer(e.t_us)&&e.t_us>=last&&integer(e.byte)&&e.byte<=255&&e.hex===e.byte.toString(16).toUpperCase().padStart(2,'0'),'RX record');
   assert(e.origin==='unknown'&&['before_break','after_break'].includes(e.phase),'RX origin');
   if(phase==='after_break') assert(e.phase===phase,'RX phase order');
   if(e.phase==='after_break') assert(r.pulses.length>0,'RX phase without BREAK');
   if(i>=2&&r.rx[i-2].phase===e.phase&&r.rx[i-1].phase===e.phase&&r.rx[i-2].byte===85&&r.rx[i-1].byte===0&&e.byte===129)pattern=true;
   last=e.t_us;phase=e.phase;count++;
  }
  let previous=-1;
  const timings=[];
  for(const [i,p] of r.pulses.entries()){
   assert(p.requested_ms===[100,200,400][i]&&['completed','release_error','assert_or_wait_error','started'].includes(p.status),'pulse request/status');
   const fields=['set_start_us','set_return_us','clear_start_us','clear_return_us','set_call_us','clear_call_us','host_hold_us'];
   assert(fields.every(k=>nullableInt(p[k]))&&integer(p.set_start_us)&&p.set_start_us>=previous,'pulse times');
   const times=[p.set_start_us,p.set_return_us,p.clear_start_us,p.clear_return_us].filter(x=>x!==null);assert(times.every((t,k)=>k===0||t>=times[k-1]),'nonmonotonic calls');
   assert(p.set_call_us===(p.set_return_us===null?null:p.set_return_us-p.set_start_us),'set duration');
   assert(p.clear_call_us===(p.clear_return_us===null?null:p.clear_return_us-p.clear_start_us),'clear duration');
   assert(p.host_hold_us===(p.set_return_us===null||p.clear_start_us===null?null:p.clear_start_us-p.set_return_us),'hold duration');
   if(p.status==='completed')assert(fields.every(k=>integer(p[k])),'completed pulse missing times');
   previous=times[times.length-1];assertions++;
   timings.push({requested_ms:p.requested_ms,host_hold_us:p.host_hold_us,host_error_us:p.host_hold_us===null?null:p.host_hold_us-p.requested_ms*1000,set_call_us:p.set_call_us,clear_call_us:p.clear_call_us,status:p.status});
  }
  summaries.push({baud:r.baud,status:r.status,rx_count:r.rx.length,break_attempts:r.attempted_assertions,timings});
 }
 if(j.status==='completed')assert(j.runs.length===2&&j.runs.every(r=>r.status==='completed'),'incomplete report');
 if(j.status!=='aborted'&&j.status!=='completed')assert(j.runs.length>0&&j.runs.at(-1).status===j.status,'overall/run status');
 assert(j.sync_pattern_host_rx===pattern,'pattern flag mismatch');
 return {scope:'host only; operator isolation declaration, not independently verified; no wire timing, wake, ECU reply, or compatibility proof',status:j.status,mode:j.mode,selector:j.selector,rx_count:count,break_attempts:assertions,sync_pattern_host_rx:pattern,sync_origin:'unknown',runs:summaries,vehicle_test_authorized:false};
}
if(require.main===module) {
 try { const file=process.argv[2];assert(file,'Usage: node analyze-report.js <report.json>');const b=fs.readFileSync(file);assert(b.length<=1024*1024,'report too large');console.log(JSON.stringify(analyze(JSON.parse(b.toString('utf8').replace(/^\uFEFF/,''))),null,2)); }
 catch(e) { console.error(e.message);process.exitCode=1; }
}
module.exports={analyze};

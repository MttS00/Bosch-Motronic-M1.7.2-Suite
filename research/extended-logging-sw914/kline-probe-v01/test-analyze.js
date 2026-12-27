'use strict';
const assert=require('node:assert/strict'),{analyze}=require('./analyze-report');
const pulse=(d,t)=>({requested_ms:d,set_start_us:t,set_return_us:t+100,clear_start_us:t+100+d*1000+50,clear_return_us:t+150+d*1000+50,set_call_us:100,clear_call_us:50,host_hold_us:d*1000+50,status:'completed'});
const run=(baud,mode)=>({baud,framing:'8N1',status:'completed',open_ok:true,close_ok:true,rx:[],rx_truncated:false,pulses:mode==='break'?[pulse(100,1000),pulse(200,302000),pulse(400,803000)]:[],errors:[],byte_tx_count:0,attempted_assertions:mode==='break'?3:0,release_retry_attempted:false});
const fixture=mode=>({schema:'sw914-kline-probe-usb-v1',version:'0.1.0',utc:'2026-01-01T00:00:00Z',source:'host_usb_only',isolation_confirmed_by_operator:true,physical_isolation_verified:false,port:'COM3',vid:'0403',pid:'6001',selector:'1',mode,timestamp_origin:'host_monotonic_per_port_open',timestamp_unit:'us',wire_timing_verified:false,ecu_transport_enabled:false,byte_tx_count:0,adapter_identity_verified_on_bus:false,selftests_passed:10,runs:[run(9600,mode),run(10400,mode)],status:'completed',sync_pattern_host_rx:false,sync_origin:'unknown',error:null});
let passes=0,rejections=0;
for(const m of ['listen','break']){const r=analyze(fixture(m));assert.equal(r.break_attempts,m==='break'?6:0);assert.equal(r.vehicle_test_authorized,false);passes++;}
const post=fixture('break');post.runs.splice(1);const r=post.runs[0];r.pulses.splice(1);r.attempted_assertions=1;r.status=post.status='unexpected_rx_after_break';r.rx=[85,0,129].map((byte,i)=>({byte,hex:byte.toString(16).toUpperCase().padStart(2,'0'),t_us:200000+i,phase:'after_break',origin:'unknown'}));post.sync_pattern_host_rx=true;
assert.equal(analyze(post).sync_origin,'unknown');passes++;
const pre=fixture('break');pre.runs.splice(1);pre.runs[0].pulses=[];pre.runs[0].attempted_assertions=0;pre.runs[0].rx=[{byte:85,hex:'55',t_us:10,phase:'before_break',origin:'unknown'}];pre.runs[0].status=pre.status='unexpected_rx_before_break';assert.equal(analyze(pre).break_attempts,0);passes++;
const fail=fixture('break');fail.runs.splice(1);const f=fail.runs[0];f.pulses.splice(1);f.attempted_assertions=1;f.status=fail.status='break_release_error';f.pulses[0].status='release_error';f.pulses[0].clear_return_us=null;f.pulses[0].clear_call_us=null;f.release_retry_attempted=true;f.errors=['synthetic failure'];assert.equal(analyze(fail).status,'break_release_error');passes++;
const empty=fixture('listen');empty.runs=[];empty.status='aborted';assert.equal(analyze(empty).status,'aborted');passes++;
for(const mutate of [
 j=>j.schema='other',j=>j.ecu_transport_enabled=true,j=>j.byte_tx_count=1,j=>j.physical_isolation_verified=true,j=>j.wire_timing_verified=true,
 j=>j.sync_origin='ecu',j=>j.selftests_passed=0,j=>j.port='COM0',j=>j.runs[0].baud=5,j=>j.runs[0].framing='7E1',
 j=>j.runs[0].attempted_assertions=0,j=>j.runs[0].pulses[0].requested_ms=1000,j=>j.runs[0].pulses[0].host_hold_us=5,
 j=>j.runs[0].pulses[0].set_return_us=0,j=>j.runs[0].pulses[0].clear_return_us=null,j=>j.runs[0].pulses[1].set_start_us=1,
 j=>j.runs[0].close_ok=false,j=>j.runs[0].rx.push({}),j=>j.runs.pop(),j=>j.sync_pattern_host_rx=true,
 j=>j.runs[0].status='port_error',j=>j.runs[0].byte_tx_count=1,j=>j.mode='live'
]){const j=fixture('break');mutate(j);assert.throws(()=>analyze(j));rejections++;}
for(const mutate of [j=>j.runs[0].rx[2].origin='ecu',j=>j.runs[0].rx[2].t_us=1,j=>j.runs[0].rx[2].hex='80',j=>j.sync_pattern_host_rx=false]){
 const j=JSON.parse(JSON.stringify(post));mutate(j);assert.throws(()=>analyze(j));rejections++;
}
console.log(JSON.stringify({scope:'offline report parser, synthetic fixtures only; no Windows/USB execution',accepted:passes,rejected:rejections},null,2));

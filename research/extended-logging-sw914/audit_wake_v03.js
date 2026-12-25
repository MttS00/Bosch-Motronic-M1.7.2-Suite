// Verify the stock wake word decoder at stable-sample level. No serial I/O.
'use strict';
const assert=require('node:assert/strict');
const {load}=require('./audit_serial');
const {listing}=require('./diag_disasm');
const {SerialCPU}=require('./serial_session_v03');
function audit(dir){
  const c=load(dir),t=0x4431;assert.equal(c[t+0x2d],0x10);assert.equal(c[t+0x18],0);assert.equal(c[t+0x19],0x81);
  const stats={valid:0,rejected:0};for(let addr=0;addr<256;addr++)for(const start of [0,1])for(const stop of [0,1]){
    const cpu=new SerialCPU(c),actual=cpu.stableWake(addr,start,stop),expected=addr===0x10&&start===0&&stop===1;
    assert.equal(actual,expected,`wake ${addr}/${start}/${stop}`);assert.equal(cpu.tx.length,0);if(actual)stats.valid++;else stats.rejected++;
  }
  const ranges=[[0x0085,0x0096],[0x1cc9,0x1d78],[0x1d8e,0x1da2],[0x06b0,0x0750],[0x0b21,0x0b92],[0x811f,0x8342],[0x744c,0x74a6],[0x7532,0x7585]];
  return {scope:'stock static evidence and stable logical sample emulation; no waveform, physical pin or symbol-rate evidence',
    address:c[t+0x2d],sampling_count:c[t+0x2c],sync:0x55,keys:[c[t+0x18],c[t+0x19]],key_complement:c[t+0x19]^255,stats,
    input_source:{xdata:'A040',xor:0x9e,iram:'20',bit:3,physical_mapping:'unverified; likely separate legacy wake input, not proven K-Line UART'},
    serial_control:{initial_scon:0x90,handshake_scon:0xe8,block_tx_scon:0x68,interrupt_rx_scon:0xfa,interpretation:'conventional MCS-51 SCON mode fields suggest changing 8/9-bit modes; measure actual format and rate'},
    alternate_path:{flag_4240:c[0x4240],entry:'744C',idle_uart_byte_candidate:6,dispatch:'747D',note:'Stock non-wake alternate path accepts one UART byte and sets a different mode. Not activated or repurposed; may have non-read-only functions.'},
    listings:Object.fromEntries(ranges.map(([a,b])=>[a.toString(16).padStart(4,'0'),listing(c,a,b)]))};
}
if(require.main===module)console.log(JSON.stringify(audit(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')),null,2));
module.exports={audit};

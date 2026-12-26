'use strict';
// Hypothetical low-address-bit-only decoding. NOT a board model. A conflict is
// conditional on both addresses selecting the same chip and ignoring upper bits.
const assert=require('node:assert/strict');
const {STATE}=require('./wake_rc5');
function project(candidate,occupied,bits){const mask=2**bits-1;return [...new Set(occupied)].filter(a=>(a&mask)===(candidate&mask)).sort((a,b)=>a-b);}
function auditAliases(flow){assert.equal(STATE,0xf002);assert(flow.unresolved_movx>0);const observed=flow.addresses.map(a=>a.address),adc=Array.from({length:256},(_,i)=>0x400+i);
 const hypotheses=[];for(let bits=8;bits<=16;bits++){const known=project(STATE,observed,bits),dynamic=project(STATE,adc,bits);hypotheses.push({decoded_low_address_bits:bits,contiguous_capacity_bytes:2**bits,stock_logical_hits:known,synthetic_adc_hits:dynamic,conditional_conflict:known.length+dynamic.length>0,allocation_authorized:false});}
 // Controls: a 256-byte decode aliases F002 and 0402; full decode distinguishes them.
 assert.deepEqual(project(0xf002,[0x402],8),[0x402]);assert.deepEqual(project(0xf002,[0x402],16),[]);assert.deepEqual(project(0xf002,[0xf002],16),[0xf002]);
 return {scope:'what-if address projection, not actual SRAM decode; same chip-select assumed only for hypothetical pair; absence of observed collisions is not proof of RAM, ownership, or non-aliasing; unresolved MOVX and real hardware remain open',candidate:STATE,known_stock_addresses:observed.length,unresolved_movx:flow.unresolved_movx,adc_page_excluded:[0x400,0x4ff],hypotheses,negative_controls:3,physical_allocation_authorized:false};
}
module.exports={auditAliases,project};

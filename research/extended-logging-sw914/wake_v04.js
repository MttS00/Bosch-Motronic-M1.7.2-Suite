// Experimental K-Line-only wake, virtual CODE/XDATA model ONLY. No EPROM
// address is allocated and no programming file can be produced by this module.
'use strict';
const assert=require('node:assert/strict');
const H=require('./handler_v02');
const TOKEN=Object.freeze([0xa6,0x59,0xd3,0x2c]); // synthetic, not a live wake
const TTL=32, TAG=0xa5;
// Impossible as a release allocation: the virtual CODE lies outside the
// reconstructed stock range. XDATA is synthetic, not proven physical RAM.
const VIRTUAL={wake:0xb500,filter:0xb900,filterPayload:0xba00,reset:0xbb00,scratch:0xf000};
const STAGE=VIRTUAL.scratch,TIMER=STAGE+1,MODE=STAGE+2,LISTENER=STAGE+3;
const HOOKS=[{p:0x747d,expect:'309813',target:'wake',op:2},
  {p:0x8342,expect:'78a3e2',target:'filter',op:2},
  {p:0x21f3,expect:'0275a5',target:'reset',op:2},
  {p:0x60b0,expect:'1275a5',target:'reset',op:0x12}];
const SAMPLED_HOOKS=[{p:0x80a0,expect:'021cc9',target:'wake',op:2},...HOOKS.slice(1)];
class Asm{
  constructor(origin){this.origin=origin;this.bytes=[];this.labels={};this.branches=[];}
  e(...bytes){this.bytes.push(...bytes);}
  label(name){assert(!(name in this.labels));this.labels[name]=this.origin+this.bytes.length;}
  jump(t){this.branches.push({start:this.bytes.length,long:3,short:2,target:t,op:0x80,args:[],conditional:false});this.e(2,0,0);}
  call(t){this.e(0x12,t>>8,t&255);}
  // Emit a far conditional by default; relax local branches to their native
  // signed displacement once actual module positions are known.
  br(op,args,t){this.branches.push({start:this.bytes.length,long:args.length+7,short:args.length+2,target:t,op,args,conditional:true});this.e(op,...args,2,0x80,3,2,0,0);}
  dptr(addr){this.e(0x90,addr>>8,addr&255);}
  read(addr){this.dptr(addr);this.e(0xe0);}
  write(addr,n){this.dptr(addr);this.e(0x74,n,0xf0);}
  save(extra=false){this.e(0xc0,0xe0,0xc0,0xd0,0xc0,0x82,0xc0,0x83);if(extra)this.e(0xc0,0xf0);}
  restore(extra=false){if(extra)this.e(0xd0,0xf0);this.e(0xd0,0x83,0xd0,0x82,0xd0,0xd0,0xd0,0xe0);}
  finish(){
    const short=new Set(),offset=p=>p-[...short].reduce((n,b)=>n+(b.start+b.long<=p?b.long-b.short:0),0);
    const target=b=>{if(typeof b.target==='number')return b.target;assert(b.target in this.labels,`unknown ${b.target}`);return this.origin+offset(this.labels[b.target]-this.origin);};
    let changed=true;while(changed){changed=false;for(const b of this.branches){if(short.has(b)||typeof b.target==='number')continue;short.add(b);const d=target(b)-(this.origin+offset(b.start)+b.short);if(d>=-128&&d<=127)changed=true;else short.delete(b);}}
    const byStart=new Map(this.branches.map(b=>[b.start,b])),out=[];
    for(let i=0;i<this.bytes.length;){const b=byStart.get(i);if(!b){out.push(this.bytes[i++]);continue;}const t=target(b);
      assert.equal(out.length,offset(i));if(short.has(b)){const d=t-(this.origin+out.length+b.short);assert(d>=-128&&d<=127);out.push(b.op,...b.args,d&255);}
      else if(b.conditional)out.push(b.op,...b.args,2,0x80,3,2,t>>8,t&255);else out.push(2,t>>8,t&255);i+=b.long;
    }this.resolved=Object.fromEntries(Object.entries(this.labels).map(([name,p])=>[name,this.origin+offset(p-this.origin)]));return Buffer.from(out);
  }
}
function buildWake(profile){
  assert(['stock-listener','low-rate-listener'].includes(profile));const low=profile==='low-rate-listener',a=new Asm(VIRTUAL.wake);
  a.save(true);
  // A is the original XDATA 0110 value. The entry is only the stock idle
  // branch; exact zero, bank 0, P2=1, R0=10, raw speed 0 are extra guards.
  a.br(0x70,[],'ineligible');a.br(0x20,[0x4a],'ineligible');a.br(0x20,[0x53],'ineligible');
  a.e(0xe5,0xd0,0x54,0x38);a.br(0x70,[],'ineligible');
  a.e(0xe5,0xa0);a.br(0xb4,[1],'ineligible');a.e(0xe8);a.br(0xb4,[0x10],'ineligible');
  a.e(0xe5,0x3b);a.br(0x70,[],'ineligible');a.read(MODE);a.br(0x70,[],'ineligible');
  // Never change UART registers while a received byte is waiting.
  a.br(0x20,[0x98],'receive');
  if(low){
    a.read(LISTENER);a.br(0xb4,[1],'try_config');a.jump('age');
    a.label('try_config');a.br(0x70,[],'clear'); // unexpected state, do not reconfigure
    a.e(0xe5,0x98,0x54,0xd0);a.br(0xb4,[0x90],'clear');
    a.e(0xe5,0x87,0x54,0x80);a.br(0x70,[],'clear');
    a.e(0xe5,0xd8);a.br(0x30,[0xe7],'clear'); // ADCON.BD conditional prerequisite
    a.e(0x43,0x87,0x80,0x75,0x98,0xd0);a.write(LISTENER,1);
  }
  a.label('age');a.read(STAGE);a.br(0x60,[],'fallback');a.read(TIMER);a.br(0x60,[],'clear');a.e(0x14,0xf0);a.br(0x60,[],'clear');a.jump('fallback');
  a.label('receive');
  if(low){a.read(LISTENER);a.br(0xb4,[1],'clear');a.e(0xe5,0xd8);a.br(0x30,[0xe7],'clear');}
  // Mark in ninth-bit position is a selected synthetic profile, NOT an
  // assertion about the actual transceiver or host serial framing.
  a.e(0xe5,0x98,0x54,0xd4);a.br(0xb4,[low?0xd4:0x94],'clear');
  a.e(0xe5,0x87,0x54,0x80);a.br(0xb4,[low?0x80:0],'clear');
  a.e(0x85,0x99,0xf0); // cache SBUF in B, preserve on fallback
  a.read(STAGE);a.br(0x60,[],'first');a.br(0xb4,[1],'stage2');a.e(0xe5,0xf0);a.br(0xb4,[TOKEN[1]],'first');a.jump('advance2');
  a.label('stage2');a.br(0xb4,[2],'stage3');a.e(0xe5,0xf0);a.br(0xb4,[TOKEN[2]],'first');a.jump('advance3');
  a.label('stage3');a.br(0xb4,[3],'first');a.e(0xe5,0xf0);a.br(0xb4,[TOKEN[3]],'first');a.read(TIMER);a.br(0x60,[],'clear');a.jump('activate');
  a.label('first');a.e(0xe5,0xf0);a.br(0xb4,[TOKEN[0]],'clear');a.write(STAGE,1);a.jump('refresh');
  a.label('advance2');a.read(TIMER);a.br(0x60,[],'clear');a.write(STAGE,2);a.jump('refresh');
  a.label('advance3');a.read(TIMER);a.br(0x60,[],'clear');a.write(STAGE,3);
  a.label('refresh');a.write(TIMER,TTL);a.jump('fallback');
  a.label('ineligible');
  if(low){
    a.read(LISTENER);a.br(0xb4,[1],'clear');a.br(0x20,[0x98],'clear');
    // Restore only the mode we selected, if it is still our exact mode.
    a.e(0xe5,0x98,0x54,0xd0);a.br(0xb4,[0xd0],'clear_listener');
    a.e(0x53,0x87,0x7f,0x75,0x98,0x90);
    a.label('clear_listener');a.write(LISTENER,0);
  }
  a.label('clear');a.write(STAGE,0);a.write(TIMER,0);
  a.label('fallback');a.restore(true);a.br(0x30,[0x98],0x7493);a.jump(0x7480);
  a.label('activate');a.write(STAGE,0);a.write(TIMER,0);a.write(LISTENER,0);a.write(MODE,TAG);a.restore(true);
  // Reuse stock successful-wake initialization, do not invoke the factory
  // alternate 06 path, and return via the stock scheduler epilogue.
  a.e(0x75,0xa0,0,0xc2,0x98,0xc2,0xd5,0xd2,0x4a,0xc2,0x53);
  a.call(0x0b74);a.call(0x1d78);a.jump(0x0b42);
  return a.finish();
}
function buildFilter(minimal=false){const a=new Asm(VIRTUAL.filter);a.save();a.read(MODE);a.br(0x60,[],'original');a.br(0xb4,[TAG],'reject');
  // Counter and end marker checked by 831F before this hook. The custom
  // provenance path admits only exact ACK, fixed read-only RAM pair and E1.
  a.e(0xe5,0x34);a.br(0xb4,[6],'reject');a.e(0xe5,0xa0);a.br(0x70,[],'reject');
  a.read(0x0110);a.br(0x70,[],'reject');a.read(0x00a3);a.br(0xb4,[9],'not_ack');
  a.read(0x00a1);a.br(0xb4,[3],'reject');a.e(0xe5,0x30);a.br(0xb4,[0xa4],'reject');a.jump('original');
  a.label('not_ack');a.br(0xb4,[1],minimal?'reject':'not_ram');
  a.e(0xe5,0x33);a.br(0xb4,[3],'reject');a.e(0xe5,0x30);a.br(0xb4,[0xa7],'reject');
  if(minimal){
    a.read(0xa1);a.br(0xb4,[6],'reject');a.read(0xa5);a.br(0xb4,[0],'reject');a.e(0xa3,0xe0);a.br(0xb4,[0x36],'window50');
    a.read(0xa4);a.br(0xb4,[2],'count11');a.jump('original');a.label('count11');a.br(0xb4,[11],'reject');a.jump('original');
    a.label('window50');a.br(0xb4,[0x50],'reject');a.read(0xa4);a.br(0xb4,[1],'reject');a.jump('original');
  }else{
    for(const [addr,val] of [[0xa1,6],[0xa4,2],[0xa5,0],[0xa6,0x36]]){a.read(addr);a.br(0xb4,[val],'reject');}a.jump('original');
    a.label('not_ram');a.br(0xb4,[H.REQUEST],'reject');a.e(0xe5,0x33);a.br(0xb4,[3],'reject');a.e(0xe5,0x30);a.br(0xb4,[0xa7],'reject');
    a.read(0xa1);a.br(0xb4,[6],'reject');a.read(0xa4);a.br(0xb4,[1],'reject');a.jump('original');
  }
  a.label('reject');a.restore();a.jump(0x853b);
  a.label('original');a.restore();a.e(0x78,0xa3,0xe2);a.jump(0x8345);return a.finish();}
function buildReset(){const a=new Asm(VIRTUAL.reset);a.save();a.dptr(STAGE);a.e(0xe4,0xf0,0xa3,0xf0,0xa3,0xf0,0xa3,0xf0);a.restore();a.jump(0x75a5);return a.finish();}
function buildMinimalFilterSplit(layout=VIRTUAL,mode=MODE,globalReadOnly=false){
  // Two independently located virtual fragments, retaining the pushed
  // original context across the jump. This quantifies a potential compact
  // layout without assigning either fragment physical CODE space.
  const a=new Asm(layout.filter);a.save();if(mode===null){a.br(0x30,[0x4a],'reject');a.br(0x20,[0x53],'reject');a.read(0x81);a.br(0xb4,[1],'reject');}else{a.read(mode);a.br(0x60,[],globalReadOnly?'restricted':'original');a.br(0xb4,[TAG],'reject');}a.label('restricted');
  a.e(0xe5,0x34);a.br(0xb4,[6],'reject');a.e(0xe5,0xa0);a.br(0x70,[],'reject');a.read(0x110);a.br(0x70,[],'reject');
  a.read(0xa3);a.br(0xb4,[9],'ram');a.read(0xa1);a.br(0xb4,[3],'reject');a.e(0xe5,0x30);a.br(0xb4,[0xa4],'reject');a.jump('original');
  a.label('ram');a.br(0xb4,[1],'reject');a.e(0xe5,0x33);a.br(0xb4,[3],'reject');a.e(0xe5,0x30);a.br(0xb4,[0xa7],'reject');a.read(0xa1);a.br(0xb4,[6],'reject');
  a.jump(layout.filterPayload);
  a.label('reject');a.restore();a.jump(0x853b);a.label('original');a.restore();a.e(0x78,0xa3,0xe2);a.jump(0x8345);const front=a.finish();
  const p=new Asm(layout.filterPayload);p.read(0xa5);p.br(0xb4,[0],'reject');p.e(0xa3,0xe0);p.br(0xb4,[0x36],'window50');p.read(0xa4);p.br(0xb4,[2],'count11');p.jump('original');p.label('count11');p.br(0xb4,[11],'reject');p.jump('original');
  p.label('window50');p.br(0xb4,[0x50],'reject');p.read(0xa4);p.br(0xb4,[1],'reject');p.label('original');p.jump(a.resolved.original);p.label('reject');p.jump(a.resolved.reject);
  return [{name:'filter',address:layout.filter,bytes:front},{name:'filter-payload',address:layout.filterPayload,bytes:p.finish()}];
}
function buildSampledWake(){
  // Alternative: use the conventional UART RxD port pin as a logical input
  // to the existing 1CC9 slow-word decoder via its sole external trampoline.
  // The actual pin-to-transceiver mapping is UNKNOWN. STAGE = source lock.
  const a=new Asm(VIRTUAL.wake);a.save();a.read(STAGE);a.br(0xb4,[1],'unlocked');
  a.br(0x20,[0x4a],'abort');a.br(0x20,[0x53],'abort');a.e(0xe5,0x3b);a.br(0x70,[],'abort');a.jump('feed');
  a.label('abort');a.write(STAGE,0);a.restore();a.call(0x1d8e);a.e(0x22);
  a.label('unlocked');a.br(0x70,[],'clear_source');a.br(0x20,[0x4a],'legacy');a.br(0x20,[0x53],'legacy');
  a.e(0xe5,0x3b);a.br(0x70,[],'legacy');a.e(0xe5,0xa0);a.br(0x70,[],'legacy');
  // At the waiting-for-start state only. Prefer the original wake input
  // if it is active, even when both sampled logical inputs are low.
  a.br(0x30,[0x78],'legacy');a.br(0x20,[0x03],'legacy');a.br(0x20,[0xb0],'legacy');
  a.read(MODE);a.br(0x70,[],'legacy');a.write(STAGE,1);a.jump('feed');
  a.label('clear_source');a.write(STAGE,0);
  a.label('legacy');a.restore();a.jump(0x1cc9);
  a.label('feed');a.restore();
  // Save and restore only the original legacy input bit, not the whole
  // IRAM 20 byte. Other register results are the original decoder's results.
  a.br(0x20,[0x03],'legacy_bit_one');
  a.e(0xc0,0xd0,0xa2,0xb0,0xb3,0x92,0x03,0xd0,0xd0);a.call(0x1cc9);a.e(0xc2,0x03);a.jump('post');
  a.label('legacy_bit_one');a.e(0xc0,0xd0,0xa2,0xb0,0xb3,0x92,0x03,0xd0,0xd0);a.call(0x1cc9);a.e(0xd2,0x03);
  a.label('post');a.save();a.br(0x30,[0x4a],'not_done');a.write(MODE,TAG);a.jump('done');
  a.label('not_done');a.read(0x0081);a.br(0x20,[0xe0],'done');
  // The original start-bit reset (1D4B -> 0B4B -> 21F3) clears the
  // synthetic scratch. Reestablish the same source until this word ends.
  a.write(STAGE,1);a.restore();a.e(0x22);
  a.label('done');a.write(STAGE,0);a.restore();a.e(0x22);return a.finish();
}
function simulatedWakeImage(stock,profile){
  assert.equal(stock.length,0xa000);const minimal=profile==='sampled-rxd-stock';
  const {image,modules}=minimal?{image:Buffer.concat([stock,Buffer.alloc(0x10000-stock.length,0xff)]),modules:[]}:H.simulatedImage(stock,{gate:0x415a,builder:0x41b1,crc:0x41f3,tail:0x4222});
  const sampled=profile==='sampled-rxd'||minimal;const filter= minimal?buildMinimalFilterSplit():[{name:'filter',address:VIRTUAL.filter,bytes:buildFilter()}];const added=[{name:'wake',address:VIRTUAL.wake,bytes:sampled?buildSampledWake():buildWake(profile)},...filter,{name:'reset',address:VIRTUAL.reset,bytes:buildReset()}];
  for(const m of added){assert(m.address>=stock.length);assert(image.subarray(m.address,m.address+m.bytes.length).every(x=>x===255));m.bytes.copy(image,m.address);}
  for(const h of sampled?SAMPLED_HOOKS:HOOKS){assert.equal(stock.subarray(h.p,h.p+3).toString('hex'),h.expect);const t=VIRTUAL[h.target];Buffer.from([h.op,t>>8,t&255]).copy(image,h.p);}
  assert(image.subarray(0,0x2000).equals(stock.subarray(0,0x2000)));return {image,modules:[...modules,...added]};
}
module.exports={TOKEN,TTL,TAG,STAGE,TIMER,MODE,LISTENER,VIRTUAL,HOOKS,SAMPLED_HOOKS,simulatedWakeImage,Asm,buildMinimalFilterSplit};



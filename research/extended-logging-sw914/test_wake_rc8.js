'use strict';
// RC8 offline only: richer address analysis, bounded stock initialization,
// and a separately selectable logging-only diagnostic policy model.
const assert=require('node:assert/strict');
const {CPU}=require('./test_handler_v02');
const {buildRC5,STATE,PENDING,ACTIVE,QUARANTINE}=require('./wake_rc5');
const {FullInput}=require('./test_wake_rc2');
const {gate}=require('./test_compact_v04');
const {KLineSession}=require('./kline_session_v03');
const H=require('./handler_v02');
const {run:rc7}=require('./test_wake_rc7');
const {auditCallsXdata}=require('./audit_xdata_rc6');
const {auditPartialXdata,transferFactory}=require('./audit_xdata_rc8');
const range=(lo,hi)=>Array.from({length:hi-lo+1},(_,i)=>lo+i);
function fresh(image){const c=new CPU(image);c.put(0x81,0xd5);c.xdata.fill(0x6d);return c;}
function changes(a,b){return [...a.keys()].filter(i=>a[i]!==b[i]);}
function initAudit(m){
 const c=fresh(m.stock),before=Buffer.from(c.xdata);assert.equal(c.run(0x6000,[0x7bb2]),0x7bb2);
 const initPairs=[[0xa081,1],[0xa010,0x81],[0xa011,0x11],[0xa040,255],[0xa041,255],[0xa002,0],[0xa003,0],[0xa004,0],[0xa005,0],[0xa008,0],[0xa009,0],[0xa021,0xc7],[0xa020,255],[0x162,0xc7]];
 assert.deepEqual(c.xwrites,initPairs.map(x=>x[0]));for(const [a,v] of initPairs){assert.equal(c.xdata[a],v);before[a]=v;}assert.deepEqual(c.xdata,before);
 let retention=0,clearing=0,skips=0,resetCases=0;
 for(const first of [0x55,0])for(const second of [0xaa,0])for(let n=0;n<256;n++){
  const t=fresh(m.stock);t.xdata[0]=first;t.xdata[0x15a]=second;t.xdata[0x15b]=n;t.xdata[0x20c]=0x55;const x=Buffer.from(t.xdata);
  const expected=first===0x55&&second===0xaa?Math.min(n+1,255):0;x[0x15b]=expected;if(!expected){x[0x20b]=0;x[0x20c]=0xaa;}
  assert.equal(t.run(0x6052,[0x60ad]),0x60ad);assert.deepEqual(t.xdata,x);assert.deepEqual(t.xwrites,expected?[0x15b]:[0x15b,0x20b,0x20c]);assert.equal(t.bit(0xfa),+!expected);retention++;
 }
 const clearAddresses=[...range(0x80,0xf1).reverse(),...range(0x300,0x3ff),0xf2,0xf3,0x2f];
 for(let n=0;n<256;n++){const t=fresh(m.stock);t.xdata[0x15b]=n;const x=Buffer.from(t.xdata);if(!n){for(const a of clearAddresses)x[a]=0;x[0xf2]=3;}
  assert.equal(t.run(0x8561,[0x8591],20000),0x8591);assert.deepEqual(t.xwrites,n?[]:clearAddresses);assert.deepEqual(t.xdata,x);if(n)skips++;else clearing++;}
 for(let n=0;n<256;n++){const a=fresh(m.stock),b=fresh(m.image);for(const t of [a,b]){t.dptr=0x4431;t.xdata[STATE]=n;assert.equal(t.run(0x60b0,[0x60b3]),0x60b3);assert.equal(t.sp,0xd5);}
  assert.deepEqual(b.xwrites,[STATE,...a.xwrites]);assert.equal(b.xdata[STATE],0);const x=Buffer.from(a.xdata);x[STATE]=0;assert.deepEqual(b.xdata,x);resetCases++;}
 return {scope:'bounded original code segments with synthetic RAM/peripheral conditions, not complete startup, RAM size or physical decode; no I/O',prefix_writes:initPairs,retention_cases:retention,clear_branch_cases:clearing,skip_clear_cases:skips,clear_ranges:[[0x80,0xf1],[0x300,0x3ff]],additional_writes:[0xf2,0xf3,0x2f],unique_clear_branch_writes:clearAddresses.length,stock_startup_hook_reset_cases:resetCases};
}
function transferChecks(){let cases=0;
 const exercise=(bytes,input,expected)=>{const t=transferFactory(Buffer.from(bytes)),s={...t.empty(),...input},r=t.transfer(s,{p:0,op:bytes[0]});assert.deepEqual(r,{...t.empty(),...expected});cases++;};
 for(let lo=0;lo<256;lo++){exercise([0xa3],{lo,hi:0x12},{lo:(lo+1)&255,hi:0x12+(lo===255?1:0)});exercise([0xa3],{lo},{lo:(lo+1)&255});exercise([0x85,0x82,0xa0],{lo},{lo,p2:lo});exercise([0x43,0x82,0x80],{lo},{lo:lo|0x80});exercise([0x53,0x82,0xf0],{lo},{lo:lo&0xf0});exercise([0x63,0x82,0x33],{lo},{lo:lo^0x33});}
 exercise([0xa3],{hi:0x12},{});exercise([0xc2,0xa2],{p2:0xff},{p2:0xfb});exercise([0xd2,0xd3],{r0:1,r1:2,lo:3},{lo:3});exercise([0x76,0x42],{r0:1,r1:2,hi:3},{hi:3});exercise([0xa5],{hi:3},{});return cases;
}
function stateAudit(m,alternative){
 const a=new FullInput(m.image),b=new FullInput(m.image);assert(a.sampledWord(0x10,{source:'legacy'}));assert(b.sampledWord(0x10,{source:'k'}));assert.equal(a.cpu.xdata[STATE],0);assert.equal(b.cpu.xdata[STATE],ACTIVE);
 const xdiff=changes(a.cpu.xdata,b.cpu.xdata),idiff=changes(a.cpu.iram,b.cpu.iram),sdiff=changes(a.cpu.sfr,b.cpu.sfr);
 assert.deepEqual(xdiff,[STATE]);assert.equal(a.cpu.sp,b.cpu.sp);assert(idiff.every(i=>i>a.cpu.sp));assert.equal(a.cpu.get(0xd0),b.cpu.get(0xd0));assert.deepEqual(a.cpu.tx,b.cpu.tx);
 let collapsed=0,policyCases=0,invalid=0;for(let title=0;title<256;title++){
  const legacy=gate(m.image,title,2,0x36,0),k=gate(m.image,title,2,0x36,ACTIVE);if(legacy!==k)collapsed++;
  for(const tag of [0,ACTIVE,PENDING,QUARANTINE,0xff]){const dst=gate(alternative.image,title,2,0x36,tag);assert.equal(dst,(tag===0||tag===ACTIVE)&&[1,9].includes(title)?0x8345:0x853b);policyCases++;}
 }
 for(const tag of [0,ACTIVE])for(const addr of [0,0x35,0x36,0x37,0x4f,0x50,0x51,0x136,0x150,0xffff])for(let count=0;count<256;count++){assert.equal(gate(alternative.image,1,count,addr,tag),((addr===0x36&&(count===2||count===11))||(addr===0x50&&count===1))?0x8345:0x853b);policyCases++;}
 for(const tag of [0,ACTIVE])for(const mutate of [c=>c.iram[0x33]=2,c=>c.iram[0x34]=5,c=>c.iram[0x30]=0xa6,c=>c.xdata[0xa1]=5,c=>c.xdata[0x110]=1,c=>c.put(0xa0,1)]){assert.equal(gate(alternative.image,1,11,0x36,tag,mutate),0x853b);invalid++;}
 assert.equal(alternative.report.state_bytes,1);assert.equal(alternative.report.internal_rom_unchanged,true);
 return {scope:'one synthetic accepted wake witness; no general proof of provenance indistinguishability; alternative global read-only gate tested in isolation, not live transport or whole firmware qualification',existing_model_wake_witness:{xdata_differences:xdiff,iram_differences_above_seed_sp:idiff,sfr_raw_differences:sdiff,normalized_psw_equal:true,sp:a.cpu.sp},titles_losing_unrestricted_legacy_dispatch:collapsed,alternative_gate_cases:policyCases,invalid_parser_cases:invalid,alternative_code_bytes:alternative.report.code_bytes,alternative_state_bytes:alternative.report.state_bytes,alternative_internal_rom_unchanged:true,alternative_injector_base_checksum:alternative.report.injector_base_checksum,provenance_filter_dependency_removed:true,pending_quarantine_state_still_required:true,physical_candidate_authorized:false};
}
async function alternativeSessions(m,alternative){
 class Adapter{constructor(model,echo){this.model=model;this.echo=echo;this.queue=[];}async writeByte(n,signal){assert(!signal.aborted);const v=this.model.tick(n);if(this.echo)this.queue.push(n);if(v!==undefined)this.queue.push(v);}async readByte(signal){assert(!signal.aborted);return this.queue.length?this.queue.shift():this.model.ecuByte();}abort(){this.queue=[];}}
 const diff=changes(m.image,alternative.image),filter=m.modules.find(x=>x.name==='filter');assert(diff.length>0);assert(diff.every(p=>p===0x9f00||p===0x9f01||(p>=filter.address&&p<filter.address+filter.bytes.length)));
 const check=image=>{const c=new CPU(image);c.put(0x81,0xd5);c.push(0);c.push(0xa0);c.putBit(0xc2,0);c.putBit(0x2d,0);assert.equal(c.run(0x860e,[0xa000],800000),0xa000);assert.equal(c.sp,0xd5);return c.bit(0xd5);};assert.equal(check(alternative.image),0);const bad=Buffer.from(alternative.image);bad[0x4316]^=1;assert.equal(check(bad),1);
 let sessions=0,snapshots=0,disabledE1=0;for(const source of ['legacy','k'])for(const echo of [false,true]){const model=new FullInput(alternative.image);assert(model.sampledWord(0x10,{source}));const session=new KLineSession(new Adapter(model,echo),{echo});await session.initializeAfterWake();sessions++;model.cpu.iram[0x3b]=0x20;
  for(let i=0;i<32;i++){for(let j=0;j<H.RAW.length;j++)model.cpu.iram[H.RAW[j]]=(i*17+j*31)&255;const v=await session.stockSnapshot();assert.deepEqual(v.sample,Object.fromEntries(H.RAW.map(a=>['ram'+a.toString(16).toUpperCase(),model.cpu.iram[a]])));snapshots++;}
  const n=(session.counter+1)&255;model.sendBlock(Buffer.from([6,n,H.REQUEST,1,0,0,3]));const nack=model.receiveBlock();assert.equal(nack[2],0x0a);disabledE1++;
 }return {scope:'synthetic sessions using stocked read windows, not full diagnostic/interrupt/physical qualification',sessions,snapshots,disabledE1,checksum_test:true,corruption_rejected:true,changed_code_addresses:diff};
}
async function run(dir){const m=buildRC5(dir),prev=await rc7(dir),old=auditCallsXdata(m.stock),audit=auditPartialXdata(m.stock),sites=new Map(audit.sites.map(s=>[s.code,s.address]));assert(old.sites.every(s=>sites.get(s.code)===s.address));assert.equal(audit.total_movx,audit.sites.length+audit.partial_sites.length+audit.fully_unknown_sites.length);
 const alternative=buildRC5(dir,{globalReadOnly:true});
 return {scope:'RC8 offline only; original RC5 model unchanged; global read-only alternative isolated in memory only, no programming image',firmware_model:prev.firmware_model,rc7_regression:{interrupt_0053:prev.interrupt_0053,stock_barriers:prev.stock_barriers,emulator_primitive_cases:prev.emulator_primitive_cases,rc6:prev.rc6_regression,handler:prev.handler_regression},startup:initAudit(m),transfer_primitive_cases:transferChecks(),xdata:{...audit,sites:audit.sites.map(s=>[s.code,s.address,s.access]),partial_sites:audit.partial_sites.map(s=>[s.code,s.high,s.low,s.access]),site_tuple_fields:['code','address','access'],partial_site_tuple_fields:['code','high','low','access'],new_resolved_sites:audit.sites.length-old.sites.length,rc6_resolved_sites_retained:old.sites.length},state_and_alternative:stateAudit(m,alternative),alternative_sessions:await alternativeSessions(m,alternative),release_gates:{...prev.release_gates,zero_byte_state_not_proven:true,logging_only_alternative_not_fully_qualified:true,physical_ram_unverified:true,physical_rxd_unverified:true}};
}
if(require.main===module)run(process.argv[2]||require('node:path').resolve(__dirname,'../../firmware/sw914')).then(x=>console.log(JSON.stringify(x)),e=>{console.error(e);process.exitCode=1;});
module.exports={run};

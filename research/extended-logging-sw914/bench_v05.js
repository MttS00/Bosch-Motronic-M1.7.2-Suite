// SW914 0.5 RXD-only read-only BENCH investigation. No serial I/O.
// Generates a genuine 32 KiB external EPROM image using a hash-locked
// injector calibration; not validated on hardware or for vehicle operation.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {load,decode}=require('./audit_serial');
const {graph}=require('./diag_disasm');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const injectorHash='9be985d7473bc1be054026096bb8f1998128f59091e26a2a453fcc43bb18e111';
const WAKE=0x5fd1,FILTER=0x4525;
const hooks=[{at:0x80a0,old:'021cc9',target:WAKE},{at:0x8342,old:'78a3e2',target:FILTER}];
class Asm{
  constructor(origin){this.origin=origin;this.bytes=[];this.labels={};this.branches=[];}
  e(...a){this.bytes.push(...a);}
  label(n){assert(!(n in this.labels));this.labels[n]=this.bytes.length;}
  br(op,args,n){this.e(op,...args,0);this.branches.push({at:this.bytes.length-1,n});}
  jump(n){this.br(0x80,[],n);}
  ljmp(n){this.e(0x02,n>>8,n&255);}
  call(n){this.e(0x12,n>>8,n&255);}
  readR0(n){this.e(0x78,n,0xe2);}
  finish(){for(const b of this.branches){assert(b.n in this.labels);const d=this.labels[b.n]-b.at-1;assert(d>=-128&&d<=127);this.bytes[b.at]=d&255;}return Buffer.from(this.bytes);}
}
function wake(){
  const a=new Asm(WAKE);
  // Idle, engine-stopped, single candidate RXD source only. The first
  // instruction of 1CC9 overwrites ACC, so the raw speed check cannot change
  // its entry-visible ACC result. No new persistent RAM, no RXD pin writes.
  a.br(0x20,[0x4a],'legacy');a.br(0x20,[0x53],'legacy');
  a.e(0xe5,0x3b);a.br(0x70,[],'legacy');
  a.br(0x20,[3],'old_one');
  const sample=()=>{a.e(0xc0,0xd0,0xa2,0xb0,0xb3,0x92,3,0xd0,0xd0);a.call(0x1cc9);};
  sample();a.e(0xc2,3,0x22);
  a.label('old_one');sample();a.e(0xd2,3,0x22);
  a.label('legacy');a.ljmp(0x1cc9);
  return a.finish();
}
function filter(){
  const a=new Asm(FILTER);
  // The target parser already checks the counter and terminator. All
  // sessions (including legacy) are restricted. This avoids a persistent
  // provenance tag until an actual physical RAM allocation is verified.
  a.e(0xc0,0xe0,0xc0,0xd0,0xc0,0x82,0xc0,0x83);
  a.e(0x90,0x01,0x10,0xe0,0xd0,0x83,0xd0,0x82);a.br(0x70,[],'reject');
  a.e(0xe5,0xa0);a.br(0x70,[],'reject');
  a.e(0xe5,0x34);a.br(0xb4,[6],'reject');
  // Match length to the stock completed-block cursor first. Only the exact
  // resulting A4/A7 values are accepted, hence lengths 3 and 6 respectively.
  a.readR0(0xa1);a.e(0x24,0xa1);a.br(0xb5,[0x30],'reject');a.br(0xb4,[0xa4],'ram');
  a.readR0(0xa3);a.br(0xb4,[9],'reject');a.jump('original');
  a.label('ram');a.br(0xb4,[0xa7],'reject');
  a.e(0xe5,0x33);a.br(0xb4,[3],'reject');
  a.readR0(0xa3);a.br(0xb4,[1],'reject');
  a.readR0(0xa5);a.br(0x70,[],'reject');a.e(0x08,0xe2);a.br(0xb4,[0x36],'window50');
  a.readR0(0xa4);a.br(0xb4,[11],'reject');a.jump('original');
  a.label('window50');a.br(0xb4,[0x50],'reject');a.readR0(0xa4);a.br(0xb4,[1],'reject');
  const restore=()=>a.e(0xd0,0xd0,0xd0,0xe0);
  a.label('original');restore();a.readR0(0xa3);a.ljmp(0x8345);
  a.label('reject');restore();a.e(0xa8,0x30);a.ljmp(0x853b);
  return a.finish();
}
function offset(p){assert(p>=0x2000&&p<0xa000);return p<0x8000?p:p-0x8000;}
function checksum(external,internal){const code=Buffer.concat([internal,external.subarray(0x2000),external.subarray(0,0x1f00)]);assert.equal(code.length,0x9f00);return code.reduce((a,b)=>(a+b)&65535,0);}
function makeBase(stockDir,invoice){
  const stock=load(stockDir),internal=stock.subarray(0,0x2000);
  const original=fs.readFileSync(path.join(stockDir,'Original_SW914.bin'));
  const expected=Buffer.from(original);expected.fill(0x62,0x4316,0x431e);expected.writeUInt16BE(checksum(expected,internal),0x1f00);
  assert.equal(expected.readUInt16BE(0x1f00),0xc5b2);assert.equal(hash(expected),injectorHash);
  if(invoice){const user=fs.readFileSync(invoice);assert(user.equals(expected),'injector source is not exact validated 1.8is calibration');}
  return {stock,internal,external:expected};
}
function build(stockDir,injectorFile){
  const {stock,internal,external:base}=makeBase(stockDir,injectorFile);
  const modules=[{name:'wake',at:WAKE,limit:0x6000,bytes:wake()},{name:'filter',at:FILTER,limit:0x4590,bytes:filter()}];
  const {seen,incoming}=graph(stock);
  const out=Buffer.from(base),allowed=new Set([0x1f00,0x1f01]),placement=[];
  for(const m of modules){
    const end=m.at+m.bytes.length;assert(end<=m.limit,m.name+' exceeds candidate region: '+m.bytes.length);
    assert(stock.subarray(m.at,m.limit).every(x=>x===255),'candidate not erased-looking');
    assert(![...seen].some(([p,d])=>p<end&&p+d.n>m.at),'decoded stock code overlap');
    assert(![...incoming.keys()].some(p=>p>=m.at&&p<end),'decoded stock destination overlap');
    // Conservative raw scan of absolute addresses into the occupied bytes.
    for(let p=0;p<stock.length-2;p++)if([2,0x12,0x90].includes(stock[p])){const q=stock.readUInt16BE(p+1);assert(q<m.at||q>=end,'raw stock absolute reference into '+m.name);}
    m.bytes.copy(out,offset(m.at));for(let p=m.at;p<end;p++)allowed.add(offset(p));
    placement.push({name:m.name,code_start:m.at,code_end_inclusive:end-1,eprom_offset:offset(m.at),bytes:m.bytes.length,capacity:m.limit-m.at});
  }
  for(const h of hooks){assert.equal(stock.subarray(h.at,h.at+3).toString('hex'),h.old);const o=offset(h.at);Buffer.from([2,h.target>>8,h.target&255]).copy(out,o);for(let n=0;n<3;n++)allowed.add(o+n);}
  out.writeUInt16BE(checksum(out,internal),0x1f00);
  const code=Buffer.concat([internal,out.subarray(0x2000),out.subarray(0,0x2000)]);
  assert(code.subarray(0,0x2000).equals(internal));assert.equal(out.length,0x8000);
  assert(out.subarray(0x4316,0x431e).equals(Buffer.alloc(8,0x62)));assert(out.subarray(0x4bb0,0x4bb4).equals(base.subarray(0x4bb0,0x4bb4)));
  let changed=0;for(let i=0;i<out.length;i++)if(out[i]!==base[i]){assert(allowed.has(i),'unexpected EPROM change '+i.toString(16));changed++;}
  // Validate every emitted instruction boundary and direct control target,
  // including cross-module tail exits. RET has no direct target.
  const starts=new Set();for(const m of modules)for(let p=m.at;p<m.at+m.bytes.length;){const d=decode(code,p);assert(p+d.n<=m.at+m.bytes.length);starts.add(p);p+=d.n;}
  const targets=new Set([0x1cc9,0x8345,0x853b]);for(const p of starts){const d=decode(code,p);assert(!['indirect','reserved'].includes(d.kind));for(const q of d.dest)assert(starts.has(q)||targets.has(q),'bad emitted target '+q.toString(16));}
  return {out,code,base,stock,internal,modules,report:{scope:'bench-only RXD candidate; no physical compatibility or safe engine operation validated',injector_sha256:hash(base),sha256:hash(out),size_bytes:out.length,checksum:out.readUInt16BE(0x1f00).toString(16).toUpperCase(),changed_bytes_from_injector_base:changed,placement,hooks,persistent_ram_bytes:0,legacy_services_restricted:true}};
}
if(require.main===module){
  const args=process.argv.slice(2);
  if(args.length!==4||args[0]!=='--bench-only')throw Error('Usage: node bench_v05.js --bench-only <stock-directory> <verified-injector-bin> <new-output-bin>');
  const result=build(args[1],args[2]);
  // Refuse to overwrite any existing EPROM or result file.
  fs.writeFileSync(args[3],result.out,{flag:'wx'});console.log(JSON.stringify(result.report,null,2));
}
module.exports={build,wake,filter,offset,checksum,makeBase};

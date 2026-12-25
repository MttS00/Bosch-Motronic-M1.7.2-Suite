// SW914 communication audit — static, read-only MCS-51 analysis.
// Run from the repository root with Node.js 18+; no packages required.
import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const hex=(n,l=4)=>n.toString(16).toUpperCase().padStart(l,'0');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const root=process.argv[2]||'firmware/sw914';
const i=fs.readFileSync(root+'/ROM_0000_1FFF_VERIFIED.bin'),e=fs.readFileSync(root+'/Original_SW914.bin');
if(i.length!==8192||e.length!==32768||sha(i)!=='7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62'||sha(e)!=='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a')throw new Error('Unsupported input');
const code=Buffer.concat([i,e.subarray(0x2000),e.subarray(0,0x2000)]);
assert.equal(sha(code),'16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a');
const lengths=[
 [1,2,3,1,1,2,1,1,1,1,1,1,1,1,1,1],
 [3,2,3,1,1,2,1,1,1,1,1,1,1,1,1,1],
 [3,2,1,1,2,2,1,1,1,1,1,1,1,1,1,1],
 [3,2,1,1,2,2,1,1,1,1,1,1,1,1,1,1],
 [2,2,2,3,2,2,1,1,1,1,1,1,1,1,1,1],
 [2,2,2,3,2,2,1,1,1,1,1,1,1,1,1,1],
 [2,2,2,3,2,2,1,1,1,1,1,1,1,1,1,1],
 [2,2,2,1,2,3,2,2,2,2,2,2,2,2,2,2],
 [2,2,2,1,1,3,2,2,2,2,2,2,2,2,2,2],
 [3,2,2,1,2,2,1,1,1,1,1,1,1,1,1,1],
 [2,2,2,1,1,1,2,2,2,2,2,2,2,2,2,2],
 [2,2,2,1,3,3,3,3,3,3,3,3,3,3,3,3],
 [2,2,2,1,1,2,1,1,1,1,1,1,1,1,1,1],
 [2,2,2,1,1,3,1,1,2,2,2,2,2,2,2,2],
 [1,2,1,1,1,2,1,1,1,1,1,1,1,1,1,1],
 [1,2,1,1,1,2,1,1,1,1,1,1,1,1,1,1]
];
const sfr={0x80:'P0',0x81:'SP',0x82:'DPL',0x83:'DPH',0x87:'PCON',0x88:'TCON',0x89:'TMOD',0x8A:'TL0',0x8B:'TL1',0x8C:'TH0',0x8D:'TH1',0x90:'P1',0x98:'SCON',0x99:'SBUF',0xA0:'P2',0xA8:'IE',0xB0:'P3',0xB8:'IP',0xD0:'PSW',0xE0:'ACC',0xF0:'B'};
function direct(n){return sfr[n]||hex(n,2)+'h'}
function bit(n){if(n<128)return 'bit '+hex(n,2)+'h';const a=n&0xf8;return (sfr[a]||hex(a,2)+'h')+'.'+(n&7)}
function imm(n){return '#'+hex(n,2)+'h'}
function decode(p){
 const o=code[p], hi=o>>4,lo=o&15, len=lengths[hi][lo], n=p+len;
 const a=code[p+1],b=code[p+2],x=code.subarray(p,n);
 let t=null,k='next',s='DB '+hex(o,2),r=[],w=[],rb=[],wb=[];
 const R=n=>{r.push(n);return direct(n)}, W=n=>{w.push(n);return direct(n)},RW=n=>{r.push(n);w.push(n);return direct(n)};
 const RB=n=>{rb.push(n);return bit(n)},WB=n=>{wb.push(n);return bit(n)},RWB=n=>{rb.push(n);wb.push(n);return bit(n)};
 const rel=()=>{t=(n+(x[len-1]<128?x[len-1]:x[len-1]-256))&65535;return hex(t)};
 const j=(nm,target,kind)=>{t=target;k=kind;s=nm+' '+hex(t)};
 const branch=(nm,arg='')=>{k='branch';s=nm+' '+(arg?arg+',':'')+rel()};
 const rg='R'+(lo&7),ind='@R'+(lo&1);
 const addr=()=>lo===4?imm(a):lo===5?R(a):lo<8?ind:rg;
 if((o&31)===1)j('AJMP',(n&0xf800)|((o&0xe0)<<3)|a,'jump');
 else if((o&31)===17)j('ACALL',(n&0xf800)|((o&0xe0)<<3)|a,'call');
 else if(o===2||o===0x12)j(o===2?'LJMP':'LCALL',a*256+b,o===2?'jump':'call');
 else if(o===0x22||o===0x32){s=o===0x22?'RET':'RETI';k='return'}
 else if(o===0x73){s='JMP @A+DPTR';k='indirect'}
 else if(o===0x80){k='jump';s='SJMP '+rel()}
 else if([0x10,0x20,0x30].includes(o))branch({16:'JBC',32:'JB',48:'JNB'}[o],o===16?RWB(a):RB(a))
 else if([0x40,0x50,0x60,0x70].includes(o))branch({64:'JC',80:'JNC',96:'JZ',112:'JNZ'}[o])
 else if(o===0xD5)branch('DJNZ',RW(a))
 else if(o>=0xD8&&o<=0xDF)branch('DJNZ',rg)
 else if(o>=0xB4&&o<=0xBF)branch('CJNE',lo===4?'A,'+imm(a):lo===5?'A,'+R(a):lo<8?ind+','+imm(a):rg+','+imm(a))
 else if(o===0x00)s='NOP';
 else if(o===0x03)s='RR A';else if(o===0x13)s='RRC A';else if(o===0x23)s='RL A';else if(o===0x33)s='RLC A';
 else if((hi===0||hi===1)&&lo>=4){s=(hi?'DEC ':'INC ')+(lo===4?'A':lo===5?RW(a):lo<8?ind:rg)}
 else if(hi>=2&&hi<=6&&lo>=4){s=({2:'ADD',3:'ADDC',4:'ORL',5:'ANL',6:'XRL'}[hi])+' A,'+addr()}
 else if(hi>=4&&hi<=6&&(lo===2||lo===3)){s=({4:'ORL',5:'ANL',6:'XRL'}[hi])+' '+RW(a)+','+(lo===2?'A':imm(b))}
 else if(o===0x72||o===0x82||o===0xA0||o===0xB0)s=([0x72,0xA0].includes(o)?'ORL':'ANL')+' C,'+([0xA0,0xB0].includes(o)?'/':'')+RB(a);
 else if(o===0x74)s='MOV A,'+imm(a);
 else if(o===0x75)s='MOV '+W(a)+','+imm(b);
 else if(hi===7&&lo>=6)s='MOV '+(lo<8?ind:rg)+','+imm(a);
 else if(o===0x83)s='MOVC A,@A+PC';
 else if(o===0x84)s='DIV AB';
 else if(o===0x85)s='MOV '+W(b)+','+R(a);
 else if(hi===8&&lo>=6)s='MOV '+W(a)+','+(lo<8?ind:rg);
 else if(o===0x90)s='MOV DPTR,#'+hex(a*256+b)+'h';
 else if(o===0x92)s='MOV '+WB(a)+',C';
 else if(o===0x93)s='MOVC A,@A+DPTR';
 else if(hi===9&&lo>=4)s='SUBB A,'+addr();
 else if(o===0xA2)s='MOV C,'+RB(a);
 else if(o===0xA3)s='INC DPTR';
 else if(o===0xA4)s='MUL AB';
 else if(o===0xA5){s='RESERVED A5';k='unknown'}
 else if(hi===10&&lo>=6)s='MOV '+(lo<8?ind:rg)+','+R(a);
 else if(o===0xB2)s='CPL '+RWB(a);
 else if(o===0xB3)s='CPL C';
 else if(o===0xC0)s='PUSH '+R(a);else if(o===0xD0)s='POP '+W(a);
 else if(o===0xC2||o===0xD2)s=(o===0xC2?'CLR ':'SETB ')+WB(a);
 else if(o===0xC3||o===0xD3)s=o===0xC3?'CLR C':'SETB C';
 else if(o===0xC4)s='SWAP A';else if(o===0xD4)s='DA A';
 else if(hi===12&&lo>=5)s='XCH A,'+(lo===5?RW(a):lo<8?ind:rg);
 else if(o===0xD6||o===0xD7)s='XCHD A,'+ind;
 else if(o===0xE0||o===0xF0)s=o===0xE0?'MOVX A,@DPTR':'MOVX @DPTR,A';
 else if(o===0xE2||o===0xE3||o===0xF2||o===0xF3)s=hi===14?'MOVX A,'+ind:'MOVX '+ind+',A';
 else if(o===0xE4||o===0xF4)s=o===0xE4?'CLR A':'CPL A';
 else if(hi===14&&lo>=5)s='MOV A,'+(lo===5?R(a):lo<8?ind:rg);
 else if(hi===15&&lo>=5)s='MOV '+(lo===5?W(a):lo<8?ind:rg)+',A';
 return {p,n,o,t,k,s,r,w,rb,wb,raw:x.toString('hex').toUpperCase().match(/../g).join(' ')};
}
function cfg(seeds){
 const seen=new Map(),unresolved=new Set(),pending=[...seeds];
 while(pending.length){
  const p=pending.pop();if(seen.has(p))continue;
  if(p<0||p>=code.length){unresolved.add(p);continue}
  const d=decode(p);seen.set(p,d);
  if(d.t!==null)pending.push(d.t);
  if(['next','branch','call'].includes(d.k))pending.push(d.n);
 }
 return {seen,unresolved};
}
const print=d=>console.log(hex(d.p)+'  '+d.raw.padEnd(9)+' '+d.s);
const args=process.argv.slice(3);
const num=s=>parseInt(s,16);
const vecs=[0,3,0xB,0x13,0x1B,0x23,0x2B,0x33,0x3B,0x43,0x4B,0x53,0x5B,0x63,0x6B].filter(p=>[2,0x32].includes(code[p]));
const seeds=vecs;
const g=cfg(seeds);
const all=[...g.seen.values()].sort((a,b)=>a.p-b.p);
const sites=[
 ['internal reset',0x0000,'020073'],
 ['serial vector ROM',0x0023,'022060'],
 ['external serial vector',0x2060,'020b68'],
 ['serial vector handler',0x0b68,'c2ac759890304a037598fa32'],
 ['startup serial mode',0x60e2,'75989075d8c0'],
 ['bootstrap UART setup',0x7c6d,'75987075878043d880'],
 ['bootstrap transmit and wait for RI',0x7f42,'f5993098fd5398fc'],
 ['bootstrap receive RI test',0x7f89,'209808'],
 ['wake sample',0x0085,'75a0a07840e2649ef520'],
 ['wake state transition',0x1d33,'742d93b5322bd24ac253120b74'],
 ['main call to wake handling',0x6616,'12809d'],
 ['main call to diagnostics',0x661c,'128105'],
 ['main call to optional routine',0x661f,'127252'],
 ['diagnostics trampoline',0x21c9,'028105'],
 ['dispatcher entry',0x8105,'205305204a03800422'],
 ['poll RX',0x811f,'a29892d5'],
 ['handshake sync byte',0x06cc,'759955'],
 ['check complemented byte',0x821a,'e535f4b59908'],
 ['length limit',0x8288,'e535b411004011'],
 ['receive buffer',0x82a9,'a930e535f3'],
 ['block terminator',0x8337,'a830e2b40302'],
 ['RAM-read state',0x838f,'740093b5f006753305'],
 ['CODE-read state',0x8486,'740293b5f006753306'],
 ['memory-read handler',0x083e,'78a4e2fc0879b1'],
 ['internal RAM read',0x0858,'e2f8e6f30809dcfa'],
 ['CODE read',0x0961,'78b4e493f208a3ddf9'],
 ['optional routine call',0x7252,'1272ff'],
 ['optional routine gate',0x72ff,'9044c3e493700122'],
 ['optional gate byte',0x44c3,'00'],
 ['optional flags byte',0x4240,'ff'],
 ['optional RX',0x7310,'c299309833e599'],
 ['optional direct IRAM read',0x7331,'f8e6800a'],
 ['optional TX and wait for TI',0x733f,'f5993099fdc299c29822'],
 ['checksum routine start',0x860e,'7b007a9f900000'],
 ['checksum stored word',0x9f00,'c6a2']
];
function verify(){
  const checks=sites.map(([name,p,expected])=>{
    const raw=code.subarray(p,p+expected.length/2).toString('hex');
    assert.equal(raw,expected,name+' @ '+hex(p));
    return {name,code:hex(p),source:p<0x2000?'internal':'external',file_offset:hex(p<0x2000?p:p&0x7fff),bytes:raw.toUpperCase()};
  });
  const expectedCalls=[[0x0023,0x2060],[0x2060,0x0B68],[0x21C9,0x8105],[0x661C,0x8105],[0x661F,0x7252],[0x7252,0x72FF]];
  for(const [p,t] of expectedCalls)assert.equal(decode(p).t,t);
  const sum=b=>b.reduce((a,v)=>(a+v)&0xffff,0);
  const calc=(sum(i)+sum(e.subarray(0,0x1f00))+sum(e.subarray(0x2000)))&0xffff;
  assert.equal(sum(i),0xb51f);
  assert.equal(calc,e.readUInt16BE(0x1f00));
  assert.equal(calc,0xc6a2);
  const overlap=new Set();
  for(const d of all)for(let p=d.p+1;p<d.n;p++)if(g.seen.has(p))overlap.add(p);
  const report={target:'Bosch 0261203276 SW914',analysis_only:true,hardware_tested:false,firmware_written:false,
    sha256:{internal:sha(i),external:sha(e),combined:sha(code)},checksum:{internal_sum:hex(sum(i)),calculated:hex(calc),stored:hex(e.readUInt16BE(0x1f00))},
    checks_passed:checks.length,checks,
    static_cfg:{seed_vectors:vecs.map(p=>hex(p)),decoded_starts:all.length,overlap_starts:[...overlap].map(p=>hex(p)),
      indirect_jumps:all.filter(d=>d.k==='indirect').map(d=>hex(d.p)),unknown_opcode_starts:all.filter(d=>d.k==='unknown').map(d=>hex(d.p)),unmapped_targets:[...g.unresolved].map(p=>hex(p)),
      note:'Conservative recursive traversal; calls assumed to return, indirect targets unresolved, possible data/false paths; not a proof of reachability or free space.'},
    protocol_table:{code:'4431',bytes:code.subarray(0x4431,0x4471).toString('hex').toUpperCase(),wake_timing_count:hex(code[0x445d],2),wake_match:hex(code[0x445e],2),optional_gate:hex(code[0x44c3],2),optional_flags:hex(code[0x4240],2)},
    references:{dispatcher:all.filter(d=>d.t===0x8105).map(d=>hex(d.p)),optional:all.filter(d=>d.t===0x72ff).map(d=>hex(d.p)),call_optional_wrapper:all.filter(d=>d.t===0x7252).map(d=>hex(d.p))}
  };
  console.log(JSON.stringify(report,null,2));
}
if(args[0]==='verify')verify();
else if(args[0]==='list'){for(let p=num(args[1]);p<num(args[2]);){const d=decode(p);print(d);p=d.n}}
else if(args[0]==='cfg'){const q=cfg([num(args[1])]);console.log('count',q.seen.size,'unresolved',Array.from(q.unresolved).map(x=>hex(x)));for(const d of [...q.seen.values()].sort((a,b)=>a.p-b.p))print(d)}
else if(args[0]==='xref'){const target=num(args[1]);all.filter(d=>d.t===target).forEach(print)}
else if(args[0]==='sfr'){const target=num(args[1]);all.filter(d=>d.r.includes(target)||d.w.includes(target)||d.rb.some(b=>(b&0xf8)===target)||d.wb.some(b=>(b&0xf8)===target)).forEach(print)}
else if(args[0]==='find'){const pattern=Buffer.from(args[1],'hex');for(let p=0;p<code.length;p++)if(code.subarray(p,p+pattern.length).equals(pattern))console.log(hex(p),g.seen.has(p)?'cfg':'raw')}
else {console.log('SHA256',sha(code),'vectors',vecs.map(x=>hex(x)),'reachable',all.length,'unresolved',[...g.unresolved].map(x=>hex(x)));vecs.forEach(p=>print(decode(p)));for(const d of all.filter(d=>d.r.includes(0x99)||d.w.includes(0x99)||d.r.includes(0x98)||d.w.includes(0x98)||d.rb.some(b=>(b&0xf8)===0x98)||d.wb.some(b=>(b&0xf8)===0x98)))print(d)}

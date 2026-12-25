// Read-only standard MCS-51 disassembly helper for the hash-locked SW914 image.
'use strict';
const {load,decode}=require('./audit_serial');
const h=(n,w=4)=>n.toString(16).toUpperCase().padStart(w,'0');
const names={0x81:'SP',0x82:'DPL',0x83:'DPH',0x98:'SCON',0x99:'SBUF',0xa0:'P2',0xd0:'PSW',0xe0:'ACC',0xf0:'B'};
const direct=n=>names[n]||h(n,2), bit=n=>`bit ${h(n,2)}`, imm=n=>`#${h(n,2)}`, reg=n=>`R${n&7}`;
function mnemonic(c,p){
  const d=decode(c,p), o=d.op, a=c[p+1], b=c[p+2], dst=d.dest.length?h(d.dest[0]):'';
  if(o===2||o===0x12||(o&31)===1||(o&31)===17)return `${d.kind==='call'?'CALL':'JMP'} ${dst}`;
  const conditional={0x10:'JBC',0x20:'JB',0x30:'JNB',0x40:'JC',0x50:'JNC',0x60:'JZ',0x70:'JNZ',0x80:'SJMP'};
  if(conditional[o])return `${conditional[o]} ${o<0x40?bit(a)+', ':''}${dst}`;
  if(o>=0xb4&&o<=0xbf){const l=o<=0xb5?'A':o<=0xb7?`@R${o&1}`:reg(o);return `CJNE ${l}, ${o===0xb5?direct(a):imm(a)}, ${dst}`;}
  if(o===0xd5||o>=0xd8&&o<=0xdf)return `DJNZ ${o===0xd5?direct(a):reg(o)}, ${dst}`;
  const fixed={0x00:'NOP',0x03:'RR A',0x04:'INC A',0x13:'RRC A',0x14:'DEC A',0x22:'RET',0x23:'RL A',0x32:'RETI',0x33:'RLC A',0x73:'JMP @A+DPTR',0x83:'MOVC A,@A+PC',0x84:'DIV AB',0x93:'MOVC A,@A+DPTR',0xa3:'INC DPTR',0xa4:'MUL AB',0xa5:'RESERVED',0xb3:'CPL C',0xc3:'CLR C',0xc4:'SWAP A',0xd3:'SETB C',0xd4:'DA A',0xe0:'MOVX A,@DPTR',0xe2:'MOVX A,@R0',0xe3:'MOVX A,@R1',0xe4:'CLR A',0xf0:'MOVX @DPTR,A',0xf2:'MOVX @R0,A',0xf3:'MOVX @R1,A',0xf4:'CPL A'};
  if(fixed[o])return fixed[o];
  const r={0x05:'INC',0x15:'DEC',0xc0:'PUSH',0xd0:'POP'};
  if(r[o])return `${r[o]} ${direct(a)}`;
  if([0x06,0x07,0x16,0x17].includes(o))return `${o<16?'INC':'DEC'} @R${o&1}`;
  if(o>=8&&o<=15||o>=0x18&&o<=0x1f)return `${o<16?'INC':'DEC'} ${reg(o)}`;
  const alu={0x20:'ADD',0x30:'ADDC',0x40:'ORL',0x50:'ANL',0x60:'XRL',0x90:'SUBB'};
  if(alu[o&0xf0]&&(o&15)>=4){const k=o&15,s=k===4?imm(a):k===5?direct(a):k<8?`@R${k&1}`:reg(k);return `${alu[o&0xf0]} A,${s}`;}
  if([0x42,0x43,0x52,0x53,0x62,0x63].includes(o))return `${alu[o&0xf0]} ${direct(a)},${o&1?imm(b):'A'}`;
  if([0x72,0x82,0xa0,0xb0].includes(o))return `${o===0x72||o===0xa0?'ORL':'ANL'} C,${o>=0xa0?'/':''}${bit(a)}`;
  if([0xc2,0xd2,0xb2,0xa2,0x92].includes(o))return ({0xc2:'CLR ',0xd2:'SETB ',0xb2:'CPL ',0xa2:'MOV C,',0x92:'MOV '})[o]+bit(a)+(o===0x92?',C':'');
  if(o===0x74)return `MOV A,${imm(a)}`;
  if(o===0x75)return `MOV ${direct(a)},${imm(b)}`;
  if(o===0x76||o===0x77)return `MOV @R${o&1},${imm(a)}`;
  if(o>=0x78&&o<=0x7f)return `MOV ${reg(o)},${imm(a)}`;
  if(o===0x85)return `MOV ${direct(b)},${direct(a)}`;
  if(o===0x86||o===0x87)return `MOV ${direct(a)},@R${o&1}`;
  if(o>=0x88&&o<=0x8f)return `MOV ${direct(a)},${reg(o)}`;
  if(o===0x90)return `MOV DPTR,#${h(a*256+b)}`;
  if(o===0xa6||o===0xa7)return `MOV @R${o&1},${direct(a)}`;
  if(o>=0xa8&&o<=0xaf)return `MOV ${reg(o)},${direct(a)}`;
  if(o===0xc5)return `XCH A,${direct(a)}`;
  if(o===0xc6||o===0xc7||o===0xd6||o===0xd7)return `${o<0xd0?'XCH':'XCHD'} A,@R${o&1}`;
  if(o>=0xc8&&o<=0xcf)return `XCH A,${reg(o)}`;
  if(o===0xe5)return `MOV A,${direct(a)}`;
  if(o===0xe6||o===0xe7)return `MOV A,@R${o&1}`;
  if(o>=0xe8&&o<=0xef)return `MOV A,${reg(o)}`;
  if(o===0xf5)return `MOV ${direct(a)},A`;
  if(o===0xf6||o===0xf7)return `MOV @R${o&1},A`;
  if(o>=0xf8&&o<=0xff)return `MOV ${reg(o)},A`;
  return `OP ${h(o,2)}`;
}
function listing(c,lo,hi){const out=[];for(let p=lo;p<hi;){const d=decode(c,p);out.push(`${h(p)} ${Array.from(c.subarray(p,p+d.n),b=>h(b,2)).join(' ').padEnd(9)} ${mnemonic(c,p)}`);p+=d.n;}return out;}
function graph(c){
  const roots=[0,...Array.from({length:14},(_,i)=>3+8*i)].filter(p=>c[p]===2);
  const seen=new Map(), incoming=new Map(),todo=[...roots];
  for(let i=0;i<todo.length;i++){const p=todo[i];if(p<0||p>=c.length||seen.has(p))continue;const d=decode(c,p);
    if(p===0x1db7&&c.subarray(p-9,p+1).toString('hex')==='e52e5407fa23901db873')d.dest=Array.from({length:8},(_,j)=>0x1db8+2*j);
    seen.set(p,d);for(const q of d.dest){if(!incoming.has(q))incoming.set(q,[]);incoming.get(q).push(d);todo.push(q);}
  }return {seen,incoming};
}
if(require.main===module){const c=load(process.argv[2]||'.');const args=process.argv.slice(3);
  if(args[0]==='xref'){const {incoming}=graph(c);for(const x of args.slice(1)){const p=parseInt(x,16);console.log(h(p), (incoming.get(p)||[]).map(d=>`${h(d.p)} ${mnemonic(c,d.p)}`).join('; '));}}
  else for(let i=0;i<args.length;i+=2)console.log(listing(c,parseInt(args[i],16),parseInt(args[i+1],16)).join('\n'));
}
module.exports={listing,mnemonic,graph};

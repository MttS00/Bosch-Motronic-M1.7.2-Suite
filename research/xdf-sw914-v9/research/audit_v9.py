"""Execute the external SW914 direct-curve instructions; no internal-ROM emulation."""
import argparse, hashlib, json
from collections import Counter
from pathlib import Path

OWNER = 'defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'
BASES = (0x4974, 0x4A12, 0x4AB0)

class CPU:
    def __init__(self, rom):
        self.rom=rom; self.ram=bytearray(256); self.xdata={}; self.a=0; self.c=0; self.dptr=0
        self.reads=[]; self.writes=[]; self.stack=[]
    def run(self, pc, stops=()):
        for _ in range(150):
            if pc in stops: return pc
            op,v,w=self.rom[pc:pc+3]; n=1; target=None
            if op==0x22:
                if not self.stack: return None
                target=self.stack.pop()
            elif op in (0x02,0x12):
                n=3; target=v*256+w
                if op==0x12: self.stack.append(pc+3)
            elif op==0x90: n=3; self.dptr=v*256+w
            elif op==0x75: n=3; self.ram[v]=w
            elif 0x78<=op<=0x7f: n=2; self.ram[op-0x78]=v
            elif op==0xe6: self.a=self.ram[self.ram[0]]
            elif 0xe8<=op<=0xef: self.a=self.ram[op-0xe8]
            elif 0xf8<=op<=0xff: self.ram[op-0xf8]=self.a
            elif op==0x08: self.ram[0]=(self.ram[0]+1)&255
            elif op==0x74: n=2; self.a=v
            elif op==0xc3: self.c=0
            elif op==0x95:
                n=2; value=self.a-self.ram[v]-self.c; self.a=value&255; self.c=int(value<0)
            elif op==0xb4:
                n=3; self.c=int(self.a<v)
                if self.a!=v: target=pc+n+(w if w<128 else w-256)
            elif op in (0x20,0x30):
                n=3
                register=(self.a if v&0xf8==0xe0 else self.ram[v&0xf8]) if v>=128 else self.ram[0x20+v//8]
                bit=(register>>(v%8))&1
                if bit==int(op==0x20): target=pc+n+(w if w<128 else w-256)
            elif op in (0x40,0x50,0x80):
                n=2
                if op==0x80 or self.c==int(op==0x40): target=pc+n+(v if v<128 else v-256)
            elif op==0x93:
                address=self.dptr+self.a; self.reads.append(address); self.a=self.rom[address]
            elif op in (0xe2,0xf2):
                address=(self.ram[0xa0]<<8)|self.ram[0]
                if op==0xe2: self.a=self.xdata.get(address,0)
                else: self.xdata[address]=self.a; self.writes.append((address,self.a))
            else: raise ValueError(f'Unsupported opcode {op:02X} at {pc:04X}')
            pc=target if target is not None else pc+n
        raise ValueError('Instruction budget exceeded')

def audit(rom, old):
    assert hashlib.sha256(rom).hexdigest()==OWNER
    assert hashlib.sha256(old).hexdigest()=='a41f3cd026788f0785fd2f603c35ed40493071d012c72f80124002b289b914ac'
    counts=Counter(); old_counts=Counter(); mappings=[]
    for ba in range(256):
        c=CPU(rom); c.ram[0xba]=ba; c.run(0x7a12)
        expected=0x4974 if ba&16 else (0x4ab0 if ba&4 and not ba&8 else 0x4a12)
        assert c.dptr==expected; counts[f'{c.dptr:04X}']+=1
        o=CPU(old); o.ram[0xba]=ba; o.run(0x76b7)
        assert o.dptr==(0x4892 if ba&4 and not ba&24 else 0x47f4)
        assert rom[c.dptr:c.dptr+158]==old[o.dptr:o.dptr+158]
        old_counts[f'{o.dptr:04X}']+=1
        for signal in range(256):
            for carry in (0,1):
                c=CPU(rom); c.ram[0xba]=ba; c.ram[0x3b]=signal; c.c=carry
                assert c.run(0x224a,(0x3b51,))==0x3b51
                index=max(0,min(157,175-signal))
                assert c.reads==[expected+index] and c.a==rom[expected+index]
    # Mutated table bytes distinguish every index, including adjacent addresses.
    synthetic=bytearray(rom)
    for base in BASES: synthetic[base:base+158]=bytes(range(158))
    for base in BASES:
        for signal in range(256):
            c=CPU(synthetic); c.dptr=base; c.ram[0x3b]=signal
            c.run(0x3b3e,(0x3b51,)); assert c.a==max(0,min(157,175-signal))
    for mask in range(8):
        c=CPU(rom); c.ram[0x28]=((mask&1)<<5)|(((mask>>1)&1)<<4); c.ram[0x29]=((mask>>2)&1)<<5
        expected=0x3b65 if mask&1 else (0x3b57 if not mask&2 or mask&4 else 0x3b3b)
        assert c.run(0x3b32,(0x3b65,0x3b57,0x3b3b))==expected
    for reg in (7,6,4):
        for value in range(256):
            c=CPU(rom); c.ram[7]=0x12; c.ram[6]=0x34; c.ram[4]=0x56; c.ram[reg]=value; c.ram[0xa0]=255
            expected=[(0x20,c.ram[7]),(0x21,c.ram[6]),(0x22,c.ram[4])]
            c.run(0x3b6b); assert c.writes==expected and c.ram[0xa0]==0
    for signal in range(256):
        index=max(0,min(157,175-signal))
        mappings.append({'ram3b':signal,'index':index,'addresses':[f'{base+index:04X}' for base in BASES], 'values':[rom[base+index] for base in BASES]})
    assert rom[0x65df:0x65e5].hex()=='123b23126c3f'
    assert rom[0x6c3f:0x6c42].hex()=='02104c'
    assert rom[0x3b19:0x3b23].hex()=='12054eec041205c8fc22'
    return dict(status='passed',owner_sha256=OWNER,sw591_sha256=hashlib.sha256(old).hexdigest(),selector_counts=dict(counts),sw591_selector_counts=dict(old_counts),combined_lookup_cases=131072,synthetic_lookup_cases=768,gate_cases=8,writer_cases=768,mappings=mappings,internal_dependencies=['054E','05C8','104C'])

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--bin',type=Path,required=True);p.add_argument('--sw591',type=Path,required=True)
    a=p.parse_args();print(json.dumps(audit(a.bin.read_bytes(),a.sw591.read_bytes()),indent=2))

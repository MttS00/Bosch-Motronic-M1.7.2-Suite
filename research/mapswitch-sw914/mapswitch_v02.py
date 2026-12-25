"""SW914 Map Switch 0.2 -- actual machine-code hooks, offline only.

The test CPU intercepts the virtual slot latch at exactly one instruction.
The operand 00 is a PLACEHOLDER, known to be used in stock code. Never
write this in a programmable EPROM; no firmware binary is exported.
"""
import itertools
import json
from pathlib import Path
from mapswitch_poc import load, BASE, ALT, WRAPPER, STUB, RELOCATIONS
from mcs51_subset import CPU

GATE=0x7FBA
HOOKS=(0x379b,0x3b65)
GROUPS=(
    (0x5872, (0x56e0,0x57a9,0x5872,0x593b,0x5a04),107,23,84),
    (0x58dd, (0x574b,0x5814,0x58dd,0x59a6,0x5a6f),94,22,72),
    (0x5d1b, (0x5acd,0x5bf4,0x5d1b),173,29,144),
    (0x5dc8, (0x5b7a,0x5ca1,0x5dc8),122,26,96),
)

class Asm:
    """Tiny label resolver for fixed known instruction encodings."""
    def __init__(self,base):self.base=base;self.buf=bytearray();self.labels={};self.fix=[]
    def emit(self,*vals):self.buf.extend(vals)
    def mark(self,name):
        assert name not in self.labels
        self.labels[name]=len(self.buf)
    def branch(self,op,label,*args):
        self.emit(op,*args,0);self.fix.append((len(self.buf)-1,label,False))
    def jump(self,label):
        self.emit(0x02,0,0);self.fix.append((len(self.buf)-2,label,True))
    def ajmp(self,label):
        self.emit(0x01,0);self.fix.append((len(self.buf)-2,label,"ajmp"))
    def finish(self):
        for i,label,absolute in self.fix:
            dest=self.labels[label]
            if absolute=="ajmp":
                target=self.base+dest
                assert ((self.base+i+2)&0xf800)==(target&0xf800)
                self.buf[i:i+2]=bytes((0x01|((target>>3)&0xe0),target&255))
            elif absolute:self.buf[i:i+2]=(self.base+dest).to_bytes(2,"big")
            else:
                delta=dest-(i+1)
                assert -128<=delta<=127,(label,delta)
                self.buf[i]=delta&255
        return bytes(self.buf)

def build_gate():
    a=Asm(GATE)
    a.branch(0x30,"stock",0x00) # JNB virtual slot, stock (operand NOT allocated)
    a.emit(0xc0,0xe0,0xc0,0xd0) # preserve ACC and PSW
    a.emit(0xea,0x24,0xfe)      # MOV A,R2 / ADD A,#FE => CY if R2 >=2
    a.branch(0x40,"restore")
    for addr,val in ((0x73,0x46),(0x74,0x98),(0x75,0x41)):
        a.emit(0xe5,addr)
        a.branch(0xb4,"restore",val)
    a.emit(0xe5,0x76,0xc3,0x94,0x33) # low selector in [33..41], odd
    a.branch(0x40,"restore")
    a.branch(0x20,"restore",0xe0) # difference must be even
    a.emit(0x24,0xf1)
    a.branch(0x40,"restore")
    a.emit(0xd0,0xd0,0xd0,0xe0,0x02,WRAPPER>>8,WRAPPER&255)
    a.mark("restore")
    a.emit(0xd0,0xd0,0xd0,0xe0)
    a.mark("stock")
    a.emit(0x02,0x04,0x00)
    return a.finish()

GATE_BYTES=build_gate()
# Under the gate's checked R2/list bounds, the only possible selectors are
# 17,19,...35. The largest pointer byte read is offset 35h. No need to
# duplicate the unused tail of the 256-byte theoretical pointer range.
POINTER_BYTES=0x36

def make_image(stock):
    alt=bytearray(stock);regions=[]
    def install(addr,payload):
        assert all(x==255 for x in stock[addr:addr+len(payload)])
        assert all(addr+len(payload)<=lo or addr>=hi for lo,hi in regions)
        regions.append((addr,addr+len(payload)))
        alt[addr:addr+len(payload)]=payload
    for lo,hi,dest in RELOCATIONS:install(dest,stock[lo:hi])
    mapping={}
    assert set(stock[0x4133:0x4143])==set(range(0x17,0x36,2))
    pointers=bytearray(stock[BASE:BASE+POINTER_BYTES])
    for exemplar,headers,n,_,_ in GROUPS:
        dest=next(d+exemplar-lo for lo,hi,d in RELOCATIONS if lo<=exemplar<hi)
        for h in headers:
            assert stock[h:h+n]==stock[exemplar:exemplar+n]
            offsets=[i for i in range(0,POINTER_BYTES,2) if int.from_bytes(pointers[i:i+2],"big")==h]
            assert len(offsets)==1,(hex(h),offsets)
            i=offsets[0];pointers[i:i+2]=dest.to_bytes(2,"big");mapping[h]=dest
    install(ALT,pointers);install(WRAPPER,STUB);install(GATE,GATE_BYTES)
    for p in HOOKS:
        assert stock[p:p+3]==bytes.fromhex("12 04 00")
        alt[p:p+3]=bytes((0x12,GATE>>8,GATE&255))
    return alt,mapping,regions

class TestCPU(CPU):
    def __init__(self,code,slot):
        super().__init__(code);self.virtual_slot=slot;self.peak=0;self.trace_gate=0
    def bitget(self,n):
        if self.pc==GATE+1 and n==0:
            self.trace_gate+=1
            return int(self.virtual_slot==2)
        return super().bitget(n)
    def push(self,v):
        super().push(v)
        self.peak=max(self.peak,self.get(0x81))

def prepare(code,slot,ba,entry,split,call,value,speed):
    c=TestCPU(code,slot);c.ram[0xba]=ba;c.run(0x787a);c.run(entry)
    c.ram[0x40]=value;c.ram[0x3b]=speed;c.run(split,stop=call)
    assert c.ram[0x73:0x75]==bytes.fromhex("46 98")
    return c

def evaluate(c,call):
    sp=c.get(0x81);c.peak=sp;c.reads=[]
    c.run(call,stop=call+3) # actual LCALL at original address, including return
    assert c.get(0x81)==sp
    # Exclude scratch stack above SP, but detect a leaked register/RAM/SFR write.
    # The upper RAM beyond peak is included as well.
    assert c.peak-sp<=12
    signature=(bytes(c.ram[:sp+1]),bytes(c.ram[sp+13:]),bytes(c.sfr),c.get(0xd0),
               bytes(c.xdata),tuple(c.xwrites),tuple(c.xreads))
    return signature,c.peak-sp

def main():
    assert __debug__
    stock=load();alt,mapping,regions=make_image(stock)
    families=[(0x7812,0x3b5a,0x3b65,104),(0x7772,0x378d,0x379b,80)]
    changed=bytearray(alt)
    for exemplar,_,_,offset,count in GROUPS:
        a=mapping[exemplar]+offset;changed[a:a+count]=bytes([0x33])*count
    checks=redirects=guard_checks=mutations=0;seen=set();max_stack=0;stock_stack=0
    for entry,split,call,threshold in families:
        for ba,value,speed in itertools.product(range(256),(0,threshold,threshold+1,255),(0,100,255)):
            args=(ba,entry,split,call,value,speed)
            orig=prepare(stock,1,*args);off=prepare(alt,1,*args);on=prepare(alt,2,*args)
            # Original dispatcher writes PSW and scratch register state; all
            # meaningful outputs must match between identical calibrations.
            sig,depth=evaluate(orig,call);s1,d1=evaluate(off,call);s2,d2=evaluate(on,call)
            assert sig==s1==s2,(args,orig.reads,off.reads,on.reads)
            assert off.trace_gate==on.trace_gate==1
            h=orig.reads[3];assert h in mapping and off.reads[3]==h and on.reads[3]==mapping[h]
            checks+=2;redirects+=1;seen.add(h);max_stack=max(max_stack,d1,d2);stock_stack=max(stock_stack,depth)
            # Mutation witness for every BA mode and each branch, at one mid-speed.
            if speed==100 and value in (0,threshold+1):
                mod=prepare(changed,2,*args);sm,_=evaluate(mod,call)
                assert sm!=sig and mod.reads[3]==mapping[h],(args,hex(h))
                mutations+=1
        # R2=6 can reach INJ call via 3B32. Guard it for all BA states;
        # its stock selector can be outside the main pair.
        for ba,value in itertools.product(range(256),(0,255)):
            args=(ba,entry,split,call,value,100)
            orig=prepare(stock,1,*args);on=prepare(alt,2,*args)
            orig.wr(2,6);on.wr(2,6)
            sig,_=evaluate(orig,call);new,_=evaluate(on,call)
            assert sig==new and orig.reads==on.reads,(args,orig.reads,on.reads)
            guard_checks+=1
    # Guard behavior for inconsistent base/list without executing an invalid
    # original map. Stop at original 0400 and verify inputs & registers intact.
    malformed=0
    for field,val in itertools.product((0x73,0x74,0x75,0x76),(0x00,0x32,0x34,0x42,0xff)):
        c=prepare(alt,2,0,0x7812,0x3b5a,0x3b65,0,100)
        c.ram[field]=val
        sig=(c.a,c.get(0xd0),c.dptr,bytes(c.ram[0x73:0x77]),tuple(c.r(i) for i in range(8)))
        c.run(GATE,stop=0x400)
        assert c.pc==0x400 and sig==(c.a,c.get(0xd0),c.dptr,bytes(c.ram[0x73:0x77]),tuple(c.r(i) for i in range(8)))
        malformed+=1
    assert seen==set(mapping)
    output={"status":"PASS - offline only; virtual slot latch, no physical ECU integration",
        "stock_table_headers":len(mapping),"unique_alternate_tables":len(set(mapping.values())),
        "unique_table_bytes":sum(g[2] for g in GROUPS),"all_primary_headers_seen":[f"{x:04X}" for x in sorted(seen)],
        "equivalence_comparisons":checks,"redirected_primary_calls":redirects,"altered_table_witnesses":mutations,
        "aux_R2_6_passthrough":guard_checks,"malformed_descriptor_passthrough":malformed,
        "stock_peak_stack_bytes":stock_stack,"patched_peak_stack_bytes":max_stack,
        "gate_bytes":len(GATE_BYTES),"pointer_bytes":POINTER_BYTES,
        "extra_ff_bytes":sum(hi-lo for lo,hi in regions),
        "patched_call_sites":[f"{p:04X}" for p in HOOKS],
        "gate_hex":GATE_BYTES.hex(" ").upper(),
        "alternate_headers":{f"{k:04X}":f"{v:04X}" for k,v in sorted(mapping.items())},
        "warning":"Not a flashable BIN. No RAM/bit reserved, no interrupts or physical input tested."}
    print(json.dumps(output,indent=2))
    Path(__file__).with_name("results-v02.json").write_text(json.dumps(output,indent=2)+"\n",encoding="utf-8")

if __name__=="__main__":main()

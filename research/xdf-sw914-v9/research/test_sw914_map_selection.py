"""SW914 external selector/split tests; reference 0400 convention is separate."""
from pathlib import Path
import json,hashlib
ROOT=Path(__file__).resolve().parent
b=(ROOT/'upload/Bin ori E36.BIN').read_bytes()
reference=(ROOT/'upload/TotalCombinedROM.bin').read_bytes()
assert hashlib.sha256(b).hexdigest()=='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'

class CPU:
    def __init__(self,ba,ram40):
        self.m=bytearray(256);self.m[0xba]=ba;self.m[0x40]=ram40
        self.a=0;self.c=0;self.dptr=0
    def run(self,pc,stop_at_0400=False):
        for _ in range(128):
            op,v,w=b[pc:pc+3];n=1;j=None
            rel=lambda value,size:pc+size+(value if value<128 else value-256)
            if op==0x75:self.m[v]=w;n=3
            elif op==0x78:self.m[0]=v;n=2
            elif op==0xe6:self.a=self.m[self.m[0]]
            elif op==0x90:self.dptr=v*256+w;n=3
            elif op in (0x20,0x30):
                assert v in (0xe1,0xe2,0xe3,0xe4)
                n=3;flag=(self.a>>(v&7))&1
                if bool(flag)==(op==0x20):j=rel(w,3)
            elif op==0x80:n=2;j=rel(v,2)
            elif op==0x22:return 'RET'
            elif op==0x74:self.a=v;n=2
            elif op==0x93:self.a=b[(self.dptr+self.a)&65535]
            elif op==0xb5:
                n=3;self.c=int(self.a<self.m[v])
                if self.a!=self.m[v]:j=rel(w,3)
            elif op in (0x40,0x50):
                n=2
                if bool(self.c)==(op==0x40):j=rel(v,2)
            elif op==0x7a:self.m[2]=v;n=2
            elif op==0x0a:self.m[2]=(self.m[2]+1)&255
            elif op==0x12:
                target=v*256+w
                assert stop_at_0400 and target==0x0400
                return '0400'
            else:raise AssertionError((hex(pc),hex(op)))
            pc=j if j is not None else pc+n
        raise AssertionError('selector instruction budget')

inj_pairs=[(0x56e0,0x574b),(0x57a9,0x5814),(0x5872,0x58dd),(0x593b,0x59a6),(0x5a04,0x5a6f)]
spark_pairs=[(0x5acd,0x5b7a),(0x5bf4,0x5ca1),(0x5d1b,0x5dc8)]
def expected(ba,family):
    bit=lambda n:(ba>>n)&1
    if family=='injection':
        if bit(4):return (0x4135,1) if bit(1) else (0x4133,0)
        if not bit(3) and bit(2):return (0x413b,4) if bit(1) else (0x4139,3)
        return 0x4137,2
    if bit(4) or (not bit(3) and bit(2)):return (0x413f,1) if bit(1) else (0x413d,0)
    return 0x4141,2

def reference_resolve(selector,base,index):
    """Execute reference ROM0400 dispatch ONLY, not interpolation or actual MCU ROM."""
    code=reference[:0x2000]+b[0x2000:]+b[:0x2000]
    m=bytearray(256);m[0x73]=base>>8;m[0x74]=base&255
    m[0x75]=selector>>8;m[0x76]=selector&255;m[2]=index
    m[0x81]=0x60;a=0;c=0;dptr=0;pc=0x400
    def direct(v):return a if v==0xe0 else dptr>>8 if v==0x83 else dptr&255 if v==0x82 else m[v]
    def put(v,value):
        nonlocal dptr,a
        if v==0x83:dptr=(value<<8)|(dptr&255)
        elif v==0x82:dptr=(dptr&0xff00)|value
        elif v==0xe0:a=value
        else:m[v]=value
    for _ in range(64):
        if pc in (0x431,0x437):return dptr,pc==0x437
        op,v,w=code[pc:pc+3];n=1;j=None
        rel=lambda value,size:pc+size+(value if value<128 else value-256)
        if op==0xc0:m[0x81]+=1;m[m[0x81]]=direct(v);n=2
        elif op==0x85:put(w,direct(v));n=3
        elif op==0xea:a=m[2]
        elif op==0x0a:m[2]=(m[2]+1)&255
        elif op in (0xd2,0xc2):
            n=2
            if v==0xe0:a=(a|1) if op==0xd2 else (a&254)
            else:
                address=0x20+v//8 if v<128 else v&248
                if op==0xd2:m[address]|=1<<(v&7)
                else:m[address]&=~(1<<(v&7))&255
        elif op==0x93:a=code[(dptr+a)&65535]
        elif op==0xb4:
            n=3;c=int(a<v)
            if a!=v:j=rel(w,3)
        elif op==0xa2:assert v==0xe0;c=a&1;n=2
        elif op==0xff:m[7]=a
        elif op==0x0f:m[7]=(m[7]+1)&255
        elif op==0xcf:a,m[7]=m[7],a
        elif op==0xf5:put(v,a);n=2
        elif op==0x8f:put(v,m[7]);n=2
        elif op==0x40:
            n=2
            if c:j=rel(v,2)
        else:raise AssertionError((hex(pc),hex(op)))
        pc=j if j is not None else pc+n
    raise AssertionError('reference dispatch instruction budget')

cases=0;reference_cases=0;counts={};samples=[]
for family,entry,split,pairs,offset in [('injection',0x7812,0x3b5a,inj_pairs,6),('spark',0x7772,0x378d,spark_pairs,14)]:
    for ba in range(256):
        cpu=CPU(ba,0);assert cpu.run(0x787a)=='RET'
        base=cpu.m[0x73]*256+cpu.m[0x74]
        assert base==0x4698 and cpu.dptr==(0x4347 if ba&2 else 0x4333)
        descriptor=cpu.dptr
        assert cpu.run(entry)=='RET'
        selector=cpu.m[0x75]*256+cpu.m[0x76]
        exp_selector,pair=expected(ba,family)
        assert selector==exp_selector and cpu.dptr==descriptor,(family,ba,hex(selector),hex(exp_selector),hex(cpu.dptr),hex(descriptor))
        assert cpu.m[0x73]*256+cpu.m[0x74]==base
        threshold=b[descriptor+offset]
        assert threshold==(104 if family=='injection' else 80)
        for value in range(256):
            splitcpu=CPU(ba,value);splitcpu.dptr=descriptor
            assert splitcpu.run(split,True)=='0400'
            index=splitcpu.m[2];assert index==int(value<=threshold)
            selected=b[selector+index]
            pointer=base+(selected&254)
            header=int.from_bytes(b[pointer:pointer+2],'big')
            assert header==pairs[pair][index]
            counts[f'{header:04X}']=counts.get(f'{header:04X}',0)+1
            cases+=1
        for index in (0,1):
            header,two_axes=reference_resolve(selector,base,index)
            assert header==pairs[pair][index] and two_axes
            reference_cases+=1
        if ba in (0,2,4,6,16,18):
            samples.append({'family':family,'BA_hex':f'{ba:02X}','descriptor':f'{descriptor:04X}',
                'selector':f'{selector:04X}','threshold_address':f'{descriptor+offset:04X}',
                'threshold_raw':threshold,'above_threshold':f'{pairs[pair][0]:04X}',
                'at_or_below_threshold':f'{pairs[pair][1]:04X}'})

# Check the external consumers following the calls; no internal helper result
# or actuator meaning is asserted by these byte patterns.
assert b[0x3b65:0x3b78].hex()=='120400123b1975a0007820eff208eef208ecf2'
assert b[0x3b19:0x3b23].hex()=='12054eec041205c8fc22'
assert b[0x379b:0x37a1].hex()=='120400123815'
assert b[0x3803:0x3805].hex()=='f556'
assert b[0x787a:0x7880].hex()=='757346757498'
assert b==(ROOT/'upload/Bin ori E36.BIN').read_bytes()
result={'status':'passed','profile_sha256':hashlib.sha256(b).hexdigest(),
    'external_selector_and_split_cases':cases,'reference_dispatch_cases':reference_cases,
    'actual_internal_rom_used':False,'external_results':'BA selector and R2 split instruction paths checked',
    'pointer_resolution_status':'Inference under the reference ROM0400 contract: selector[R2] bit0 selects 2D and even part indexes pointer base 4698.',
    'entry_precondition':'Descriptors as produced by external setup 787A; intervening internal helpers and concurrent context not modeled.',
    'physical_injection_or_spark_attribution':'candidate, not established by these tests',
    'header_case_counts':counts,'samples':samples,'original_unchanged':True}
out=ROOT/'output/sw914_selection_research';out.mkdir(exist_ok=True)
(out/'SELECTION_TEST_RESULTS.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result,indent=2))

"""Execute actual SW914 gate bytes without any surrogate internal-ROM calls."""
from pathlib import Path
import hashlib, json, itertools

ROOT=Path(__file__).resolve().parent
BIN=ROOT/'upload/Bin ori E36.BIN'
code=BIN.read_bytes()
assert hashlib.sha256(code).hexdigest()=='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'
assert code[0x30ac:0x30b8].hex()=='743093b53e06742f93b53d00'
assert code[0x3252:0x325c].hex()=='742d93541f304105f571'

def execute(threshold, measured, flags, block=0x4294):
    """Return whether the tested path wrote zero to RAM71 and final RAM7E."""
    inhibit38, inhibitbc, bit5c, bit59, bit5e, bit5f, pending=flags
    mem=bytearray(256);mem[0x3d]=measured&255;mem[0x3e]=measured>>8
    mem[0x27]=inhibit38
    mem[0xbc]=inhibitbc<<1
    mem[0x2b]=(bit5c<<4)|(bit59<<1)|(bit5e<<6)|(bit5f<<7)
    mem[0x7e]=0x52|(pending<<3);mem[0x71]=0xa5
    regs=[0]*8;a=0;c=0;pc=0x30ac
    def bit_read(v):return (mem[0x20+v//8]>>(v%8))&1 if v<0x80 else (a>>(v%8))&1
    def bit_clear(v):
        assert v<0x80
        mem[0x20+v//8]&=~(1<<(v%8))&255
    for _ in range(64):
        if pc in (0x30ee,0x327d):
            assert mem[0x71] in (0,0xa5)
            return mem[0x71]==0,mem[0x7e]
        op,v,w=code[pc:pc+3];n=1;dest=None
        rel=lambda value,size:pc+size+(value if value<128 else value-256)
        if op==0x74:a=v;n=2
        elif op==0x93:
            addr=block+a
            a=(threshold>>8) if addr==block+0x30 else (threshold&255) if addr==block+0x2f else code[addr]
        elif op==0xb5:
            c=int(a<mem[v]);n=3
            if a!=mem[v]:dest=rel(w,3)
        elif op==0xb0:c&=1-bit_read(v);n=2
        elif op==0x78:regs[0]=v;n=2
        elif op==0xe6:a=mem[regs[0]]
        elif op in (0x40,0x50):
            n=2
            if bool(c)==(op==0x40):dest=rel(v,2)
        elif op==0x20:
            n=3
            if bit_read(v):dest=rel(w,3)
        elif op==0xa2:c=bit_read(v);n=2
        elif op==0xa0:c|=1-bit_read(v);n=2
        elif op==0x72:c|=bit_read(v);n=2
        elif op==0x80:n=2;dest=rel(v,2)
        elif op==0xb3:c=1-c
        elif op==0x86:mem[v]=mem[regs[0]];n=2
        elif op==0xc2:bit_clear(v);n=2
        elif op==0xa6:mem[regs[0]]=mem[v];n=2
        elif op==0x75:mem[v]=w;n=3
        elif op==0x02:n=3;dest=v*256+w
        else:raise AssertionError((hex(pc),hex(op)))
        pc=dest if dest is not None else pc+n
    raise AssertionError('instruction budget')

def model(threshold,measured,f):
    inhibit38,inhibitbc,bit5c,bit59,bit5e,bit5f,pending=f
    selected=bit5e if bit5c and not bit59 else bit5f
    pass_gate=measured>threshold and not inhibit38 and not inhibitbc and selected
    zero=not pass_gate or bool(pending)
    # The pending flag is acknowledged only after passing the preceding gate.
    final_7e=0x52 if pass_gate and pending else 0x52|(pending<<3)
    return zero,final_7e

exhaustive=0;combinations=0
for block in (0x4294,0x42cd):
    threshold=int.from_bytes(code[block+0x2f:block+0x31],'little')
    assert threshold==919
    flags=(0,0,0,0,0,1,0)
    for measured in range(65536):
        assert execute(threshold,measured,flags,block)==model(threshold,measured,flags)
        exhaustive+=1
    for threshold in (0,255,256,919,65535):
        for measured in sorted({0,65535,max(0,threshold-1),threshold,min(65535,threshold+1)}):
            for flags in itertools.product((0,1),repeat=7):
                assert execute(threshold,measured,flags,block)==model(threshold,measured,flags),(threshold,measured,flags)
                combinations+=1

# Interpret the short 3252..325B path for all possible parameter bytes when
# bit41 is set. This is a counter load, not a clock/RPM conversion.
def counter_execute(reload_byte,parameter1,b6,count48,bit41,bit31):
    a=0;c=0;pc=0x3252;mem=bytearray(256);regs=[0]*8
    mem[0x28]=bit41<<1;mem[0x26]=bit31<<1
    mem[0xb6]=b6;mem[0x48]=count48;mem[0x71]=0xa5
    for _ in range(40):
        if pc==0x327d:return mem[0x71]
        op,v,w=code[pc:pc+3];n=1;dest=None
        rel=lambda value,size:pc+size+(value if value<128 else value-256)
        if op==0x74:a=v;n=2
        elif op==0x93:
            assert a in (1,0x2d)
            a=reload_byte if a==0x2d else parameter1
        elif op==0x54:a&=v;n=2
        elif op==0x30:
            n=3;assert v<0x80
            if not (mem[0x20+v//8]>>(v%8))&1:dest=rel(w,3)
        elif op==0xf5:mem[v]=a;n=2
        elif op==0x02:n=3;dest=v*256+w
        elif op==0xf8:regs[0]=a
        elif op==0x79:regs[1]=v;n=2
        elif op==0xe7:a=mem[regs[1]]
        elif op in (0x24,0x25):
            value=a+(v if op==0x24 else mem[v]);a=value&255;c=int(value>255);n=2
        elif op in (0xc2,0xd2):
            address=0x20+v//8 if v<0x80 else v&0xf8
            if op==0xc2:mem[address]&=~(1<<(v%8))&255
            else:mem[address]|=1<<(v%8)
            n=2
        elif op==0xc3:c=0
        elif op==0x98:
            value=a-regs[0]-c;a=value&255;c=int(value<0)
        elif op in (0x50,0x60):
            n=2
            if (op==0x50 and not c) or (op==0x60 and not a):dest=rel(v,2)
        else:raise AssertionError((hex(pc),hex(op)))
        pc=dest if dest is not None else pc+n
    raise AssertionError('counter instruction budget')

counter_cases=0
for value in range(256):
    assert counter_execute(value,30,0,0,1,0)==value&31
    assert counter_execute(value,30,0,0,0,0)==0xa5
    counter_cases+=2
for parameter in range(256):
    for b6,count48 in [(0,0),(0,26),(0,27),(0,28),(250,0),(255,255),(127,127),(250,10)]:
        expected=max(1,((b6+4+count48)&255)-parameter)
        assert counter_execute(0x44,parameter,b6,count48,0,1)==expected
        counter_cases+=1

assert execute(919,918,(0,0,0,0,0,1,0))[0]
assert execute(919,919,(0,0,0,0,0,1,0))[0]
assert not execute(919,920,(0,0,0,0,0,1,0))[0]
assert BIN.read_bytes()==code
report={'status':'passed','profile_sha256':hashlib.sha256(code).hexdigest(),
        'threshold_addresses':['42C3','42FC'],'original_raw_threshold':919,
        'external_code_section':'30AC..30ED','exhaustive_compare_cases':exhaustive,
        'flag_boundary_cases':combinations,'counter_reload_cases':counter_cases,
        'model':'M > T and not bit38 and not indirect_BC.bit1 and (bit5E if bit5C and not bit59 else bit5F); then indirect_7E.bit3 can still force RAM71=0',
        'equality':'M == T writes RAM71=0 in this section',
        'counter_parameter_addresses':['42C1','42FA'],
        'counter_rule':'under bit41, RAM71 = parameter & 0x1F at CODE3252..325B',
        'conditional_counter_parameter_addresses':['4295','42CE'],
        'conditional_counter_rule':'if bit41=0 and bit31=1, RAM71=max(1, ((indirect_B6 + 4 + RAM48) & 255) - parameter1); if both flags are zero, this section leaves RAM71 unchanged',
        'internal_rom_used':False,'rpm_conversion_established':False,'original_unchanged':True}
out=ROOT/'output/sw914_gate_research';out.mkdir(exist_ok=True)
(out/'GATE_TEST_RESULTS.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))

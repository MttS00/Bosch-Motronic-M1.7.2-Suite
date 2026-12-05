"""Execute bounded SW914 opcodes; unavailable internal helpers are not emulated."""
from pathlib import Path
import argparse,hashlib,json,csv

parser=argparse.ArgumentParser()
parser.add_argument('--bin',type=Path,required=True)
parser.add_argument('--output',type=Path,required=True)
args=parser.parse_args()
b=args.bin.read_bytes()
assert hashlib.sha256(b).hexdigest()=='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'

class CPU:
    def __init__(self):self.m=bytearray(256);self.a=0;self.c=0
    def run(self,pc,end):
        for _ in range(40):
            if pc==end:return
            op,v,w=b[pc:pc+3];n=1;j=None
            if 0x78<=op<=0x7f:self.m[op-0x78]=v;n=2
            elif 0xe8<=op<=0xef:self.a=self.m[op-0xe8]
            elif 0x88<=op<=0x8f:self.m[v]=self.m[op-0x88];n=2
            elif op==0xe5:self.a=self.m[v];n=2
            elif op==0xf5:self.m[v]=self.a;n=2
            elif op==0x74:self.a=v;n=2
            elif op==0x75:self.m[v]=w;n=3
            elif op==0x85:self.m[w]=self.m[v];n=3
            elif op==0xa4:
                result=self.a*self.m[0xf0];self.a=result&255;self.m[0xf0]=result>>8;self.c=0
            elif op==0xcd:self.a,self.m[5]=self.m[5],self.a
            elif op in (0x2d,0x35):
                value=self.m[5] if op==0x2d else self.m[v]
                total=self.a+value+(self.c if op==0x35 else 0)
                self.a=total&255;self.c=int(total>255);n=1 if op==0x2d else 2
            elif op==0x54:self.a&=v;n=2 # ANL does not modify carry.
            elif op==0xc4:self.a=((self.a<<4)|(self.a>>4))&255
            elif op==0x60:
                n=2
                if self.a==0:j=pc+2+(v if v<128 else v-256)
            else:raise AssertionError((hex(pc),hex(op)))
            pc=j if j is not None else pc+n
        raise AssertionError('instruction budget')

def swap(v):return ((v<<4)|(v>>4))&255
def exact_projection(word):
    product=164*word
    return swap((((product>>8)&0xf0)+(product>>16))&255)

assert b[0x654d:0x6556].hex()=='d22aaf41ae42302af7'
assert b[0x6556:0x656a].hex()=='7da4ed8ef0a4e5f0cd8ff0a42d54f035f0c4f540'
assert b[0x6308:0x6315].hex()=='7428f54075f019a485f041f542'
linear_cases=0;first_non_linear=None
for word in range(65536):
    cpu=CPU();cpu.m[7]=word>>8;cpu.m[6]=word&255
    cpu.run(0x6556,0x656a)
    assert cpu.m[0x40]==exact_projection(word)
    if word<=6393:
        assert cpu.m[0x40]==(164*word)//4096;linear_cases+=1
    elif first_non_linear is None and cpu.m[0x40]!=((164*word)//4096)&255:
        first_non_linear={'RAM41_42':word,'RAM40':cpu.m[0x40],
            'truncated_linear_byte':((164*word)//4096)&255}

startup=CPU();startup.run(0x6308,0x6315)
startup_word=256*startup.m[0x41]+startup.m[0x42]
assert startup_word==1000 and startup.m[0x40]==40 and exact_projection(startup_word)==40

# Isolate visible handling of internal 05A7 return values, without inventing
# the helper's arithmetic or asserting that every abstract return is reachable.
for entry,end in [(0x62f5,0x62fb),(0x64e4,0x64ea)]:
    for status in range(256):
        for r7 in range(256):
            cpu=CPU();cpu.a=status;cpu.m[7]=r7;cpu.run(entry,end)
            assert cpu.m[0x3b]==(r7 if status==0 else 255)
assert b[0x62f2:0x62f5].hex()=='1205a7' and b[0x64e1:0x64e4].hex()=='1205a7'
assert b[0x64c1:0x64c7].hex()=='90044e93f5f0'
assert b[0x62d2:0x62d8].hex()=='90044e93f5f0'

intervals=[]
for raw in range(256):
    lo=(raw*4096+163)//164
    hi=min(6393,((raw+1)*4096+163)//164-1)
    assert lo<=hi and exact_projection(lo)==exact_projection(hi)==raw
    assert lo==0 or exact_projection(lo-1)<raw
    assert hi==6393 or exact_projection(hi+1)>raw
    intervals.append({'RAM40_raw':raw,'RAM41_42_min':lo,'RAM41_42_max':hi,
        'scope':'linear domain 0..6393 only; raw internal units'})

args.output.mkdir(exist_ok=True,parents=True)
with (args.output/'RAM40_WORD_INTERVALS.csv').open('w',newline='') as f:
    writer=csv.DictWriter(f,fieldnames=list(intervals[0]));writer.writeheader();writer.writerows(intervals)
result={'status':'passed','profile_sha256':hashlib.sha256(b).hexdigest(),
    'projection_opcode_cases':65536,'linear_domain_cases':linear_cases,
    'linear_formula':'RAM40 = floor(164 * (256*RAM41 + RAM42) / 4096), only for word 0..6393',
    'exact_all_word_formula':'P=164*word; RAM40=swap8((((P>>8)&0xF0)+(P>>16))&255)',
    'first_outside_domain_counterexample':first_non_linear,
    'RAM3B_posthelper_cases':131072,'internal_helper_emulated':False,
    'RAM3B_posthelper_rule':'status A==0: RAM3B=R7; otherwise RAM3B=255',
    'startup_RAM41_42':startup_word,'startup_RAM40':startup.m[0x40],
    'physical_conversion_validated':False,'original_unchanged':args.bin.read_bytes()==b}
(args.output/'SIGNAL_ORIGIN_TEST_RESULTS.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result,indent=2))

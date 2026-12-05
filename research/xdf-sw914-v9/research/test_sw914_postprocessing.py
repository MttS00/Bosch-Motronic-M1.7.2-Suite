"""Execute bounded SW914 external paths; never emulate unavailable MCU ROM."""
from pathlib import Path
import hashlib, json, itertools
ROOT=Path(__file__).resolve().parent
BIN=(ROOT/'upload/Bin ori E36.BIN').read_bytes()
SHA=hashlib.sha256(BIN).hexdigest()
assert SHA=='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'

class CPU:
    def __init__(self):
        self.m=bytearray(256);self.a=0;self.c=0;self.dp=0;self.x={};self.data={};self.writes=[]
    def bit(self,v):return (self.m[0x20+v//8 if v<128 else v&248]>>(v&7))&1
    def setbit(self,v,value):
        addr=0x20+v//8 if v<128 else v&248
        self.m[addr]=(self.m[addr]&~(1<<(v&7)))|((value&1)<<(v&7))
    def read(self,addr):return self.data.get(addr,BIN[addr-0x8000 if addr>=0x8000 else addr])
    def run(self,pc,stop=None):
        stack=[]
        for _ in range(100):
            if pc==stop:return 'stop'
            op,v,w=(self.read(pc+i) for i in range(3));n=1;j=None
            rel=lambda val,size:pc+size+(val if val<128 else val-256)
            if op==0x74:self.a=v;n=2
            elif op==0x75:self.m[v]=w;n=3
            elif op==0x78:self.m[0]=v;n=2
            elif op==0x7a:self.m[2]=v;n=2
            elif op==0x0a:self.m[2]=(self.m[2]+1)&255
            elif op==0x08:self.m[0]=(self.m[0]+1)&255
            elif op==0xcd:self.a,self.m[5]=self.m[5],self.a
            elif 0xe8<=op<=0xef:self.a=self.m[op-0xe8]
            elif 0xf8<=op<=0xff:self.m[op-0xf8]=self.a
            elif op==0xf5:self.m[v]=self.a;n=2
            elif op==0xe4:self.a=0
            elif op==0xf4:self.a^=255
            elif op==0x04:self.a=(self.a+1)&255
            elif op==0xc3:self.c=0
            elif op in (0x94,0x95,0x9d):
                value=v if op==0x94 else self.m[v] if op==0x95 else self.m[5]
                result=self.a-value-self.c;self.a=result&255;self.c=int(result<0);n=1 if op==0x9d else 2
            elif op==0x24:
                result=self.a+v;self.a=result&255;self.c=int(result>255);n=2
            elif op==0xa4:
                result=self.a*self.m[0xf0];self.a=result&255;self.m[0xf0]=result>>8;self.c=0
            elif op==0xe5:self.a=self.m[v];n=2
            elif op==0x93:self.a=self.read((self.dp+self.a)&65535)
            elif op==0xb5:
                self.c=int(self.a<self.m[v]);n=3
                if self.a!=self.m[v]:j=rel(w,3)
            elif op in (0x40,0x50,0x70,0x80):
                n=2
                if op==0x80 or (op==0x40 and self.c) or (op==0x50 and not self.c) or (op==0x70 and self.a):j=rel(v,2)
            elif op in (0x20,0x30):
                n=3
                if bool(self.bit(v))==(op==0x20):j=rel(w,3)
            elif op==0xa2:self.c=self.bit(v);n=2
            elif op==0x72:self.c|=self.bit(v);n=2
            elif op==0xb0:self.c&=1-self.bit(v);n=2
            elif op==0xd2:self.setbit(v,1);n=2
            elif op==0xe2:self.a=self.x.get((self.m[0xa0]<<8)|self.m[0],0)
            elif op==0xf2:
                address=(self.m[0xa0]<<8)|self.m[0];self.x[address]=self.a;self.writes.append((address,self.a))
            elif op==0x12:
                target=v*256+w
                if target==0x400:return 'internal0400'
                assert target==0x3815,hex(target)
                stack.append(pc+3);j=target
            elif op==0x22:
                if not stack:return 'RET'
                j=stack.pop()
            else:raise AssertionError((hex(pc),hex(op)))
            pc=j if j is not None else pc+n
        raise AssertionError('instruction budget')

def combine(base,correction):return max(0,min(255,base-correction+60))
counts={}
for base in range(256):
    for correction in range(256):
        c=CPU();c.m[5]=base;c.a=correction;c.run(0x3815)
        assert c.a==c.m[5]==combine(base,correction)
counts['3815_exhaustive_input_pairs']=65536

# Actual 37A1..37B9 gate with supplied DPTR context and incoming R5.
def postgate(r40,r3b,t11,t15,f0):
    c=CPU();c.dp=0x4333;c.data={0x433e:t11,0x4342:t15}
    c.m[0x40]=r40;c.m[0x3b]=r3b;c.m[5]=100;c.setbit(0xd5,f0)
    c.m[0xa0]=2;c.x[0x22c]=77
    c.run(0x37a1,stop=0x37b9)
    enabled=(r40>t11 or f0) and r3b>t15
    assert c.m[5]==(combine(100,77) if enabled else 100)
for threshold in range(256):
    for signal in range(256):
        for flag in (0,1):postgate(signal,1,threshold,0,flag)
        postgate(255,signal,0,threshold,0)
counts['postgate_load_and_flag_cases']=131072
counts['postgate_RAM3B_cases']=65536

# Pre-map 3766..378A: XDATA022A and XDATA0229 corrections.
def pregate(r40,r3b,t11,t12,t13):
    c=CPU();c.dp=0x4333;c.data={0x433e:t11,0x433f:t12,0x4340:t13}
    c.m[0x40]=r40;c.m[0x3b]=r3b;c.m[5]=100;c.m[0xa0]=2
    c.x={0x22a:70,0x229:80};c.run(0x3766,stop=0x378a)
    result=combine(100,70) if r40>t11 else 100
    if r3b<=t12 and r40<=t13:result=combine(result,80)
    assert c.m[5]==result
for threshold in range(256):
    for signal in range(256):
        pregate(signal,255,threshold,0,0)
        pregate(0,signal,255,threshold,255)
        pregate(signal,0,255,255,threshold)
counts['pregate_three_independent_comparisons']=196608
edges=(0,1,59,60,61,104,105,106,162,163,164,199,200,201,254,255)
for r40,r3b in itertools.product(edges,repeat=2):pregate(r40,r3b,105,163,200)
counts['pregate_original_combined_boundaries']=len(edges)**2

# 37CB..37EA: stop before unavailable 0400; verify index and absolute difference.
def extra_gate(bits,x44,r3c):
    c=CPU();c.m[2]=19;c.m[3]=87;c.m[0x3c]=r3c;c.x[0x44]=x44;c.m[0xa0]=2
    for bit,value in zip((0x45,0x41,0x3b,0x38),bits):c.setbit(bit,value)
    enabled=bits==(1,0,0,0)
    event=c.run(0x37cb,stop=0x37ed)
    if enabled:
        assert event=='internal0400' and c.m[3]==abs(x44-r3c)
        assert c.m[2]==(4 if x44>=r3c else 5) and c.m[0xa0]==0
    else:assert event=='stop' and (c.m[2],c.m[3])==(19,87)
for x44 in range(256):
    for r3c in range(256):extra_gate((1,0,0,0),x44,r3c)
for bits in itertools.product((0,1),repeat=4):
    for x44,r3c in ((0,0),(0,255),(255,0),(127,128)):extra_gate(bits,x44,r3c)
counts['extra_correction_index_cases']=65536+64

for bits in itertools.product((0,1),repeat=4):
    for r5 in range(256):
        for old in (0,123,255):
            c=CPU();c.m[5]=r5;c.m[0x56]=old;c.m[0x50]=old;c.m[0x51]=old;c.m[0x52]=old
            for bit,value in zip((0x39,0x3b,0x35,0x40),bits):c.setbit(bit,value)
            c.run(0x37ed)
            assert c.m[0x56]==(old if bits[0] else r5)
            assert c.m[0x50]==c.m[0x51]==(r5 if bits[3] else old)
            assert c.m[0x52]==(1 if bits[3] or (not bits[0] and bits[1] and not bits[2]) else old)
            assert c.bit(0x35)==(bits[2] or (not bits[0] and bits[1]))
            assert c.bit(0x25)==bits[3] and c.m[0xa0]==0
counts['final_RAM_write_cases']=16*256*3

for r7,r6,r4 in itertools.product((0,1,60,127,128,254,255),repeat=3):
    c=CPU();c.m[7]=r7;c.m[6]=r6;c.m[4]=r4;c.m[0xa0]=2;c.run(0x3b6b)
    assert c.writes==[(0x20,r7),(0x21,r6),(0x22,r4)] and c.m[0xa0]==0
counts['injection_candidate_external_write_cases']=343
assert BIN[0x3b19:0x3b23]==bytes.fromhex('12 05 4e ec 04 12 05 c8 fc 22')
RESULT={'status':'passed','input_sha256':SHA,'counts':counts,
 '3815_formula':'R5_out = A_out = clamp(R5_in - A_in + 60, 0, 255)',
 'neutral_correction_raw':60,
 'scope':'Bounded actual external bytecode paths with explicit incoming CPU/XDATA/DPTR context. Internal0400/054E/05C8 not executed. Physical units and full ECU reachability unverified.'}
if __name__=='__main__':print(json.dumps(RESULT,indent=2))

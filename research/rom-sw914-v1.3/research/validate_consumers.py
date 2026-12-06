"""Captured 104C prefix, 12EF consumer and external 3140 numeric-use tests."""
import argparse,json,random
from pathlib import Path
from mcs51_subset import CPU
from validate_rom import INTERNAL,EXTERNAL,digest

def shifted(value,budget,signed=False):
 if signed and budget&128:return value>>(256-budget),0
 amount=min(budget,24-value.bit_length()) if value else budget
 return value<<amount,budget-amount

def consumer_oracle(packed,exponent,calibration,ram08,ram09,ram0a,ram30,ram31,flag44,flag78):
 word=(((ram08+ram0a-calibration)&255)<<8)|ram09
 multiplier=128 if flag44 else ram30
 if not flag78:multiplier=(128-(ram31//2)+((multiplier*ram31)>>8))&255
 product=multiplier*word
 combined=((product>>8)*packed)>>8
 value,remainder=shifted(combined,(exponent+2)&255,True)
 return value,remainder,multiplier,word

def main():
 if not __debug__:raise SystemExit('Run without -O: assertions are required for validation')
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--internal',required=True,type=Path);p.add_argument('--external',required=True,type=Path);p.add_argument('--output',required=True,type=Path);a=p.parse_args()
 internal=a.internal.read_bytes();external=a.external.read_bytes()
 if digest(internal)!=INTERNAL or digest(external)!=EXTERNAL:raise SystemExit('Unsupported source hashes')
 code=bytearray(65536);code[:0xa000]=internal+external[0x2000:]+external[:0x2000]
 rng=random.Random(10412);counts={}
 # 104C copies XDATA43..4A to RAM2E..35, then bit73 gets indirect BE.bit2.
 for first in range(256):
  for be in range(256):
   c=CPU(code);c.put(0xa0,0x77);c.xdata[0x20:0x23]=bytes([0x12,0x34,0x56]);c.ram[0xbe]=be
   src=bytes([first,17,34,51,68,85,102,119]);c.xdata[0x43:0x4b]=src;c.run(0x104c,stop=0x217e)
   assert bytes(c.ram[0x2e:0x36])==bytes([(first&~8)|((be&4)<<1)])+src[1:]
   assert c.xreads==list(range(0x43,0x4b)) and not c.xwrites
   assert (c.get(0xa0),c.get(0x81))==(0,0x60)
 counts['104C_prefix']=65536
 print('104C prefix: PASS',flush=True)
 # 0562 multiplies two 16-bit words, retaining upper 24 bits of product.
 boundaries=(0,1,255,256,257,32767,32768,65534,65535)
 pairs=[(word,65535) for word in range(65536)]
 pairs += [(x,y) for x in boundaries for y in boundaries]
 pairs += [(rng.randrange(65536),rng.randrange(65536)) for _ in range(4096)]
 for x,y in pairs:
  c=CPU(code);c.wr(6,x&255);c.wr(7,x>>8);c.wr(5,0xa5);c.wr(1,y>>8);c.a=y&255;c.run(0x562)
  assert (c.r(7)<<16|c.r(6)<<8|c.r(5))==(x*y)>>8
 counts['0562_multiply']=len(pairs)
 print('0562 multiplication: PASS',flush=True)
 values=(0,1,2,127,128,255,256,257,65535,65536,0x7fffff,0x800000,0xfffffe,0xffffff)
 samples=[(v,k) for v in values for k in range(256)]+[(rng.randrange(1<<24),rng.randrange(256)) for _ in range(4096)]
 for v,k in samples:
  c=CPU(code);c.wr(5,v&255);c.wr(6,(v>>8)&255);c.wr(7,v>>16);c.a=k;c.run(0x5a7,limit=10000)
  assert ((c.r(7)<<16|c.r(6)<<8|c.r(5)),c.a)==shifted(v,k,True)
 counts['05A7_signed_shift']=len(samples)
 print('05A7 signed shift: PASS',flush=True)
 def check_consumer(packed,exponent,desc,flags,inputs,produced=None):
  c=CPU(code) if produced is None else produced
  c.put(0xa0,0);c.dptr=desc;c.xdata[0x20:0x23]=bytes([packed>>8,packed&255,exponent])
  r08,r09,r0a,r30,r31=inputs
  for addr,val in ((8,r08),(9,r09),(10,r0a),(0x30,r30),(0x31,r31),(0x2e,0x96)):c.ram[addr]=val
  c.bitput(0x44,flags[0]);c.bitput(0x78,flags[1]);c.bitput(0x2c,1)
  expected=consumer_oracle(packed,exponent,code[desc+0x1a],*inputs,*flags)
  c.xreads=[];c.xwrites=[];c.run(0x12ef,limit=10000)
  word=c.r(7)<<16|c.r(6)<<8|c.r(5);remainder=expected[1]
  assert (word,c.ram[0xd])==expected[:2]
  assert bytes(c.ram[0x57:0x5a])==bytes([word>>16,(word>>8)&255,remainder])
  assert c.bitget(0x2c)==0 and c.xreads==[0x20,0x21,0x22] and c.xwrites==[(0x2c,0x96)]
  assert c.dptr==desc and c.get(0x81)==0x60
  return c
 n=0
 for desc in (0x43ba,0x43f2):
  for flag44 in (0,1):
   for flag78 in (0,1):
    for exp in range(256):
     check_consumer(0xabcd,exp,desc,(flag44,flag78),(0x35,0x89,0x81,0xa7,0xd3));n+=1
 for _ in range(10000):
  check_consumer(rng.randrange(65536),rng.randrange(256),rng.choice((0x43ba,0x43f2)),(rng.randrange(2),rng.randrange(2)),tuple(rng.randrange(256) for _ in range(5)));n+=1
 counts['12EF_consumer']=n
 print('12EF consumer: PASS',flush=True)
 # Execute actual producer helper AND writer, then pass the produced bytes to reader.
 for _ in range(512):
  c=CPU(code);c.a=rng.randrange(256);c.wr(6,rng.randrange(256));c.wr(7,rng.randrange(256));c.wr(4,rng.randrange(256));c.run(0x3b19);c.run(0x3b6b)
  assert c.xwrites==[(0x20,c.r(7)),(0x21,c.r(6)),(0x22,c.r(4))]
  packet=bytes(c.xdata[0x20:0x23]);check_consumer(packet[0]*256+packet[1],packet[2],0x43ba,(0,0),(0x35,0x89,0x81,0xa7,0xd3),c)
 counts['producer_writer_consumer']=512
 # 3140 is one caller path, ending before subsequent control at 314C.
 samples=[(x,y,k) for x in boundaries for y in boundaries for k in (0,1,7,23,255)]
 samples += [(rng.randrange(65536),rng.randrange(65536),rng.randrange(256)) for _ in range(4096)]
 for word,factor,k in samples:
  c=CPU(code);c.wr(7,word>>8);c.wr(6,word&255);c.ram[0x57:0x5a]=bytes([factor>>8,factor&255,k]);c.run(0x3140,stop=0x314c,limit=10000)
  assert ((c.r(7)<<16|c.r(6)<<8|c.r(5)),c.a)==shifted(word*factor>>8,k)
 counts['3140_downstream_use']=len(samples)
 assert digest(a.internal.read_bytes())==INTERNAL and digest(a.external.read_bytes())==EXTERNAL
 result={'status':'PASS','internal_sha256':INTERNAL,'external_sha256':EXTERNAL,'counts':counts,'descriptor_calibration_bytes':{f'{d+0x1a:04X}':code[d+0x1a] for d in (0x43ba,0x43f2)},'scope':'104C prefix only; 12EF and 3140 entered with controlled bank-0 context. 0562 and 05A7 mathematical tests. No scheduler, interrupts, peripherals, or physical timing validation.'}
 a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
if __name__=='__main__':main()

"""Continuous external 314C..3252 arithmetic with actual captured helpers."""
import argparse,json,random
from pathlib import Path
from mcs51_subset import CPU
from validate_rom import INTERNAL,EXTERNAL,digest
from validate_consumers import shifted

def expected(word,active,counter,mode,t1,t2,x1,x2,skip,negative,adjust1,adjust2,cap,double,offset,code):
 selected=bool(mode or t1<x1 or t2<x2)
 if active and counter<16:
  factor=code[0x4770+counter+16*selected]
  word=shifted(word*factor,2)[0]>>8
 if not skip:
  word=max(0,min(65535,word+(-adjust1 if negative else adjust1)))
  word=max(0,min(65535,word+(-1 if adjust2&128 else 1)*5*(adjust2&127)))
 word=max(word,25*cap)
 if double:word=min(65535,2*word)
 return 65535-min(65535,word+5*offset)

def main():
 if not __debug__:raise SystemExit('Run without -O: assertions are required for validation')
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--internal',required=True,type=Path);p.add_argument('--external',required=True,type=Path);p.add_argument('--output',required=True,type=Path);a=p.parse_args()
 i=a.internal.read_bytes();e=a.external.read_bytes()
 if digest(i)!=INTERNAL or digest(e)!=EXTERNAL:raise SystemExit('Unsupported source hashes')
 code=bytearray(65536);code[:0xa000]=i+e[0x2000:]+e[:0x2000];rng=random.Random(314325)
 def check(word,active,counter,mode,t1,t2,x1,x2,skip,negative,adjust1,adjust2,cap,double,offset,sideflags,limit1,limit2):
  c=CPU(code);c.dptr=0xa000;c.wr(6,word&255);c.wr(7,word>>8);c.wr(5,0xa5)
  code[0xa031:0xa036]=bytes([t1,t2,limit1,limit2,cap]);c.ram[0x46]=x1;c.ram[0x9f]=x2
  c.ram[0xbd]=0xa6|mode;c.ram[0x5a]=counter;c.ram[0x5e]=adjust1;c.ram[0x60]=adjust2;c.ram[0x6c]=offset;c.ram[0xb5]=64*double
  for bit,value in [(0x3a,active),(0x41,skip),(0x51,negative),(0x31,sideflags&1),(0x32,sideflags&2),(0x39,sideflags&4),(0x36,sideflags&8)]:c.bitput(bit,value)
  c.ram[0x6f]=17;c.ram[0x70]=23
  c.run(0x314c,stop=0x3252)
  oracle=expected(word,active,counter,mode,t1,t2,x1,x2,skip,negative,adjust1,adjust2,cap,double,offset,code)
  assert (c.ram[0x5b]*256+c.ram[0x5c])==oracle,(word,active,counter,mode,skip,negative,adjust1,adjust2,cap,double,offset,c.ram[0x5b]*256+c.ram[0x5c],oracle)
  assert (c.dptr,c.get(0x81))==(0xa000,0x60)
  assert c.bitget(0x29)==1 and c.bitget(0x5c)==double
  assert not c.xreads and not c.xwrites
  # State side effects independently checked after arithmetic.
  selected=bool(mode or t1<x1 or t2<x2) if active else False
  assert c.ram[0xbd]==(0xa6|selected)
  threshold=min(127,limit1 if selected else limit2)
  exceeded=active and threshold<counter
  assert c.bitget(0x3a)==int(bool(active and not(counter>=16 and exceeded)))
  if exceeded and sideflags&8:assert c.bitget(0x36)==0 and c.ram[0x52]==1
  if skip or sideflags&1 and not sideflags&4:
   newcounter=128 if counter&128 else counter+1
  elif sideflags&1:
   newcounter=counter;assert c.ram[0x6f]==0 and c.ram[0x70]==0 and c.bitget(0x39)==0
  elif sideflags&2:newcounter=1 if counter==0 else counter
  else:newcounter=counter
  assert c.ram[0x5a]==newcounter,(counter,skip,sideflags,c.ram[0x5a],newcounter)
 cases=0
 # All flag combinations with counter thresholds and word boundaries.
 for flags in range(32):
  active,mode,skip,negative,double=[(flags>>n)&1 for n in range(5)]
  for counter in (0,1,15,16,127,128,255):
   for word in (0,1,255,256,6375,32767,65534,65535):
    check(word,active,counter,mode,100,150,100,151,skip,negative,255,255,255,double,255,flags&15,15,16);cases+=1
 # Every raw adjustment byte and limit coefficient with boundary input values.
 for value in range(256):
  for word in (0,1,255,256,65534,65535):
   for negative in (0,1):
    check(word,0,0,0,0,0,0,0,0,negative,value,value,value,value&1,value,0,127,127);cases+=1
 for _ in range(12000):
  v=[rng.randrange(256) for _ in range(13)]
  check(rng.randrange(65536),rng.randrange(2),v[0],rng.randrange(2),*v[1:5],rng.randrange(2),rng.randrange(2),v[5],v[6],v[7],rng.randrange(2),v[8],v[9]&15,v[10],v[11]);cases+=1
 result={'status':'PASS','internal_sha256':INTERNAL,'external_sha256':EXTERNAL,'continuous_path':'314C -> 3252 (stop before instruction at 3252)','cases':cases,'source_table':'CODE4770..478F, original external bytes','synthetic_descriptor':'A000; controlled threshold bytes at offsets31..35','scope':'Actual continuous path including helpers and trampolines, bank 0, controlled state; numeric and selected side-effect oracle. No interrupts or physical timing.'}
 a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
if __name__=='__main__':main()

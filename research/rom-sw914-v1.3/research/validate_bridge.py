"""Continuous 3140..3252 use of published RAM57..59 plus corrections."""
import argparse,json,random
from pathlib import Path
from mcs51_subset import CPU
from validate_rom import INTERNAL,EXTERNAL,digest
from validate_consumers import shifted
from validate_correction_path import expected

def main():
 if not __debug__:raise SystemExit('Run without -O: assertions are required for validation')
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--internal',required=True,type=Path);p.add_argument('--external',required=True,type=Path);p.add_argument('--output',required=True,type=Path);a=p.parse_args()
 i=a.internal.read_bytes();e=a.external.read_bytes()
 if digest(i)!=INTERNAL or digest(e)!=EXTERNAL:raise SystemExit('Unsupported source hashes')
 code=bytearray(65536);code[:0xa000]=i+e[0x2000:]+e[:0x2000];rng=random.Random(31403252)
 samples=[(w,f,k) for w in (0,1,255,256,32767,65535) for f in (0,1,255,256,32767,65535) for k in (0,1,7,23,127,255)]
 samples += [(rng.randrange(65536),rng.randrange(65536),rng.randrange(256)) for _ in range(12000)]
 for w,f,k in samples:
  c=CPU(code);c.dptr=0xa000;c.wr(6,w&255);c.wr(7,w>>8);c.ram[0x57:0x5a]=bytes([f>>8,f&255,k])
  t1,t2,x1,x2,limit1,limit2,counter,adj1,adj2,cap,offset=[rng.randrange(256) for _ in range(11)]
  active,mode,skip,negative,double=[rng.randrange(2) for _ in range(5)]
  code[0xa031:0xa036]=bytes([t1,t2,limit1,limit2,cap]);c.ram[0x46]=x1;c.ram[0x9f]=x2
  c.ram[0xbd]=0xa6|mode;c.ram[0x5a]=counter;c.ram[0x5e]=adj1;c.ram[0x60]=adj2;c.ram[0x6c]=offset;c.ram[0xb5]=64*double
  for bit,v in [(0x3a,active),(0x41,skip),(0x51,negative),(0x31,rng.randrange(2)),(0x32,rng.randrange(2)),(0x39,rng.randrange(2)),(0x36,rng.randrange(2))]:c.bitput(bit,v)
  c.ram[0x6f]=17;c.ram[0x70]=23
  initialword=shifted((w*f)>>8,k)[0]>>8
  oracle=expected(initialword,active,counter,mode,t1,t2,x1,x2,skip,negative,adj1,adj2,cap,double,offset,code)
  c.run(0x3140,stop=0x3252)
  assert (c.ram[0x5b]*256+c.ram[0x5c])==oracle
  assert (c.dptr,c.get(0x81))==(0xa000,0x60) and not c.xreads and not c.xwrites
 result={'status':'PASS','internal_sha256':INTERNAL,'external_sha256':EXTERNAL,'continuous_path':'3140 -> 3252','cases':len(samples),'oracle':'Previously independently validated 0562/05C8 math composed with correction-path oracle','scope':'Controlled bank-0 context, synthetic descriptor thresholds, actual ROM instructions and original correction table. No scheduler, interrupts or physical timing.'}
 a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
if __name__=='__main__':main()

"""Local numeric contracts at 323B and SFR addition fragments; no peripherals."""
import argparse,json,random
from pathlib import Path
from mcs51_subset import CPU
from validate_rom import INTERNAL,EXTERNAL,digest

def main():
 if not __debug__:raise SystemExit('Run without -O: assertions are required for validation')
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--internal',required=True,type=Path);p.add_argument('--external',required=True,type=Path);p.add_argument('--output',required=True,type=Path);a=p.parse_args()
 i=a.internal.read_bytes();e=a.external.read_bytes()
 if digest(i)!=INTERNAL or digest(e)!=EXTERNAL:raise SystemExit('Unsupported source hashes')
 code=bytearray(65536);code[:0xa000]=i+e[0x2000:]+e[:0x2000]
 rng=random.Random(323);cases=[(v,k) for v in (0,1,255,256,32767,65534,65535) for k in range(256)]
 for k in range(256):
  edge=65535-5*k
  cases.extend((v,k) for v in (max(0,edge-1),edge,min(65535,edge+1)))
 cases.extend((rng.randrange(65536),rng.randrange(256)) for _ in range(10000))
 for value,k in cases:
  c=CPU(code);c.wr(6,value&255);c.wr(7,value>>8);c.ram[0x6c]=k;c.run(0x323b,stop=0x3252)
  assert (c.ram[0x5b]*256+c.ram[0x5c])==65535-min(65535,value+5*k)
 counts={'323B_complement_and_saturation':len(cases)}
 # SFR values are plain storage here; do not model free-running counters.
 n=0
 for entry,end,low,high in ((0x244e,0x245c,0xc6,0xc7),(0x2489,0x2497,0xc4,0xc5),(0x24d5,0x24e3,0xc6,0xc7)):
  for current in range(65536):
   # Rotate through four offset cases while exhausting current word.
   offset=(0,1,0x8000,0xffff)[current&3];stored=offset^65535
   c=CPU(code);c.ram[0x5b]=stored>>8;c.ram[0x5c]=stored&255;c.put(low,current&255);c.put(high,current>>8);c.c=current&1
   c.run(entry,stop=end)
   assert c.get(high)*256+c.get(low)==(current+offset)&65535
   n+=1
 counts['SFR_word_addition_fragments']=n
 result={'status':'PASS','internal_sha256':INTERNAL,'external_sha256':EXTERNAL,'counts':counts,'scope':'Isolated 323B transform and three SFR addition fragments. SFRs are storage, not running counters. No claim that all these fragments execute consecutively or describe physical time units.'}
 a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
if __name__=='__main__':main()

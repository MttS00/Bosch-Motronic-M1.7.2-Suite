"""Join actual SW914 external selection with captured internal 0400 dispatch."""
import argparse,json
from pathlib import Path
from mcs51_subset import CPU
from validate_rom import INTERNAL,EXTERNAL,digest

def expected(ba,family):
 if family=='injection_candidate':
  if ba&16:return (0x4135,1) if ba&2 else (0x4133,0)
  if not ba&8 and ba&4:return (0x413b,4) if ba&2 else (0x4139,3)
  return 0x4137,2
 if ba&16 or (not ba&8 and ba&4):return (0x413f,1) if ba&2 else (0x413d,0)
 return 0x4141,2

def main():
 if not __debug__:raise SystemExit("Run without -O: assertions are required for validation")
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--internal',required=True,type=Path);p.add_argument('--external',required=True,type=Path);p.add_argument('--output',required=True,type=Path);a=p.parse_args()
 internal=a.internal.read_bytes();external=a.external.read_bytes()
 if digest(internal)!=INTERNAL or digest(external)!=EXTERNAL:raise SystemExit('Unsupported source hashes')
 code=bytearray(65536);code[:0xa000]=internal+external[0x2000:]+external[:0x2000]
 families=[('injection_candidate',0x7812,0x3b5a,0x3b65,104,[(0x56e0,0x574b),(0x57a9,0x5814),(0x5872,0x58dd),(0x593b,0x59a6),(0x5a04,0x5a6f)]),('spark_candidate',0x7772,0x378d,0x379b,80,[(0x5acd,0x5b7a),(0x5bf4,0x5ca1),(0x5d1b,0x5dc8)])]
 full=0;split_count=0;associations=set()
 for family,entry,split,call,threshold,pairs in families:
  for ba in range(256):
   setup=CPU(code);setup.ram[0xba]=ba;setup.run(0x787a);descriptor=setup.dptr
   assert descriptor==(0x4347 if ba&2 else 0x4333)
   setup.run(entry);sel=setup.ram[0x75]*256+setup.ram[0x76];expectsel,pair=expected(ba,family)
   assert sel==expectsel and setup.dptr==descriptor
   assert setup.ram[0x73]*256+setup.ram[0x74]==0x4698
   for value in range(256):
    c=CPU(code);c.dptr=descriptor;c.ram[0x40]=value;c.run(split,stop=call)
    assert c.r(2)==int(value<=threshold);split_count+=1
   for value in (threshold,threshold+1):
    c=CPU(code);c.ram[:]=setup.ram;c.dptr=descriptor;c.ram[0x40]=value;c.ram[0x3b]=100;c.run(split,stop=call)
    index=c.r(2);h=pairs[pair][index];selector=code[sel+index];pointer=0x4698+(selector&254)
    c.reads=[];c.run(0x400)
    assert c.r(2)==index+1 and c.dptr==descriptor
    assert c.reads[:3]==[sel+index,pointer,pointer+1]
    assert c.reads[3]==h and selector&1
    associations.add((family,sel,index,h));full+=1
 result={'status':'PASS','internal_sha256':INTERNAL,'external_sha256':EXTERNAL,'external_split_cases':split_count,'joined_dispatch_cases':full,'unique_associations':len(associations),'associations':[{'family':f,'selector_list':f'{s:04X}','index':i,'header':f'{h:04X}'} for f,s,i,h in sorted(associations)],'scope':'Actual external setup/selection/split plus captured dispatch; controlled RAM3B/RAM40 and bank 0. No intervening scheduler/interrupt execution, no physical-unit attribution.'}
 a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
if __name__=='__main__':main()

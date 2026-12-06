"""Read-only validation against exact captured SW914 images. Standard Python."""
import argparse,bisect,hashlib,json,random
from pathlib import Path
from mcs51_subset import CPU
INTERNAL='7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62'
EXTERNAL='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'
def digest(b):return hashlib.sha256(b).hexdigest()
def lerp(lo,hi,x,w):
    if not w:return lo
    delta=(2*abs(hi-lo)*x+w)//(2*w)
    return lo+delta if hi>=lo else lo-delta

def main():
 if not __debug__:raise SystemExit("Run without -O: assertions are required for validation")
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--internal',required=True,type=Path);p.add_argument('--external',required=True,type=Path);p.add_argument('--output',required=True,type=Path);args=p.parse_args()
 internal=args.internal.read_bytes();external=args.external.read_bytes()
 if len(internal)!=8192 or digest(internal)!=INTERNAL:raise SystemExit('Unsupported internal ROM hash/size')
 if len(external)!=32768 or digest(external)!=EXTERNAL:raise SystemExit('Unsupported external EPROM hash/size')
 code=bytearray(65536);code[:0xa000]=internal+external[0x2000:]+external[:0x2000]
 audit=json.loads((Path(__file__).resolve().parents[1]/'data/axis_audit_v9.json').read_text())['axes']
 counts={};n=0
 for r in audit:
  h=int(r['axis_header'],16);points=r['points']
  for signal in range(256):
   c=CPU(code);c.dptr=h;c.ram[code[h]]=signal;c.run(0x46a)
   idx=max(0,min(len(points)-1,bisect.bisect_right(points,signal)-1))
   assert (c.r(1),c.r(2),c.dptr)==(idx+1,len(points),h+2+len(points))
   if points[0]<=signal<points[-1]:assert (c.r(0),c.r(3))==(signal-points[idx],points[idx+1]-points[idx])
   else:assert c.r(3)==0
   n+=1
 counts['axis_decoder']=n
 print('Axis decoder:',n,'PASS',flush=True)
 # Synthetic cells live outside the supplied image. Full instruction execution.
 def interp(lo,hi,width,x):
  code[0xa000:0xa002]=bytes([lo,hi]);c=CPU(code);c.dptr=0xa000;c.wr(1,1);c.wr(0,x);c.wr(3,width);c.run(0x493)
  assert c.a==lerp(lo,hi,x,width),(lo,hi,width,x,c.a,lerp(lo,hi,x,width))
 n=0
 # All endpoint pairs at the largest observed interval, midpoint.
 for lo in range(256):
  for hi in range(256):interp(lo,hi,118,59);n+=1
 widths=sorted({w for r in audit for w in r['steps'][:-1]})
 endpoints=[(0,255),(255,0),(0,1),(1,0),(100,101),(101,100),(17,240),(240,17),(0,0),(255,255)]
 for w in widths:
  for x in range(w):
   for lo,hi in endpoints:interp(lo,hi,w,x);n+=1
 for lo in range(256):interp(lo,255-lo,0,0);n+=1
 counts['interpolation']=n
 print('Interpolation:',n,'PASS',flush=True)
 # Existing data: execute full 0400 on each audited map with constructed valid
 # selector context. Compare to independent clamped sequential interpolation.
 grouped={}
 for r in audit:grouped.setdefault(r['table_header'],[]).append(r)
 def location(points,value):
  i=max(0,min(len(points)-1,bisect.bisect_right(points,value)-1))
  if value<points[0] or i==len(points)-1:return i,0,0
  return i,value-points[i],points[i+1]-points[i]
 def expected(rows,vals):
  header=int(rows[0]['axis_header'],16);data=header+sum(2+r['count'] for r in rows)
  if len(rows)==1:
   i,x,w=location(rows[0]['points'],vals[0]);return lerp(code[data+i],code[data+i+1] if w else code[data+i],x,w)
  y,ry,wy=location(rows[0]['points'],vals[0]);x,rx,wx=location(rows[1]['points'],vals[1]);cols=rows[1]['count']
  def row(k):
   addr=data+k*cols+x;return lerp(code[addr],code[addr+1] if wx else code[addr],rx,wx)
  return lerp(row(y),row(y+1) if wy else row(y),ry,wy)
 n=0
 for header,rows in grouped.items():
  h=int(header,16);code[0xa100:0xa102]=h.to_bytes(2,'big');code[0xa200]=int(len(rows)==2)
  values=[0,1,63,104,127,128,175,254,255]
  samples=[(x,) for x in range(256)] if len(rows)==1 else [(x,y) for x in values for y in values]
  for vals in samples:
   c=CPU(code);c.ram[0x73:0x77]=bytes([0xa1,0,0xa2,0]);c.wr(2,0);c.b=0xa5;c.dptr=0x4567;c.put(0xd0,0xc4)
   for r,value in zip(rows,vals):c.ram[int(r['selector_byte'],16)]=value
   # If selectors alias, effective values reflect final RAM assignment.
   actualvals=[c.ram[int(r['selector_byte'],16)] for r in rows]
   c.run(0x400)
   assert c.a==expected(rows,actualvals),(header,actualvals,c.a,expected(rows,actualvals))
   assert (c.r(2),c.b,c.dptr,c.get(0x81),c.get(0xd0)&254)==(1,0xa5,0x4567,0x60,0xc4)
   assert c.bitget(0x4b)==0
   n+=1
 counts['full_dispatch_actual_tables']=n
 # FF sentinel returns FF, sets bit4B, increments caller-bank R2, restores context.
 for psw in (0,0x80,0x44,0xc4):
  for index in (0,1,254,255):
   code[0xa200+index]=255;c=CPU(code);c.put(0xd0,psw);c.ram[0x75:0x77]=bytes([0xa2,0]);c.wr(2,index);c.dptr=0x1234;c.b=0x67;c.run(0x400)
   assert (c.a,c.r(2),c.bitget(0x4b),c.dptr,c.b,c.get(0xd0)&254,c.get(0x81))==(255,(index+1)&255,1,0x1234,0x67,psw,0x60)
 counts['sentinel']=16
 print('Full dispatch:',n,'PASS; sentinel: 16 PASS',flush=True)
 # Majority helper: bank 0 means indirect 2..4 are also active R2..R4.
 # No majority falls back to caller R5. R6 = 1 for exactly one equal pair,
 # 3 for all equal, 0 for no equal pairs.
 rng=random.Random(914);triples=[(x,x,x) for x in range(256)]
 triples += [(x,x,y) for x in range(256) for y in (0,127,255) if x!=y]
 triples += [(x,y,x) for x in range(256) for y in (0,127,255) if x!=y]
 triples += [(y,x,x) for x in range(256) for y in (0,127,255) if x!=y]
 triples += [tuple(rng.sample(range(256),3)) for _ in range(4096)]
 for values in triples:
  code[0xa300:0xa303]=bytes(values);c=CPU(code);c.dptr=0xa300;c.wr(0,0xba);c.wr(5,0x5a);c.run(0xb92)
  a,b,d=values;pairs=int(a==b)+int(b==d)+int(d==a);out=a if a==b or a==d else b if b==d else 0x5a
  assert (c.a,c.r(6),c.r(0),c.dptr)==(out,pairs,0xba,0xa303)
 counts['majority_helper_bank0']=len(triples)
 # 054E: A * input R7:R6 -> R7:R6:R5; input B preserved, returned A=B.
 # Discover/validate register layout separately from physical interpretation.
 mul_cases=0
 for a in range(256):
  for word in (0,1,255,256,257,32767,32768,65534,65535):
   c=CPU(code);c.a=a;c.b=0xa7;c.wr(6,word&255);c.wr(7,word>>8);c.run(0x54e)
   product=a*word
   assert (c.r(5),c.r(6),c.r(7),c.a,c.b)==(product&255,(product>>8)&255,(product>>16)&255,0xa7,0xa7)
   mul_cases+=1
 counts['multiply_054E']=mul_cases
 # 05C8 is a tail entry into the bounded LEFT SHIFT at 05B8, not 05CB.
 shift_cases=0
 samples=[(n,k) for n in (0,1,255,256,65535,65536,0x7fffff,0x800000,0xffffff) for k in range(256)]
 samples += [(rng.randrange(1<<24),rng.randrange(256)) for _ in range(4096)]
 for value,k in samples:
  c=CPU(code);c.a=k;c.wr(5,value&255);c.wr(6,(value>>8)&255);c.wr(7,value>>16);c.run(0x5c8,limit=10000)
  shift=min(k,24-value.bit_length()) if value else k
  assert (c.r(7)*65536+c.r(6)*256+c.r(5),c.a)==(value<<shift,k-shift)
  shift_cases+=1
 counts['bounded_shift_05C8']=shift_cases
 composed=0
 for a in range(256):
  for word in (0,1,255,256,65535):
   for exponent in (0,7,15,23,255):
    c=CPU(code);c.a=a;c.b=0xa7;c.wr(4,exponent);c.wr(6,word&255);c.wr(7,word>>8);c.run(0x3b19,limit=10000)
    product=a*word;k=(exponent+1)&255;shift=min(k,24-product.bit_length()) if product else k
    assert (c.r(7)*65536+c.r(6)*256+c.r(5),c.r(4),c.a,c.b)==(product<<shift,k-shift,k-shift,0xa7)
    composed+=1
 counts['external_3B19_composition']=composed
 print('Multiply, bounded shift, external composition: PASS',flush=True)
 stored=int.from_bytes(external[0x1f00:0x1f02],'big');checksum=(sum(internal)+sum(external[:0x1f00])+sum(external[0x2000:]))&65535
 assert checksum==stored
 assert digest(args.internal.read_bytes())==INTERNAL and digest(args.external.read_bytes())==EXTERNAL
 result={'status':'PASS','internal_sha256':INTERNAL,'external_sha256':EXTERNAL,'counts':counts,'axis_instances':len(audit),'map_instances':len(grouped),'tested_interval_widths':widths,'checksum':f'{checksum:04X}','model':'Limited MCS-51 interpreter; no interrupts/peripherals/timing. Dispatch entered from register bank 0. Physical units not established.'}
 args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
if __name__=='__main__':main()

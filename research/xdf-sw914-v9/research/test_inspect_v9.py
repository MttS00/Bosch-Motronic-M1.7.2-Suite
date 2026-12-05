"""Regression tests for the read-only comparison tool, using deliberately changed bytes."""
import argparse,json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from inspect_sw914 import inspect
p=argparse.ArgumentParser();p.add_argument('--bin',type=Path,required=True);p.add_argument('--package',type=Path,required=True);a=p.parse_args()
original=a.bin.read_bytes(); count=0
r=inspect(original,original,a.package);assert r['profile_supported'] and r['checksum_valid'] and r['changed_bytes']==0 and not r['warnings'];count+=1
for base in (0x4974,0x4a12,0x4ab0):
 for idx in (0,1,156,157):
  b=bytearray(original);b[base+idx]^=1;r=inspect(b,original,a.package)
  assert r['profile_supported'] and not r['checksum_valid'] and not r['direct_curves_equal']
  assert len(r['changed_definitions'])==1 and not r['changes_outside_definitions'];count+=1
for addr in (0,0x3b50,0x7a18):
 b=bytearray(original);b[addr]^=1;r=inspect(b,original,a.package)
 assert not r['profile_supported'] and r['checksum_valid'] is None;count+=1
b=bytearray(original);b[0x4974]^=1
s=(sum(b[:0x1f00])+sum(b[0x2000:])+0xb51f)&65535;b[0x1f00:0x1f02]=s.to_bytes(2,'big')
r=inspect(b,original,a.package);assert r['checksum_valid'] and r['changed_definitions'];count+=1
records=json.loads((a.package/'ADDRESS_AUDIT.json').read_text())['records'];h=next(r for r in records if r['header']=='56E0')
b=bytearray(original);b[int(h['data'],16)]^=1;r=inspect(b,original,a.package);assert not r['map_boundaries'][0]['boundary_cells_equal'] and not r['map_variants'][0]['regions_equal'];count+=1
b=bytearray(original);b[int(h['header'],16)]^=1;r=inspect(b,original,a.package);assert not r['map_boundaries'][0]['original_axes_unchanged'];count+=1
for bad in (b'',original[:-1],original*2):
 try: inspect(bad,original,a.package)
 except ValueError: pass
 else: raise AssertionError('wrong length accepted')
 count+=1
try: inspect(original,bytes(32768),a.package)
except ValueError: pass
else: raise AssertionError('wrong reference accepted')
count+=1
print(json.dumps({'status':'passed','cases':count}))

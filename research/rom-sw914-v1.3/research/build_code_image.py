"""Build a private 40 KiB CODE analysis image. This is NOT a flash image."""
import argparse
from pathlib import Path
from validate_rom import INTERNAL,EXTERNAL,digest
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--internal',required=True,type=Path);p.add_argument('--external',required=True,type=Path);p.add_argument('--output',required=True,type=Path)
a=p.parse_args();i=a.internal.read_bytes();e=a.external.read_bytes()
if digest(i)!=INTERNAL or digest(e)!=EXTERNAL:raise SystemExit('Unsupported source hashes')
combined=i+e[0x2000:]+e[:0x2000]
assert len(combined)==0xa000
with a.output.open('xb') as f:f.write(combined)
print('Analysis only; not for flashing. Size:',len(combined),'SHA-256:',digest(combined))

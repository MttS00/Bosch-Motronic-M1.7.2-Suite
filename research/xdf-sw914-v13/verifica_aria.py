"""Verifica coppia B3/B4 e scorrimento nel campo saturo del canale LMM."""
from hashlib import sha256
from pathlib import Path
import sys
import csv
from mcs51_subset import CPU
code=Path(sys.argv[1]).read_bytes()
if sha256(code).hexdigest() != '16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a':
    raise ValueError('Richiesto CODE SW914 verificato')
c=CPU(code)
for coarse in range(256):
    for fraction in range(256):
        c.wr(7,coarse)
        c.wr(6,fraction)
        c.wr(5,0)
        c.run(0x65a7,stop=0x65b8)
        if c.ram[0xb4]!=coarse or c.ram[0xb3]!=min(255,8*coarse+fraction//32):
            raise ValueError((coarse,fraction))
print('65536 combinazioni verificate al punto di pubblicazione 65A7')
for filename in sys.argv[2:]:
    n=sat=0
    with open(filename,encoding='utf-8-sig') as file:
        for r in csv.DictReader(file,delimiter=';'):
            if r['job']!='STATUS_LMM' or r['raw_status']!='CAPTURED':
                continue
            fine,coarse=bytes.fromhex(r['raw_response_hex'])[3:5]
            if fine==0:continue
            if fine==255:
                if coarse<31:raise ValueError((fine,coarse))
                sat+=1
                print('saturazione',Path(filename).name,r['cycle'],fine,coarse)
            elif fine//8!=coarse:raise ValueError((fine,coarse))
            else:n+=1
    print(Path(filename).name,n,'coppie attive non sature,',sat,'sature')

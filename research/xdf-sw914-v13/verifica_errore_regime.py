"""Verifica dell'asse di scarto di regime utilizzato da sei curve SW914."""
from hashlib import sha256
from pathlib import Path
import sys
from mcs51_subset import CPU
code = Path(sys.argv[1]).read_bytes()
if sha256(code).hexdigest() != '16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a':
    raise ValueError('Richiesto CODE SW914 verificato')
counts={}
for flags,headers in ((0,(0x5413,0x541d,0x5427)),(2,(0x5459,0x5463,0x546d))):
    for signed in range(-255,256):
        c=CPU(code)
        c.ram[0xba]=flags
        c.run(0x7956)
        c.ram[0x2f]=max(0,signed)
        c.ram[0x3c]=max(0,-signed)
        c.bitput(0x40,1)
        c.ram[0x31]=128
        c.run(0x111e,stop=0x11ac)
        header=headers[int(signed<0)]
        if c.r(3)!=abs(signed) or header not in c.reads or c.bitget(0x4c)!=(signed<0):
            raise ValueError((flags,signed,header))
        counts[hex(header)]=counts.get(hex(header),0)+1
        if signed>=0:
            c.run(0x11ac,stop=0x11ed)
            if c.r(3)!=signed or headers[2] not in c.reads:
                raise ValueError((flags,signed,headers[2]))
            counts[hex(headers[2])]=counts.get(hex(headers[2]),0)+1
print(counts)

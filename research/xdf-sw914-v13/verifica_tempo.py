"""Verifica selezione 4BAA, interpolazione e contributo al compare su SW914."""
from hashlib import sha256
from pathlib import Path
import sys
from mcs51_subset import CPU

code = Path(sys.argv[1]).read_bytes()
if sha256(code).hexdigest() != '16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a':
    raise ValueError('Richiesto CODE SW914 verificato')
points = [103,176,206,235]
cells = [250,85,53,45]

def expected(x):
    for (lo,hi,a,b) in zip(points,points[1:],cells,cells[1:]):
        if x < lo:
            return a
        if x <= hi:
            return a - (2*(a-b)*(x-lo)+(hi-lo))//(2*(hi-lo))
    return cells[-1]

count = 0
for flags in range(0,32):
    for raw in range(256):
        cpu = CPU(code)
        cpu.ram[0xba] = flags
        cpu.ram[0x36] = raw
        cpu.ram[0x3d:0x3f] = bytes([160,5])
        cpu.run(0x6f2e,stop=0x6f71)
        value = expected(raw)
        if cpu.ram[0x6c]!=value or 0x4baa not in cpu.reads:
            raise ValueError((flags,raw,value,cpu.ram[0x6c]))
        for word in (0,1000,65535-5*value,65535):
            cpu.wr(6,word&255)
            cpu.wr(7,word>>8)
            cpu.run(0x323b,stop=0x3252)
            result=65535-int.from_bytes(cpu.ram[0x5b:0x5d],"big")
            if result!=min(65535,word+5*value):
                raise ValueError((flags,raw,word,result))
        count+=1
print(count,"selezioni e interpolazioni verificate;",count*4,"controlli sul termine di compare")

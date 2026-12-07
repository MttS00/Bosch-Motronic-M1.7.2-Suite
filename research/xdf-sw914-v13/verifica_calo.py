"""Verifica della finestra di dieci aggiornamenti del produttore di RAM indiretta 9F."""
from hashlib import sha256
from pathlib import Path
import random
import sys
from mcs51_subset import CPU
code = Path(sys.argv[1]).read_bytes()
if sha256(code).hexdigest() != '16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a':
    raise ValueError('Richiesto CODE SW914 verificato')
rng=random.Random(914)
samples=[0]*10+[255]*10+[0]*10+[rng.randrange(256) for _ in range(4096)]
history=[0]*10
c=CPU(code)
for value in samples:
    c.ram[0x3c]=value
    c.run(0x64fe,stop=0x651a)
    expected=max(0,history.pop()-value)
    history.insert(0,value)
    if c.ram[0x9f]!=expected or list(c.xdata[0x39:0x43])!=history:
        raise ValueError((value,expected,c.ram[0x9f]))
for a in (0x4ed3,0x4ef5):
    if code[a:a+6]!=bytes.fromhex('9f 04 06 15 0f d3'):
        raise ValueError(f'Header {a:04X}')
print(len(samples),'aggiornamenti consecutivi verificati')

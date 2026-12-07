"""Verifica dell'asse RAM30 specifico della tabella 5E58."""
from hashlib import sha256
from pathlib import Path
import sys
from mcs51_subset import CPU
code = Path(sys.argv[1]).read_bytes()
if sha256(code).hexdigest() != '16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a':
    raise ValueError('Richiesto CODE SW914 verificato')
checks=0
for flags in (0,2):
    for reference in (0,37,42,128,255):
        for adc in range(256):
            c=CPU(code)
            c.ram[0xba]=flags
            c.run(0x79e1)
            c.ram[0x2f]=adc
            c.ram[0x34]=reference
            c.ram[0x3b]=36
            c.run(0xd08,stop=0xd23)
            if c.ram[0x30]!=max(0,adc-reference) or 0x5e60 not in c.reads or c.xwrites[-1][0]!=0x14b:
                raise ValueError((flags,reference,adc))
            checks+=1
print(checks,"percorsi verificati da 0D08 attraverso 7127 fino alla lettura di 5E58/5E60 e alla pubblicazione")

"""Confronta letture ADS sovrapposte e modelli di periodo/carico. Passare CODE e uno o più CSV."""
import csv
from collections import defaultdict
from hashlib import sha256
from pathlib import Path
import sys
from mcs51_subset import CPU

code = Path(sys.argv[1]).read_bytes()
if sha256(code).hexdigest() != '16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a':
    raise ValueError('Richiesto CODE SW914 verificato')
cpu=CPU(code)
def encode(period):
    exponent=max(0,period.bit_length()-8)
    mantissa=(period+((1<<(exponent-1)) if exponent else 0))>>exponent
    return (exponent+1,128) if mantissa==256 else (exponent,mantissa)

def speed(exponent,mantissa):
    cpu.ram[0x3d:0x3f]=bytes([mantissa,exponent])
    cpu.run(0x64b1,stop=0x64fe)
    return cpu.ram[0x3c]

periods=defaultdict(list)
for delta in range(1,65536):
    periods[encode(15*delta)].append(delta)
lookup=defaultdict(list)
for (e,m),values in periods.items():
    lookup[speed(e,m),m].append((e,min(values),max(values)))

for filename in sys.argv[2:]:
    with open(filename,encoding='utf-8-sig') as file:
        rows=list(csv.DictReader(file,delimiter=';'))
    pairs={}
    for row in rows:
        if row['raw_status']!='CAPTURED':
            continue
        payload=bytes.fromhex(row['raw_payload_hex'])
        response=bytes.fromhex(row['raw_response_hex'])
        if payload!=response[3:] or len(payload)<2:
            raise ValueError(row['cycle'])
        key=(int(row['cycle']),row['job'].removeprefix('STATUS_'))
        pairs[key]=payload[:2]
    print(Path(filename).name)
    for left,right,index in [('UBATT','AN_LUFTTEMPERATUR',0),('AN_LUFTTEMPERATUR','MOTORTEMPERATUR',0),('MOTORTEMPERATUR','DKP_VOLT',1)]:
        comparisons=[p[1]==pairs[c,right][index] for (c,j),p in pairs.items() if j==left and p[0] and (c,right) in pairs]
        print(left,right,sum(comparisons),'/',len(comparisons))
    for (cycle,job),pair in pairs.items():
        if job=='MOTORDREHZAHL' and pair[0]:
            print('regime',cycle,pair.hex(),lookup[tuple(pair)])
            if pair[0]==255:
                print('esponenti compatibili senza vincolo 15*D, e=0..15:',[e for e in range(16) if speed(e,pair[1])==255])
        if job=='LAST' and pair[0]:
            low=max(256*pair[1],(4096*pair[0]+163)//164)
            high=min(6393,256*pair[1]+255,(4096*(pair[0]+1)-1)//164)
            if low>high:
                raise ValueError(('LAST incompatibile',cycle,pair.hex()))
            print('LAST',cycle,pair.hex(),low,high)

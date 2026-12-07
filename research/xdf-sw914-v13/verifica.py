"""Verifica offline sul CODE già ricomposto e sul CSV ADS del test a regimi stabili."""
import argparse
import bisect
import csv
import hashlib
from collections import Counter
from pathlib import Path
from mcs51_subset import CPU

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("code", type=Path)
    parser.add_argument("log", type=Path)
    args = parser.parse_args()
    code = args.code.read_bytes()
    if hashlib.sha256(code).hexdigest() != "16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a":
        raise ValueError("Immagine CODE diversa da SW914")
    steps = code[0x4b56:0x4b62]
    points = [256 - sum(steps[i:]) for i in range(len(steps))]
    cells = code[0x4b62:0x4b6e]
    expected = []
    for adc in range(256):
        x = 255 - adc
        i = bisect.bisect_right(points, x) - 1
        if i < 0:
            z = cells[0]
        elif i == len(points) - 1:
            z = cells[-1]
        else:
            width = points[i + 1] - points[i]
            z = cells[i] + (2*(cells[i+1]-cells[i])*(x-points[i])+width)//(2*width)
        expected.append(z)
    for adc in range(256):
        cpu = CPU(code)
        cpu.run(0x76f9)
        cpu.ram[0x37] = adc
        cpu.ram[0x38] = 255 - adc
        cpu.run(0x9cef)
        if (cpu.ram[0x37], cpu.ram[0x38], cpu.ram[0x7f]) != (expected[adc], expected[255-adc], expected[255-adc]):
            raise ValueError(f"Conversione inattesa per {adc}")
    print("Temperatura: 512 conversioni verificate, uscite distinte:",len(set(expected)))
    with args.log.open(encoding="utf-8-sig") as src:
        rows = list(csv.DictReader(src, delimiter=";"))
    for job in ("STATUS_AN_LUFTTEMPERATUR","STATUS_MOTORTEMPERATUR"):
        samples = Counter(int(r["raw_value_dec"]) for r in rows if r["job"]==job and r["raw_status"]=="CAPTURED" and int(r["cycle"])>=4)
        print(job, "ciclo >=4; raw, frequenza, possibili ingressi alla conversione")
        for raw, n in sorted(samples.items()):
            print(raw,n,[i for i,z in enumerate(expected) if z==raw])
    for job in ("STATUS_UBATT","STATUS_L_SONDE","STATUS_DKP_VOLT"):
        samples = Counter(int(r["raw_value_dec"]) for r in rows if r["job"]==job and r["raw_status"]=="CAPTURED" and int(r["cycle"])>=4)
        print(job, sorted(samples.items()))
if __name__=="__main__":
    main()

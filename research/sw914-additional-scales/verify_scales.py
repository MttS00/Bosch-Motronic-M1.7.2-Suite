"""Verify SW914 fragments against the combined internal ROM and EPROM code image."""
import argparse
import hashlib
from pathlib import Path
from mcs51_subset import CPU

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("code", type=Path)
args = parser.parse_args()
if not __debug__:
    parser.error("Eseguire senza -O per abilitare i controlli")
code = args.code.read_bytes()
if hashlib.sha256(code).hexdigest() != "16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a":
    parser.error("Immagine CODE diversa da quella verificata")

checks = {"coefficienti_4770_4780": 0, "coefficiente_9f45": 0, "correzione_anticipo": 0}
for index, coefficient in enumerate(code[0x4770:0x4790]):
    first_limited = ((1 << 22) + coefficient - 1) // coefficient
    for word in sorted({0, 1, 1000, 32767, 32768, 65535, first_limited-1, first_limited}):
        if not 0 <= word <= 65535:
            continue
        cpu = CPU(code)
        cpu.dptr = 0x4770
        cpu.a = index % 16
        cpu.bitput(0x70, index >= 16)
        cpu.wr(7, word >> 8)
        cpu.wr(6, word & 255)
        cpu.run(0x31a5, stop=0x31b3)
        product = word * coefficient
        expected = product // (64 if product < 1 << 22 else 128)
        assert cpu.r(7)*256 + cpu.r(6) == expected
        checks["coefficienti_4770_4780"] += 1

fixture = bytearray(code)
for coefficient in range(256):
    # La tripla sintetica concorde isola l'aritmetica dal voto di 0B92.
    fixture[0x9f45:0x9f48] = bytes([coefficient])*3
    for raw in range(256):
        cpu = CPU(fixture)
        cpu.ram[0x36] = raw
        cpu.run(0x7692, stop=0x76ab)
        # Il helper restituisce il coefficiente in A, prima di MUL AB.
        assert cpu.ram[0x36] == min(255, raw * coefficient // 128)
        checks["coefficiente_9f45"] += 1

for flags in (0x10, 0x12, 0x00):
    for load in (26, 80, 81, 104, 130, 200):
        for rpm_raw in (0, 18, 30, 65, 100, 145, 255):
            for base in (0, 64, 128, 192, 255):
                cpu = CPU(code)
                cpu.ram[0xba] = flags
                cpu.run(0x787a)
                cpu.run(0x7772)
                cpu.ram[0x40] = load
                cpu.ram[0x3b] = rpm_raw
                cpu.wr(5, base)
                cpu.run(0x378d, stop=0x379b)
                saved_index = cpu.r(2)
                cpu.run(0x400)
                interpolated = cpu.a
                cpu.wr(2, saved_index)
                cpu.bitput(0x41, 1)  # esclude la correzione addizionale a 37CB
                cpu.bitput(0x40, 1)  # abilita pubblicazione RAM50
                cpu.xdata[0x2c] = 60 # correzione opzionale neutra con P2=0
                cpu.run(0x379b, stop=0x3811)
                assert cpu.ram[0x50] == min(255, max(0, base + 60 - interpolated))
                checks["correzione_anticipo"] += 1
print(checks)
print("CODE 9F45–9F47:", code[0x9f45:0x9f48].hex(" "))

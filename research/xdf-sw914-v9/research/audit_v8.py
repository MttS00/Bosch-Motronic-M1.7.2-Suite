"""Audit the SW914 map pairs and execute isolated external instruction paths."""
import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--bin', required=True, type=Path)
parser.add_argument('--package', required=True, type=Path)
parser.add_argument('--sw591', required=True, type=Path)
args = parser.parse_args()
rom = args.bin.read_bytes()
digest = hashlib.sha256(rom).hexdigest()
assert digest == 'defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'
audit = json.loads((args.package / 'ADDRESS_AUDIT.json').read_text())
tables = {int(row['header'], 16): row for row in audit['records'] if row['kind'] == 'table'}


def region(header):
    row = tables[header]
    return rom[header:int(row['end'], 16)+1]


def matrix(header):
    row = tables[header]
    return rom[int(row['data'], 16):int(row['end'], 16)+1]


families = [
    ('injection', 104, 0x4133, [(0x56E0,0x574B),(0x57A9,0x5814),(0x5872,0x58DD),
                               (0x593B,0x59A6),(0x5A04,0x5A6F)]),
    ('spark', 80, 0x413D, [(0x5ACD,0x5B7A),(0x5BF4,0x5CA1),(0x5D1B,0x5DC8)]),
]
pairs = []
additional = []
for family, split, selector_base, group in families:
    for index, (high, low) in enumerate(group):
        selector = selector_base + 2*index
        addresses = []
        for offset, header in enumerate((high, low)):
            code = rom[selector + offset]
            assert code & 1
            pointer = 0x4698 + (code & 0xFE)
            assert int.from_bytes(rom[pointer:pointer+2], 'big') == header
            addresses.append(f'{pointer:04X}')
            assert region(header) == region(group[0][offset])
            if tables[header]['source_header'] is None:
                assert tables[header]['pointer_evidence'] == [['SW914 only', f'{pointer:04X}']]
                additional.append(f'{header:04X}')
        hi, lo = tables[high], tables[low]
        assert hi['axes'][0]['points'] == lo['axes'][0]['points']
        assert hi['axes'][1]['points'][0] == lo['axes'][1]['points'][-1] == split
        high_edge = matrix(high)[::hi['cols']]
        low_edge = matrix(low)[lo['cols']-1::lo['cols']]
        assert high_edge == low_edge and len(high_edge) == hi['rows'] == lo['rows']
        pairs.append({'family_candidate':family, 'variant':index+1, 'split_raw':split,
                      'selector_list':f'{selector:04X}', 'pointer_addresses':addresses,
                      'high_header':f'{high:04X}', 'low_header':f'{low:04X}',
                      'shared_cells':list(high_edge)})
assert len(additional) == 10 and sum(len(row['shared_cells']) for row in pairs) == 108

sw591 = args.sw591.read_bytes()
assert hashlib.sha256(sw591).hexdigest() == audit['source_sha256']
comparison = []
for header, entry in sorted(tables.items()):
    if entry['source_header'] is None:
        continue
    old_header = int(entry['source_header'], 16)
    axis_length = int(entry['data'], 16) - header
    axis_bytes = region(header)[:axis_length]
    cells = matrix(header)
    old_axes = sw591[old_header:old_header+axis_length]
    old_cells = sw591[old_header+axis_length:old_header+axis_length+len(cells)]
    assert len(old_axes) == axis_length and len(old_cells) == len(cells)
    axis_changes = sum(a != b for a, b in zip(old_axes, axis_bytes))
    cell_changes = sum(a != b for a, b in zip(old_cells, cells))
    comparison.append({'sw591_header':f'{old_header:04X}', 'sw914_header':f'{header:04X}',
                       'axis_bytes_changed':axis_changes, 'cells_changed':cell_changes})
assert Counter((bool(r['axis_bytes_changed']), bool(r['cells_changed'])) for r in comparison) == {
    (False, False):159, (False, True):7, (True, True):4}


class CPU:
    """8051 subset for the isolated update, saturation and timer-word paths."""
    def __init__(self):
        self.ram = bytearray(256)
        self.a = 0
        self.carry = 0
        self.dptr = 0
        self.table_byte = 0
        self.lookup_returns = iter(())
        self.xdata = bytearray(256)

    def run(self, pc, end):
        for _ in range(128):
            if pc == end:
                return
            offset = pc - 0x8000 if pc >= 0x8000 else pc
            op, value, third = rom[offset:offset+3]
            length = 1
            jump = None
            if op == 0x22:
                assert end is None
                return
            if op == 0xC3:
                self.carry = 0
            elif op == 0xE5:
                self.a = self.ram[value]
                length = 2
            elif op == 0xF5:
                self.ram[value] = self.a
                length = 2
            elif op == 0x74:
                self.a = value
                length = 2
            elif op == 0x85:
                self.ram[third] = self.ram[value]
                length = 3
            elif 0x88 <= op <= 0x8F:
                self.ram[value] = self.ram[op-0x88]
                length = 2
            elif op == 0x95:
                result = self.a - self.ram[value] - self.carry
                self.a, self.carry = result & 255, int(result < 0)
                length = 2
            elif op == 0x25:
                result = self.a + self.ram[value]
                self.a, self.carry = result & 255, result >> 8
                length = 2
            elif op == 0xF4:
                self.a ^= 255
            elif op == 0x04:
                self.a = (self.a + 1) & 255
            elif op == 0x14:
                self.a = (self.a - 1) & 255
            elif op in (0x78, 0x79, 0x7A):
                self.ram[op-0x78] = value
                length = 2
            elif op in (0x54, 0x44):
                self.a = self.a & value if op == 0x54 else self.a | value
                length = 2
            elif op == 0x97:
                result = self.a - self.ram[self.ram[1]] - self.carry
                self.a, self.carry = result & 255, int(result < 0)
            elif op == 0xE2:
                self.a = self.xdata[self.ram[0]]
            elif op == 0xF2:
                self.xdata[self.ram[0]] = self.a
            elif op == 0x12:
                assert (value, third) == (4, 0) and pc in (0x954C, 0x9554)
                self.a, self.carry = next(self.lookup_returns)
                length = 3
            elif op in (0x92, 0x30, 0x20):
                assert value in (0xD5, 0xF7, 0xE0)
                address, bit = value & 0xF8, 1 << (value & 7)
                if op == 0x92:
                    self.ram[address] = (self.ram[address] & ~bit) | (bit if self.carry else 0)
                    length = 2
                else:
                    length = 3
                    register = self.a if address == 0xE0 else self.ram[address]
                    if bool(register & bit) == (op == 0x20):
                        jump = third
            elif op == 0x70:
                length = 2
                if self.a:
                    jump = value
            elif op in (0x40, 0x50, 0x80):
                length = 2
                if op == 0x80 or bool(self.carry) == (op == 0x40):
                    jump = value
            elif op in (0xC5, 0xCB):
                address = value if op == 0xC5 else 3
                length = 2 if op == 0xC5 else 1
                self.a, self.ram[address] = self.ram[address], self.a
            elif op == 0x93:
                # Controlled calibration byte for the isolated step update.
                assert pc in (0x2BA8, 0x9543, 0x957D)
                self.a = self.table_byte if pc == 0x2BA8 else rom[self.dptr+self.a]
            elif op in (0xB5, 0xBB):
                length = 3
                lhs, rhs = (self.a, self.ram[value]) if op == 0xB5 else (self.ram[3], value)
                self.carry = int(lhs < rhs)
                if lhs != rhs:
                    jump = third
            elif op == 0xA4:
                product = self.a * self.ram[0xF0]
                self.a, self.ram[0xF0], self.carry = product & 255, product >> 8, 0
            elif op == 0xFC:
                self.ram[4] = self.a
            elif op == 0x33:
                self.a, self.carry = ((self.a << 1) | self.carry) & 255, self.a >> 7
            elif op == 0xDC:
                length = 2
                self.ram[4] = (self.ram[4]-1) & 255
                if self.ram[4]:
                    jump = value
            elif op == 0x63:
                length = 3
                self.ram[value] ^= third
            else:
                raise AssertionError((hex(pc), hex(op)))
            pc += length
            if jump is not None:
                pc += jump if jump < 128 else jump - 256
        raise AssertionError('Instruction limit exceeded')


def clip(value):
    return max(0, min(255, value))


def step_test(current, target, step):
    cpu = CPU()
    cpu.ram[0x51], cpu.ram[0x56] = current, target
    cpu.table_byte = step
    cpu.run(0x2B9B, 0x2BBC)
    expected = current + max(-step, min(step, target-current))
    assert cpu.ram[0x51] == expected


for current in range(256):
    for target in range(256):
        for step in (0, 1, 2, 7, 127, 128, 254, 255):
            step_test(current, target, step)
for current in (0, 1, 127, 128, 254, 255):
    for target in (0, 1, 127, 128, 254, 255):
        for step in range(256):
            step_test(current, target, step)

for start, end, address in ((0x2C4D,0x2C5F,0x10),(0x2C5F,0x2C71,0x7B)):
    for value in range(256):
        for delta in range(256):
            cpu = CPU()
            cpu.a, cpu.ram[address] = value, delta
            cpu.run(start, end)
            assert cpu.a == clip(value + (delta if delta < 128 else delta - 256))

for a in range(256):
    for r2 in range(256):
        for r3 in range(4):
            cpu = CPU()
            cpu.a, cpu.ram[2], cpu.ram[3] = a, r2, r3
            cpu.run(0x34AC, None)
            assert (cpu.ram[0xF0] << 8 | cpu.a) == 65535-min(65535, (a*r2) << r3)

assert rom[0x2D26:0x2D37].hex() == '1234acf54b85f04cee1234acf54d85f04e'
assert rom[0x2DAC:0x2DB2].hex() == '854b8a854c8c'
assert rom[0x2DBB:0x2DC1].hex() == '854d8a854e8c'
assert rom[0x3B19:0x3B23].hex() == '12054eec041205c8fc22'
assert rom[0x3B6B:0x3B79].hex() == '75a0007820eff208eef208ecf275'

# External descriptor and 0400 lookup slots. Execute the comparison with
# controlled return bytes and carry, leaving the internal helper unresolved.
assert rom[0x79AB:0x79BB].hex() == '9044fc7573467574d675754175764922'
assert rom[0x4149+15:0x4149+17].hex() == '1e20'
assert rom[0x46F4:0x46F8].hex() == '5fad5fbf'
reload = rom[0x44FC+0x0D]
assert reload == 20
gate = rom[0x44FC+0x0C]
assert gate == 144
for signal in range(256):
    cpu = CPU()
    cpu.dptr, cpu.ram[0x38] = 0x44FC, signal
    cpu.xdata[2] = 1
    cpu.lookup_returns = iter(((0,1),))
    cpu.run(0x9540, 0x957F)
    assert cpu.xdata[7] == int(signal > gate)
    assert cpu.xdata[2] == (reload if signal > gate else 1)
ram98_cases = 0
for first in (0, 1, 63, 127, 254, 255):
    for second in (0, 1, 63, 127, 254, 255):
        for sample in range(256):
            for carries in ((0,0),(0,1),(1,0),(1,1)):
                for flag in (0,1):
                    for remaining in (0,1,2,255):
                        cpu = CPU()
                        cpu.dptr = 0x44FC
                        cpu.ram[0x98] = sample
                        cpu.xdata[2], cpu.xdata[7] = remaining, 0xA6 | flag
                        cpu.lookup_returns = iter(zip((first, second), carries))
                        cpu.run(0x9548, 0x957F)
                        desired = int(not second-carries[1] < sample <= first-carries[0])
                        if desired == flag:
                            expected_flag, expected_count = flag, reload
                        elif remaining == 1:
                            expected_flag, expected_count = desired, reload
                        else:
                            expected_flag, expected_count = flag, (remaining - 1) & 255
                        assert cpu.xdata[7] == 0xA6 | expected_flag
                        assert cpu.xdata[2] == expected_count
                        ram98_cases += 1

result = {'status':'passed', 'sha256':digest, 'pairs':pairs, 'additional_headers':additional,
          'equal_seam_cells':108, 'step_cases':256**2*8+36*256,
          'signed_saturation_cases':2*256**2, 'timer_cases':4*256**2,
          'timer_tested_shift_range':[0,3],
          'ram98_cases':ram98_cases, 'ram98_counter_reload':reload,
          'ram98_gate_cases':256, 'ram98_gate_threshold':gate,
          'sw591_comparison':comparison,
          'rom0400_assumption':'Pointer arithmetic follows the reference contract established in v3'}
print(json.dumps(result, indent=2))

"""Generate SW914 definitions for the standard calibration workflow."""
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

from mcs51_subset import CPU

code, source, output = map(Path, sys.argv[1:])
rom = code.read_bytes()
assert __debug__ and sha256(rom).hexdigest() == '16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a'
tree = ET.parse(source)
assert 'v25 TEST' in tree.findtext('XDFHEADER/deftitle')
entries = {n.findtext('title')[:4]:n for n in tree.getroot() if n.tag in ('XDFTABLE','XDFCONSTANT')}

# The scheduler consumes the window and the lookup threshold in angle-code space.
for ba in (0,2,4,6,16,18):
    for signal in range(256):
        cpu = CPU(rom)
        cpu.ram[0xba] = ba
        cpu.ram[0x36],cpu.ram[0x3b] = signal,255-signal
        cpu.run(0x367c,stop=0x369b)
        raw = cpu.a
        assert cpu.dptr==0x4328 and 0x5097 in cpu.reads
        base = rom[0x4328]
        lower,upper = base-rom[0x4331],base+rom[0x4332]
        assert list(cpu.xdata[0x151:0x153])==[lower,upper]
        cpu.run(0x369b)
        assert cpu.ram[0x55]==max(8,raw)
        # 2C99 admits a candidate inside the window and applies it only
        # when its code is lower than the current RAM50 code.
        for current in (0,lower-1,upper-1,255):
            for value in (0,lower-1,lower,lower+1,upper,upper+1,255):
                cpu.a = value
                cpu.ram[0x50] = current
                cpu.run(0x2c99,stop=0x2cbc)
                proposed = min(upper,max(lower,value))
                assert cpu.ram[0x50]==min(current,proposed)

n = entries['5097']
n.find('title').text = '5097 - Spark scheduler angle threshold'
n.find('description').text = ('X: battery voltage (V, candidate) | Y: engine speed (RPM, candidate) | '
    'Cells: diagnostic angle equivalent (degrees). 369B applies max(8, raw) before storing RAM55. '
    '2CBE compares this code with RAM50. The RAM55 angle is a scheduler threshold.')
z = n.find("XDFAXIS[@id='z']")
z.find('MATH').set('equation','108-0.75*X')
z.find('units').text='deg diagnostic angle equivalent'
z.find('decimalpl').text='2'
z.find('min').text='-83.25'
z.find('max').text='108'

used = {int(n.get('uniqueid'),16) for n in tree.getroot() if n.get('uniqueid')}
for address,direction,formula,note in (
    (0x4331,'advance','0.75*X','367F subtracts this span from the base code at 4328. 2C99 clamps the candidate to the resulting lower code.'),
    (0x4332,'retard','0.75*X','367F adds this span to the base code at 4328. 2C99 clamps the candidate to the resulting upper code.'),
):
    assert f'{address:04X}' not in entries
    n=deepcopy(entries['4328'])
    uid=max(used)+1
    used.add(uid)
    n.set('uniqueid',hex(uid))
    n.find('EMBEDDEDDATA').set('mmedaddress',hex(address))
    n.find('title').text=f'{address:04X} - Spark scheduler {direction} window span'
    n.find('description').text=f'Value: {direction} span (diagnostic degrees). '+note+' Modified spans can wrap the 8-bit window endpoints.'
    n.find('units').text='deg diagnostic span'
    n.find('MATH').set('equation',formula)
    tree.getroot().append(n)

for address,variant in (('42C3','A'),('42FC','B')):
    n=entries[address]
    n.find('title').text=f'{address} - High-speed inhibit threshold {variant}'
    n.find('description').text=('Value: encoded 16-bit period threshold. Stock 0x0397 (919). Under the x15 period path, '
        'the first gate changes between 80 and 81 capture ticks, about 6250 to 6173 RPM assuming '
        '2 us/tick and one 60-position tooth interval. Downstream flags also control RAM71.')
    n.find('units').text='encoded period word'

n=entries['4BAA']
n.find('title').text='4BAA - Battery voltage injection timing offset'
n.find('description').text=('X: battery voltage (V, candidate) | Y: single row | Cells: added compare time (ms, '
    'assuming 2 us/tick). 323B adds five compare ticks per raw count after the minimum interval '
    'and optional doubling. Injector electrical timing requires physical validation.')

tree.find('XDFHEADER/deftitle').text='BMW M43B16 - Bosch 0261203276 - SW914 - v26 TEST'
tree.find('XDFHEADER/description').text='Standard calibration reference and spark scheduler window controls.'
tree.write(output,encoding='utf-8',xml_declaration=True)
actual=ET.parse(output)
assert len(actual.findall('XDFTABLE'))==185 and len(actual.findall('XDFCONSTANT'))==89
for old,new in zip(ET.parse(source).getroot(),actual.getroot()):
    assert old.attrib==new.attrib and old.tag==new.tag
    assert [n.attrib for n in old.iter('EMBEDDEDDATA')]==[n.attrib for n in new.iter('EMBEDDEDDATA')]
    assert [n.attrib for n in old.iter('LABEL')]==[n.attrib for n in new.iter('LABEL')]
    if old.tag=='XDFCHECKSUM':
        assert ET.tostring(old)==ET.tostring(new)
print('1536 scheduler lookups and 43008 spark window cases')

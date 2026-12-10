"""Generate SW914 v27 and verify the ADC7 and spark correction paths."""
from pathlib import Path
from hashlib import sha256
import sys
import xml.etree.ElementTree as ET

from mcs51_subset import CPU

code, source, output = map(Path, sys.argv[1:])
rom = code.read_bytes()
assert __debug__ and sha256(rom).hexdigest() == '16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a'
tree = ET.parse(source)
assert 'v26 TEST' in tree.findtext('XDFHEADER/deftitle')
tables = {n.findtext('title')[:4]:n for n in tree.findall('XDFTABLE')}

curve_addresses = (0x5ea1,0x5eb3,0x5ec5,0x5ed7,0x5ee9,0x5efb,0x5f0d,0x5f1d)
for speed in range(256):
    cpu=CPU(rom)
    cpu.ram[0x3b]=speed
    cpu.run(0x219c,stop=0x9503)
    for address in curve_addresses:
        assert address in cpu.reads
    for target,header in ((0x93,0x5ed7),(0x91,0x5ee9),(0x86,0x5efb),(0x97,0x5f1d)):
        cells=rom[header+10:header+18]
        assert min(cells)<=cpu.ram[target]<=max(cells)
    cooler=CPU(rom)
    cooler.ram[0x3b]=speed
    cooler.run(0x95c5,stop=0x95d6)
    assert 0x5f41 in cooler.reads and cooler.ram[0x85]==96
    for temperature in (95,96,97):
        cooler.ram[0x38]=temperature
        cooler.put(0xa0,4)
        cooler.run(0x9506,stop=0x951b)
        assert bool(cooler.xdata[0x408]&2)==(temperature>96)
        threshold=cpu.ram[0x93]
        cooler.ram[0x93]=threshold
        for load in (threshold-1,threshold,threshold+1):
            cooler.ram[0x40]=load
            cooler.run(0x9919,stop=0x992f)
            assert bool(cooler.bitget(0x60))==(temperature>96 and load>threshold)

for level,header in enumerate((0x4874,0x48b4,0x48f4,0x4934)):
    for band in range(8):
        for event in range(8):
            cpu=CPU(rom)
            cpu.ram[0x11]=event+1
            cpu.wr(2,level*64)
            cpu.wr(3,band*8)
            cpu.run(0x99a0,stop=0x99d7)
            assert cpu.ram[0x90]==rom[header+band*8+event]

cpu=CPU(rom)
for coef in range(256):
    for sample in (0,1,16,63,128,191,254,255):
        corrected=sample-sample*coef//256
        for reference in {0,127,255,corrected,min(255,corrected+1)}:
            cpu.a=coef
            cpu.ram[0x78]=sample
            cpu.ram[0x87]=reference
            cpu.wr(7,0x87)
            cpu.wr(1,0x90)
            cpu.ram[0x90]=coef
            cpu.ram[0x97]=4
            cpu.bitput(0xee,0)
            cpu.run(0x99d7,stop=0x9a00)
            detected=corrected>=reference or reference+coef>=256
            assert bool(cpu.bitget(0xee))==detected and cpu.a==(4 if detected else 0)

for previous in range(32):
    for detected in (0,1):
        for limit in (18,20,24,26):
            for counter in (0,1,5):
                for enabled in (0,1):
                    cpu.a=4*detected
                    cpu.ram[0x80],cpu.ram[0x86]=previous,limit
                    cpu.ram[0x91],cpu.ram[0x92]=5,5 if detected else counter
                    cpu.bitput(0x60,enabled)
                    cpu.run(0x9a00,stop=0x9a31)
                    count=4 if detected else (counter-1)&255
                    expected=min(limit,previous+4*detected)
                    if count==0:
                        count=5
                        expected=max(0,expected-enabled)
                    assert (cpu.ram[0x80],cpu.ram[0x92])==(expected,count)
                    cpu.ram[0x6e]=4
                    cpu.bitput(0x41,0)
                    cpu.bitput(0x68,0)
                    cpu.dptr=0x420
                    cpu.b=0
                    cpu.run(0x9a8f,stop=0x9ac3)
                    published=expected if enabled else 0
                    assert cpu.ram[0x10]==published
                    for base in (60,128,254):
                        cpu.a=base
                        cpu.run(0x2c4d,stop=0x2c5f)
                        assert cpu.a==min(255,base+published)

def revise(key,title,description,equation=None,unit=None,maximum=None,places=None):
    table=tables[key]
    table.find('title').text=f'{key} - {title}'
    table.find('description').text=description
    if equation is not None:
        z=table.find("XDFAXIS[@id='z']")
        z.find('MATH').set('equation',equation)
        z.find('units').text=unit
        z.find('max').text=maximum
        z.find('decimalpl').text=places

axis='X: engine speed (candidate RPM) | Y: single row | Cells: '
revise('5EFB','ADC7 retard limit (knock candidate)',axis+
       'retard magnitude (diagnostic degrees). Limits accumulated correction at 9A05. '
       'Stock values are 13.50 to 19.50 degrees. The spark add treats bytes >=128 as negative. Final output also depends on clipping and selection.',
       'X*0.75','deg retard (diagnostic scale)','191.25','2')
revise('5F1D','ADC7 retard step (knock candidate)',axis+
       'retard step (diagnostic degrees). 99FD loads the increment after a detection. '
       'Stock value is 3.00 degrees before the accumulated limit.',
       'X*0.75','deg retard (diagnostic scale)','191.25','2')
revise('5EE9','ADC7 retard recovery counter',axis+
       'counter reload (handler passes). On normal recovery the counter reaching zero reloads it and can remove one retard count when enabled. '
       'The detection pass can consume the first count.',
       'X','handler passes','255','0')
revise('5ED7','ADC7 correction load enable threshold',axis+
       'load threshold (diagnostic ms LAST). 9919 enables the normal correction only above this threshold and when the temperature gate is set.')
revise('5F41','ADC7 correction temperature enable threshold',axis+
       'temperature threshold (diagnostic deg C). 9506 sets the enable flag only above this threshold. Stock value is 29.90 deg C.')
for level,key in enumerate(('4874','48B4','48F4','4934')):
    revise(key,f'ADC7 detection coefficients, level {level}',
           'X: event index (RAM11 minus 1) | Y: speed band (0 to 7) | Cells: coefficient / 256. '
           '99D7 subtracts the weighted ADC7 term before comparing to the reference. The raw coefficient also participates in an overflow check.',
           'X/256','comparison weight','0.99609375','6')
    tables[key].find("XDFAXIS[@id='x']/units").text='event index'
    tables[key].find("XDFAXIS[@id='y']/units").text='speed band'

tree.find('XDFHEADER/deftitle').text='BMW M43B16 - Bosch 0261203276 - SW914 - v27 TEST'
tree.find('XDFHEADER/description').text='ADC7 detection, retard step, correction limit, and recovery.'
tree.write(output,encoding='utf-8',xml_declaration=True)
actual=ET.parse(output)
assert len(actual.findall('XDFTABLE'))==185 and len(actual.findall('XDFCONSTANT'))==89
before=ET.parse(source)
for tag in ('EMBEDDEDDATA','LABEL','CATEGORYMEM','XDFCHECKSUM','XDFCONSTANT'):
    assert [ET.tostring(n) for n in before.iter(tag)]==[ET.tostring(n) for n in actual.iter(tag)]
print('Verified ADC7 lookup, gates, coefficient addressing, detection, recovery and signed spark addition.')

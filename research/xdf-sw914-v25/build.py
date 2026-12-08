"""Generate English SW914 v25 and verify oxygen-feedback parameters offline."""
from copy import deepcopy
from pathlib import Path
import hashlib
import sys
import xml.etree.ElementTree as ET
from mcs51_subset import CPU

code, base, out = map(Path, sys.argv[1:])
rom = code.read_bytes()
assert __debug__ and hashlib.sha256(rom).hexdigest() == '16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a'
tree = ET.parse(base)
assert 'v23 COMPAT' in tree.findtext('XDFHEADER/deftitle')
tables = {n.findtext('title')[:4]: n for n in tree.findall('XDFTABLE')}
constants = tree.findall('XDFCONSTANT')
used = {int(n.get('uniqueid'),16) for n in tree.getroot() if n.get('uniqueid')}
new = []

for block, variant in ((0x43ba,'A'),(0x43f2,'B')):
    threshold = rom[block+15]
    c = CPU(rom)
    for offset in range(256):
        c.dptr = block
        c.xdata[0x26] = offset
        for adc in range(256):
            c.put(0xd9,adc)
            c.run(0x1385,stop=0x13a4)
            corrected = max(0,min(255,adc + offset - 128))
            assert c.r(2)==corrected and c.bitget(0x4c)==(corrected>threshold)
    for mode in (0,1):
        for value in range(256):
            c.dptr=block
            c.bitput(0x79,mode)
            c.ram[8],c.ram[9]=value,0
            c.run(0x1537,stop=0x1559)
            bound=rom[block+4] if value<128 else (0xb3 if mode else rom[block+3])
            capped=value<=bound if value<128 else value>bound
            assert (c.ram[8],c.ram[9])==((bound,255) if capped else (value,0)),(block,mode,value,bound,c.ram[8:10])
    elements = (
        (15,'Oxygen feedback switching threshold','X*0.00488','V (offset-corrected ADC5 equivalent)',
         '1385 samples ADC5 independently of RAM3A. Bit 4C is set when clamp(ADC5 + XDATA0026 - 128, 0, 255) exceeds this threshold.'),
        (3,'Oxygen feedback upper correction bound','X-128','correction high-byte counts from neutral',
         '1537 caps the positive RAM08:09 correction in the normal branch. 12EF uses the correction upstream of the injection compare calculation.'),
        (4,'Oxygen feedback lower correction bound','X-128','correction high-byte counts from neutral',
         '154B applies the lower RAM08:09 correction bound. At equality the routine also sets the low byte to 255.'),
    )
    for offset,name,equation,unit,note in elements:
        address=block+offset
        assert all(int(n.find('EMBEDDEDDATA').get('mmedaddress'),16)!=address for n in constants)
        n=deepcopy(next(n for n in constants if n.findtext('title').startswith('4339')))
        uid=max(used)+1
        used.add(uid)
        n.set('uniqueid',hex(uid))
        n.find('EMBEDDEDDATA').set('mmedaddress',hex(address))
        n.find('title').text=f'{address:04X} - {name} {variant}'
        n.find('description').text=note
        n.find('units').text=unit
        n.find('decimalpl').text='5' if offset==15 else '3'
        n.find('MATH').set('equation',equation)
        tree.getroot().append(n)
        new.append(n)

def normalize(product, shift):
    if shift<0:
        return product>>(-shift)
    limit=24-product.bit_length() if product else shift
    return product<<min(shift,limit)

for ba in (0,4):
    header=0x4b82 if ba else 0x4e14
    for adc in range(256):
        for mantissa,exponent in ((128,2),(220,4),(160,7),(250,12)):
            c=CPU(rom)
            c.ram[0xba]=ba
            c.ram[0x3a],c.ram[0x3d],c.ram[0x3e]=adc,mantissa,exponent
            c.run(0x6f2e,stop=0x6f39)
            assert header in c.reads
            cell=c.a
            c.run(0x6f39,stop=0x6f60)
            magnitude = min(60,normalize(abs(cell-128)*140*mantissa,exponent-4)>>16)
            assert c.ram[0x60] == (magnitude | (128 if cell<128 else 0))
            c.dptr=0x4294
            c.wr(6,0)
            c.wr(7,8)
            c.run(0x31e7,stop=0x320d)
            assert c.r(7)*256+c.r(6)==2048+(5*magnitude if cell>=128 else -5*magnitude)
    n=tables[f'{header:04X}']
    variant='A' if ba else 'B'
    n.find('title').text=f'{header:04X} - Oxygen voltage timing correction {variant}'
    n.find('description').text='6F2E uses the RAM3A ADC5 sample. The signed cell is scaled by the period term and capped before 31E7 adds or subtracts compare ticks. The stock B curve is neutral.'

# Index 3 supplies the load boundary that 1490 reads at XDATA001E.
for ba in (0,2,4,6,16,18):
    for speed in range(0,256,5):
        c=CPU(rom)
        c.ram[0xba],c.ram[0x3b]=ba,speed
        c.run(0x78ff)
        c.run(0x1650,stop=0x1658)
        assert 0x553b in c.reads
        threshold=c.xdata[0x1e]
        for load in (max(0,threshold-1),threshold,min(255,threshold+1)):
            c.ram[0x40]=load
            c.bitput(0x7a,0)
            c.bitput(0x7e,0)
            c.run(0x1490)
            assert c.bitget(0x7a)==(load<=threshold)

load_gate = tables['553B']
load_gate.find('title').text='553B - Oxygen feedback load branch threshold'
load_gate.find('description').text='1650 stores the lookup in XDATA001E. 1490 selects the low-load branch when RAM40 is at or below this value.'
z=load_gate.find("XDFAXIS[@id='z']")
z.find('MATH').set('equation','X*0.05')
z.find('units').text='load threshold (diagnostic ms LAST)'
z.find('decimalpl').text='2'
z.find('max').text='12.75'

names = {
 '4B98':'Calculated load ceiling A','4DA0':'Calculated load ceiling B',
 '4C63':'Initial injection factor','4C25':'Counter contribution from compare interval',
 '4C59':'Alternate counter contribution','4C11':'Transient decay counter threshold',
 '4C1B':'First transient decay fraction A','4DC0':'First transient decay fraction B',
 '4B8A':'Transient correction decrement','4F09':'Base spark correction',
 '53AF':'Load threshold curve A','53C7':'Load threshold curve B',
 '53F5':'Engine speed reference 1','53FF':'Engine speed reference 2','5409':'Engine speed reference 3',
 '42C9':'Minimum injection compare interval A','4302':'Minimum injection compare interval B',
 '5623':'Spark correction for branch index 1',
}
for sig,group in [
    ('Engine speed error correction gain','5413 541D 5427 5459 5463 546D'),
    ('Load update gain','4BB4 4BC2 4BD0'),
    ('Nominal injection increment before weighting','4C9C 4DCA 4CED 4E76 4D3C 4DD8'),
    ('Injection increment weight','4CAA 4E33 4D30 4EB9 4D4A 4DE6'),
    ('Auxiliary injection multiplier','4D72 4DFA 4D8C'),
]:
    for k,h in enumerate(group.split(),1):
        names[h]=f'{sig} {k}'

axis_units={
    'rpm (candidate)':'engine speed (RPM, candidate)',
    'ms LAST (candidate)':'load (diagnostic ms LAST)',
    'deg C (PRG candidate; RAM38)':'engine temperature (deg C, diagnostic scale)',
    'deg C (PRG candidate; RAM37)':'intake air temperature (deg C, diagnostic scale)',
}
cell_units={'raw':'raw byte','deg relative (candidate)':'relative spark correction (degrees, candidate)'}
for n in [*tables.values(),*constants,*new]:
    title=n.find('title')
    address, label=title.text.split(' - ',1)
    original_title=title.text
    description=n.find('description')
    previous=description.text or ''
    if n.tag=='XDFTABLE':
        x,y,z=(n.find(f"XDFAXIS[@id='{axis}']") for axis in 'xyz')
        axis_x,axis_y=(axis_units.get(a.findtext('units'),a.findtext('units') or 'unit unknown') for a in (x,y))
        if y.findtext('indexcount')=='1':
            axis_y='single row'
        unit=z.findtext('units')
        if address in ('4B82','4E14'):
            axis_x='oxygen sensor voltage (V, diagnostic equivalent)'
        legend=f'X: {axis_x} | Y: {axis_y} | Cells: {cell_units.get(unit,unit or "unit unknown")}.'
        if label.startswith(('Injection candidate','Spark candidate')):
            label=label.replace('Injection candidate','Injection factor').replace('Spark candidate','Spark correction').replace('RAM40','load').replace('split','threshold')
            legend+=' Operating mode is a candidate.'
        elif 'preliminary structure' in label or 'function unidentified' in label:
            if address not in names:
                short_x=axis_x.split(' (')[0]
                short_y='' if axis_y=='single row' else ' / '+axis_y.split(' (')[0]
                label=f'Unidentified function, {short_x}{short_y}'
                legend+=' Function unverified.'
        elif 'ECM' in label:
            legend+=' Operating mode is a candidate.'
    else:
        unit=n.findtext('units')
        legend=f'Value: {cell_units.get(unit,unit or "unit unknown")}.'
    title.text=f'{address} - {names.get(address,label)[:59].rstrip(" ,")}'
    if previous and previous != original_title:
        room=360-len(legend)-1
        legend+=' '+(previous if len(previous)<=room else previous[:room-3].rsplit(' ',1)[0]+'...')
    description.text=legend

tree.find('XDFHEADER/deftitle').text='BMW M43B16 - Bosch 0261203276 - SW914 - v25 TEST'
tree.find('XDFHEADER/description').text='English labels and ADC5 oxygen feedback calibration.'
tree.write(out,encoding='utf-8',xml_declaration=True)
actual=ET.parse(out)
assert len(actual.findall('XDFTABLE'))==185 and len(actual.findall('XDFCONSTANT'))==87
for old,n in zip(ET.parse(base).getroot(),actual.getroot()):
    for item in (old,n):
        for tag in ('title','deftitle','description'):
            text=item.find(tag)
            if text is not None and item.tag in ('XDFHEADER','XDFTABLE','XDFCONSTANT'):
                text.text=''
    if old.tag=='XDFTABLE' and old.get('uniqueid')==load_gate.get('uniqueid'):
        axis=old.find("XDFAXIS[@id='z']")
        updated=n.find("XDFAXIS[@id='z']")
        for key in ('units','decimalpl','max'):
            axis.find(key).text=updated.findtext(key)
        axis.find('MATH').set('equation','X*0.05')
    assert ET.tostring(old)==ET.tostring(n)
print('131072 ADC comparisons, 1024 bound cases, 2048 timing cases, 936 load branch comparisons')

from pathlib import Path
import json, hashlib, bisect, csv, shutil, zipfile, argparse
import xml.etree.ElementTree as E

ROOT=Path(__file__).resolve().parent
parser=argparse.ArgumentParser()
parser.add_argument('--source',type=Path,default=ROOT/'v5')
parser.add_argument('--bin',type=Path,default=ROOT/'Bin ori E36.BIN')
parser.add_argument('--reference',type=Path,default=ROOT.parent/'upload/TotalCombinedROM.bin')
parser.add_argument('--output',type=Path,default=ROOT/'v6')
args=parser.parse_args()
SRC=args.source
OUT=args.output
OUT.mkdir(exist_ok=True)
b=args.bin.read_bytes()
reference=args.reference.read_bytes()
assert hashlib.sha256(b).hexdigest()=='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'
code=reference[:0x2000]+b[0x2000:]+b[:0x2000]

def execute_axis(header,signal):
    # Execute the actual reference instructions 046A-0492 with SW914 data.
    m=bytearray(256);m[b[header]]=signal
    a=c=0;dptr=header;pc=0x46a
    def get(p):
        return dptr&255 if p==0x82 else dptr>>8 if p==0x83 else m[p]
    for _ in range(512):
        op=code[pc];v=code[pc+1];n=1;j=None
        if op==0xe4:a=0
        elif op==0x93:a=code[(dptr+a)&65535]
        elif 0xf8<=op<=0xff:m[op-0xf8]=a
        elif 0xe8<=op<=0xef:a=m[op-0xe8]
        elif op==0xe6:a=m[m[0]]
        elif op==0xa3:dptr=(dptr+1)&65535
        elif op in (0x28,0x25,0x35):
            value=m[0] if op==0x28 else get(v)
            total=a+value+(c if op==0x35 else 0)
            a=total&255;c=int(total>255);n=1 if op==0x28 else 2
        elif op==0x6a:a^=m[2]
        elif op==0x09:m[1]=(m[1]+1)&255
        elif op in (0x40,0x60):
            n=2
            if (c!=0 if op==0x40 else a==0):j=pc+2+(v if v<128 else v-256)
        elif op==0xd9:
            n=2;m[1]=(m[1]-1)&255
            if m[1]:j=pc+2+(v if v<128 else v-256)
        elif op==0x81:n=2;j=((pc+2)&0xf800)|((op&0xe0)<<3)|v
        elif op==0xf5:
            n=2
            if v==0x82:dptr=(dptr&0xff00)|a
            elif v==0x83:dptr=(dptr&255)|(a<<8)
            else:raise AssertionError(hex(v))
        elif op==0x22:return m[1],m[2],m[0],m[3],dptr
        else:raise AssertionError((hex(pc),hex(op)))
        pc=j if j is not None else pc+n
    raise AssertionError('instruction budget')

audit=json.loads((SRC/'ADDRESS_AUDIT.json').read_text())
xdf=E.parse(SRC/'M43B16_276_SW914_Raw_Research_v5.xdf').getroot()
tables={int(t.findtext('title')[:4],16):t for t in xdf.findall('XDFTABLE')}
records=[];cases=0;unique=set();twoaxis=0
for record in audit['records']:
    if record['kind']!='table' or not record['axes']:continue
    h=int(record['header'],16);cursor=h;t=tables[h]
    twoaxis+=len(record['axes'])==2
    for axis in record['axes']:
        ram,n=b[cursor:cursor+2];steps=list(b[cursor+2:cursor+2+n])
        # Independent forward derivation: first coordinate, then adjacent gaps.
        pts=[256-sum(steps)]
        for step in steps[:-1]:pts.append(pts[-1]+step)
        assert pts==axis['points'] and ram==int(axis['ram'],16)
        assert all(x<y for x,y in zip(pts,pts[1:]))
        labels=t.find("XDFAXIS[@id='%s']"%axis['axis'])
        assert [int(float(e.get('value'))) for e in labels.findall('LABEL')]==pts
        for signal in range(256):
            i,count,residue,width,end=execute_axis(cursor,signal)
            idx=max(0,min(n-1,bisect.bisect_right(pts,signal)-1))
            assert i==idx+1 and count==n and end==cursor+2+n
            if pts[0]<=signal<pts[-1]:
                assert residue==signal-pts[idx] and width==pts[idx+1]-pts[idx]
            else:assert width==0
            cases+=1
        records.append({'table_header':f'{h:04X}','display_axis':axis['axis'],
            'axis_header':f'{cursor:04X}','selector_byte':f'{ram:02X}',
            'step_start':f'{cursor+2:04X}','step_end':f'{cursor+1+n:04X}',
            'count':n,'steps':steps,'points':pts})
        unique.add(cursor);cursor+=2+n
    assert cursor==int(record['data'],16)
    z=t.find("XDFAXIS[@id='z']/EMBEDDEDDATA")
    assert int(z.get('mmedaddress'),0)==cursor
    assert int(z.get('mmedrowcount'))==record['rows']
    assert int(z.get('mmedcolcount'))==record['cols']

# Reference two-axis setup: first decoded index is the row, second the column.
assert reference[0x437:0x445].hex()=='916a89f0e8feebff916aeaa429f9'
assert reference[0x44a:0x450].hex()=='caf40429f991'
assert reference[0x493:0x49a].hex()=='eb7004e9149322'
pairs=[('injection',[(0x56e0,0x574b),(0x57a9,0x5814),(0x5872,0x58dd),(0x593b,0x59a6),(0x5a04,0x5a6f)],104),('spark',[(0x5acd,0x5b7a),(0x5bf4,0x5ca1),(0x5d1b,0x5dc8)],80)]
seams=[]
for family,group,threshold in pairs:
    for high,low in group:
        axes=lambda h,key:next(r['points'] for r in records if r['table_header']==f'{h:04X}' and r['display_axis']==key)
        assert axes(high,'x')[0]==axes(low,'x')[-1]==threshold
        assert axes(high,'y')==axes(low,'y')
        # Literal external selector threshold addresses, verified in v3.
        addresses=(0x4339,0x434d) if family=='injection' else (0x4341,0x4355)
        assert all(b[a]==threshold for a in addresses)
        seams.append({'family_candidate':family,'above_threshold':f'{high:04X}',
            'at_or_below_threshold':f'{low:04X}','RAM40_seam':threshold})
layout_cases=0
for record in audit['records']:
    if record['kind']!='table' or len(record['axes'])!=2:continue
    rows,cols=record['rows'],record['cols']
    for row in range(rows):
        for col in range(cols):
            # Reference uses one-based indices and subtracts one row width.
            flattened=((row+1)*cols+(col+1)-cols-1)&255
            assert flattened==row*cols+col
            layout_cases+=1

for p in SRC.iterdir():
    if p.name not in ['SHA256.json','M43B16_276_SW914_Raw_Research_v5.xdf']:
        if p.is_dir():shutil.copytree(p,OUT/p.name,dirs_exist_ok=True)
        else:shutil.copy2(p,OUT/p.name)
for h,t in tables.items():
    rs=[r for r in records if int(r['table_header'],16)==h]
    if not rs:continue
    desc=t.find('description');original=desc.text or ''
    # Preserve prior selection/postprocessing research and link detailed axis audit.
    note=' Axis audit: '+', '.join('%s@%s RAM%s n%d'%(r['display_axis'].upper(),r['axis_header'],r['selector_byte'],r['count']) for r in rs)+'. Ref046A tested for all 256 inputs; actual MCU ROM unverified. See AXIS_AUDIT.json.'
    if len(original+note)<=510:desc.text=original+note
    # Always include the note in axis-local units without changing labels/math.
    for r in rs:
        ax=t.find("XDFAXIS[@id='%s']"%r['display_axis'])
        ax.find('units').text='RAM%s raw (ref046A; hdr %s)'%(r['selector_byte'],r['axis_header'])
header=xdf.find('XDFHEADER')
header.find('deftitle').text='BMW M43B16 - Bosch 0261203276 - SW1267357914 - Raw Research v6'
E.indent(xdf,space='  ')
newpath=OUT/'M43B16_276_SW914_Raw_Research_v6.xdf'
newpath.write_bytes(E.tostring(xdf,encoding='ascii').replace(b'\n',b'\r\n'))

# Compare every definition after removing only the documented metadata changes.
old=E.parse(SRC/'M43B16_276_SW914_Raw_Research_v5.xdf').getroot()
new=E.parse(newpath).getroot()
for root in (old,new):
    root.find('XDFHEADER/deftitle').text='TITLE'
    for t in root.findall('XDFTABLE'):
        t.find('description').text='DESCRIPTION'
        for ax in t.findall('XDFAXIS'):
            if ax.get('id') in ('x','y'):ax.find('units').text='UNITS'
    for e in root.iter():
        if e.text is not None and not e.text.strip():e.text=None
        e.tail=None
assert E.tostring(old)==E.tostring(new)
assert (SRC/'BMW_M172_276_914_Checksum.dll').read_bytes()==(OUT/'BMW_M172_276_914_Checksum.dll').read_bytes()
assert len(xdf.findall('XDFTABLE'))==180 and len(xdf.findall('XDFCONSTANT'))==45
result={'status':'passed','owner_sha256':hashlib.sha256(b).hexdigest(),
    'reference_sha256':hashlib.sha256(reference).hexdigest(),'actual_internal_rom_used':False,
    'table_axis_instances':len(records),'unique_axis_headers':len(unique),
    'tables_with_encoded_axes':len({r['table_header'] for r in records}),
    'two_axis_tables':twoaxis,'reference_046A_execution_cases':cases,
    'matching_pair_seams':seams,
    'row_major_index_cases':layout_cases,'definition_comparison':'Only title, table descriptions, axis unit text changed; labels, math, dimensions, addresses, checksum unchanged.',
    'physical_units_validated':False,'axes_editable_in_xdf':False}
(OUT/'AXIS_TEST_RESULTS.json').write_text(json.dumps(result,indent=2)+'\n')
(OUT/'AXIS_AUDIT.json').write_text(json.dumps({'results':result,'axes':records},indent=2)+'\n')
with (OUT/'AXIS_AUDIT.csv').open('w',newline='') as f:
    writer=csv.writer(f);writer.writerow(list(records[0]))
    for r in records:writer.writerow([json.dumps(v) if isinstance(v,list) else v for v in r.values()])
shutil.copy2(__file__,OUT/'research/analyze_axes_v6.py')
print(json.dumps(result,indent=2))

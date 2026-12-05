"""Add verified external-code gate/counter evidence to the SW914 research XDF."""
from pathlib import Path
from copy import deepcopy
import xml.etree.ElementTree as E
import shutil, re, json, hashlib, zipfile

ROOT=Path(__file__).resolve().parent
src=ROOT/'output/sw914_xdf_package'
out=ROOT/'output/sw914_xdf_package_v2'
shutil.copytree(src,out,dirs_exist_ok=True,copy_function=shutil.copyfile)
old_path=src/'M43B16_276_SW914_Raw_Research_v1.xdf'
old=old_path.read_bytes();before=E.fromstring(old)
raw=old.decode('ascii')
raw=raw.replace('Raw Research v1','Raw Research v2')
raw=raw.replace('01 - Engine speed limits - raw candidates','01 - RAM71 inhibition and counter controls')
root=E.fromstring(raw)

def set_text(n,tag,s):
    e=n.find(tag)
    if e is None:e=E.SubElement(n,tag)
    e.text=s

changes={}
for address,variant in [(0x42c3,'A'),(0x42fc,'B')]:
    n=next(n for n in root.findall('XDFCONSTANT') if int(n.find('EMBEDDEDDATA').get('mmedaddress'),0)==address)
    set_text(n,'title',f'{address:04X} - RAM71 inhibition threshold {variant} - speed-limit candidate')
    set_text(n,'description',
        f'LE word, original 0397h (919). Block {0x4294 if variant=="A" else 0x42cd:04X}, offsets 2F/30. '
        'CODE30AC-30B7 compares T with M=RAM3E:3D. M<=T forces RAM71=0 at 30E2; M>T only passes the first gate. '
        'Further flags and indirect RAM7E.bit3 can still force zero. Exact gate tested without internal-ROM assumptions. '
        'RAM3D/3E are assigned from A/R4 after internal calls 054E/05CB at 62B9/62BE; their RPM scale is unresolved. '
        'This is a conditional counter-inhibition threshold, not a validated RPM setting.')
    changes[address]=n

extra=[]
template=next(n for n in root.findall('XDFCONSTANT') if n.find('EMBEDDEDDATA').get('mmedelementsizebits')=='8')
for uid,address,variant,kind in [(0x9200,0x42c1,'A','reload'),(0x9201,0x42fa,'B','reload'),
                                (0x9202,0x4295,'A','conditional'),(0x9203,0x42ce,'B','conditional')]:
    n=deepcopy(template);n.set('uniqueid',hex(uid))
    ed=n.find('EMBEDDEDDATA');ed.set('mmedaddress',hex(address));ed.set('mmedelementsizebits','8');ed.attrib.pop('mmedtypeflags',None)
    if kind=='reload':
        title=f'{address:04X} - RAM71 counter reload {variant} - low 5 bits used'
        desc=('CODE3252-325B reads block offset 2D. With bit41 set, RAM71 receives parameter AND 1Fh. '
              'Original byte 44h (68), effective reload 4. This XDF displays the entire raw byte and does not hide its upper bits; '
              'their use by other paths has not been excluded. RAM71 is decremented at 2338; reaching zero selects 2412. '
              'No conversion to RPM or elapsed time. Both block variants share this external reader.')
    else:
        title=f'{address:04X} - Conditional RAM71 counter adjustment {variant}'
        desc=('CODE3262-3279 reads block offset 01 only in the bit41=0, bit31=1 path. '
              'RAM71=max(1, ((indirect RAMB6 + 4 + RAM48) AND FFh) - parameter). Original raw byte 30. '
              'The addition wraps to 8 bits before comparison/subtraction; the final lower clamp is 1. '
              'If both flags are clear, this section leaves RAM71 unchanged. No RPM/time conversion; full actuator role unresolved.')
    set_text(n,'title',title);set_text(n,'description',desc);set_text(n,'units','raw');set_text(n,'decimalpl','0')
    for c in n.findall('CATEGORYMEM'):n.remove(c)
    E.SubElement(n,'CATEGORYMEM',index='0',category='1')
    extra.append(n)

# Patch only the selected scalar blocks; tables, cell addresses, axis labels,
# equations, checksum association and DLL bytes stay unchanged.
def patch(m):
    n=E.fromstring(m.group(0));address=int(n.find('EMBEDDEDDATA').get('mmedaddress'),0)
    if address not in changes:return m.group(0)
    n=deepcopy(changes[address]);n.tail=None
    return E.tostring(n,encoding='unicode')
raw=re.sub(r'<XDFCONSTANT\b.*?</XDFCONSTANT>',patch,raw,flags=re.S)
pieces=[]
for n in extra:
    E.indent(n,space='  ');n.tail=None
    pieces.append('  '+E.tostring(n,encoding='unicode'))
raw=raw.replace('</XDFFORMAT>','\n'.join(pieces)+'\n</XDFFORMAT>')
new=raw.replace('\r\n','\n').replace('\n','\r\n').encode('ascii')
after=E.fromstring(new)
assert len(after.findall('XDFTABLE'))==180 and len(after.findall('XDFCONSTANT'))==33
assert all(len(n.text or '')<=510 for n in after.iter('description'))
assert [E.tostring(n) for n in before.findall('XDFTABLE')]==[E.tostring(n) for n in after.findall('XDFTABLE')]
assert E.tostring(before.find('XDFCHECKSUM'))==E.tostring(after.find('XDFCHECKSUM'))
for n in before.findall('XDFCONSTANT'):
    address=int(n.find('EMBEDDEDDATA').get('mmedaddress'),0)
    updated=next(x for x in after.findall('XDFCONSTANT') if x.get('uniqueid')==n.get('uniqueid'))
    left,right=deepcopy(n),deepcopy(updated)
    if address in changes:
        for tag in ('title','description'):
            left.remove(left.find(tag));right.remove(right.find(tag))
    left.tail=None;right.tail=None
    assert E.tostring(left)==E.tostring(right),(hex(address),'unexpected scalar change')
# The two renamed thresholds retain every numerical field.
for address,n in changes.items():
    a=next(x for x in before.findall('XDFCONSTANT') if int(x.find('EMBEDDEDDATA').get('mmedaddress'),0)==address)
    b=next(x for x in after.findall('XDFCONSTANT') if int(x.find('EMBEDDEDDATA').get('mmedaddress'),0)==address)
    assert E.tostring(a.find('EMBEDDEDDATA'))==E.tostring(b.find('EMBEDDEDDATA'))
    assert E.tostring(a.find('MATH'))==E.tostring(b.find('MATH'))
ids=[n.get('uniqueid') for n in after if n.get('uniqueid')];assert len(ids)==len(set(ids))
for n in after.findall('XDFCONSTANT'):
    e=n.find('EMBEDDEDDATA');a=int(e.get('mmedaddress'),0);end=a+int(e.get('mmedelementsizebits'))//8
    assert 0x4000<=a<end<=0x6000
    assert n.find('MATH').get('equation')=='X'
(out/old_path.name).unlink(missing_ok=True)
path=out/'M43B16_276_SW914_Raw_Research_v2.xdf';path.write_bytes(new)
assert (out/'BMW_M172_276_914_Checksum.dll').read_bytes()==(src/'BMW_M172_276_914_Checksum.dll').read_bytes()
audit=json.loads((out/'ADDRESS_AUDIT.json').read_text())
for n in extra:
    e=n.find('EMBEDDEDDATA');a=int(e.get('mmedaddress'),0)
    audit['records'].append({'kind':'constant','source_header':None,'header':f'{a:04X}','data':f'{a:04X}',
        'end':f'{a:04X}','rows':1,'cols':1,'title':n.findtext('title'),
        'basis':'direct SW914 external-code reader; see RAM71_GATE_RESEARCH_EN.md', 'axes':[],'pointer_evidence':[]})
(out/'ADDRESS_AUDIT.json').write_text(json.dumps(audit,indent=2)+'\n')
import csv
with (out/'ADDRESS_AUDIT.csv').open('w',newline='') as f:
    w=csv.writer(f);w.writerow(['kind','SW591_header','SW914_header','SW914_cells_start','SW914_cells_end','rows','columns','title','evidence'])
    for x in audit['records']:
        if x['kind']=='constant' and x['header'] in ('42C3','42FC'):
            x['title']=changes[int(x['header'],16)].findtext('title')
        w.writerow([x['kind'],x['source_header'],x['header'],x['data'],x['end'],x['rows'],x['cols'],x['title'],x['basis']])
(out/'ADDRESS_AUDIT.json').write_text(json.dumps(audit,indent=2)+'\n')
shutil.copyfile(ROOT/'output/sw914_gate_research/GATE_TEST_RESULTS.json',out/'GATE_TEST_RESULTS.json')
for filename in ('test_sw914_limit_gate.py','revise_sw914_gate_xdf.py'):
    shutil.copyfile(ROOT/filename,out/'research'/filename)
print('SW914 v2 validated: 180 tables unchanged; 33 constants; DLL and checksum association unchanged.')

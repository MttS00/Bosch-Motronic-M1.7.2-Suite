"""SW914 v3: external selectors, conditional pointer associations and raw splits."""
from pathlib import Path
from copy import deepcopy
import shutil,re,json,csv,hashlib,zipfile
import xml.etree.ElementTree as E

ROOT=Path(__file__).resolve().parent
src=ROOT/'output/sw914_xdf_package_v2';out=ROOT/'output/sw914_xdf_package_v3'
shutil.copytree(src,out,dirs_exist_ok=True,copy_function=shutil.copyfile)
old=(src/'M43B16_276_SW914_Raw_Research_v2.xdf').read_bytes()
before=E.fromstring(old);raw=old.decode('ascii').replace('Raw Research v2','Raw Research v3')
root=E.fromstring(raw)
def txt(n,tag,value):
    e=n.find(tag)
    if e is None:e=E.SubElement(n,tag)
    e.text=str(value)

groups=[('I1','injection',0x4133,0x56e0,0x574b,'BA.bit4=1, BA.bit1=0'),
        ('I2','injection',0x4135,0x57a9,0x5814,'BA.bit4=1, BA.bit1=1'),
        ('I3','injection',0x4137,0x5872,0x58dd,'BA.bit4=0 and (BA.bit3=1 or BA.bit2=0)'),
        ('I4','injection',0x4139,0x593b,0x59a6,'BA.bit4=0, BA.bit3=0, BA.bit2=1, BA.bit1=0'),
        ('I5','injection',0x413b,0x5a04,0x5a6f,'BA.bit4=0, BA.bit3=0, BA.bit2=1, BA.bit1=1'),
        ('S1','spark',0x413d,0x5acd,0x5b7a,'(BA.bit4=1 or (BA.bit3=0 and BA.bit2=1)), BA.bit1=0'),
        ('S2','spark',0x413f,0x5bf4,0x5ca1,'(BA.bit4=1 or (BA.bit3=0 and BA.bit2=1)), BA.bit1=1'),
        ('S3','spark',0x4141,0x5d1b,0x5dc8,'BA.bit4=0 and (BA.bit3=1 or BA.bit2=0)')]
changed={};selection_records=[]
for group,family,selector,high,low,condition in groups:
    for index,header in enumerate((high,low)):
        n=next(n for n in root.findall('XDFTABLE') if int(n.findtext('title')[:4],16)==header)
        split=104 if family=='injection' else 80
        comparison='above split' if index==0 else 'at or below split'
        txt(n,'title',f'{header:04X} - {family.capitalize()} candidate {group} - RAM40 {comparison}')
        consumer='3B5A-3B65' if family=='injection' else '378D-379B'
        selection='7812-7846' if family=='injection' else '7772-77A6'
        desc=(f'{group}: indirect RAM{condition}. External selector CODE{selection} sets list {selector:04X}. '
              f'CODE{consumer} calls internal 0400 with R2={index} for RAM40 '+('> split' if index==0 else '<= split')+f' (original {split}). '
              f'Header {header:04X} follows reference 0400 pointer convention with base 4698; actual internal ROM not read. '
              'Descriptor context must be retained from 787A. Family name is a hypothesis; raw cells/axes, no physical conversion.')
        assert len(desc)<=510,(header,len(desc))
        txt(n,'description',desc)
        for c in n.findall('CATEGORYMEM'):c.set('category','2' if family=='injection' else '3')
        changed[header]=n
        selection_records.append({'group':group,'family_candidate':family,'header':f'{header:04X}',
            'selector':f'{selector:04X}','R2':index,'RAM40_comparison':'>' if index==0 else '<=',
            'original_split':split,'BA_condition':condition,
            'certainty':'external selector/index verified; pointer association assumes reference ROM0400 contract'})

def replace_table(m):
    n=E.fromstring(m.group(0));header=int(n.findtext('title')[:4],16)
    if header not in changed:return m.group(0)
    n=deepcopy(changed[header]);n.tail=None
    return E.tostring(n,encoding='unicode')
raw=re.sub(r'<XDFTABLE\b.*?</XDFTABLE>',replace_table,raw,flags=re.S)
extras=[]
template=next(n for n in root.findall('XDFCONSTANT') if n.find('EMBEDDEDDATA').get('mmedelementsizebits')=='8')
for uid,address,family,variant,code_offset in [(0x9300,0x4339,'injection','A',6),(0x9301,0x434d,'injection','B',6),
                                               (0x9302,0x4341,'spark','A',14),(0x9303,0x4355,'spark','B',14)]:
    n=deepcopy(template);n.set('uniqueid',hex(uid))
    e=n.find('EMBEDDEDDATA');e.set('mmedaddress',hex(address));e.set('mmedelementsizebits','8');e.attrib.pop('mmedtypeflags',None)
    block=0x4333 if variant=='A' else 0x4347
    reader='3B5C-3B65' if family=='injection' else '378D-379B'
    txt(n,'title',f'{address:04X} - {family.capitalize()} candidate RAM40 split - block {variant}')
    txt(n,'description',f'Raw byte at parameter block {block:04X}+{code_offset:02X}. CODE{reader} compares this byte with RAM40: RAM40 > threshold gives R2=0; RAM40 <= threshold gives R2=1 before calling internal 0400. Block is selected by 787A using indirect RAMBA.bit1. Original value '+('104.' if family=='injection' else '80.')+' External comparison and equality checked exhaustively. No percent-load or physical-unit conversion. Applies in the descriptor context established by 787A.')
    txt(n,'units','RAM40 raw');txt(n,'decimalpl','0')
    for c in n.findall('CATEGORYMEM'):c.set('category','2' if family=='injection' else '3')
    E.indent(n,space='  ');n.tail=None;extras.append(n)
raw=raw.replace('</XDFFORMAT>','\n'.join('  '+E.tostring(n,encoding='unicode') for n in extras)+'\n</XDFFORMAT>')
new=raw.replace('\r\n','\n').replace('\n','\r\n').encode('ascii');after=E.fromstring(new)
assert len(after.findall('XDFTABLE'))==180 and len(after.findall('XDFCONSTANT'))==37
assert all(len(n.text or '')<=510 for n in after.iter('description'))
ids=[n.get('uniqueid') for n in after if n.get('uniqueid')];assert len(ids)==len(set(ids))
for left in before.findall('XDFTABLE'):
    right=next(n for n in after.findall('XDFTABLE') if n.get('uniqueid')==left.get('uniqueid'))
    a,c=deepcopy(left),deepcopy(right)
    header=int(left.findtext('title')[:4],16)
    if header in changed:
        for n in (a,c):
            for tag in ('title','description','CATEGORYMEM'):
                for child in n.findall(tag):n.remove(child)
    a.tail=None;c.tail=None;assert E.tostring(a)==E.tostring(c),hex(header)
for left in before.findall('XDFCONSTANT')+[before.find('XDFCHECKSUM')]:
    right=next(n for n in after if n.get('uniqueid')==left.get('uniqueid'))
    a,c=deepcopy(left),deepcopy(right);a.tail=None;c.tail=None;assert E.tostring(a)==E.tostring(c)
for n in after.findall('XDFCONSTANT'):
    ed=n.find('EMBEDDEDDATA');a=int(ed.get('mmedaddress'),0)
    assert 0x4000<=a<a+int(ed.get('mmedelementsizebits'))//8<=0x6000
(out/'M43B16_276_SW914_Raw_Research_v2.xdf').unlink(missing_ok=True)
(out/'M43B16_276_SW914_Raw_Research_v3.xdf').write_bytes(new)
assert (out/'BMW_M172_276_914_Checksum.dll').read_bytes()==(src/'BMW_M172_276_914_Checksum.dll').read_bytes()
audit=json.loads((out/'ADDRESS_AUDIT.json').read_text())
for x in audit['records']:
    h=int(x['header'],16)
    if x['kind']=='table' and h in changed:
        x['title']=changed[h].findtext('title')
        x['selection_context']=next(r for r in selection_records if r['header']==x['header'])
for n in extras:
    a=int(n.find('EMBEDDEDDATA').get('mmedaddress'),0)
    audit['records'].append({'kind':'constant','source_header':None,'header':f'{a:04X}','data':f'{a:04X}',
        'end':f'{a:04X}','rows':1,'cols':1,'title':n.findtext('title'),
        'basis':'external RAM40 split before internal 0400 call; descriptor context 787A','axes':[],'pointer_evidence':[]})
(out/'ADDRESS_AUDIT.json').write_text(json.dumps(audit,indent=2)+'\n')
with (out/'ADDRESS_AUDIT.csv').open('w',newline='') as f:
    w=csv.writer(f);w.writerow(['kind','SW591_header','SW914_header','SW914_cells_start','SW914_cells_end','rows','columns','title','evidence'])
    for x in audit['records']:w.writerow([x['kind'],x['source_header'],x['header'],x['data'],x['end'],x['rows'],x['cols'],x['title'],x['basis']])
(out/'MAP_SELECTION.json').write_text(json.dumps(selection_records,indent=2)+'\n')
shutil.copyfile(ROOT/'output/sw914_selection_research/SELECTION_TEST_RESULTS.json',out/'SELECTION_TEST_RESULTS.json')
for name in ['test_sw914_map_selection.py','revise_sw914_selection_xdf.py']:
    shutil.copyfile(ROOT/name,out/'research'/name)
print('XDF v3 validated: 180 tables, 37 constants; existing numeric definitions, checksum association and DLL unchanged.')

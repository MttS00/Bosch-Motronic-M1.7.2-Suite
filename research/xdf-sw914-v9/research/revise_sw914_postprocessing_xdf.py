"""SW914 v5: raw correction gates and verified external combine operation."""
from pathlib import Path
from copy import deepcopy
import xml.etree.ElementTree as E
import json, csv, re, shutil, hashlib, zipfile, subprocess
ROOT=Path(__file__).resolve().parent
src=ROOT/'output/sw914_xdf_package_v4';out=ROOT/'output/sw914_xdf_package_v5'
shutil.copytree(src,out,dirs_exist_ok=True,copy_function=shutil.copyfile)
old=(src/'M43B16_276_SW914_Raw_Research_v4.xdf').read_bytes()
raw=old.decode('ascii').replace('Raw Research v4','Raw Research v5')
before=E.fromstring(old);root=E.fromstring(raw)
selection=json.loads((src/'MAP_SELECTION.json').read_text())
byheader={int(x['header'],16):x for x in selection if x['family_candidate']=='spark'}
changed={}
for n in root.findall('XDFTABLE'):
    h=int(n.findtext('title')[:4],16)
    if h not in byheader:continue
    s=byheader[h]
    desc=(f"{s['group']}: RAMBA condition {s['BA_condition']}. Selector CODE7772-77A6 sets list {s['selector']}; "
          f"R2={s['R2']} for RAM40 {s['RAM40_comparison']} split80 originally. Header assumes reference ROM0400 contract/base4698. "
          "At379E, helper3815 gives R5=clamp(R5-A+60,0,255); returned A=60 is neutral. Actual0400 interpolation/physical units unknown. "
          "Context787A must survive. BA source crosses unread0B92. Raw cells; no degrees conversion.")
    assert len(desc)<=510,(h,len(desc))
    n.find('description').text=desc;changed[h]=n
def replace_table(m):
    n=E.fromstring(m.group(0));h=int(n.findtext('title')[:4],16)
    if h not in changed:return m.group(0)
    n=deepcopy(changed[h]);n.tail=None;return E.tostring(n,encoding='unicode')
raw=re.sub(r'<XDFTABLE\b.*?</XDFTABLE>',replace_table,raw,flags=re.S)
assert len(changed)==6
template=root.findall('XDFCONSTANT')[-1]
defs=[(0x0b,'RAM40 threshold for 2A/2C corrections','RAM40 raw',
       'CODE3766-3771 uses XDATA022A when RAM40 > byte. CODE37A1-37B6 uses XDATA[P2:2C] when (RAM40 > byte or PSW.F0=1) and RAM3B > block+0F.'),
      (0x0c,'RAM3B ceiling for 0229 correction','RAM3B raw',
       'CODE3774-3787 uses XDATA0229 only if RAM3B <= this byte and RAM40 <= block+0D. Equality enables this part of the gate.'),
      (0x0d,'RAM40 ceiling for 0229 correction','RAM40 raw',
       'CODE3774-3787 uses XDATA0229 only if RAM3B <= block+0C and RAM40 <= this byte. Equality enables this part of the gate.'),
      (0x0f,'RAM3B threshold for P2:2C correction','RAM3B raw',
       'CODE37A1-37B6 uses XDATA[P2:2C] when (RAM40 > block+0B or PSW.F0=1) and RAM3B > this byte. Equality disables the RAM3B part of the gate.')]
original=(ROOT/'upload/Bin ori E36.BIN').read_bytes();extras=[];records=[]
for variant,block in (('A',0x4333),('B',0x4347)):
    for offset,label,units,detail in defs:
        address=block+offset;n=deepcopy(template);n.set('uniqueid',hex(0x9400+len(extras)))
        n.find('title').text=f'{address:04X} - {label} - block {variant}'
        n.find('description').text=(f'Raw byte at {block:04X}+{offset:02X}; original {original[address]}. '+detail+
          ' Corrections use helper3815: R5=clamp(R5-A+60,0,255). Assumes block context from787A; post-0400 reads also require DPTR retained. Physical signal units unverified.')
        assert len(n.findtext('description'))<=510
        n.find('EMBEDDEDDATA').set('mmedaddress',hex(address));n.find('units').text=units
        E.indent(n,space='  ');n.tail=None;extras.append(n)
        records.append({'kind':'constant','source_header':None,'header':f'{address:04X}','data':f'{address:04X}',
          'end':f'{address:04X}','rows':1,'cols':1,'title':n.findtext('title'),
          'basis':'actual external correction-gate opcodes; descriptor/P2/internal-call context conditional',
          'axes':[],'pointer_evidence':[],'original_raw':original[address]})
raw=raw.replace('</XDFFORMAT>','\n'.join('  '+E.tostring(n,encoding='unicode') for n in extras)+'\n</XDFFORMAT>')
new=raw.replace('\r\n','\n').replace('\n','\r\n').encode('ascii');after=E.fromstring(new)
assert (len(after.findall('XDFTABLE')),len(after.findall('XDFCONSTANT')),len(after.findall('XDFCHECKSUM')))==(180,45,1)
ids=[n.get('uniqueid') for n in after if n.get('uniqueid')];assert len(ids)==len(set(ids))
for tag in ('XDFTABLE','XDFCONSTANT','XDFCHECKSUM'):
    for left in before.findall(tag):
        right=next(n for n in after.findall(tag) if n.get('uniqueid')==left.get('uniqueid'))
        a,b=deepcopy(left),deepcopy(right)
        for n in (a,b):
            n.tail=None
            if tag=='XDFTABLE' and int(left.findtext('title')[:4],16) in changed:n.remove(n.find('description'))
        assert E.tostring(a)==E.tostring(b)
for n in after.findall('XDFCONSTANT'):
    ed=n.find('EMBEDDEDDATA');a=int(ed.get('mmedaddress'),0);size=int(ed.get('mmedelementsizebits'))//8
    assert 0x4000<=a<a+size<=0x6000 and n.find('MATH').get('equation')=='X'
for n in extras:
    a=int(n.find('EMBEDDEDDATA').get('mmedaddress'),0)
    for table in after.findall('XDFTABLE'):
        ed=table.find("XDFAXIS[@id='z']/EMBEDDEDDATA")
        start=int(ed.get('mmedaddress'),0);size=int(ed.get('mmedrowcount'))*int(ed.get('mmedcolcount'))
        assert not start<=a<start+size
assert all(len(n.text or '')<=510 for n in after.iter('description'))
(out/'M43B16_276_SW914_Raw_Research_v4.xdf').unlink()
(out/'M43B16_276_SW914_Raw_Research_v5.xdf').write_bytes(new)
assert (out/'BMW_M172_276_914_Checksum.dll').read_bytes()==(src/'BMW_M172_276_914_Checksum.dll').read_bytes()
audit=json.loads((out/'ADDRESS_AUDIT.json').read_text());audit['records'].extend(records)
(out/'ADDRESS_AUDIT.json').write_text(json.dumps(audit,indent=2)+'\n')
with (out/'ADDRESS_AUDIT.csv').open('w',newline='') as f:
    w=csv.writer(f);w.writerow(['kind','SW591_header','SW914_header','SW914_cells_start','SW914_cells_end','rows','columns','title','evidence'])
    for x in audit['records']:w.writerow([x['kind'],x['source_header'],x['header'],x['data'],x['end'],x['rows'],x['cols'],x['title'],x['basis']])
for name in ('test_sw914_postprocessing.py','revise_sw914_postprocessing_xdf.py'):shutil.copyfile(ROOT/name,out/'research'/name)
result=json.loads(subprocess.check_output(['python3',str(ROOT/'test_sw914_postprocessing.py')]))
result['xdf_validation']={'status':'passed','tables':180,'constants':45,'checksum':1,'new_raw_thresholds':8,
 'existing_definitions':'unchanged except 6 table descriptions','checksum_DLL':'identical to v4'}
(out/'POSTPROCESSING_TEST_RESULTS.json').write_text(json.dumps(result,indent=2)+'\n')
readme=(out/'README_EN.md').read_text().replace('Raw Research v4','Raw Research v5').replace('Research_v4.xdf','Research_v5.xdf').replace('37 raw parameters','45 raw parameters')
readme=re.sub(r'Raw Research XDF v\d+', 'Raw Research XDF v5', readme)
readme=readme.replace('The v3 definition has not yet been opened by the owner.','The owner subsequently confirmed v3 and v4 work in TunerPro.')
readme=readme.replace('v3 was confirmed to open and work by the owner; v4 has structural validation only and has not yet been opened in TunerPro.','Both v3 and v4 were confirmed to open and work in TunerPro by the owner.')
readme+='\n## v5: correction gates and postprocessing\n\nEight raw correction-gate bytes were added; six spark-candidate descriptions now explain the actual external helper3815 operation. See POSTPROCESSING_RESEARCH_EN.md and POSTPROCESSING_TEST_RESULTS.json. The DLL and all existing numerical definitions are unchanged. v4 was confirmed working in TunerPro by the owner; v5 has programmatic validation and awaits a GUI check. No BIN is modified or included.\n'
(out/'README_EN.md').write_text(readme)
print('v5 validated: 180 tables, 45 constants, 1 checksum; 6 descriptions changed; DLL unchanged.')

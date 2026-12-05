"""Build v9 from preserved v8 and the completed v9 audit."""
import csv,hashlib,json,shutil,subprocess,sys
from copy import deepcopy
from pathlib import Path
import xml.etree.ElementTree as ET
from zipfile import ZipFile,ZIP_DEFLATED
w=Path(__file__).resolve().parent;source=w/'v8';out=w/'v9'
checks=json.loads((w/'audit_v9.json').read_text());assert checks['status']=='passed'
out.mkdir(exist_ok=False)
old='M43B16_276_SW914_Raw_Research_v8.xdf';new=old.replace('v8','v9')
for p in source.iterdir():
 if p.name in (old,'SHA256.json'):continue
 if p.is_dir():shutil.copytree(p,out/p.name,ignore=shutil.ignore_patterns('__pycache__'))
 else:shutil.copy2(p,out/p.name)
root=ET.parse(source/old).getroot();before=deepcopy(root)
root.find('XDFHEADER/deftitle').text=root.findtext('XDFHEADER/deftitle').replace('v8','v9')
root.find('XDFHEADER/description').text='SW914 external EPROM research v9. Adds three 158-byte direct-index curves verified from external instructions. 183 tables, 47 constants. Raw units. See SW914_V9_RESEARCH_IT.md. Internal arithmetic and physical units remain unverified. Checksum DLL v1.1.0.'
audit=json.loads((out/'ADDRESS_AUDIT.json').read_text())
for i,base in enumerate((0x4974,0x4a12,0x4ab0)):
 n=deepcopy(root.find('XDFTABLE'));n.set('uniqueid',hex(0x9600+i));title=f'{base:04X} - Direct RAM3B curve - variant {i+1}'
 n.find('title').text=title
 n.find('description').text=f'158 raw bytes at {base:04X}-{base+157:04X}, no encoded axis header. Selector 7A12 loads DPTR. CODE3B3E-3B50 reads index clamp(175-RAM3B,0,157) directly, without interpolation. Index 0 covers RAM3B 175-255; index 157 covers 0-18. Stock copies equal. Internal 054E/05C8 transform the result; physical units unknown. See SW914_V9_RESEARCH_IT.md.'
 x=n.find("XDFAXIS[@id='x']");x.find('units').text='Direct index (RAM3B reversed, clamped)';x.find('indexcount').text='158'
 for label in list(x.findall('LABEL')):x.remove(label)
 pos=list(x).index(x.find('MATH'))
 for idx in range(158):x.insert(pos+idx,ET.Element('LABEL',index=str(idx),value=str(idx)))
 z=n.find("XDFAXIS[@id='z']/EMBEDDEDDATA");z.set('mmedaddress',hex(base));z.set('mmedcolcount','158');z.set('mmedrowcount','1')
 n.find('CATEGORYMEM').set('category','4');root.append(n)
 assert all(not(int(r['header'],16)<=base+157 and int(r['end'],16)>=base) for r in audit['records'])
 audit['records'].append(dict(kind='direct_curve',source_header='4892' if base==0x4ab0 else '47F4',header=f'{base:04X}',data=f'{base:04X}',end=f'{base+157:04X}',rows=1,cols=158,title=title,basis='External selector 7A12 and direct MOVC at 3B50; no encoded axis',axes=[dict(axis='x',ram='3B',index_formula='clamp(175-RAM3B,0,157)',points=list(range(158)))],pointer_evidence=[]))
ET.indent(root,space='  ');(out/new).write_bytes(ET.tostring(root,encoding='ascii',xml_declaration=True).replace(b'\n',b'\r\n'))
(out/'ADDRESS_AUDIT.json').write_text(json.dumps(audit,indent=2)+'\n')
with (out/'ADDRESS_AUDIT.csv').open('w',newline='') as f:
 writer=csv.writer(f);writer.writerow(['kind','SW591_header','SW914_header','SW914_cells_start','SW914_cells_end','rows','columns','title','evidence'])
 for r in audit['records']:writer.writerow([r[k] for k in ('kind','source_header','header','data','end','rows','cols','title','basis')])
with (out/'DIRECT_CURVE_INPUTS.csv').open('w',newline='') as f:
 writer=csv.writer(f);writer.writerow(['RAM3B','index','address_4974','address_4A12','address_4AB0','raw_4974','raw_4A12','raw_4AB0'])
 for r in checks['mappings']:writer.writerow([r['ram3b'],r['index']]+r['addresses']+r['values'])
for name in ('audit_v9.py','build_v9.py','test_inspect_v9.py'):shutil.copy2(w/name,out/'research'/name)
# Ensure the packaged regression script can import the parent-directory utility.
p=out/'research/test_inspect_v9.py';s=p.read_text().replace('from inspect_sw914 import inspect','import sys\nsys.path.insert(0, str(Path(__file__).resolve().parent.parent))\nfrom inspect_sw914 import inspect');p.write_text(s)
for name in ('inspect_sw914.py','SW914_V9_RESEARCH_IT.md'):shutil.copy2(w/name,out/name)
shutil.copy2(w/'audit_v9.json',out/'V9_RESEARCH_AUDIT.json')
(out/'README_EN.md').write_text('V9: Open '+new+'. See SW914_V9_RESEARCH_IT.md. 183 tables, 47 constants. Direct-curve X axes are memory indices, not physical units. inspect_sw914.py is read-only.\n\nHistorical notes follow.\n\n'+(out/'README_EN.md').read_text())
r=subprocess.run([sys.executable,str(out/'research/test_inspect_v9.py'),'--bin',str(w/'Bin ori E36.BIN'),'--package',str(out)],capture_output=True,text=True,check=True)
(out/'V9_INSPECT_TEST_RESULTS.json').write_text(r.stdout)
after=ET.parse(out/new).getroot()
assert len(after.findall('XDFTABLE'))==183 and len(after.findall('XDFCONSTANT'))==47
assert all(len(n.text or '')<=510 for n in after.iter('description'))
uids=[n.get('uniqueid') for n in after if n.get('uniqueid')];assert len(uids)==len(set(uids))
for n in list(after)[-3:]:after.remove(n)
for tree in (before,after):
 tree.find('XDFHEADER/deftitle').text='TITLE';tree.find('XDFHEADER/description').text='DESCRIPTION';ET.indent(tree,space='  ')
assert ET.tostring(before)==ET.tostring(after)
assert (out/'BMW_M172_276_914_Checksum.dll').read_bytes()==(source/'BMW_M172_276_914_Checksum.dll').read_bytes()
(out/'V9_PACKAGE_CHECKS.json').write_text(json.dumps(dict(status='passed',tables=183,constants=47,prior_definitions_unchanged=227,new_curve_bytes=474,new_ranges_overlap_previous=False,checksum_dll_unchanged=True,tunerpro_open_tested=False),indent=2)+'\n')
manifest={str(p.relative_to(out)):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(out.rglob('*')) if p.is_file() and '__pycache__' not in p.parts}
(out/'SHA256.json').write_text(json.dumps(manifest,indent=2)+'\n')
zip_path=w.parent/'output/BMW_M43B16_SW914_XDF_Research_v9.zip'
with ZipFile(zip_path,'w',ZIP_DEFLATED) as z:
 for name in list(manifest)+['SHA256.json']:z.write(out/name,name)
with ZipFile(zip_path) as z:
 assert z.testzip() is None
 assert all(hashlib.sha256(z.read(n)).hexdigest()==h for n,h in manifest.items())
print(zip_path);print(r.stdout)

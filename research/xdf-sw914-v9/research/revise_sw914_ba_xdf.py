"""Build a metadata-only v4 from the validated v3 working package."""
from pathlib import Path
from copy import deepcopy
import shutil, re, json, hashlib, zipfile, subprocess
import xml.etree.ElementTree as E
ROOT=Path(__file__).resolve().parent
src=ROOT/'output/sw914_xdf_package_v3';out=ROOT/'output/sw914_xdf_package_v4'
shutil.copytree(src,out,dirs_exist_ok=True,copy_function=shutil.copyfile)
old=(src/'M43B16_276_SW914_Raw_Research_v3.xdf').read_bytes()
raw=old.decode('ascii').replace('Raw Research v3','Raw Research v4')
before=E.fromstring(old);root=E.fromstring(raw);changed=0
def update(m):
    global changed
    n=E.fromstring(m.group(0));desc=n.find('description')
    if desc is None or 'External selector CODE' not in (desc.text or ''):return m.group(0)
    desc.text=desc.text.replace('Descriptor context must be retained from 787A. Family name is a hypothesis; raw cells/axes, no physical conversion.',
       'Context: 787A. BA write candidate 760C-7611 crosses unread ROM0B92; R0 preservation unverified. Raw units; family unconfirmed.')
    assert len(desc.text)<=510,len(desc.text)
    changed+=1;n.tail=None
    return E.tostring(n,encoding='unicode')
raw=re.sub(r'<XDFTABLE\b.*?</XDFTABLE>',update,raw,flags=re.S)
assert changed==16
new=raw.replace('\r\n','\n').replace('\n','\r\n').encode('ascii');after=E.fromstring(new)
for tag in ('XDFTABLE','XDFCONSTANT','XDFCHECKSUM'):
    aa=before.findall(tag);bb=after.findall(tag);assert len(aa)==len(bb)
    for a,b in zip(aa,bb):
        a,b=deepcopy(a),deepcopy(b)
        for n in (a,b):
            n.tail=None
            for d in n.findall('description'):n.remove(d)
        assert E.tostring(a)==E.tostring(b)
assert (out/'BMW_M172_276_914_Checksum.dll').read_bytes()==(src/'BMW_M172_276_914_Checksum.dll').read_bytes()
(out/'M43B16_276_SW914_Raw_Research_v3.xdf').unlink()
(out/'M43B16_276_SW914_Raw_Research_v4.xdf').write_bytes(new)
for name in ('test_sw914_ba_origin.py','revise_sw914_ba_xdf.py'):shutil.copyfile(ROOT/name,out/'research'/name)
result=json.loads(subprocess.check_output(['python3',str(ROOT/'test_sw914_ba_origin.py')]))
result['xdf_metadata_only_check']='passed: 180 tables, 37 constants, 1 checksum; all definitions except 16 descriptions unchanged'
(out/'BA_ORIGIN_TEST_RESULTS.json').write_text(json.dumps(result,indent=2)+'\n')
readme=(out/'README_EN.md').read_text().replace('Research v3','Research v4').replace('Research_v3.xdf','Research_v4.xdf')
readme+='\n## v4: BA source boundary\n\nThe 16 selected-map descriptions now link to the candidate BA update at CODE760C-7611. See BA_ORIGIN_RESEARCH_EN.md. Numeric definitions and checksum DLL are unchanged. No physical names were inferred from unknown internal helpers. v3 was confirmed to open and work by the owner; v4 has structural validation only and has not yet been opened in TunerPro.\n'
(out/'README_EN.md').write_text(readme)
print('Validated metadata-only XDF v4; package awaits research note and manifest.')

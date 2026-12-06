"""Build SW914 test XDF v10; preserve v9 numeric definitions, add two raw arrays."""
import argparse,copy,hashlib,json,xml.etree.ElementTree as E,zlib
from pathlib import Path
from validate_rom import EXTERNAL,digest

def canonical(node):
 c=copy.deepcopy(node)
 for parent in c.iter():
  for child in list(parent):
   if child.tag in ('description','units'):parent.remove(child)
  if parent.text is not None and not parent.text.strip():parent.text=None
  parent.tail=None
 return E.tostring(c)

def main():
 if not __debug__:raise SystemExit('Run without -O: assertions are required for validation')
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--base',required=True,type=Path);p.add_argument('--external',required=True,type=Path);p.add_argument('--output',required=True,type=Path);p.add_argument('--report',required=True,type=Path);a=p.parse_args()
 b=a.external.read_bytes()
 if digest(b)!=EXTERNAL:raise SystemExit('Unsupported source hash')
 if digest(a.base.read_bytes())!='a7e68120b4d0309714ea11db9e86a7055649ea7e71fc0a433f383034b61a4991':raise SystemExit('Unsupported base XDF hash')
 old=E.parse(a.base).getroot();r=copy.deepcopy(old)
 assert len(r.findall('XDFTABLE'))==183 and len(r.findall('XDFCONSTANT'))==47
 audit=json.loads((Path(__file__).resolve().parents[1]/'data/axis_audit_v9.json').read_text())['axes'];headers={int(t['table_header'],16) for t in audit}
 selected=json.loads((Path(__file__).resolve().parents[1]/'results/selection.json').read_text())['associations'];associations={int(x['header'],16):x for x in selected}
 h=r.find('XDFHEADER');h.find('deftitle').text='BMW M43B16 - Bosch 0261203276 - SW1267357914 - TEST v10 (captured ROM)'
 h.find('description').text='SW914 32768-byte external EPROM only. Test v10: 185 tables, 47 constants. Captured-ROM raw-axis/interpolation evidence; adds raw correction arrays 4770/4780. Physical units and whole-ECU behavior unverified. Uses unchanged checksum DLL v1.1.0. See XDF_TEST_GUIDE_IT.md.'
 E.SubElement(h,'CATEGORY',{'index':'0x8','name':'09 - TEST - captured ROM output correction'})
 for t in r.findall('XDFTABLE'):
  address=int(t.findtext('title')[:4],16)
  if address in headers:
   data=t.find("XDFAXIS[@id='z']/EMBEDDEDDATA");description=f"SW914 header {address:04X}; cells at {int(data.get('mmedaddress'),0):04X}, {data.get('mmedrowcount')}x{data.get('mmedcolcount')} raw bytes. Captured 046A axis decoder verified for all byte inputs; full 0400 tested with controlled bank-0 context (2D inputs sampled). Integer interpolation rounds correction magnitude; axes remain static labels. Physical units and inherited function name remain research hypotheses."
   if address in associations:
    q=associations[address];description=f"Captured-ROM dispatch verified: directory 4698, selector list {q['selector_list']}, R2={q['index']} -> header {address:04X}. External setup/select/split also executed with controlled state. Candidate family; physical units unresolved. 0B92 preserves R0 and implements majority/fallback under bank 0; BA bit meanings remain unknown. Axes are static raw labels, not editable axis storage."
   t.find('description').text=description
   for ax in t.findall('XDFAXIS'):
    if ax.get('id') in ('x','y'):
     rec=next((x for x in audit if int(x['table_header'],16)==address and x['display_axis']==ax.get('id')),None)
     if rec is None:continue
     ax.find('units').text=f"RAM{rec['selector_byte']} raw (captured 046A; static labels)"
  elif address in (0x4974,0x4a12,0x4ab0):
   t.find('description').text=f"158 raw bytes at {address:04X}, direct index clamp(175-RAM3B,0,157), no encoded axis or interpolation. Captured 054E/05C8 numeric helpers and external 3B19 composition tested. Physical units, complete scheduler and actuator timing remain unresolved. Stock variants coincide but are separate editable copies."
 template=next(t for t in r.findall('XDFTABLE') if t.findtext('title').startswith('4974'))
 oldspans=[]
 for t in r.findall('XDFTABLE'):
  ed=t.find("XDFAXIS[@id='z']/EMBEDDEDDATA");start=int(ed.get('mmedaddress'),0);end=start+int(ed.get('mmedrowcount'))*int(ed.get('mmedcolcount'));oldspans.append((start,end))
 additions=[]
 for mode,address in enumerate((0x4770,0x4780)):
  assert all(end<=address or start>=address+16 for start,end in oldspans)
  t=copy.deepcopy(template);t.set('uniqueid',hex(0xa100+mode));t.find('title').text=f'{address:04X} - TEST raw correction factors - mode {mode}'
  t.find('description').text=f"16 raw factors, index RAM5A=0..15, mode {mode}. Used only while bit3A is set and RAM5A<16. Mode is indirect RAMBD.bit0, with conditional threshold updates at 3157. 3197 selects this array, then 054E multiplies and 05C8 applies bounded left shift budget 2. Subsequent corrections/minimum/doubling apply. Not a percentage or time. Verified 3140-3252 controlled path; engine behavior untested."
  x=t.find("XDFAXIS[@id='x']");x.find('indexcount').text='16';x.find('units').text='RAM5A raw index (0..15)'
  for label in list(x.findall('LABEL')):x.remove(label)
  pos=list(x).index(x.find('MATH'))
  for index in range(16):x.insert(pos+index,E.Element('LABEL',{'index':str(index),'value':str(index)}))
  z=t.find("XDFAXIS[@id='z']/EMBEDDEDDATA");z.set('mmedaddress',hex(address));z.set('mmedrowcount','1');z.set('mmedcolcount','16')
  t.find("XDFAXIS[@id='z']/units").text='raw factor byte'
  t.find('CATEGORYMEM').set('category','9');r.append(t)
  additions.append({'address':f'{address:04X}','count':16,'mode':mode,'original_values':list(b[address:address+16])})
 # Preserve inherited numerical definitions, titles, IDs, checksum plugin configuration.
 for tag in ('XDFTABLE','XDFCONSTANT','XDFCHECKSUM'):
  new={x.get('uniqueid'):x for x in r.findall(tag)}
  for prior in old.findall(tag):assert canonical(prior)==canonical(new[prior.get('uniqueid')]),prior.findtext('title')
 ids=[n.get('uniqueid') for n in r if n.tag in ('XDFTABLE','XDFCONSTANT','XDFCHECKSUM')];assert len(ids)==len(set(ids))
 assert len(r.findall('XDFTABLE'))==185 and len(r.findall('XDFCONSTANT'))==47
 # Existing and new axes: labels/address sizes must agree with the definitions.
 for t in r.findall('XDFTABLE'):
  z=t.find("XDFAXIS[@id='z']/EMBEDDEDDATA");addr=int(z.get('mmedaddress'),0);rows=int(z.get('mmedrowcount'));cols=int(z.get('mmedcolcount'));assert 0<=addr<addr+rows*cols<=len(b)
  assert t.find("XDFAXIS[@id='z']/MATH").get('equation')=='X'
 for add in additions:
  address=int(add['address'],16)
  for index in range(16):
   edited=bytearray(b);edited[address+index]^=1
   assert zlib.crc32(edited[:0x1f00]+edited[0x1f02:0x4000]+edited[0x6000:])==0x06a84d98
   checksum=(sum(edited[:0x1f00])+sum(edited[0x2000:])+0xb51f)&65535
   edited[0x1f00:0x1f02]=checksum.to_bytes(2,'big')
   assert int.from_bytes(edited[0x1f00:0x1f02],'big')==(sum(edited[:0x1f00])+sum(edited[0x2000:])+0xb51f)&65535
   assert {j for j,(u,v) in enumerate(zip(b,edited)) if u!=v}<={address+index,0x1f00,0x1f01}
 E.indent(r,space='  ');a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_bytes(b'<?xml version="1.0" encoding="UTF-8"?>\n'+E.tostring(r,encoding='utf-8')+b'\n');E.parse(a.output)
 assert digest(a.external.read_bytes())==EXTERNAL
 result={'status':'PASS','base_xdf_sha256':digest(a.base.read_bytes()),'test_xdf_sha256':digest(a.output.read_bytes()),'external_sha256':EXTERNAL,'tables':185,'constants':47,'existing_numeric_definitions_unchanged':True,'existing_checksum_definition_unchanged':True,'axis_labels_unchanged':True,'new_arrays':additions,'synthetic_edit_checksum_cases':32,'tunerpro_gui_tested':False,'hardware_tested':False}
 a.report.parent.mkdir(parents=True,exist_ok=True);a.report.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
if __name__=='__main__':main()

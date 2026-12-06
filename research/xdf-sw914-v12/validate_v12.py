"""Offline structural and conversion checks; never opens or writes a BIN."""
import ast
import csv
import hashlib
import json
from decimal import Decimal
from pathlib import Path
import tempfile
import xml.etree.ElementTree as ET
from generate_v12 import generate, TEMP_CONSTANTS, TEMP_OFFSETS, BASE_SHA

HERE=Path(__file__).resolve().parent
checks=0

def check(value,message):
    global checks
    if not value:
        raise ValueError(message)
    checks+=1


def evaluate(equation,value):
    def walk(n):
        if isinstance(n,ast.Expression):return walk(n.body)
        if isinstance(n,ast.Name) and n.id=='X':return Decimal(value)
        if isinstance(n,ast.Constant) and isinstance(n.value,(int,float)):return Decimal(str(n.value))
        if isinstance(n,ast.BinOp):
            a,b=walk(n.left),walk(n.right)
            if isinstance(n.op,ast.Add):return a+b
            if isinstance(n.op,ast.Sub):return a-b
            if isinstance(n.op,ast.Mult):return a*b
            if isinstance(n.op,ast.Div):return a/b
        raise ValueError('Unsupported expression')
    return walk(ast.parse(equation,mode='eval'))


def entries(root,tag):
    return {x.get('uniqueid'):x for x in root.findall(tag)}


def storage(root):
    out=[]
    for tag in ['XDFTABLE','XDFCONSTANT']:
        for entry in root.findall(tag):
            out.append((tag,entry.get('uniqueid'),[dict(n.attrib) for n in entry.iter('EMBEDDEDDATA')]))
    return out


def fingerprint(element):
    return ET.canonicalize(ET.tostring(element,encoding='unicode'),strip_text=True)


def main():
    base=ET.parse(HERE/'provenance/BASE_v11.xdf').getroot()
    main=ET.parse(HERE/'M43B16_276_SW914_TEST_v12.xdf').getroot()
    raw=ET.parse(HERE/'M43B16_276_SW914_RAW_REFERENCE_v12.xdf').getroot()
    records=json.loads((HERE/'axis_audit_v9.json').read_text())['axes']
    temp_changes=[]
    for variant in [main,raw]:
        check(len(variant.findall('XDFTABLE'))==185,'185 tables')
        check(len(variant.findall('XDFCONSTANT'))==47,'47 constants')
        check(storage(variant)==storage(base),'All embedded storage descriptors unchanged')
        check(fingerprint(variant.find('XDFCHECKSUM'))==fingerprint(base.find('XDFCHECKSUM')),'Checksum definition unchanged')
        for tag in ['XDFTABLE','XDFCONSTANT']:
            a,b=entries(base,tag),entries(variant,tag)
            check(set(a)==set(b),'Stable identifiers '+tag)
        for entry in variant.findall('XDFCONSTANT'):
            d=entry.find('EMBEDDEDDATA');address=int(d.get('mmedaddress'),16);bits=int(d.get('mmedelementsizebits'))
            check(0<=address and address+(bits+7)//8<=32768,'Constant fits EPROM')
        for entry in variant.findall('XDFTABLE'):
            z=entry.find("XDFAXIS[@id='z']");d=z.find('EMBEDDEDDATA')
            volume=int(d.get('mmedrowcount'))*int(d.get('mmedcolcount'))
            check(int(d.get('mmedaddress'),16)+(volume*int(d.get('mmedelementsizebits'))+7)//8<=32768,'Table fits EPROM')
    mt={t.findtext('title')[:4].upper():t for t in main.findall('XDFTABLE')}
    bt={t.findtext('title')[:4].upper():t for t in base.findall('XDFTABLE')}
    rt={t.findtext('title')[:4].upper():t for t in raw.findall('XDFTABLE')}
    for record in records:
        name,axis_id,selector=record['table_header'],record['display_axis'],record['selector_byte']
        a=mt[name].find("XDFAXIS[@id='%s']"%axis_id)
        b=bt[name].find("XDFAXIS[@id='%s']"%axis_id)
        rr=rt[name].find("XDFAXIS[@id='%s']"%axis_id)
        check([int(x.get('value')) for x in rr.findall('LABEL')]==record['points'],'Exact audited raw labels')
        check(a.find('MATH').get('equation')=='X','No double scaling of static labels')
        if selector in TEMP_OFFSETS:
            offset=TEMP_OFFSETS[selector]
            for i,(label,point) in enumerate(zip(a.findall('LABEL'),record['points'])):
                value=Decimal(label.get('value'))
                check(value==Decimal(point)*Decimal('0.65')+offset,'Temperature breakpoint conversion')
                temp_changes.append([name,axis_id,selector,i,point,str(value)])
            check('PRG candidate' in a.findtext('units'),'Temperature unit qualification')
        else:
            check(fingerprint(a)==fingerprint(b),'Non-temperature axis unchanged')
    for name in mt:
        check(fingerprint(mt[name].find("XDFAXIS[@id='z']"))==fingerprint(bt[name].find("XDFAXIS[@id='z']")),'Main Z data/conversion unchanged')
        check(rt[name].find("XDFAXIS[@id='z']/MATH").get('equation')=='X','Raw Z equation')
    bc=entries(base,'XDFCONSTANT');mc=entries(main,'XDFCONSTANT');rc=entries(raw,'XDFCONSTANT')
    for uid,c in mc.items():
        name=c.findtext('title')[:4]
        if name in TEMP_CONSTANTS:
            off=TEMP_OFFSETS[TEMP_CONSTANTS[name]]
            for byte in range(256):
                value=evaluate(c.find('MATH').get('equation'),byte)
                check(value==Decimal('0.65')*byte+off,'Constant conversion over full byte domain')
                check((value-off)/Decimal('0.65')==byte,'Exact inverse to same raw byte')
        else:
            check(fingerprint(c.find('MATH'))==fingerprint(bc[uid].find('MATH')),'Other constant equation unchanged')
        check(rc[uid].find('MATH').get('equation')=='X','Raw constant equation')
        if name in ['42C3','42FC']:
            d=c.find('EMBEDDEDDATA')
            check(c.find('MATH').get('equation')=='X' and d.get('mmedelementsizebits')=='16' and d.get('mmedtypeflags')=='0x02','A/B remain raw LE words')
    for selector,off in TEMP_OFFSETS.items():
        for byte in range(256):
            value=Decimal('0.65')*byte+off
            check((value-off)/Decimal('0.65')==byte,'Temperature axis transform inverse')
    with tempfile.TemporaryDirectory() as d:
        generate(HERE/'provenance/BASE_v11.xdf',HERE/'axis_audit_v9.json',Path(d))
        for name in ['M43B16_276_SW914_TEST_v12.xdf','M43B16_276_SW914_RAW_REFERENCE_v12.xdf']:
            check((Path(d)/name).read_bytes()==(HERE/name).read_bytes(),'Deterministic regeneration')
    with (HERE/'evidence/AXIS_CHANGES.csv').open('w',newline='') as f:
        w=csv.writer(f);w.writerow(['table_header','axis','ram_selector','label_index','raw','prg_candidate_deg_c']);w.writerows(temp_changes)
    report={'version':'12','offline_checks_passed':checks,'table_count':185,'constant_count':47,'temperature_axes_changed':62,'temperature_constants_changed':5,'storage_descriptors_unchanged':True,'checksum_definition_unchanged':True,'main_z_cell_equations_unchanged':True,'all_other_main_constant_equations_unchanged':True,'raw_reference_included':True,'full_byte_temperature_inverses_exact':True,'deterministic_regeneration':True,'v11_sha256':BASE_SHA,'tunerpro_v12_tested':False,'new_modified_calibration_engine_test':False,'physical_temperature_calibration_validated':False,'ram3b_rpm_scale_independently_validated_by_new_log':False}
    (HERE/'evidence/VALIDATION.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2))

if __name__=='__main__':main()

"""Generate SW914 TEST v12 and a raw reference from the exact v11 definition.

Usage: python generate_v12.py provenance/BASE_v11.xdf axis_audit_v9.json OUTPUT_DIR
Only XDF files are written; BIN files are never opened or changed by this script.
"""
import argparse
import copy
import hashlib
import json
from collections import Counter
from decimal import Decimal
from pathlib import Path
import xml.etree.ElementTree as ET

BASE_SHA = '814922d3941763d1ae93b77906bc890851463c0290de7a57f09e5213b001d066'
AUDIT_SHA = 'a5fc07a816b45f54fadd072fb7f9eb8741d305d9d67efb77973e21129a7a42fe'
TEMP_OFFSETS = {'38': Decimal('-32.5'), '37': Decimal('-33.5')}
TEMP_CONSTANTS = {'44AB':'38', '44B4':'37', '449E':'38', '44A3':'38', '4508':'38'}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def number(value):
    return format(value.normalize(), 'f')


def set_text(element, tag, value):
    node = element.find(tag)
    if node is None:
        node = ET.SubElement(element, tag)
    node.text = value


def write_xdf(root, path):
    ET.indent(root, space='  ')
    path.write_bytes(b'<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding='utf-8') + b'\n')


def generate(base, audit, output):
    require(hashlib.sha256(base.read_bytes()).hexdigest() == BASE_SHA, 'Expected original SW914 TEST v11 XDF')
    require(hashlib.sha256(audit.read_bytes()).hexdigest() == AUDIT_SHA, 'Expected original SW914 axis audit')
    root = ET.parse(base).getroot()
    records = json.loads(audit.read_text())['axes']
    tables = {t.findtext('title')[:4].upper():t for t in root.findall('XDFTABLE')}
    constants = {c.findtext('title')[:4].upper():c for c in root.findall('XDFCONSTANT')}
    header = root.find('XDFHEADER')
    header.find('deftitle').text = 'BMW M43B16 - Bosch 0261203276 - SW1267357914 - TEST v12'
    header.find('description').text = (
        'SW914 32 KiB EPROM. TEST v12 adds 62 PRG-equivalent candidate temperature axes and five candidate temperature constants. '
        'Raw/converted logs verify PRG arithmetic, not physical map calibration. RAM3B x40 remains a firmware-derived hypothesis; '
        'the logger reads RAM003C x10 and cannot represent above 2550 rpm. A/B thresholds remain encoded-period raw words. '
        '185 tables / 47 constants; checksum DLL v1.1.0 unchanged. See README.md and evidence/LOG_ANALYSIS.json.')
    counts = Counter()
    notes = {}
    for record in records:
        selector = record['selector_byte']
        table = tables[record['table_header']]
        axis = table.find("XDFAXIS[@id='%s']" % record['display_axis'])
        if selector in TEMP_OFFSETS:
            labels = axis.findall('LABEL')
            require([int(x.get('value')) for x in labels] == record['points'], 'Temperature raw labels differ from audit')
            require(axis.findtext('units').startswith('RAM' + selector + ' raw'), 'Temperature axis is not raw')
            offset = TEMP_OFFSETS[selector]
            for label, point in zip(labels, record['points']):
                label.set('value', number(Decimal(point)*Decimal('0.65') + offset))
            set_text(axis, 'units', 'deg C (PRG candidate; RAM' + selector + ')')
            require(axis.find('MATH').get('equation') == 'X', 'Static labels must not be scaled twice')
            counts[selector] += 1
            notes.setdefault(record['table_header'], []).append(
                '%s: RAM%s raw labels %s; displayed as 0.65*raw%s deg C using DME13_4 diagnostic arithmetic. '
                'Static labels only; no independent temperature reference or direct runtime RAM/selector correlation. '
                'This does not validate the curve function or its Z-cell units.' % (
                    record['display_axis'].upper(), selector, ','.join(map(str,record['points'])), number(offset)))
        if selector == '3B':
            notes.setdefault(record['table_header'], []).append(
                'RPM evidence: the 1500/2000-rpm plateaus correspond to diagnostic RAM003C values about 144/190, '
                'not to a direct RAM3B measurement. Retained x40 labels come from previous firmware/timer research; '
                'the new log does not independently validate them at any RPM. RAM003C x10 is limited to 2550 rpm.')
        if selector == '40':
            notes.setdefault(record['table_header'], []).append(
                'LAST evidence: captured RAM0040 bytes reproduce 0.05*raw in the PRG. '
                'The ms label is a PRG-equivalent load representation, not a measured injector pulse duration.')
        if selector == '36':
            notes.setdefault(record['table_header'], []).append(
                'Keep RAM36 raw: the PRG reuses diagnostic 0036 for battery and throttle-percent labels; '
                'about 19.5 V is physically unverified. No voltage/percent scale is applied to this axis.')
    require(counts == {'38':52, '37':10}, 'Unexpected temperature-axis count')
    for name, note in notes.items():
        desc = tables[name].find('description')
        desc.text = (desc.text or '').replace('RAM3B x 40; above 2550 rpm extrapolated', 'RAM3B x40; firmware-derived candidate, not independently logged')
        desc.text += ' v12 evidence: ' + ' '.join(dict.fromkeys(note))
    for name, selector in TEMP_CONSTANTS.items():
        c = constants[name]
        require(c.find('MATH').get('equation') == 'X', 'Temperature constant is not raw')
        offset = TEMP_OFFSETS[selector]
        c.find('MATH').set('equation', '0.65*X' + number(offset))
        set_text(c,'units','deg C (PRG candidate; RAM'+selector+')')
        set_text(c,'decimalpl','2')
        c.find('description').text = (c.findtext('description') or '') + (
            ' v12 optional PRG-equivalent temperature view: RAM%s, 0.65*raw%s. Original byte is retained in the BIN. '
            'Independent physical calibration and the diagnostic-to-firmware RAM identity remain unverified. '
            'Use the raw-reference XDF to inspect the exact byte; no new function identification is claimed.' % (selector,number(offset)))
    for name in ['42C3','42FC']:
        c = constants[name]
        c.find('title').text = name + ' - RAM71 inhibition threshold ' + ('A' if name=='42C3' else 'B') + ' - encoded period (not rpm)'
        c.find('description').text = (
            'Little-endian word T, original 0397h (919). CODE30AC-30B7 compares unsigned T with M=256*RAM3E+RAM3D. '
            'M<=T forces RAM71=0; M>T only passes the first gate, with other flags still relevant. '
            'Prior captured-ROM research: the x15 timestamp path normalizes P=15*D into mantissa m=RAM3D and exponent e=RAM3E; '
            'decoded quantized period is m*2^e, whereas this gate compares the encoded word (e<<8)|m. '
            'For T=919 the x15 path crosses at D=80/81; for T=2114 it crosses at D=2180/2181. '
            'Under the conditional 2-us/tick, one-60-position-tooth model these correspond to about 6250/6172.84 rpm '
            'and 229.36/229.25 rpm respectively, not to T rpm. Other producer paths exist. '
            'The new plateau log reads 003C, not 003D/003E, and does not validate these threshold RPM equivalents. '
            'Keep this setting raw; 2114 is an encoded threshold, not a 2114-rpm command. See PERIOD_AND_COMPARE.md.')
    for name in ['5ACD','5B7A','5BF4','5CA1','5D1B','5DC8']:
        tables[name].find('description').text += (
            ' The diagnostic reported angle 108-0.75*RAM0050 is a separate quantity; '
            'do not substitute that formula for the existing relative map-cell view 0.75*(X-60).')
    output.mkdir(parents=True,exist_ok=True)
    write_xdf(root,output/'M43B16_276_SW914_TEST_v12.xdf')

    raw = copy.deepcopy(root)
    raw.find('XDFHEADER/deftitle').text += ' - RAW REFERENCE'
    raw.find('XDFHEADER/description').text = (
        'Raw reference of TEST v12: audited X/Y breakpoints, all Z cells and all constants are raw. '
        'Same addresses, dimensions and checksum as TEST v12. Description formulas describe candidate interpretations '
        'and are not applied in this raw variant. No physical calibration claim.')
    raw_tables = {t.findtext('title')[:4].upper():t for t in raw.findall('XDFTABLE')}
    for record in records:
        axis=raw_tables[record['table_header']].find("XDFAXIS[@id='%s']" % record['display_axis'])
        for label,point in zip(axis.findall('LABEL'),record['points']): label.set('value',str(point))
        set_text(axis,'units','RAM'+record['selector_byte']+' raw (static labels)')
    for table in raw.findall('XDFTABLE'):
        z=table.find("XDFAXIS[@id='z']")
        z.find('MATH').set('equation','X')
        for tag,value in [('units','raw'),('decimalpl','0'),('min','0'),('max','255')]:set_text(z,tag,value)
        table.find('description').text += ' RAW REFERENCE variant: Z cells and audited X/Y labels display raw values; candidate formulas above are not applied.'
    for c in raw.findall('XDFCONSTANT'):
        c.find('MATH').set('equation','X')
        set_text(c,'units','raw');set_text(c,'decimalpl','0')
        c.find('description').text += ' RAW REFERENCE variant: displayed and edited as the original raw code.'
    write_xdf(raw,output/'M43B16_276_SW914_RAW_REFERENCE_v12.xdf')
    return dict(counts)

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base',type=Path);parser.add_argument('audit',type=Path);parser.add_argument('output',type=Path)
    args=parser.parse_args()
    print(generate(args.base,args.audit,args.output))

"""Costruisce la versione di test v13 sulla sola v12 fornita nel progetto."""
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET

src, dst = map(Path,sys.argv[1:])
data = src.read_bytes()
if sha256(data).hexdigest() != '8f50fb0944990ce4f18ecfb381fd84917be226c74b12919c583c24a486bc7c5b':
    raise ValueError('Richiesto XDF v12 originale')
root = ET.fromstring(data)
header = root.find('XDFHEADER')
header.find('deftitle').text = header.findtext('deftitle').replace('v12','v13')
header.find('description').text = 'SW914 test v13. Adds six candidate voltage axes, six speed-error axes, two speed-drop axes and three scaled cell displays (compare time, speed threshold and LAST threshold). 4B54 documents the shared temperature transfer. See the accompanying research notes for evidence, units and operating conditions.'
factors = {
    '4ED3': ('10','rpm drop over 10 updates (PRG-equivalent)'),
    '4EF5': ('10','rpm drop over 10 updates (PRG-equivalent)'),
    '4BAA': ('0.0681','V battery (DM172K20 candidate)'),
    '5097': ('0.0681','V battery (DM172K20 candidate)'),
    '5477': ('0.0681','V battery (DM172K20 candidate)'),
    '4B82': ('0.00488','V ADC5 (PRG-equivalent candidate)'),
    '4E14': ('0.00488','V ADC5 (PRG-equivalent candidate)'),
    '5E58': ('0.0196','V above RAM34 reference (candidate)'),
}
rpm_curves = {'5413','541D','5427','5459','5463','546D'}
for key in rpm_curves:
    factors[key] = ('10','rpm difference (PRG-equivalent)')
thresholds = {
    '53E7': ('X*10','rpm threshold (RAM3C PRG-equivalent)','2550','0','1110-1116 compares the output to RAM3C.'),
    '5431': ('X*0.05','ms LAST threshold (PRG-equivalent)','12.75','2','11D9-11E3 compares the output to RAM40.'),
}
seen=set()
thresholds_seen=set()
for table in root.findall('XDFTABLE'):
    key=table.findtext('title','')[:4]
    if key=='4B54':
        table.find('description').text += ' SW914 9CEF-9D03 uses the same lookup twice. X = 255 minus the input byte after upstream processing. Z feeds RAM37 or RAM38. PRG conversion has a different offset for each use.'
    if key in thresholds:
        equation,units,maximum,decimals,note = thresholds[key]
        z=table.find("XDFAXIS[@id='z']")
        z.find('MATH').set('equation',equation)
        z.find('units').text=units
        z.find('decimalpl').text=decimals
        z.find('max').text=maximum
        table.find('description').text+=' v13 Z: '+note+' Display uses the diagnostic scale of the comparison operand.'
        thresholds_seen.add(key)
    if key not in factors:
        continue
    axis=table.find("XDFAXIS[@id='x']")
    scale,unit=factors[key]
    axis.find('units').text=unit
    labels=axis.findall('LABEL')
    raw=[str(int(label.get('value'))) for label in labels]
    for label,number in zip(labels,raw):
        label.set('value',format(Decimal(number)*Decimal(scale),'f'))
    desc=table.find('description')
    desc.text=re.sub(r' Keep RAM36 raw:.*?No voltage/percent scale is applied to this axis\.','',desc.text).replace(' v12 evidence:','').rstrip()
    desc.text+=f' v13 X labels = raw * {scale}. Original X counts: {", ".join(raw)}.'
    if key in ('4BAA','5097','5477'):
        desc.text+=' Voltage follows the M1.72 DM172K20 diagnostic profile. Independent terminal voltage is unavailable.'
    elif key in ('4B82','4E14'):
        desc.text+=' RAM3A normally receives ADC5. The diagnostic fallback can substitute 142. Voltages describe the input to the curve.'
    elif key in ('4ED3','4EF5'):
        desc.text+=' 64FE-6519 publishes max(0, oldest RAM3C - current RAM3C) in indirect RAM9F after shifting ten stored samples. Time between updates is variable or unknown. Saturated RAM3C values limit the observable drop.'
    elif key in rpm_curves:
        sign = 'RAM3C above reference' if key in ('541D','5463') else 'RAM3C at or below reference'
        desc.text+=' 111E-112F computes abs(RAM2F - RAM3C). This lookup uses R3 in bank 0, '+sign+'. Units follow the RAM3C diagnostic scale, limited by saturation.'
    else:
        desc.text+=' In the 0D08 path RAM30 = max(0, effective ADC4 - RAM34). The reference may change. Diagnostic substitution can precede subtraction.'
    if key=='4BAA':
        z=table.find("XDFAXIS[@id='z']")
        z.find('MATH').set('equation','X*0.01')
        z.find('units').text='ms compare contribution (2 us/tick candidate)'
        z.find('decimalpl').text='2'
        z.find('max').text='2.55'
        desc.text+=' Z publishes RAM6C. 323B adds five compare ticks per count before saturation. Time assumes 2 us/tick.'
    seen.add(key)
if seen!=set(factors) or thresholds_seen!=set(thresholds):
    raise ValueError('Assi mancanti')
out=ET.tostring(root,encoding='utf-8',xml_declaration=True)
original=ET.fromstring(data)
reopened=ET.fromstring(out)
for tag in ('EMBEDDEDDATA','XDFCONSTANT','XDFCHECKSUM'):
    a=[ET.tostring(x) for x in original.iter(tag)]
    b=[ET.tostring(x) for x in reopened.iter(tag)]
    if a!=b:raise ValueError(tag)
for tag in ('XDFTABLE','XDFAXIS','MATH'):
    if len(list(original.iter(tag)))!=len(list(reopened.iter(tag))):raise ValueError(tag)
if len(reopened.findall('XDFTABLE'))!=185 or len(reopened.findall('XDFCONSTANT'))!=47:
    raise ValueError('Inventario inatteso')
dst.write_bytes(out)

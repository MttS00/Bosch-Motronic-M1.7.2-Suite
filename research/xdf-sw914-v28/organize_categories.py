"""Organize the SW914 v27 XDF by function using the MS43 category convention."""
import argparse
from collections import Counter
from pathlib import Path
import xml.etree.ElementTree as ET

# Each address is the identifier at the start of the existing XDF title.
GROUPS = {
    'Battery Voltage': '4BAA',
    'Checksums': 'checksum',
    'Coolant Temperature': '44AB 449E 44A3 44B4',
    'Engine Speed': '42C3 42FC 42C1 42FA 4295 42CE',
    'Engine Start': '4D72 4DFA 4D8C',
    'Idle Speed': ('53F5 53FF 5409 5413 541D 5427 5459 5463 546D '
                   '53DD 544F 43A0 43A1 43A2 43A3 43A9 43AD'),
    'Ignition': ('4F09 4F13 4F2B 4F37 4F3F 4F73 4F89 4F97 5097 5102 510C 5122 '
                 '5156 5162 5259 5623 5629 5650 5672 567C 56BE '
                 '5ACD 5B7A 5BF4 5CA1 5D1B 5DC8 '
                 '4328 4329 432A 432B 432C 432D 432E 432F 4330 4331 4332 44B2 '
                 '4341 4355 433E 433F 4340 4342 4352 4353 4354 4356'),
    'Injection': ('4C63 56E0 574B 57A9 5814 5872 58DD 593B 59A6 5A04 5A6F '
                  '5032 51E3 5686 56A7 42C9 4302 4339 434D 4316 4317 4318 4319 431A 431B 431C 431D'),
    'Injection - Transient Corrections': (
        '4C9C 4DCA 4CED 4E76 4D3C 4DD8 4CAA 4E33 4D30 4EB9 4D4A 4DE6 '
        '4D50 4DEC 4D5E 4D68 4BDE 4E1C 4BF5 4DB2 4730 4750 4C11 4C1B 4DC0 '
        '4B8A 42CA 4303 4311 4312 4313 4314 4315'),
    'Knock - ADC7 Research': (
        '4874 48B4 48F4 4934 5EA1 5EB3 5EC5 5ED7 5EE9 5EFB 5F0D 5F1D 5F2F '
        '5F41 5F53 5F65 5F77 5F89 5F9B 5FAD 5FBF '
        '4508 4509 450A 450B 450C 450D 450E 450F 4510 4511 4512 4513 4514 '
        '4515 4516 4517 4518 4519 4523'),
    'Lambda Controller': '553B 43C9 4401 43BD 43F5 43BE 43F6',
    'Lambda Sensor - Timing Correction': '4B82 4E14',
    'Load Calculation': '4B98 4DA0 4BB4 4BC2 4BD0',
    'Sensor Definitions': '4B54',
    'Research - Test Definitions': '4770 4780',
    'Research - Unconfirmed Functions': '',
}
SECONDARY = {
    '4BAA': 'Injection',
    '4D72': 'Injection',
    '4DFA': 'Injection',
    '4D8C': 'Injection',
}

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=Path)
parser.add_argument('output', type=Path)
args = parser.parse_args()
tree = ET.parse(args.source)
original = ET.parse(args.source)
header = tree.find('XDFHEADER')
assert 'v27 TEST' in header.findtext('deftitle')
assignments = {}
for group, addresses in GROUPS.items():
    for address in addresses.split():
        if address in assignments:
            raise ValueError(f'Duplicate category assignment for {address}')
        assignments[address] = group

# XDF membership is one-based relative to the header category index.
# The reference MS43 XDF spaces category indexes by four.
indexes = {group: offset * 4 for offset, group in enumerate(GROUPS)}
category_nodes = header.findall('CATEGORY')
position = list(header).index(category_nodes[0])
for node in category_nodes:
    header.remove(node)
for offset, (group, index) in enumerate(indexes.items()):
    header.insert(position + offset, ET.Element('CATEGORY', index=hex(index), name=group))
header.find('deftitle').text = header.findtext('deftitle').replace('v27 TEST', 'v28 TEST')
header.find('description').text = 'SW914 functional categories. ADC7 detection, retard step, correction limit, and recovery.'

counts = Counter()
seen = set()
for item in tree.getroot():
    if item.tag not in ('XDFTABLE', 'XDFCONSTANT', 'XDFCHECKSUM'):
        continue
    address = 'checksum' if item.tag == 'XDFCHECKSUM' else item.findtext('title').split(' - ', 1)[0]
    assert address not in seen
    seen.add(address)
    primary = assignments.get(address, 'Research - Unconfirmed Functions')
    counts[primary] += 1
    memberships = item.findall('CATEGORYMEM')
    position = list(item).index(memberships[0])
    for member in memberships:
        item.remove(member)
    groups = [primary] + ([SECONDARY[address]] if address in SECONDARY else [])
    for offset, group in enumerate(groups):
        item.insert(position + offset, ET.Element('CATEGORYMEM', index=str(offset),
                                                  category=str(indexes[group] + 1)))
assert assignments.keys() <= seen
assert counts.total() == 275 and set(counts) == set(GROUPS)
tree.write(args.output, encoding='utf-8', xml_declaration=True)

reparsed = ET.parse(args.output)
for node in reparsed.getroot():
    members = node.findall('CATEGORYMEM')
    if node.tag in ('XDFTABLE', 'XDFCONSTANT', 'XDFCHECKSUM'):
        assert members
    assert [int(m.get('index')) for m in members] == list(range(len(members)))
    assert all(int(m.get('category')) - 1 in indexes.values() for m in members)

def calibration_xml(document):
    header = document.find('XDFHEADER')
    for tag in ('CATEGORY', 'deftitle', 'description'):
        for node in header.findall(tag):
            header.remove(node)
    for item in document.getroot():
        for node in item.findall('CATEGORYMEM'):
            item.remove(node)
    return ET.tostring(document.getroot())

assert calibration_xml(original) == calibration_xml(reparsed)
for group in GROUPS:
    print(f'{group}: {counts[group]}')

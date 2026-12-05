"""Focused static bootstrap report for original SW914; never generates firmware."""
import argparse
import hashlib
import json
from pathlib import Path
from inspect_sw914 import SHA256,decode


def inspect_boot(blob):
    if len(blob)!=32768 or hashlib.sha256(blob).hexdigest()!=SHA256:
        raise ValueError('Expected the verified original SW914')
    ranges=((0x20e0,0x20e3),(0x6000,0x6052),(0x6052,0x6108),
            (0x7bb2,0x7c83),(0x7d32,0x7d43),(0x7e3f,0x7e49),
            (0x7e9b,0x7ea5),(0x7f15,0x7f51))
    listings={};boundaries=set()
    for start,end in ranges:
        pc=start;items=[]
        while pc<end:
            item,pc=decode(blob,pc)
            items.append(item);boundaries.add(int(item['code'],16))
        listings[f'{start:04X}']=items
    references=[]
    for target in (0x6000,0x6052,0x7c09,0x860e,0x7e9b):
        for op in (0x02,0x12):
            pattern=bytes((op,target>>8,target&255))
            for off in range(len(blob)-2):
                if blob.startswith(pattern,off):
                    code=off if off>=0x2000 else off+0x8000
                    references.append({'file':f'{off:04X}','code':f'{code:04X}',
                                       'target':f'{target:04X}','kind':'LJMP' if op==2 else 'LCALL',
                                       'boundary_in_focused_listing':code in boundaries,
                                       'warning':'Raw pattern match; not by itself proof of execution'})
    return {'original_sha256':SHA256,'method':'Static decoding under the address model in inspect_sw914.py',
            'listings':listings,'references':references,
            'candidate_status_format':'05 FD RAM28 RAM29 XOR(previous four bytes)',
            'known_initialization_path':'6000 -> 7BB2 -> conditional 7C09 -> 7C2B -> 7C6D -> 7C76 call 7E9B',
            'unknowns':['How reset reaches external initialization','Peripheral responses and actual branch outcomes',
                        'UART clock and physical baud','Echo/receive dependency at 7F44','Mapping from MCU UART to diagnostic connector'],
            'hardware_validated':False,'boot_emulated':False,'chip_image_generated':False}


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('original',type=Path)
    print(json.dumps(inspect_boot(p.parse_args().original.read_bytes()),indent=2))

"""Reproducible SW914 evidence extractor. No firmware writes or patch generation.

CODE model: unknown internal 0000..1FFF; external 2000..9FFF maps to
EPROM offset (CODE & 7FFF). This is a firmware-consistent model, not a bus measurement.
"""
import argparse
import hashlib
import json
from pathlib import Path

SHA256 = 'defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'
LENGTHS = [
    [1,2,3,1,1,2,1,1,1,1,1,1,1,1,1,1],
    [3,2,3,1,1,2,1,1,1,1,1,1,1,1,1,1],
    [3,2,1,1,2,2,1,1,1,1,1,1,1,1,1,1],
    [3,2,1,1,2,2,1,1,1,1,1,1,1,1,1,1],
    [2,2,2,3,2,2,1,1,1,1,1,1,1,1,1,1],
    [2,2,2,3,2,2,1,1,1,1,1,1,1,1,1,1],
    [2,2,2,3,2,2,1,1,1,1,1,1,1,1,1,1],
    [2,2,2,1,2,3,2,2,2,2,2,2,2,2,2,2],
    [2,2,2,1,1,3,2,2,2,2,2,2,2,2,2,2],
    [3,2,2,1,2,2,1,1,1,1,1,1,1,1,1,1],
    [2,2,2,1,1,1,2,2,2,2,2,2,2,2,2,2],
    [2,2,2,1,3,3,3,3,3,3,3,3,3,3,3,3],
    [2,2,2,1,1,2,1,1,1,1,1,1,1,1,1,1],
    [2,2,2,1,1,3,1,1,2,2,2,2,2,2,2,2],
    [1,2,1,1,1,2,1,1,1,1,1,1,1,1,1,1],
    [1,2,1,1,1,2,1,1,1,1,1,1,1,1,1,1],
]


def code_bytes(blob, address, count):
    if not 0x2000 <= address or address + count > 0xa000:
        raise ValueError('Unavailable CODE range: internal ROM or unmapped region')
    return bytes(blob[(address+i) & 0x7fff] for i in range(count))


def decode(blob, address):
    op = code_bytes(blob, address, 1)[0]
    raw = code_bytes(blob, address, LENGTHS[op >> 4][op & 15])
    next_address = address + len(raw)
    target = None
    text = 'opcode ' + raw.hex(' ')
    if op in (0x02, 0x12):
        target = int.from_bytes(raw[1:], 'big')
        text = ('LJMP' if op == 2 else 'LCALL') + f' {target:04X}'
    elif op & 0x1f in (1, 0x11):
        target = (next_address & 0xf800) | ((op & 0xe0) << 3) | raw[1]
        text = ('AJMP' if op & 0x1f == 1 else 'ACALL') + f' {target:04X}'
    elif op in (0x10,0x20,0x30,0x40,0x50,0x60,0x70,0x80,0xd5) or 0xb4<=op<=0xbf or 0xd8<=op<=0xdf:
        target = (next_address + int.from_bytes(raw[-1:], 'big', signed=True)) & 0xffff
        name = {0x10:'JBC',0x20:'JB',0x30:'JNB',0x40:'JC',0x50:'JNC',0x60:'JZ',0x70:'JNZ',0x80:'SJMP',0xd5:'DJNZ'}.get(op, 'CJNE' if op<0xc0 else 'DJNZ')
        text = name + ' ' + (raw[1:-1].hex(' ')+' ' if len(raw)>2 else '') + f'->{target:04X}'
    elif op in (0x22,0x32,0x73):
        text = {0x22:'RET',0x32:'RETI',0x73:'JMP @A+DPTR'}[op]
    elif op in (0xc2,0xd2,0xa2,0x92,0xc0,0xd0,0xe5,0xf5):
        text = {0xc2:'CLR bit',0xd2:'SETB bit',0xa2:'MOV C,bit',0x92:'MOV bit,C',0xc0:'PUSH',0xd0:'POP',0xe5:'MOV A,direct',0xf5:'MOV direct,A'}[op] + f' {raw[1]:02X}'
    elif op == 0x75:
        text = f'MOV direct {raw[1]:02X},#{raw[2]:02X}'
    elif op == 0x90:
        text = f'MOV DPTR,#{int.from_bytes(raw[1:],"big"):04X}'
    elif op == 0x85:
        text = f'MOV direct {raw[2]:02X},direct {raw[1]:02X}'
    elif op in (0x93,0xe0,0xf0,0xa3):
        text = {0x93:'MOVC A,@A+DPTR',0xe0:'MOVX A,@DPTR',0xf0:'MOVX @DPTR,A',0xa3:'INC DPTR'}[op]
    return {'code':f'{address:04X}','file_offset':f'{address & 0x7fff:04X}', 'bytes':raw.hex(' '),
            'instruction':text, 'target':target}, next_address


def graph(blob, seed, limit=12000):
    todo=[seed];seen={};unresolved=set()
    while todo and len(seen)<limit:
        pc=todo.pop()
        if pc in seen:
            continue
        if not 0x2000<=pc<0xa000:
            unresolved.add(pc);continue
        item, nxt=decode(blob,pc);seen[pc]=item
        op=int(item['bytes'][:2],16);target=item['target']
        if target is not None:
            todo.append(target)
        if op not in (0x02,0x22,0x32,0x73,0x80) and op & 0x1f != 1:
            todo.append(nxt)
    return {'instructions':len(seen),'reti_locations':[f'{p:04X}' for p,x in sorted(seen.items()) if x['instruction']=='RETI'],
            'unavailable_targets':[f'{p:04X}' for p in sorted(unresolved)],'limit_hit':bool(todo)}


def inspect(blob):
    if len(blob)!=32768 or hashlib.sha256(blob).hexdigest()!=SHA256:
        raise ValueError('This extractor supports only the verified original SW914 BIN')
    listings={}
    for start,end in ((0x2000,0x2003),(0x26b0,0x26c6),(0x342a,0x3453),(0x7526,0x7532),(0x7f42,0x7f51),(0x7e52,0x7e5c),(0x860e,0x8656)):
        items=[];pc=start
        while pc<end:
            item,pc=decode(blob,pc);items.append(item)
        listings[f'{start:04X}']=items
    patterns={'SCON_90':bytes.fromhex('75 98 90'), 'SCON_70':bytes.fromhex('75 98 70'),
              'watchdog_candidate_AE_BE':bytes.fromhex('d2 ae d2 be')}
    matches={name:[f'{i:04X}' for i in range(len(blob)) if blob.startswith(pattern,i)]
             for name,pattern in patterns.items()}
    return {'sha256':SHA256,'address_model':'CODE 2000..9FFF -> FILE (CODE & 7FFF); internal 0000..1FFF unavailable; inferred, not hardware traced',
            'pattern_file_offsets':matches,
            'graph_limitations':'Static overapproximation; calls assumed to return; indirect jumps not resolved; no execution/timing proof',
            'listings':listings,'external_2000_graph':graph(blob,0x2000),
            'hardware_tested':False,'flashable_image':False}


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('original',type=Path)
    args=p.parse_args()
    print(json.dumps(inspect(args.original.read_bytes()),indent=2))

"""Read-only SW914 comparison against the exact original. Python standard library."""
import argparse, hashlib, json, sys, zlib
from pathlib import Path
OWNER='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'

def inspect(data, original, package):
    if len(data)!=32768: raise ValueError('Expected a 32768-byte external BIN')
    if hashlib.sha256(original).hexdigest()!=OWNER: raise ValueError('Reference is not the verified original SW914')
    audit=json.loads((package/'ADDRESS_AUDIT.json').read_text())
    if audit['owner_sha256']!=OWNER: raise ValueError('Wrong package identity')
    changed={i for i,(a,b) in enumerate(zip(data,original)) if a!=b}
    definitions=[];covered=set()
    for r in audit['records']:
        start,end=int(r['header'],16),int(r['end'],16)+1
        region=set(range(start,end)); covered.update(region)
        edits=sorted(changed&region)
        if edits:
            definitions.append({'title':r['title'],'changed_bytes':len(edits),'addresses':[f'{a:04X}' for a in edits], 'edits':[{'address':f'{a:04X}','before':original[a],'after':data[a]} for a in edits], 'encoded_axis_changed':any(a<int(r['data'],16) for a in edits)})
    expected=(sum(data[:0x1f00])+sum(data[0x2000:])+0xb51f)&65535
    stored=int.from_bytes(data[0x1f00:0x1f02],'big')
    supported=zlib.crc32(data[:0x1f00]+data[0x1f02:0x4000]+data[0x6000:])==0x06a84d98
    warnings=[]
    curves=[bytes(data[a:a+158]) for a in (0x4974,0x4a12,0x4ab0)]
    if len(set(curves))!=1: warnings.append('Direct curve copies differ. This can be intentional; selection remains separate.')
    seams=[]
    records={r['header']:r for r in audit['records']}
    pairs=json.loads((package/'V8_RESEARCH_AUDIT.json').read_text())['pairs']
    for pair in pairs:
        h,l=records[pair['high_header']],records[pair['low_header']]
        axes_changed=any(data[int(r['header'],16):int(r['data'],16)]!=original[int(r['header'],16):int(r['data'],16)] for r in (h,l))
        hi=data[int(h['data'],16):int(h['end'],16)+1:h['cols']]
        lo=data[int(l['data'],16)+l['cols']-1:int(l['end'],16)+1:l['cols']]
        seams.append({'high':h['header'],'low':l['header'],'original_axes_unchanged':not axes_changed,'boundary_cells_equal':hi==lo,'physical_continuity_confirmed':False})
        if axes_changed: warnings.append(f"{h['header']}/{l['header']}: encoded axes changed; original seam coordinates no longer assumed.")
        elif hi!=lo: warnings.append(f"{h['header']}/{l['header']}: boundary cells differ at the original shared coordinate.")
    variants=[]
    for family in ('injection','spark'):
        group=[p for p in pairs if p['family_candidate']==family]
        for branch in ('high_header','low_header'):
            headers=[p[branch] for p in group]
            regions=[bytes(data[int(records[h]['header'],16):int(records[h]['end'],16)+1]) for h in headers]
            equal=len(set(regions))==1
            variants.append({'family_candidate':family,'branch':branch,'headers':headers,'regions_equal':equal})
            if not equal: warnings.append(f'{family} {branch}: map copies differ, including encoded axes; selection remains separate.')
    return {'profile_supported':supported,'checksum_valid':stored==expected if supported else None,
            'checksum_stored':f'{stored:04X}','checksum_expected':f'{expected:04X}' if supported else None,
            'changed_bytes':len(changed),'changed_definitions':definitions,
            'changes_outside_definitions':[f'{a:04X}' for a in sorted(changed-covered-{0x1f00,0x1f01})],
            'map_variants':variants,'direct_curves_equal':len(set(curves))==1,'map_boundaries':seams,'warnings':warnings,
            'meaning':'Structural checks only. No validation of engine behavior or physical units.'}

def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument('bin',type=Path);p.add_argument('--original',type=Path,required=True);p.add_argument('--package',type=Path,default=Path(__file__).resolve().parent)
    a=p.parse_args()
    try:
        result=inspect(a.bin.read_bytes(),a.original.read_bytes(),a.package);print(json.dumps(result,indent=2))
        return 2 if not result['profile_supported'] else int(not result['checksum_valid'])
    except (OSError,ValueError,KeyError) as e: print(f'ERROR: {e}',file=sys.stderr);return 2
if __name__=='__main__':sys.exit(main())

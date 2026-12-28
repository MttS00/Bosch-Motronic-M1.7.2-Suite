"""Examine stock logical XDATA startup markers and coverage from RC8.
No physical memory probing, hidden register access, or firmware export.
"""
from pathlib import Path
import json
from mapswitch_poc import load
from mcs51_subset import CPU


def main():
    s=load();c=CPU(s);cases=0
    # Original 6052 -> 60AD marker handling. Enumerate every marker pair
    # and verify the actual accepted pair, with a nonzero initial count.
    accepted=0
    for a in range(256):
        for b in range(256):
            c.xdata[0]=a;c.xdata[0x15a]=b;c.xdata[0x15b]=0x20
            c.xdata[0x20b]=0x61;c.xdata[0x20c]=0x55
            c.xwrites.clear();c.xreads.clear();c.run(0x6052,stop=0x60ad)
            valid=(a,b)==(0x55,0xaa);accepted+=valid
            assert c.xdata[0x15b]==(0x21 if valid else 0)
            assert c.xdata[0x20b]==(0x61 if valid else 0)
            assert c.xdata[0x20c]==(0x55 if valid else 0xaa)
            cases+=1
    assert accepted==1
    # Full byte sweep of count, then independently execute clear branch.
    countdown=0
    for v in range(256):
        c=CPU(s);c.xdata[0]=0x55;c.xdata[0x15a]=0xaa;c.xdata[0x15b]=v;c.xdata[0x20c]=0x55
        c.run(0x6052,stop=0x60ad);assert c.xdata[0x15b]==min(v+1,255);countdown+=1
    clear_cases=0;clear_union=set()
    for v in range(256):
        c=CPU(s);c.xdata[:]=bytes([0xa5])*65536;c.xdata[0x15b]=v
        c.run(0x8561,stop=0x8591)
        addresses={a for a,_ in c.xwrites}
        expect=set(range(0x80,0xf2))|set(range(0x300,0x400))|{0xf2,0xf3,0x2f}
        assert addresses==(expect if v==0 else set())
        assert all(c.xdata[p]==(3 if p==0xf2 else 0) for p in addresses)
        clear_union|=addresses;clear_cases+=1
    # Same captured markers produce the same outcomes irrespective of the
    # label assigned to the history. No physical cold/warm claims; marker
    # inputs are synthetic and hidden history is not supplied to stock code.
    histories=[]
    for label in ('assumed_same_power_restart','assumed_new_power_with_same_bytes'):
        c=CPU(s);c.xdata[0]=0x55;c.xdata[0x15a]=0xaa;c.xdata[0x15b]=0x33;c.xdata[0x20c]=0x55
        c.run(0x6052,stop=0x60ad);histories.append((bytes(c.xdata),tuple(c.xwrites),bytes(c.ram),bytes(c.sfr)))
    assert histories[0]==histories[1]
    # Reuse the published conservative RC8 audit. Distinguish addresses not
    # contradicted by known/partial observations from actually proved free.
    x=json.loads((Path(__file__).parent.parent/'extended-logging-sw914/wake-audit-results-rc8.json').read_text())
    data=x['xdata'];assert data['site_tuple_fields']==['code','address','access'] and data['partial_site_tuple_fields']==['code','high','low','access']
    known={q for _,q,_ in data['sites']};partial=set()
    for _,h,l,_ in data['partial_sites']:
        assert h is not None or l is not None
        partial.update((hi<<8)|lo for hi in (range(256) if h is None else (h,)) for lo in (range(256) if l is None else (l,)))
    fixed_startup={a for a,_ in x['startup']['prefix_writes']}|{0x15b,0x20b,0x20c}|clear_union
    unconstrained=set(range(65536))-(known|partial|fixed_startup)
    unknown=len(data['fully_unknown_sites']);assert unknown==196 and len(known)==199
    # Every wholly unknown logical access may alias every address; decoder
    # aliasing and unresolved code further reduce any real assurance.
    assert unknown>0
    result={'scope':'synthetic stock-code fragments, retrospective RC8 logical-address coverage; no hardware/RAM ownership proof',
            'marker_pair_cases':cases,'accepted_pairs':accepted,'count_saturation_cases':countdown,
            'conditional_clear_cases':clear_cases,'distinct_clear_branch_writes':len(clear_union),
            'identical_marker_history_counterexample':True,'history_labels_not_physical_power_evidence':True,
            'known_logical_addresses':len(known),'partial_site_coverage_addresses':len(partial),'known_startup_write_addresses':len(fixed_startup),
            'logical_bytes_not_excluded_ignoring_wholly_unknown_accesses':len(unconstrained),
            'logical_contiguous_two_byte_windows_not_excluded_ignoring_wholly_unknown_accesses':sum(a+1 in unconstrained for a in unconstrained if a<65535),
            'wholly_unknown_access_sites':unknown,'qualified_physical_storage_bytes':0,
            'warning':'No address in the full 16-bit logical space is proven safe. Count and marker matching do not independently establish a physical ignition cycle.'}
    Path(__file__).with_name('retention-audit-v07.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result,indent=2))

if __name__=='__main__':main()

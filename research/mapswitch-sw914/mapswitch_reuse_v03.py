"""Optional MapSwitch 0.3b research: reuse identical stock map blocks.

The stock pointer table is adjusted in memory for four exact duplicate
blocks. Do not edit these calibrations using a stock XDF after this redesign.
Static raw-reference scans do not exclude computed reads or hidden pointers.
No installable binary or physical RAM assignment.
"""
import itertools
import json
from pathlib import Path
from mapswitch_poc import load,BASE
from mapswitch_v02 import GROUPS,prepare,HOOKS
from mapswitch_v03 import make_image,watched_evaluate,ALT_FIRST,FIRST_INDEX
from sw914_audit import audit

# One existing duplicate per exact group, and a distinct stock equivalent.
REUSE=(0x57A9,0x5814,0x5ACD,0x5CA1)
KEEP=(0x5872,0x58DD,0x5D1B,0x5DC8)

def build_reuse(stock):
    image,_,regions=make_image(stock)
    for name,lo,hi in regions:
        if name=="alternate calibration blocks":image[lo:hi]=stock[lo:hi]
    regions=[r for r in regions if r[0]!="alternate calibration blocks"]
    mapping={};alias={};auditrows=[]

    # Verify exact original bytes and scan the full analysis CODE range for
    # raw big-endian header values, absolute instructions and decoded data.
    # This is intentionally a bounded scan, not proof of exclusive ownership.
    for (exemplar,hs,n,_,_),reuse,keep in zip(GROUPS,REUSE,KEEP):
        assert reuse in hs and keep in hs and reuse!=keep
        assert stock[reuse:reuse+n]==stock[keep:keep+n]==stock[exemplar:exemplar+n]
        ptr=[p for p in range(BASE+FIRST_INDEX,BASE+0x36,2)
             if stock[p:p+2]==reuse.to_bytes(2,"big")]
        assert len(ptr)==1
        raw=[p for p in range(0x9fff) if stock[p:p+2]==reuse.to_bytes(2,"big")]
        assert raw==ptr
        absrefs=[p for p in range(0x9ffe) if stock[p] in (2,18,144)
                 and reuse<=int.from_bytes(stock[p+1:p+3],"big")<reuse+n]
        assert not absrefs
        image[ptr[0]:ptr[0]+2]=keep.to_bytes(2,"big")
        alias[reuse]=keep
        for h in hs:mapping[h]=reuse
        auditrows.append({"reuse":f"{reuse:04X}","stock_equivalent":f"{keep:04X}",
                          "bytes":n,"only_raw_big_endian_header_occurrence":f"{ptr[0]:04X}",
                          "raw_absolute_call_jump_DPTR_references_to_block":absrefs})
    for i in range(0,32,2):
        original=int.from_bytes(stock[BASE+FIRST_INDEX+i:BASE+FIRST_INDEX+i+2],"big")
        image[ALT_FIRST+i:ALT_FIRST+i+2]=mapping[original].to_bytes(2,"big")
    assert image[:0x2000]==stock[:0x2000]
    return image,mapping,alias,regions,auditrows

def main():
    assert __debug__
    stock=load()
    image,mapping,alias,regions,auditrows=build_reuse(stock)
    mutant=bytearray(image)
    for (exemplar,_,_,offset,count),reuse in zip(GROUPS,REUSE):
        mutant[reuse+offset:reuse+offset+count]=bytes([0x33])*count
    variants=[(0x7812,0x3b5a,0x3b65,104),(0x7772,0x378d,0x379b,80)]
    pairs=redirs=changes=guard=map1_isolation=0
    headers=set()
    for entry,split,call,threshold in variants:
        for ba,value,rpm in itertools.product(range(256),(0,threshold,threshold+1,255),(0,100,255)):
            args=(ba,entry,split,call,value,rpm)
            cpus=[prepare(stock,1,*args),prepare(image,1,*args),prepare(image,2,*args)]
            results=[watched_evaluate(c,call) for c in cpus]
            assert results[0][0]==results[1][0]==results[2][0]
            assert not any(r[3] for r in results)
            old=cpus[0].reads[3]
            assert cpus[1].reads[3]==alias.get(old,old)
            assert cpus[2].reads[3]==mapping[old]
            headers.add(old); pairs+=2;redirs+=1
            if rpm==100 and value in (0,threshold+1):
                c=prepare(mutant,2,*args);d=prepare(mutant,1,*args)
                cm=watched_evaluate(c,call);dm=watched_evaluate(d,call)
                assert cm[0]!=results[0][0] and dm[0]==results[0][0]
                changes+=1;map1_isolation+=1
        for ba,value in itertools.product(range(256),(0,255)):
            args=(ba,entry,split,call,value,100)
            a=prepare(stock,1,*args);b=prepare(mutant,2,*args)
            a.wr(2,6);b.wr(2,6)
            ra=watched_evaluate(a,call);rb=watched_evaluate(b,call)
            expected_reads=[next((addr+keep-reuse for (_,_,n,_,_),reuse,keep in zip(GROUPS,REUSE,KEEP) if reuse<=addr<reuse+n),addr) for addr in a.reads]
            assert ra[0]==rb[0] and expected_reads==b.reads and not rb[3]
            guard+=1
    assert headers==set(mapping)
    assert all(not x["decoded_bytes"] and not x["decoded_incoming_edges"] for x in audit(stock)["candidates"])
    capacity=845;used=sum(hi-lo for _,lo,hi in regions)
    result={
      "scope":"optional alternative; isolated machine code, exact stock SW914 only",
      "equivalence_comparisons":pairs,"alternate_calls":redirs,"mutation_witnesses":changes,
      "map1_isolation_mutation_checks":map1_isolation,"R2_6_passthrough":guard,
      "primary_headers":len(headers),"alias_groups":auditrows,
      "reused_bytes":sum(g[2] for g in GROUPS),"new_stock_pointer_entries_rewritten":len(alias),
      "candidate_cave_bytes_used":used,"candidate_cave_bytes_remaining":capacity-used,
      "regions":[{"name":n,"start":f"{lo:04X}","end":f"{hi-1:04X}","bytes":hi-lo} for n,lo,hi in regions],
      "limitations":"No proof all stock consumers of these bytes use the examined pointer table. No physical RAM, timing, interrupts, brake signal or combined image. Existing stock XDF is not safe for a restructured table layout."
    }
    Path(__file__).with_name("reuse-results-v03.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(result,indent=2))

if __name__=="__main__":main()

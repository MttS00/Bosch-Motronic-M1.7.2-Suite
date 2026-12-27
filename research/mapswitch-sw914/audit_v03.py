"""Read-only static qualification for MapSwitch 0.3.
Vector reachability stopped at known stock reset/SP pivots; unresolved
indirect edges still remain. This is not a full hardware or timing audit.
"""
import json
from pathlib import Path
from mapswitch_poc import load
from sw914_audit import decode,direct_operands,audit,HOOKS,END
from mapswitch_v03 import make_image
from mapswitch_reuse_v03 import build_reuse, REUSE
from mapswitch_v02 import GROUPS

RESET={0x260b,0x6000,0x0073}
def graph_walk(code,root,stop_at_pivot=False):
    found=set();barriers=set();unresolved=set();outside=set();stack=[root]
    while stack:
        p=stack.pop()
        if p in found:continue
        if not 0<=p<END:outside.add(p);continue
        found.add(p)
        n,dests,kind=decode(code,p)
        if stop_at_pivot and (p in RESET or any(addr==0x81 and "write" in access for addr,access in direct_operands(code,p))):
            barriers.add(p);continue
        if kind=="indirect":
            if p==0x1db7 and code[p-9:p+1]==bytes.fromhex("E5 2E 54 07 FA 23 90 1D B8 73"):
                dests=[0x1db8+2*i for i in range(8)]
            else:unresolved.add(p)
        stack.extend(dests)
    return found,barriers,unresolved,outside

def h(p):return f"{p:04X}"
def main():
    code=load();static=audit(code)
    roots=[int(x,16) for x in static["roots"]]
    irq=[]
    for root in roots[1:]:
        seen,barriers,indirect,outside=graph_walk(code,root,True)
        refs=[(p,a,k) for p in seen for a,k in direct_operands(code,p) if a in (0x73,0x74,0x75,0x76)]
        irq.append({"vector":h(root),"decoded_reachable_before_barrier":len(seen),
                    "reset_or_explicit_sp_barriers":sorted(map(h,barriers)),
                    "map_hooks_reached":[h(p) for p in HOOKS if p in seen],
                    "pointer_direct_refs":[[h(p),f"{a:02X}",k] for p,a,k in sorted(refs)],
                    "unresolved":sorted(map(h,indirect|outside))})
    all_seen=set().union(*(graph_walk(code,r)[0] for r in roots))
    reused_coverage=[]
    for (_,_,n,_,_),lo in zip(GROUPS,REUSE):
        hits=[p for p in all_seen if p<lo+n and p+decode(code,p)[0]>lo]
        assert not hits
        reused_coverage.append({"start":h(lo),"bytes":n,"decoded_instruction_overlap":len(hits)})
    # Candidate blocks for indirect output-control jump tables. Caller R0
    # loops suggest 1..5 or 1..4; dynamic bit scans can have wider domains.
    # Do NOT mark these resolved until caller bounds are proven.
    tables=[]
    for p,count in ((0x9032,5),(0x907a,5),(0x918a,4),(0x91cf,4)):
        assert code[p-8:p+1]==bytes((0xe8,0x14,0xc3,0x33,0xc3,0x90,(p+1)>>8,(p+1)&255,0x73))
        targets=[p+1+2*i for i in range(count)]
        callers=[q for q in all_seen if code[q]==0x12 and int.from_bytes(code[q+1:q+3],"big")==p-0x15]
        tables.append({"jump":h(p),"nominal_entries":[h(t) for t in targets],"known_direct_callers":sorted(map(h,callers)),
                       "limitation":"R0 dynamic upstream; domain not proven; still unresolved"})
    # RAM placeholders: chart why neither menu nor virtual selector can be
    # given physical storage just by inspecting unused literal operands.
    ram_rows={}
    for addr in range(0x60,0x69):
        ram_rows[f"{addr:02X}"]=[x for x in static["direct_ram_operands"] if int(x[1],16)==addr]
    bit0=[x for x in static["bit_operands"] if x[1]=="00"]
    assert bit0 and all(ram_rows.values())
    # RC12 coordinates copied from the committed research result at the
    # pinned project revision (sync-only probe, NOT full logging firmware).
    rc12=[("wake",0x3ec2,0x3fe8),("scheduler",0x415a,0x41f0)]
    rc5=[("wake",0x415a,0x4221),("reset",0x4221,0x4239),("filter",0x4525,0x458a),
         ("filter payload",0x5fd1,0x5ffb),("scheduler",0x3ec2,0x3f1b)]
    assert sum(hi-lo for _,lo,hi in rc12)==444
    assert sum(hi-lo for _,lo,hi in rc5)==455
    maps=[("v0.3 dedicated copies",make_image(code)[2]),("v0.3b stock reuse",build_reuse(code)[3])]
    # Union of already nominated candidate regions (excludes 4240 read byte,
    # 424E..428F unqualified candidate, vector gaps and checksum tail).
    union=[(0x3ec2,0x4000),(0x415a,0x4240),(0x4525,0x4590),(0x5fd1,0x6000),(0x7fba,0x8000),(0x9d1c,0x9ee5)]
    capacity=sum(b-a for a,b in union)
    budgets=[]
    for mn,m in maps:
        for ln,l in (("RC5 exclusive model",rc5),("RC12 sync-only probe",rc12)):
            overlaps=[{"map":a,"logging":b,"start":h(max(lo,x)),"end":h(min(hi,y)-1),"bytes":min(hi,y)-max(lo,x)}
                      for a,lo,hi in m for b,x,y in l if lo<y and x<hi]
            used=sum(hi-lo for _,lo,hi in m+l)
            budgets.append({"map":mn,"logging":ln,"candidate_union":capacity,"sum_bytes":used,
                            "arithmetic_remaining_if_disjoint":capacity-used,"overlaps":overlaps})
    assert capacity==1229
    assert not budgets[2]["overlaps"] and not budgets[3]["overlaps"]
    result={"scope":"static risk and placement audit; no merged image, no hardware",
            "vector_context":irq,"unresolved_indirect_candidates":tables,"reused_block_decoded_coverage":reused_coverage,
            "synthetic_state_direct_ref_counts":{k:len(v) for k,v in ram_rows.items()},
            "virtual_bit_00_stock_reference_count":len(bit0),"memory_budgets":budgets,
            "scheduler_8105_direct_incoming":["21C9 JMP","2223 JMP","661C LCALL"],
            "rpm_like_raw_3B_writers":["62F9","64E8","85EF","860A"],
            "warnings":["No positive identification of brake input or physical storage.",
                        "Reset/pivot barriers truncate control paths; no full IRQ timing proof.",
                        "RC12 is a sync-only probe, not full Extended Logging; later allocation can change.",
                        "No full ownership proof for reused stock calibration blocks."]}
    Path(__file__).with_name("audit-v03.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(result,indent=2))
if __name__=="__main__":main()

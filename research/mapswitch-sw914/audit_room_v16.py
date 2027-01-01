"""Read-only contiguous-capacity audit of the earlier nominated FF regions.

Do not treat arithmetic gaps as physical free CODE. Only the already
published stock pair and RC40 model are used; no firmware is assembled.
"""
import json
from pathlib import Path

from mapswitch_poc import load
from sw914_audit import audit,REGIONS
from calibration_layout_v14 import virtual_dispatcher
from test_calibration_layout_v14 import rc40_model,digest
from compact_menu_v16 import CANDIDATE,CODE,CANDIDATE_END

OBSERVER_BYTES=49  # earlier isolated v0.11 fragment, not a complete adapter


def main():
    assert __debug__
    stock=load()
    model=rc40_model(stock)
    virtual,_,_,dispatcher_regions,delta=virtual_dispatcher(stock,model)
    before=[digest(x) for x in (stock,model,virtual)]
    base_scan=audit(stock)
    rc_scan=audit(model)
    reserved={p for _,lo,hi in dispatcher_regions for p in range(lo,hi)}
    assert set(range(CANDIDATE,CANDIDATE+len(CODE))).isdisjoint(reserved)
    reserved.update(range(CANDIDATE,CANDIDATE+len(CODE)))
    reserved.update(delta)
    parent_results=[]
    all_runs=[]
    for (lo,hi),a,b in zip(REGIONS,base_scan["candidates"],rc_scan["candidates"]):
        assert int(a["start"],16)==int(b["start"],16)==lo
        assert int(a["end_inclusive"],16)==int(b["end_inclusive"],16)==hi-1
        # A run must be FF in all three analysis buffers, and be outside
        # every byte of the nominated dispatcher and compact menu spans.
        eligible=[p for p in range(lo,hi)
                  if p not in reserved and stock[p]==model[p]==virtual[p]==0xff]
        runs=[]
        for p in eligible:
            if not runs or runs[-1][1]!=p:
                runs.append([p,p+1])
            else:
                runs[-1][1]+=1
        lengths=[end-start for start,end in runs]
        all_runs.extend(lengths)
        parent_results.append({
            "nominated_parent_bytes":hi-lo,
            "remaining_contiguous_run_lengths":lengths,
            "arithmetic_bytes_remaining":sum(lengths),
            "stock_recursive_decoded_bytes":a["decoded_bytes"],
            "rc40_recursive_decoded_bytes":b["decoded_bytes"],
            "stock_observed_incoming_edges":len(a["decoded_incoming_edges"]),
            "rc40_observed_incoming_edges":len(b["decoded_incoming_edges"]),
            "stock_observed_DPTR_immediates":len(a["decoded_dptr_immediate"]),
            "rc40_observed_DPTR_immediates":len(b["decoded_dptr_immediate"]),
            "stock_raw_absolute_matches":len(a["raw_absolute_matches"]),
            "rc40_raw_absolute_matches":len(b["raw_absolute_matches"])})
    tail=CANDIDATE_END-(CANDIDATE+len(CODE))
    assert tail in all_runs and tail<OBSERVER_BYTES
    assert before==[digest(x) for x in (stock,model,virtual)]
    result={"scope":"only earlier nominated FF regions; not an allocation or hardware claim",
            "stock_and_rc40_original_buffers_unmodified":True,
            "candidate_menu_bytes":len(CODE),"menu_tail_bytes":tail,
            "nominated_regions":parent_results,
            "remaining_ff_run_bytes_total":sum(all_runs),
            "largest_remaining_ff_run_bytes":max(all_runs),
            "earlier_observer_bytes":OBSERVER_BYTES,
            "menu_tail_can_fit_earlier_observer":tail>=OBSERVER_BYTES,
            "runs_that_can_fit_earlier_observer_by_length_only":sum(n>=OBSERVER_BYTES for n in all_runs),
            "stock_unresolved_indirect_jumps":len(base_scan["unresolved_indirect_jumps"]),
            "rc40_unresolved_indirect_jumps":len(rc_scan["unresolved_indirect_jumps"]),
            "physical_code_ownership_proven":False,"physical_observer_placement_selected":False,
            "observer_producer_and_ram_qualified":False}
    Path(__file__).with_name("room-audit-results-v16.json").write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result,indent=2))


if __name__=="__main__":
    main()

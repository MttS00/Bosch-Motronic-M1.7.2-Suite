"""Exhaustive host record/origin matrix and fault injection, no ECU access."""
import json
from itertools import product
from pathlib import Path
from session_contract_v07 import *


def main():
    assert __debug__
    init=confirm_cases=invalid=0
    for record,origin,activity in product(range(256),Origin,Activity):
        d=reinitialize(record,origin,activity);assert d.cancel_transient
        if origin is Origin.VERIFIED_NEW_POWER_SESSION and activity is Activity.VERIFIED_STOPPED_STATIONARY:
            assert (d.slot,d.write_record,d.gesture_permitted)==(0,CODEWORDS[0],True)
        elif origin is Origin.VERIFIED_SAME_POWER_SESSION and record in CODEWORDS:
            assert d.slot==CODEWORDS.index(record) and d.write_record is None
            assert d.gesture_permitted==(activity is Activity.VERIFIED_STOPPED_STATIONARY)
        else:
            assert d.slot is None and d.write_record is None and not d.gesture_permitted
            invalid+=1
        init+=1
        for old,pending,good in product((-1,0,1,2),(-1,0,1,2),(False,True)):
            z=confirm(record,old,pending,origin,activity,good)
            valid=(record in CODEWORDS and old==CODEWORDS.index(record) and pending in (0,1) and good and origin is Origin.VERIFIED_SAME_POWER_SESSION and activity is Activity.VERIFIED_STOPPED_STATIONARY)
            if valid:assert z.slot==pending and z.write_record==(CODEWORDS[pending] if old!=pending else None)
            else:assert z.write_record is None
            assert z.cancel_transient and not z.gesture_permitted
            confirm_cases+=1
    bit_corruptions=0
    for r in CODEWORDS:
        for mask in range(1,255):
            assert decode(r^mask) is None;bit_corruptions+=1
        assert decode(r^255)==1-CODEWORDS.index(r) # full complement alias, explicitly not detected
    # Both active maps survive a verified same-powered-session reinit; the
    # transient gesture never resumes. Unknown provenance is NOT default map1.
    for r in CODEWORDS:
        for act in Activity:
            d=reinitialize(r,Origin.VERIFIED_SAME_POWER_SESSION,act)
            assert d.slot==CODEWORDS.index(r) and d.cancel_transient
            z=reinitialize(r,Origin.UNKNOWN,act)
            assert z.slot is None and z.write_record is None
    out={'scope':'host lifetime specification only; external provenance/stop signals assumed, not obtained from ECU',
         'initialization_matrix':init,'blocked_initialization_cases':invalid,'confirmation_matrix':confirm_cases,
         'one_through_seven_bit_corruptions_detected':bit_corruptions,'full_complement_alias_detected':False,
         'unknown_origin_never_writes':True,'same_session_retains_valid_record':True,
         'partial_gesture_always_discarded_on_reinit':True,'physical_record_or_origin_qualified':False}
    Path(__file__).with_name('session-contract-results-v07.json').write_text(json.dumps(out,indent=2)+'\n')
    print(json.dumps(out,indent=2))

if __name__=='__main__':main()

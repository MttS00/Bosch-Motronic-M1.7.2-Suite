"""Verify that the offline modules fit the three candidate ROM caves.

The menu is relocated to its proposed CODE address but uses a *separate*
CPU instance and synthetic state. The host passes only its active-slot
number to the virtual gate in a fresh dispatcher CPU. No real adapter,
scheduler, persistent selector bit or executable EPROM output is claimed.
"""
import json
from pathlib import Path
from mapswitch_poc import load
from mapswitch_v02 import make_image,prepare,evaluate,GROUPS,POINTER_BYTES
from menu_v02 import Harness,build,MENU_READY,WAIT
from sw914_audit import audit,REGIONS

MENU_ADDR=0x9d1c+POINTER_BYTES

def main():
    assert __debug__
    stock=load()
    image,mapping,regions=make_image(stock)
    menu,labels=build(MENU_ADDR)
    assert MENU_ADDR+len(menu)<=0x9e1c
    assert all(x==255 for x in image[MENU_ADDR:MENU_ADDR+len(menu)])
    regions.append((MENU_ADDR,MENU_ADDR+len(menu)))
    assert all(any(a<=lo and hi<=b for a,b in REGIONS) for lo,hi in regions)
    for i,(lo,hi) in enumerate(regions):
        assert all(hi<=x or lo>=y for x,y in regions[i+1:])
    static=audit(stock)
    assert all(not x["decoded_bytes"] and not x["decoded_incoming_edges"] and x["all_ff"] for x in static["candidates"])
    h=Harness(MENU_ADDR,image)
    observations=[]
    def observe(label):
        slot=h.ref.active+1
        rows=[]
        for entry,split,call,threshold in [(0x7812,0x3b5a,0x3b65,104),(0x7772,0x378d,0x379b,80)]:
            for value in (0,threshold+1):
                original=prepare(stock,1,0,entry,split,call,value,100)
                expected,_=evaluate(original,call)
                test=prepare(image,slot,0,entry,split,call,value,100)
                got,_=evaluate(test,call)
                assert got==expected
                old=original.reads[3];new=test.reads[3]
                assert new==(mapping[old] if slot==2 else old)
                rows.append([f"{call:04X}",f"{old:04X}",f"{new:04X}"])
        observations.append({"stage":label,"slot":slot,"calls":rows})
    observe("boot")
    h.tick(0,n=2);h.tick(1,n=51);h.tick(0,n=2);h.tick(1,n=4);h.tick(0,n=2)
    h.state(0,1,MENU_READY);observe("pending_2_unconfirmed")
    h.tick(1,n=51);h.state(1,1,WAIT);observe("confirmed_2")
    h.tick(0,n=2);h.tick(1,n=51);h.tick(0,n=2);h.tick(1,n=4);h.tick(0,n=2)
    h.state(1,0,MENU_READY);observe("pending_1_unconfirmed")
    h.tick(1,safe=0,n=1);h.state(1,1,WAIT);observe("aborted_keeps_2")
    h.tick(0,n=2);h.tick(1,n=51);h.tick(0,n=2);h.tick(1,n=4);h.tick(0,n=2)
    h.tick(1,n=51);h.state(0,0,WAIT);observe("confirmed_1")
    h=Harness(MENU_ADDR,image);observe("reset_defaults_1")
    total=sum(hi-lo for lo,hi in regions);capacity=sum(hi-lo for lo,hi in REGIONS)
    result={"status":"PASS - host-bridged menu and gate, separate emulated contexts",
        "candidate_menu_code":f"{MENU_ADDR:04X}-{MENU_ADDR+len(menu)-1:04X}",
        "candidate_menu_eprom":f"{MENU_ADDR&0x7fff:04X}-{(MENU_ADDR+len(menu)-1)&0x7fff:04X}",
        "candidate_rom_bytes":capacity,"allocated_rom_bytes":total,"remaining_in_these_regions":capacity-total,
        "menu_bytes":len(menu),"rewrite_existing_call_bytes":6,
        "regions":[[f"{a:04X}",f"{b-1:04X}",b-a] for a,b in regions],
        "host_bridge_observations":observations,
        "warning":"Candidate layout only. 22 remaining bytes here do not include scheduler, real I/O adapter, state reservation or interrupt mitigation."}
    print(json.dumps(result,indent=2))
    Path(__file__).with_name("integration-results-v02.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")

if __name__=="__main__":main()

"""Offline v0.4 test: machine-code vs independent reference and dispatcher bridge.
Writes JSON evidence only. No programming image or physical ECU access.
"""
from menu_v04 import *
from dataclasses import replace
from copy import deepcopy
from itertools import product
from pathlib import Path
import random,json
from mapswitch_poc import load
from mapswitch_v02 import GROUPS,prepare
from mapswitch_v03 import watched_evaluate,MENU_ADDR
from mapswitch_reuse_v03 import build_reuse,REUSE
from sw914_audit import audit,REGIONS

def clone(h):
    x=Harness()
    x.cpu.ram[:]=h.cpu.ram;x.cpu.sfr[:]=h.cpu.sfr
    x.ref=deepcopy(h.ref);x.seq=h.seq;x.calls=0
    return x

def ready(h):
    h.tick(0,n=3);h.state(0,0,ARMED);return h

def menu(h):
    ready(h);h.tick(100,n=50);h.state(0,0,ENTRY)
    h.tick(100);h.state(0,0,MENU_WAIT)
    h.tick(0,n=2);h.state(0,0,MENU_READY)
    return h

def select2(h):
    menu(h);h.tick(100,n=3);h.tick(50);h.tick(0,n=2)
    h.state(0,1,MENU_READY);return h

def main():
    assert __debug__
    stock=load()
    total=scenarios=commits=0
    def finish(h):
        nonlocal total,scenarios
        total+=h.calls;scenarios+=1
    # Nominal operation, both directions, release discipline, motion while selected.
    h=Harness();h.tick(100,n=120);h.state(0,0,WAIT)
    h.tick(0,n=2);h.state(0,0,ARMED)
    h.tick(HIGH_MIN,n=50);h.state(0,0,ENTRY)
    h.tick(HIGH_MIN);h.state(0,0,MENU_WAIT)
    h.tick(100,n=10);h.state(0,0,MENU_WAIT)
    h.tick(LOW_MAX,n=2);h.state(0,0,MENU_READY)
    h.tick(100,n=3);h.tick(50);h.tick(LOW_MAX,n=2);h.state(0,1,MENU_READY)
    h.tick(100,n=50);h.state(0,1,MENU_HOLD)
    h.tick(100);h.state(1,1,WAIT);commits+=1
    h.tick(100,n=100,rpm=900);h.state(1,1,WAIT)
    h.tick(0,n=2);h.state(1,1,ARMED);h.tick(100,n=51);h.tick(0,n=2)
    h.tick(100,n=2);h.tick(0,n=3);h.state(1,0,MENU_READY)
    h.tick(100,n=51);h.state(0,0,WAIT);commits+=1
    finish(h)
    # Mid-range interrupts the long hold immediately. One-sample high is not a short.
    h=ready(Harness());h.tick(100,n=50);h.tick(89);h.state(0,0,WAIT)
    h.tick(100,n=60);h.state(0,0,WAIT);finish(h)
    h=menu(Harness());h.tick(100);h.tick(0,n=3);h.state(0,0,MENU_READY)
    h.tick(100,n=5);h.tick(50);h.tick(100,n=2);h.tick(0,n=2);h.state(0,0,MENU_READY)
    h.tick(100,n=2);h.tick(50);h.tick(0);h.tick(50);h.tick(0,n=2);h.state(0,1,MENU_READY);finish(h)
    # 20 second menu timeout (absolute; does not restart on gestures).
    h=menu(Harness());h.tick(0,n=197);h.state(0,0,MENU_READY);h.tick(0);h.state(0,0,WAIT);finish(h)
    h=select2(Harness());h.tick(0,n=TIMEOUT-h.ref.age-50);h.tick(100,n=50)
    # Timeout wins before next confirmation sample.
    h.state(0,0,WAIT);finish(h)
    # Matrix at exact boundary of 5 second confirmation. Each candidate
    # starts from identical state with pending Map 2 and 50 high observations.
    seed=select2(Harness());seed.tick(100,n=50);seed.state(0,1,MENU_HOLD);finish(seed)
    matrix={}
    def one(name,kwargs,expect_commit=False):
        nonlocal commits
        h=clone(seed);h.tick(**kwargs)
        assert h.ref.active==int(expect_commit),(name,kwargs,h.ref.snapshot())
        if expect_commit:commits+=1
        finish(h);matrix[name]=matrix.get(name,0)+1
    for flags in range(256):one("all_quality_masks",dict(tps=100,flags=flags),flags==VALID)
    # Every byte value for each half of both independent 16-bit scalars.
    for field in ("rpm","vss"):
        for shift in (0,8):
            for v in range(256):one(field+"_byte_sweep",dict(tps=100,**{field:v<<shift}),v==0)
    for crank in range(256):one("crank_byte_sweep",dict(tps=100,crank=crank),crank==0)
    for tps in range(256):one("normalized_tps_sweep",dict(tps=tps),HIGH_MIN<=tps<=100)
    for seq in range(256):one("tick_sequence_sweep",dict(tps=100,seq=seq),seq==(seed.seq+1)%256)
    # Sequence wraps legally but duplicate/skipped observations abort and
    # cannot resume a high hold without a separate released qualification.
    h=clone(seed);h.tick(100,seq=h.seq);h.state(0,0,WAIT);h.tick(100,n=70);h.state(0,0,WAIT);finish(h)
    h=Harness();h.seq=253;h.tick(0,n=4);h.state(0,0,ARMED);finish(h)
    for bad in (dict(flags=0),dict(rpm=1),dict(vss=1),dict(crank=1),dict(tps=255)):
        for phase in ("waiting","entry","menu_wait","menu_ready","menu_hold","short_release"):
            h=Harness()
            if phase=="waiting":pass
            elif phase=="entry":ready(h);h.tick(100,n=25)
            elif phase=="menu_wait":ready(h);h.tick(100,n=51)
            elif phase=="menu_ready":menu(h)
            elif phase=="menu_hold":select2(h);h.tick(100,n=25)
            else:menu(h);h.tick(100,n=3);h.tick(50)
            h.tick(**bad);h.state(0,0,WAIT);h.tick(100,n=70);h.state(0,0,WAIT);finish(h)
    # Invalid active state remains invalid on a menu tick, not silently
    # replaced by Map 1 during running. Recovery policy not implemented.
    for active,flags,rpm in product((2,127,255),(VALID,0),(0,600)):
        h=Harness();h.ref.active=active;h.cpu.ram[ACTIVE]=active
        h.tick(100,n=3,flags=flags,rpm=rpm);assert h.ref.active==active and h.ref.state==WAIT;finish(h)
    for field,addr,values in (("pending",PENDING,(2,255)),("state",STATE,(7,255)),("count",COUNT,(51,255)),("age",AGE,(200,255))):
        for v in values:
            h=clone(seed);setattr(h.ref,field,v);h.cpu.ram[addr]=v
            h.tick(100);h.state(0,0,WAIT);finish(h)
    # Deterministic varied TPS segments plus fault and cadence injections.
    rng=random.Random(91404)
    for _ in range(150):
        h=Harness()
        for __ in range(30):
            tps=rng.choice([0,5,10,11,45,89,90,95,100,101,255])
            flags=VALID if rng.random()<.93 else rng.randrange(256)
            crank=int(rng.random()<.02);rpm=1 if rng.random()<.03 else 0;vss=1 if rng.random()<.03 else 0
            h.tick(tps,n=rng.randint(1,70),flags=flags,rpm=rpm,vss=vss,crank=crank)
            if rng.random()<.06:h.tick(tps,seq=h.seq)
        finish(h)
    # Replace ONLY old synthetic menu in the in-memory v0.3b analysis image.
    image,mapping,alias,regions,_=build_reuse(stock)
    old=[(lo,hi) for name,lo,hi in regions if name.startswith("synthetic menu")]
    assert len(old)==1 and old[0][0]==MENU_ADDR==BASE
    for lo,hi in old:image[lo:hi]=stock[lo:hi]
    regions=[r for r in regions if not r[0].startswith("synthetic menu")]
    end=BASE+len(CODE)
    assert any(lo<=BASE<end<=hi for lo,hi in REGIONS)
    assert not any(BASE<hi and end>lo for _,lo,hi in regions)
    assert all(v==255 for v in image[BASE:end])
    assert image[:0x2000]==stock[:0x2000]
    h=Harness(BASE,image)
    integrated=h.cpu.code
    assert integrated[:0x2000]==stock[:0x2000]
    regions.append(("synthetic TPS menu + guard",BASE,end))
    mutant=bytearray(integrated)
    for (_,_,_,offset,count),reuse in zip(GROUPS,REUSE):
        mutant[reuse+offset:reuse+offset+count]=bytes([0x33])*count
    stages=[]
    def observe(label):
        slot=h.ref.active+1;checked=0
        for e,s,c,t in [(0x7812,0x3b5a,0x3b65,104),(0x7772,0x378d,0x379b,80)]:
            for ba,val,rpm in product((0,0xff),(0,t+1),(0,100,255)):
                args=(ba,e,s,c,val,rpm)
                a=prepare(stock,1,*args);b=prepare(integrated,slot,*args);d=prepare(mutant,slot,*args)
                ra=watched_evaluate(a,c);rb=watched_evaluate(b,c);rd=watched_evaluate(d,c)
                old=a.reads[3]
                assert ra[0]==rb[0] and not rb[3]
                assert b.reads[3]==(alias.get(old,old) if slot==1 else mapping[old])
                assert (rd[0]==ra[0])==(slot==1)
                checked+=1
        stages.append({"stage":label,"active_slot":slot,"isolated_dispatcher_cases":checked})
    observe("boot_map1");select2(h);observe("pending_map2_only")
    h.tick(100,n=50);h.tick(100,crank=1);observe("cranking_at_confirmation_aborts")
    h.tick(0,n=2);h.tick(100,n=51);h.tick(0,n=2);h.tick(100,n=3);h.tick(50);h.tick(0,n=2)
    h.tick(100,n=51);h.state(1,1,WAIT);observe("confirmed_map2")
    h.tick(0,n=30,rpm=900);observe("running_keeps_map2")
    finish(h)
    h=Harness(BASE,image);observe("new_power_on_map1");finish(h)
    static=audit(stock);assert all(not x["decoded_bytes"] and not x["decoded_incoming_edges"] for x in static["candidates"])
    used=sum(hi-lo for _,lo,hi in regions)
    # RC12 is a sync-only probe; not a merged full logger.
    rc12=[(0x3ec2,0x3fe8),(0x415a,0x41f0)]
    assert not any(lo<y and hi>x for _,lo,hi in regions for x,y in rc12)
    result={"scope":"actual MCS-51 isolated synthetic TPS/stop contract; no real signal integration",
            "scenarios":scenarios,"model_tick_comparisons":total,"explicit_commit_witnesses":commits,
            "confirmation_boundary_matrix":matrix,"matrix_cases":sum(matrix.values()),
            "host_bridged_dispatcher":stages,"host_bridge_case_count":sum(x["isolated_dispatcher_cases"] for x in stages),
            "module_bytes":len(CODE),"candidate_code_region":f"{BASE:04X}-{end-1:04X}",
            "synthetic_state_and_input_bytes":SEQ-ACTIVE+1,"synthetic_state_addresses":"60-67","synthetic_input_addresses":"68-6F",
            "nominal_tick_ms":100,"long_high_samples":LONG,"nominal_hold_ms":(LONG-1)*100,
            "released_samples":2,"min_short_high_samples":2,"absolute_menu_timeout_ticks":TIMEOUT,
            "synthetic_tps_thresholds":[LOW_MAX,HIGH_MIN],
            "candidate_map_code_bytes":used,"candidate_map_remaining_of_845":845-used,
            "rc12_probe_code_bytes":444,"combined_arithmetic_remainder_of_1229":1229-used-444,
            "rc12_interval_overlap":False,"immutable_internal_rom":True,
            "limitations":"No real TPS/RPM/VSS/crank addresses, adapter, physical RAM, scheduler or interrupt qualification. Code fits candidate addresses but is NOT installable; no flashable output."}
    Path(__file__).with_name("menu-results-v04.json").write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result,indent=2))

if __name__=="__main__":main()

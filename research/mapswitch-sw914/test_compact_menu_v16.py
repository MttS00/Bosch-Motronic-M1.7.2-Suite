"""Exhaustive bounded offline equivalence for the compact v0.16 menu.

The candidate address is tested in an isolated artificial CODE buffer.
It is never installed in an ECU image. Real timing and RAM are unqualified.
"""
import argparse
from collections import Counter
from itertools import product
import json
from pathlib import Path
import random
from types import SimpleNamespace
from unittest.mock import patch

import menu_v04 as old
import menu_v06 as menu
import staged_menu_v15 as v15
import compact_menu_v16 as compact
import test_session_bridge_v15 as bridge
from mcs51_subset import CPU
from mapswitch_poc import load
from sw914_audit import REGIONS
from calibration_layout_v14 import virtual_dispatcher
from test_calibration_layout_v14 import rc40_model, representatives, digest


class TraceCPU(CPU):
    def __init__(self, base, fragment):
        image = bytearray(65536)
        image[base:base+len(fragment)] = fragment
        self.writes = []
        super().__init__(image)

    def put(self, address, value):
        if address < 128:
            self.writes.append((address, value & 255))
        super().put(address,value)


def fixture(base):
    code,labels,events = compact.build(base)
    return SimpleNamespace(BASE=base,CODE=code,LABELS=labels,
                           REQUEST=compact.REQUEST,NONE=compact.NONE)


def equivalence(optimized, exhaustive, zone_subset=None, extended=True):
    a = TraceCPU(v15.BASE,v15.CODE)
    b = TraceCPU(optimized.BASE,optimized.CODE)
    rng = random.Random(91416)
    ram = bytes(rng.randrange(256) for _ in range(256))
    sfr = bytearray(rng.randrange(256) for _ in range(128))
    sfr[1],sfr[0x60],sfr[0x50] = 0xd5,0x5a,0x98
    counts = Counter()
    steps = Counter()
    max_saving = 0

    def compare(active,packed,count,age,zone,flags=old.VALID,
                rpm=0,vss=0,crank=0,seq=100,last=99,reset=False,
                vary_registers=False,category="boundary"):
        nonlocal max_saving
        seedram = bytearray(ram)
        seedram[menu.ACTIVE:menu.LAST+1] = bytes((active,packed,count,age,last))
        seedram[v15.REQUEST] = counts["total"] & 255
        seedram[menu.ZONE:menu.SEQ+1] = bytes((zone,flags,rpm&255,rpm>>8,
                                               vss&255,vss>>8,crank,seq))
        seed_sfr = bytearray(sfr)
        if vary_registers:
            seed_sfr[1] = rng.randrange(0x80,0xfd)
            seed_sfr[0x60] = rng.randrange(256)
            seed_sfr[0x50] = (rng.randrange(256)&254)|(seed_sfr[0x60].bit_count()&1)
            seed_sfr[0x70] = rng.randrange(256)
        expected_ram = bytes(seedram)
        expected_sfr = bytes(seed_sfr)
        for cpu in (a,b):
            cpu.ram[:] = expected_ram
            cpu.sfr[:] = expected_sfr
            cpu.writes.clear()
            cpu.steps = 0
        entry = "reset" if reset else "tick"
        a.run(v15.LABELS[entry])
        b.run(optimized.LABELS[entry])
        # Exact machine state and direct RAM write trace, including order.
        # The two stack scratch bytes must also be identical to baseline.
        assert a.ram == b.ram and a.sfr == b.sfr and a.writes == b.writes
        assert b.sfr == expected_sfr
        assert b.ram[menu.ACTIVE] == active
        assert all(address in bridge.TRANSIENT for address,_ in b.writes)
        assert not a.xreads and not a.xwrites and not b.xreads and not b.xwrites
        assert not a.reads and not b.reads
        assert b.ram[:menu.PACK] == expected_ram[:menu.PACK]
        assert b.ram[v15.REQUEST+1:seed_sfr[1]+1] == expected_ram[v15.REQUEST+1:seed_sfr[1]+1]
        assert b.ram[seed_sfr[1]+3:] == expected_ram[seed_sfr[1]+3:]
        assert b.steps <= a.steps
        steps["v15"] += a.steps
        steps["v16"] += b.steps
        max_saving = max(max_saving,a.steps-b.steps)
        counts[category] += 1
        counts["total"] += 1
        if b.ram[v15.REQUEST] in (0,1):
            counts["requests"] += 1
        else:
            assert b.ram[v15.REQUEST] == v15.NONE
        if reset:
            assert b.ram[v15.REQUEST] == v15.NONE
            assert menu.project(b) == (active,int(active==1),old.WAIT,0,0,0,0)

    # Every raw zone byte, every valid menu phase, both active/pending
    # values, and count/age boundary samples. On virtual relocation also
    # check every raw zone at the decisive confirmation state.
    zones = zone_subset if zone_subset is not None else (range(256) if exhaustive else (0,1,2,255))
    for a0,pending,state,zone,count,age in product(
            range(2), range(2), range(7), zones,
            (0,1,2,49,50,51),(0,198,199,200)):
        compare(a0,menu.pack(pending,state,1),count,age,zone)
    def result():
        return {"isolated_base":f"{optimized.BASE:04X}","comparisons":dict(counts),
                "executed_instruction_totals":dict(steps),
                "max_instructions_eliminated_per_case":max_saving}
    if not extended:
        return result()
    for a0,pend,zone in product(range(2),range(2),range(256)):
        compare(a0,menu.pack(pend,old.MENU_HOLD,1),50,150,zone,
                category="confirm_raw_zone")
    # Every packed byte, including reserved bits, invalid phase, and unseen
    # baseline. Input faults are checked independently below.
    for a0,packed in product(range(2),range(256)):
        compare(a0,packed,50,150,old.HIGH,category="raw_pack")
    for active,pend in product(range(256),range(2)):
        compare(active,menu.pack(pend,old.MENU_HOLD,1),50,150,old.HIGH,
                category="raw_active")
    for active,pend,flags in product(range(2),range(2),range(256)):
        compare(active,menu.pack(pend,old.MENU_HOLD,1),50,150,old.HIGH,
                flags=flags,category="raw_flags")
    for active,pend,bad in product(range(2),range(2),range(256)):
        packed=menu.pack(pend,old.MENU_HOLD,1)
        for fault in ({"rpm":bad},{"rpm":bad<<8},{"vss":bad},{"vss":bad<<8},{"crank":bad}):
            compare(active,packed,50,150,old.HIGH,category="raw_activity_byte",**fault)
    for active,pend,last,seq in product(range(2),range(2),(0,99,254,255),range(256)):
        compare(active,menu.pack(pend,old.MENU_HOLD,1),50,150,old.HIGH,
                seq=seq,last=last,category="sequence_wrap_and_fault")
    for active in range(256):
        compare(active,255,255,255,255,reset=True,vary_registers=True,category="raw_reset")
    for _ in range(5000 if exhaustive else 1000):
        # Mixed arbitrary transient state and inputs, varied register banks
        # and stack starting positions; no assumption of real RAM ownership.
        compare(rng.randrange(2) if rng.randrange(2) else rng.randrange(256),
                rng.randrange(256),rng.randrange(256),rng.randrange(256),
                rng.randrange(256), flags=rng.choice((old.VALID,rng.randrange(256))),
                rpm=rng.choice((0,rng.randrange(65536))),
                vss=rng.choice((0,rng.randrange(65536))),
                crank=rng.choice((0,rng.randrange(256))),
                seq=rng.randrange(256),last=rng.randrange(256),
                vary_registers=True,category="mixed_faults")
    return result()


def placement(stock,source,fragment,label):
    before=digest(source)
    image, _, _, regions, modified = virtual_dispatcher(stock,source)
    image_before=digest(image)
    lo, hi = compact.CANDIDATE, compact.CANDIDATE+len(fragment.CODE)
    assert hi <= compact.CANDIDATE_END
    assert any(lo>=start and hi<=end for start,end in REGIONS)
    candidate = set(range(lo,hi))
    assert all(hi<=start or lo>=end for _,start,end in regions)
    assert not candidate & modified
    delta = {i for i,(a,b) in enumerate(zip(stock,source)) if a!=b}
    assert not candidate & delta
    # Check the entire old nominated interval, not just the new fragment.
    expected=bytes([0xff])*(compact.CANDIDATE_END-lo)
    assert stock[lo:compact.CANDIDATE_END]==expected
    assert source[lo:compact.CANDIDATE_END]==expected
    assert image[lo:compact.CANDIDATE_END]==expected
    assert digest(source)==before and digest(image)==image_before
    return {"variant":label,"candidate_begin":f"{lo:04X}",
            "arithmetic_end_inclusive":f"{hi-1:04X}",
            "prior_interval_bytes":compact.CANDIDATE_END-lo,
            "bytes_in_fragment":hi-lo,"arithmetic_tail_bytes":compact.CANDIDATE_END-hi,
            "observed_dispatcher_overlap":0,"observed_rc_delta_overlap":0,
            "candidate_interval_ff_in_all_readonly_buffers":True,
            "physical_code_ownership_proven":False}


def main():
    assert __debug__
    parser=argparse.ArgumentParser(description=__doc__)
    group=parser.add_mutually_exclusive_group()
    group.add_argument("--part",type=int,choices=range(4),
                       help="run one short raw-zone partition (no firmware files loaded)")
    group.add_argument("--combine",action="store_true",
                       help="combine four successful partitions and run remaining public-model checks")
    args=parser.parse_args()
    virtual=fixture(compact.BASE)
    proposed=fixture(compact.CANDIDATE)
    assert len(v15.CODE)==405
    assert len(virtual.CODE)==len(proposed.CODE)==379
    assert virtual.CODE!=proposed.CODE
    def part_path(i):
        return Path(__file__).with_name(f"compact-menu-local-part-{i}.json")
    fingerprint=digest(v15.CODE+proposed.CODE).hex()
    if args.part is not None:
        i=args.part
        res=equivalence(proposed,True,range(i*64,(i+1)*64),extended=i==0)
        assert res["comparisons"]["boundary"]==43008
        part_path(i).write_text(json.dumps({"part":i,"fingerprint":fingerprint,"result":res})+"\n")
        print("Completed public raw-zone partition",i,res["comparisons"]["total"])
        return
    print("Branch compaction: 405 -> 379 bytes; starting bounded comparisons.",flush=True)
    if args.combine:
        comparisons, instructions = Counter(), Counter()
        max_saved=0
        for i in range(4):
            part=json.loads(part_path(i).read_text())
            assert part["part"]==i and part["fingerprint"]==fingerprint
            r=part["result"]
            assert r["isolated_base"]=="9D52" and r["comparisons"]["boundary"]==43008
            assert r["comparisons"]["total"]==(60552 if i==0 else 43008)
            comparisons.update(r["comparisons"])
            instructions.update(r["executed_instruction_totals"])
            max_saved=max(max_saved,r["max_instructions_eliminated_per_case"])
        proposed_result={"isolated_base":"9D52","comparisons":dict(comparisons),
                         "executed_instruction_totals":dict(instructions),
                         "max_instructions_eliminated_per_case":max_saved,
                         "raw_zone_partitions":4}
    else:
        proposed_result=equivalence(proposed,True)
    assert proposed_result["comparisons"]["boundary"]==172032
    results=[proposed_result,equivalence(virtual,False)]
    for r in results:
        print("Completed",r["isolated_base"],r["comparisons"]["total"],flush=True)
    stock=load()
    model=rc40_model(stock)
    modes=representatives(stock)
    # This milestone deliberately uses only the public, reproducible model.
    # No owner-specific candidate or private data is loaded.
    variants=[("RC40 reproducible model",model)]
    layouts=[]
    lifecycles=[]
    for label,source in variants:
        layouts.append(placement(stock,source,proposed,label))
        # Scoped substitution: replay the full v0.15 staged journal/dispatcher
        # harness with the compact fragment, same inputs and unchanged journal.
        with patch.object(bridge,"staged",proposed):
            lifecycles.append(bridge.bridge_checks(stock,source,modes,label+" / candidate-address isolated"))
    with patch.object(bridge,"staged",virtual):
        lifecycles.append(bridge.bridge_checks(stock,model,modes,"RC40 reproducible model / virtual relocation"))
    report={"scope":"offline branch relaxation and isolated placement audit; no programming image",
            "previous_menu_bytes":len(v15.CODE),"compact_menu_bytes":len(virtual.CODE),
            "saved_bytes":len(v15.CODE)-len(virtual.CODE),
            "transformation_counts":dict(Counter(k for k,_ in compact.CHANGES)),
            "new_opcodes":0,"additional_menu_ram_bytes":0,"additional_stack_bytes":0,
            "equivalence":results,"layout":layouts,"lifecycle_replays":lifecycles,
            "physical_code_ownership_proven":False,"physical_ram_qualified":False,
            "physical_provenance_qualified":False,"hardware_timing_qualified":False,
            "programming_image_created":False,"field_log_required":True}
    Path(__file__).with_name("compact-menu-results-v16.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))


if __name__=="__main__":
    main()

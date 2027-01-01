"""Offline staged MCS-51 menu -> host journal -> virtual RC40 dispatcher.

Never writes an ECU image. Every time/session/activity input is synthetic.
"""
import argparse
import json
from dataclasses import replace
from itertools import product
from pathlib import Path

import menu_v04 as old
import menu_v06 as menu
import staged_menu_v15 as staged
import session_journal_v15 as journal
from frame_guard_v05 import Frame, FrameGuard, Reading
from session_contract_v07 import Origin, Activity, CODEWORDS
from mcs51_subset import CPU
from mapswitch_poc import load
from calibration_layout_v14 import blocks, block_geometry, virtual_dispatcher
from test_calibration_layout_v14 import (rc40_model, local_candidate, representatives,
                                         cell_case, evaluation, digest)

SAME = Origin.VERIFIED_SAME_POWER_SESSION
NEW = Origin.VERIFIED_NEW_POWER_SESSION
STOP = Activity.VERIFIED_STOPPED_STATIONARY
RUN = Activity.ACTIVE_OR_MOVING


class WatchCPU(CPU):
    def __init__(self, base, code):
        image = bytearray(65536)
        image[base:base+len(code)] = code
        self.active_writes = []
        super().__init__(image)
        self.put(0x81, 0xd5)
        self.put(0xd0, 0x98)
        self.a, self.b = 0x5a, 0xa7

    def put(self, address, value):
        if address == menu.ACTIVE:
            self.active_writes.append(value & 255)
        super().put(address, value)


def protected_run(cpu, entry, allowed):
    ram, sfr = bytes(cpu.ram), bytes(cpu.sfr)
    cpu.run(entry)
    assert cpu.sfr == sfr and not cpu.xwrites and not cpu.xreads
    assert all(cpu.ram[i] == ram[i] for i in range(256)
               if i not in allowed and i not in (0xd6, 0xd7))


TRANSIENT = set(range(menu.PACK, menu.LAST+1)) | {staged.REQUEST}


def menu_matrix():
    a = WatchCPU(menu.BASE, menu.CODE)
    b = WatchCPU(staged.BASE, staged.CODE)
    cases = requests = 0

    def compare(active, packed, count, age, zone, flags=old.VALID,
                rpm=0, vss=0, crank=0, seq=100):
        nonlocal cases, requests
        for cpu in (a, b):
            cpu.ram[menu.ACTIVE:menu.LAST+1] = bytes((active, packed, count, age, 99))
            cpu.ram[menu.ZONE:menu.SEQ+1] = bytes((zone, flags, rpm&255, rpm>>8,
                                                   vss&255, vss>>8, crank, seq))
            cpu.ram[staged.REQUEST] = (cases % 256)
            cpu.active_writes.clear()
        protected_run(a, menu.BASE, TRANSIENT | {menu.ACTIVE})
        protected_run(b, staged.BASE, TRANSIENT)
        original, revised = menu.project(a), menu.project(b)
        assert not b.active_writes
        if a.active_writes:
            assert len(a.active_writes) == 1
            request = a.active_writes[0]
            assert request in (0, 1) and original[:2] == (request, request)
            assert b.ram[staged.REQUEST] == request
            assert revised == (active, active, *original[2:])
            requests += 1
        else:
            assert b.ram[staged.REQUEST] == staged.NONE and original == revised
        cases += 1

    for active, pending, state, zone, count, age in product(
            range(2), range(2), range(7), (0, 1, 2, 255),
            (0, 1, 2, 49, 50, 51), (0, 198, 199, 200)):
        compare(active, menu.pack(pending, state, 1), count, age, zone)
    for active, pending, zone in product(range(2), range(2), range(256)):
        compare(active, menu.pack(pending, old.MENU_HOLD, 1), 50, 150, zone)
    for active, packed in product(range(2), range(256)):
        if packed & menu.RESERVED or packed & menu.STATE_MASK == 7:
            compare(active, packed, 50, 150, old.HIGH)
    for active in range(2, 256):
        compare(active, menu.pack(1, old.MENU_HOLD, 1), 50, 150, old.HIGH)
    for active, pending in product(range(2), repeat=2):
        packed = menu.pack(pending, old.MENU_HOLD, 1)
        for flags in range(256):
            compare(active, packed, 50, 150, old.HIGH, flags=flags)
        for fault in ({"rpm": 1}, {"rpm": 256}, {"vss": 1}, {"vss": 256},
                      {"crank": 1}, {"seq": 99}, {"seq": 101}):
            compare(active, packed, 50, 150, old.HIGH, **fault)
    for active in range(256):
        b.ram[menu.ACTIVE:staged.REQUEST+1] = bytes((active, 255, 255, 255, 255, 1))
        b.active_writes.clear()
        protected_run(b, staged.LABELS["reset"], TRANSIENT)
        assert not b.active_writes and b.ram[staged.REQUEST] == staged.NONE
        assert menu.project(b) == (active, int(active == 1), old.WAIT, 0, 0, 0, 0)
    return {"tick_comparisons": cases, "request_witnesses": requests, "reset_cases": 256}


def journal_matrix():
    counts = dict(qualification=0, cuts=0, inactive_byte=0, pointer_byte=0,
                  publication_mismatch=0, phase_guard=0, bit_fault=0,
                  valid_alias_negative_controls=0)
    for active, i, pending in product(range(2), repeat=3):
        record = journal.Record(CODEWORDS[active], CODEWORDS[active], journal.POINTERS[i])
        for origin, activity, evidence in product(Origin, Activity, (False, True)):
            txn = journal.begin(record, active, pending, origin, activity, evidence)
            expected = active != pending and origin is SAME and activity is STOP and evidence
            assert (txn is not None) == expected
            counts["qualification"] += 1
        if active == pending:
            continue
        txn = journal.begin(record, active, pending, SAME, STOP, True)
        prepared = journal.stage(record, txn, SAME, STOP, True)
        committed = journal.publish(prepared, txn, SAME, STOP, True)
        assert prepared == txn.staged and committed == txn.published
        assert journal.publish(record, txn, SAME, STOP, True) is None
        assert journal.selected(prepared) == active and journal.selected(committed) == pending
        for cut, slot in ((record, active), (prepared, active), (committed, pending)):
            for origin, activity in product(Origin, Activity):
                result = journal.initialize(cut, origin, activity)
                expected = slot if origin is SAME else (0 if origin is NEW and activity is STOP else None)
                assert result.slot == expected
                assert result.gestures == (expected is not None and activity is STOP)
                assert result.record == (journal.DEFAULT if origin is NEW and activity is STOP else cut)
                counts["cuts"] += 1
        inactive, current = f"bank{1-i}", f"bank{i}"
        for byte in range(256):
            torn = replace(record, **{inactive: byte})
            assert journal.selected(torn) == active
            assert journal.initialize(torn, SAME, RUN).slot == active
            counts["inactive_byte"] += 1
            torn = replace(prepared, pointer=byte)
            expected = active if byte == journal.POINTERS[i] else pending if byte == journal.POINTERS[1-i] else None
            assert journal.selected(torn) == expected
            assert journal.initialize(torn, SAME, STOP).slot == expected
            counts["pointer_byte"] += 1
        for field in ("bank0", "bank1", "pointer"):
            for byte in range(256):
                if byte == getattr(prepared, field):
                    continue
                assert journal.publish(replace(prepared, **{field: byte}), txn, SAME, STOP, True) is None
                counts["publication_mismatch"] += 1
            for bit in range(8):
                damaged = replace(prepared, **{field: getattr(prepared, field) ^ (1 << bit)})
                assert journal.selected(damaged) == (active if field == inactive else None)
                counts["bit_fault"] += 1
        for origin, activity, evidence in product(Origin, Activity, (False, True)):
            if journal.qualified(origin, activity, evidence):
                continue
            assert journal.stage(record, txn, origin, activity, evidence) is None
            assert journal.publish(prepared, txn, origin, activity, evidence) is None
            counts["phase_guard"] += 2
        # Explicit limits: a complete valid codeword replacement can alias a
        # different slot; the pointer can also become the other valid codeword.
        assert journal.selected(replace(prepared, **{current: CODEWORDS[pending]})) == pending
        assert journal.selected(replace(prepared, pointer=journal.POINTERS[1-i])) == pending
        counts["valid_alias_negative_controls"] += 2
    assert journal.initialize(journal.Record(0, 0, 0), SAME, STOP).slot is None
    assert journal.initialize(None, Origin.UNKNOWN, STOP).slot is None
    return counts


class Bridge:
    """Single-writer host harness; no real signal or memory ownership."""
    def __init__(self, record=None, origin=NEW, activity=STOP):
        self.cpu = WatchCPU(staged.BASE, staged.CODE)
        self.record = record
        self.now = 0
        self.reset(origin, activity)

    @property
    def slot(self):
        return journal.selected(self.record) if self.known else None

    def reset(self, origin, activity):
        init = journal.initialize(self.record, origin, activity)
        self.record, self.known = init.record, init.slot is not None
        self.guard, self.sequence, self.txn, self.phase = FrameGuard(), 255, None, None
        self.cpu.ram[menu.ACTIVE] = init.slot if self.known else 255
        protected_run(self.cpu, staged.LABELS["reset"], TRANSIENT)

    def make(self, tps=0, rpm=0, vss=0, crank=0):
        self.now += 100
        return Frame(self.now, True, True, True, *(Reading(v, self.now) for v in (tps,rpm,vss,crank)))

    def drop(self):
        self.txn, self.phase = None, None
        self.cpu.ram[staged.REQUEST] = staged.NONE

    def context(self, origin, activity, evidence):
        if origin is not SAME:
            self.known = False  # only an explicit verified reset can reestablish provenance
        return self.slot is not None and journal.qualified(origin, activity, evidence)

    def tick(self, frame, origin=SAME, activity=STOP):
        # An intervening tick revokes the previous request, even if stopped.
        self.drop()
        sample = self.guard.qualify(frame)
        good = self.context(origin, activity, sample["flags"] == old.VALID)
        self.sequence = (self.sequence + 1) % 256
        r, v, c = sample["rpm"], sample["vss"], sample["crank"]
        flags = sample["flags"] if good else 0
        self.cpu.ram[menu.ACTIVE] = self.slot if self.slot is not None else 255
        self.cpu.ram[menu.ZONE:menu.SEQ+1] = bytes((menu.classify(sample["tps"]), flags,
                                                    r&255, r>>8, v&255, v>>8, c, self.sequence))
        protected_run(self.cpu, staged.BASE, TRANSIENT)
        request = self.cpu.ram[staged.REQUEST]
        if request in (0, 1):
            assert good and not (r or v or c) and self.slot is not None
            self.txn = journal.begin(self.record, self.slot, request, origin, activity, True)
            self.phase = "request" if self.txn else None
        else:
            assert request == staged.NONE
        return request

    def step(self, tps=0, n=1, **kwargs):
        for _ in range(n):
            req = self.tick(self.make(tps), **kwargs)
        return req

    def before_commit(self, toggle=True):
        self.step(0, 3)
        self.step(100, 51)
        self.step(0, 2)
        if toggle:
            self.step(100, 2)
            self.step(0, 3)
        self.step(100, 50)
        assert menu.project(self.cpu)[2] == old.MENU_HOLD

    def stage(self, origin=SAME, activity=STOP, evidence=True):
        good = self.context(origin, activity, evidence)
        value = journal.stage(self.record, self.txn, origin, activity, evidence) if good and self.phase == "request" else None
        if value is None:
            self.drop()
            return False
        self.record, self.phase = value, "staged"
        return True

    def publish(self, origin=SAME, activity=STOP, evidence=True):
        good = self.context(origin, activity, evidence)
        value = journal.publish(self.record, self.txn, origin, activity, evidence) if good and self.phase == "staged" else None
        self.drop()
        if value is None:
            return False
        self.record = value
        return True


def bridge_checks(stock, source, modes, label):
    original_digest = digest(source)
    image, mapping, alias, _, _ = virtual_dispatcher(stock, source)
    image_digest = digest(image)
    mutant = bytearray(image)
    for h in set(mapping.values()):
        _, _, offset, count = blocks()[h]
        for p in range(h+offset, h+offset+count):
            mutant[p] = 255 if mutant[p] < 128 else 0
    samples = []
    for h, mode in sorted(modes.items()):
        _, _, offset, count = blocks()[h]
        nr,nc,*_ = block_geometry(stock,h,offset,count)
        case, index = cell_case(stock,h,mode,nr//2,nc//2)
        c, sig, *_ = evaluation(source, 1, case)
        samples.append((h,case,index,offset,c.a,sig))
    stages = []

    def observe(f, name, wanted):
        assert f.slot == wanted
        checked = 0
        if wanted is not None:
            for h,case,index,offset,acc,sig in samples:
                # Only the committed journal (not the menu output) drives this
                # isolated selector. No gate bit in actual ECU RAM is assigned.
                c, normal, *_ = evaluation(image, f.slot+1, case)
                changed, changed_sig, *_ = evaluation(mutant, f.slot+1, case)
                header = alias.get(h,h) if wanted == 0 else mapping[h]
                assert c.reads[3] == header and changed.reads[3] == header
                assert header+offset+index in c.reads
                assert normal == sig and c.a == acc
                if wanted == 0:
                    assert changed_sig == sig
                else:
                    assert changed.a != acc
                checked += 1
        stages.append({"stage":name, "slot": None if wanted is None else wanted+1, "cases":checked})

    f = Bridge()
    observe(f,"verified_new_power",0)
    f.before_commit()
    observe(f,"pending_gesture",0)
    assert f.step(100) == 1
    observe(f,"request_only",0)
    assert f.stage()
    observe(f,"inactive_bank_written",0)
    f.reset(SAME,RUN)
    assert not f.publish()
    observe(f,"warm_reset_before_pointer",0)
    f.before_commit()
    assert f.step(100) == 1 and f.stage() and f.publish()
    observe(f,"after_pointer_publication",1)
    # Menu scratch is still old; a consumer must not use it to dispatch.
    assert f.cpu.ram[menu.ACTIVE] == 0
    f.tick(f.make(100,crank=1),activity=RUN)
    observe(f,"cranking",1)
    f.tick(f.make(0,rpm=900),activity=RUN)
    observe(f,"running",1)
    f.reset(SAME,RUN)
    observe(f,"warm_reset_after_pointer",1)
    f.before_commit(toggle=False)
    record = f.record
    assert f.step(100) == 1 and not f.stage() and f.record == record
    observe(f,"confirmation_without_change",1)
    f.before_commit()
    assert f.step(100) == 0 and f.stage()
    observe(f,"reverse_inactive_written",1)
    assert f.publish()
    observe(f,"reverse_pointer",0)
    f.reset(Origin.UNKNOWN,STOP)
    observe(f,"unknown_session",None)
    f.reset(SAME,STOP)
    observe(f,"independently_reverified_session",0)
    f.before_commit()
    assert f.step(100) == 1 and f.stage() and f.publish()
    f.reset(NEW,STOP)
    observe(f,"next_verified_power",0)
    f.record = journal.Record(0,0,0)
    f.reset(SAME,STOP)
    observe(f,"corrupt_record",None)

    faults = 0
    for fault in ("duplicate","stale","clock","skew","crank","rpm","vss",
                  "unknown_activity","moving","unknown_origin","new_origin"):
        f = Bridge()
        f.before_commit()
        frame = f.make(100)
        origin,activity = SAME,STOP
        if fault == "duplicate": frame = replace(frame, now_ms=frame.now_ms-100)
        elif fault == "stale": frame = replace(frame,vss=replace(frame.vss,stamp_ms=frame.now_ms-101))
        elif fault == "clock": frame = replace(frame,clock_valid=False)
        elif fault == "skew": frame = replace(frame,crank=replace(frame.crank,stamp_ms=frame.now_ms-20))
        elif fault in ("crank","rpm","vss"): frame = replace(frame,**{fault:Reading(1,frame.now_ms)})
        elif fault == "unknown_activity": activity = Activity.UNKNOWN
        elif fault == "moving": activity = RUN
        elif fault == "unknown_origin": origin = Origin.UNKNOWN
        elif fault == "new_origin": origin = NEW
        assert f.tick(frame,origin,activity) == staged.NONE
        assert not f.stage() and not f.publish() and f.record == journal.DEFAULT
        f.step(100,60)
        assert f.record == journal.DEFAULT
        faults += 1
    for phase in ("request","staged"):
        for fault in ("next_tick","running","unknown_origin","lost_evidence"):
            f = Bridge()
            f.before_commit()
            assert f.step(100) == 1
            if phase == "staged": assert f.stage()
            if fault == "next_tick": f.step(0)
            else:
                action = f.stage if phase == "request" else f.publish
                kwargs = {"running":{"activity":RUN},"unknown_origin":{"origin":Origin.UNKNOWN},
                          "lost_evidence":{"evidence":False}}[fault]
                assert not action(**kwargs)
            assert not f.stage() and not f.publish()
            assert journal.selected(f.record) == 0
            faults += 1
    assert digest(source) == original_digest and digest(image) == image_digest
    return {"variant":label, "stages":stages,
            "dispatcher_cases":sum(x["cases"] for x in stages), "fault_sequences":faults}


def main():
    assert __debug__
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate",type=Path)
    args = parser.parse_args()
    assert len(menu.CODE) == 402 and len(staged.CODE) == 405
    report = {"scope":"synthetic staged machine code and host journal; no physical selector",
              "compact_menu_bytes":len(menu.CODE), "staged_menu_bytes":len(staged.CODE),
              "prior_candidate_interval_bytes":403, "interval_shortfall_bytes":2,
              "journal_bytes":3, "transient_request_bytes":1,
              "menu":menu_matrix(), "journal":journal_matrix()}
    stock = load()
    model = rc40_model(stock)
    modes = representatives(stock)
    variants = [bridge_checks(stock,model,modes,"RC40 reproducible model")]
    if args.candidate:
        variants.append(bridge_checks(stock,local_candidate(args.candidate,stock,model),
                                      modes,"optional local owner RC40 (read only)"))
    report.update(variants=variants, physical_ram_qualified=False,
                  physical_provenance_qualified=False, atomic_byte_store_qualified=False,
                  programming_image=False, field_log_required=True)
    Path(__file__).with_name("session-bridge-results-v15.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))


if __name__=="__main__":
    main()

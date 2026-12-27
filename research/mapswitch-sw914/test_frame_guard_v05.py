"""Feed the original v0.4 test-harness 8051 core through the host guard."""
from dataclasses import replace
from pathlib import Path
import json
from frame_guard_v05 import FrameGuard, Frame, Reading
from menu_v04 import Harness, MENU_HOLD, WAIT


class Fixture:
    def __init__(self, base_time=0):
        self.now=base_time; self.guard=FrameGuard(); self.menu=Harness()
    def make(self, tps=0, step=100):
        now=self.now+step
        return Frame(now, True, True, True, Reading(tps, now-5),
                     Reading(0, now-6), Reading(0, now-7), Reading(0, now-8))
    def send(self, f):
        self.now=max(self.now, f.now_ms)
        self.menu.tick(**self.guard.qualify(f))
    def ticks(self, tps, n):
        for _ in range(n): self.send(self.make(tps))
    def before_commit(self):
        self.ticks(0, 3); self.ticks(100, 51); self.ticks(0, 2)
        self.ticks(100, 2); self.ticks(0, 3); self.ticks(100, 50)
        self.menu.state(0, 1, MENU_HOLD)


def main():
    tested = 0
    good = Fixture(); good.before_commit(); good.ticks(100, 1)
    good.menu.state(1, 1, WAIT)
    # Sequence wraps through the v0.4 byte; independent timing is monotonic.
    wrap = Fixture(2**32-300); wrap.ticks(0, 260); wrap.before_commit(); wrap.ticks(100, 1)
    wrap.menu.state(1, 1, WAIT)
    faults = {
        'duplicate':lambda f: replace(f,now_ms=f.now_ms-100),
        'backward':lambda f: replace(f,now_ms=f.now_ms-200),
        'gap':lambda f: replace(f,now_ms=f.now_ms+100),
        'early':lambda f: replace(f,now_ms=f.now_ms-1),
        'late':lambda f: replace(f,now_ms=f.now_ms+1),
        'ignition_off':lambda f: replace(f,ignition=False),
        'unknown_clock':lambda f: replace(f,clock_valid=False),
        'incoherent':lambda f: replace(f,coherent=False),
        'rpm_nonzero':lambda f: replace(f,rpm=replace(f.rpm,value=1)),
        'vss_nonzero':lambda f: replace(f,vss=replace(f.vss,value=1)),
        'crank_latched':lambda f: replace(f,crank=replace(f.crank,value=1)),
        'tps_out_of_range':lambda f: replace(f,tps=replace(f.tps,value=101)),
        'skew':lambda f: replace(f,crank=replace(f.crank,stamp_ms=f.now_ms-20)),
    }
    for key in ('tps','rpm','vss','crank'):
        for label, fn in (
                ('invalid',lambda f,r:replace(r,valid=False)),
                ('stale',lambda f,r:replace(r,stamp_ms=f.now_ms-101)),
                ('future',lambda f,r:replace(r,stamp_ms=f.now_ms+1)),
                ('cached',lambda f,r:replace(r,stamp_ms=r.stamp_ms-100))):
            faults[f'{key}_{label}'] = lambda f,key=key,fn=fn:replace(f,**{key:fn(f,getattr(f,key))})
    for name, make_fault in faults.items():
        fx=Fixture(); fx.before_commit(); fx.send(make_fault(fx.make(100)))
        fx.menu.state(0,0,WAIT)
        # A continuing pressed pedal cannot re-enter or commit after a fault.
        fx.ticks(100,65); fx.menu.state(0,0,WAIT)
        # Recover only following a new complete deliberate gesture.
        fx.before_commit(); fx.ticks(100,1); fx.menu.state(1,1,WAIT)
        tested+=1
    result={'scope':'host synthetic qualified frames -> existing isolated 8051 menu, not ECU signal adapter',
            'test_parameters_ms':{'cadence':100,'max_age':20,'max_skew':10},
            'clean_commit_cases':2,'fault_recovery_cases':tested,'last_confirmation_faults':sorted(faults),
            'active_slot_unchanged_on_every_fault':True,
            'requires_release_and_new_gesture':True,
            'physical_timing_and_producer_qualification':False}
    Path(__file__).with_name('frame-guard-results-v05.json').write_text(json.dumps(result,indent=2)+'\n')
    print(f'PASS: 2 clean gestures, {tested} last-confirmation fault/recovery cases')

if __name__=='__main__':main()

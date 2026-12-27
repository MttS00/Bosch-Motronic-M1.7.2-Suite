"""Host-only reference for a future qualified sample adapter.

The 100/20/10 ms values are synthetic test-contract parameters, not measured
SW914 timing. Producers must supply independently verified interval activity
and coherent fresh samples. This module cannot qualify raw ECU addresses.
"""
from dataclasses import dataclass
from menu_v04 import VALID


@dataclass(frozen=True)
class Reading:
    value: int
    stamp_ms: int
    valid: bool = True


@dataclass(frozen=True)
class Frame:
    now_ms: int
    ignition: bool
    clock_valid: bool
    coherent: bool
    tps: Reading
    rpm: Reading   # qualified maximum/observed activity over interval
    vss: Reading   # qualified maximum/observed activity over interval
    crank: Reading # qualified latched crank activity since previous sample


class FrameGuard:
    def __init__(self):
        self.last_now = None
        self.last_stamps = [-1]*4

    def qualify(self, frame):
        readings = [frame.tps, frame.rpm, frame.vss, frame.crank]
        ranges = [100, 65535, 65535, 1]
        # Unwrapped, monotonic test clock. A discontinuity cancels in the
        # existing menu and the next distinct frame must requalify.
        now = frame.now_ms
        monotonic = type(now) is int and now >= 0 and (self.last_now is None or now > self.last_now)
        cadence = monotonic and (self.last_now is not None and now-self.last_now == 100)
        if monotonic:
            self.last_now = now
        valid = cadence and frame.ignition is True and frame.clock_valid is True and frame.coherent is True
        stamps = []
        for i, (rd, maximum) in enumerate(zip(readings, ranges)):
            # Never mistake a held, cached zero for evidence of inactivity.
            stamp = rd.stamp_ms
            in_time = monotonic and type(stamp) is int and 0 <= now-stamp <= 20 and stamp >= 0
            fresh = in_time and stamp > self.last_stamps[i]
            if in_time and stamp > self.last_stamps[i]:
                self.last_stamps[i] = stamp
            valid = valid and fresh and rd.valid is True and type(rd.value) is int and 0 <= rd.value <= maximum
            if in_time:
                stamps.append(stamp)
        valid = valid and len(stamps) == 4 and max(stamps)-min(stamps) <= 10
        return {'tps':frame.tps.value if valid else 0,
                'rpm':frame.rpm.value if valid else 0,
                'vss':frame.vss.value if valid else 0,
                'crank':frame.crank.value if valid else 0,
                'flags':VALID if valid else 0}

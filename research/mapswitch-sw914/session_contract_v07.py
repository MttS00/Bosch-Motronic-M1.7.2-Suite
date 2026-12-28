"""HOST-ONLY lifetime contract for separate active record/transient menu.
No device addresses, I/O, actuator interlock or firmware dispatcher. All
provenance and stop evidence here is a hypothetical, independently validated
input. A rejected decision is a research release gate, not a vehicle action.
"""
from dataclasses import dataclass
from enum import Enum,auto

class Origin(Enum):
    VERIFIED_NEW_POWER_SESSION=auto()
    VERIFIED_SAME_POWER_SESSION=auto()
    UNKNOWN=auto()

class Activity(Enum):
    VERIFIED_STOPPED_STATIONARY=auto()
    ACTIVE_OR_MOVING=auto()
    UNKNOWN=auto()

# Illustrative host encoding only. The complementary codewords have Hamming
# distance eight. This detects a 1..7-bit change, not a fully overwritten
# byte, semantic freshness, or physical retention across ignition cycles.
CODEWORDS=(0x36,0xc9)

def decode(record):
    return CODEWORDS.index(record) if type(record) is int and record in CODEWORDS else None

@dataclass(frozen=True)
class Decision:
    slot:int|None
    write_record:int|None
    gesture_permitted:bool
    cancel_transient:bool=True


def reinitialize(record,origin,activity):
    stopped=activity is Activity.VERIFIED_STOPPED_STATIONARY
    if origin is Origin.VERIFIED_NEW_POWER_SESSION and stopped:
        return Decision(0,CODEWORDS[0],True)
    if origin is Origin.VERIFIED_SAME_POWER_SESSION:
        slot=decode(record)
        if slot is not None:return Decision(slot,None,stopped)
    # No value assigned in unknown/contradictory cases; this means the
    # research implementation cannot be released. Never interpret as an
    # instruction to halt or inhibit vehicle operation.
    return Decision(None,None,False)


def confirm(record,old_slot,pending_slot,origin,activity,qualified_gesture):
    # Model a confirmed menu event only under independently qualified context.
    # The original menu retains its own sequence, debounce and time checks.
    selected=decode(record)
    if (origin is Origin.VERIFIED_SAME_POWER_SESSION and
        activity is Activity.VERIFIED_STOPPED_STATIONARY and qualified_gesture is True and
        type(old_slot) is int and selected==old_slot and selected is not None and
        type(pending_slot) is int and pending_slot in (0,1)):
        return Decision(pending_slot,None if pending_slot==selected else CODEWORDS[pending_slot],False)
    # Nothing overwrites the retained record on a rejected confirmation.
    return Decision(selected if origin is Origin.VERIFIED_SAME_POWER_SESSION else None,None,False)

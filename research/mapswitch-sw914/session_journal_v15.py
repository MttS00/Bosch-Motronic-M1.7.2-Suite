"""Host-only two-bank selector transaction; not an ECU memory implementation.

Assumes independently verified session/activity and logically indivisible
byte stores. Retention, writer exclusion, real timing and the validity of
that assumption are unqualified. A blocked decode is a research gate, not
an instruction for an engine actuator. No persistence across power cycles.
"""
from dataclasses import dataclass, replace
from session_contract_v07 import Activity, Origin, CODEWORDS, decode

POINTERS = (0x5a, 0xa5)


@dataclass(frozen=True)
class Record:
    bank0: int
    bank1: int
    pointer: int


DEFAULT = Record(CODEWORDS[0], CODEWORDS[0], POINTERS[0])


def bank(record):
    if isinstance(record, Record) and type(record.pointer) is int and record.pointer in POINTERS:
        return POINTERS.index(record.pointer)
    return None


def selected(record):
    i = bank(record)
    if i is not None:
        return decode((record.bank0, record.bank1)[i])
    return None


@dataclass(frozen=True)
class Initialization:
    record: Record | None
    slot: int | None
    gestures: bool


def initialize(record, origin, activity):
    stopped = activity is Activity.VERIFIED_STOPPED_STATIONARY
    if origin is Origin.VERIFIED_NEW_POWER_SESSION and stopped:
        return Initialization(DEFAULT, 0, True)
    if origin is Origin.VERIFIED_SAME_POWER_SESSION and selected(record) is not None:
        return Initialization(record, selected(record), stopped)
    return Initialization(record, None, False)


def qualified(origin, activity, evidence):
    return (origin is Origin.VERIFIED_SAME_POWER_SESSION
            and activity is Activity.VERIFIED_STOPPED_STATIONARY and evidence is True)


@dataclass(frozen=True)
class Transaction:
    before: Record
    staged: Record
    published: Record
    old_slot: int
    target_slot: int


def begin(record, old_slot, target_slot, origin, activity, evidence):
    """Return a transaction only for a qualified change (not a no-op)."""
    if not (qualified(origin, activity, evidence)
            and type(old_slot) is int and selected(record) is not None
            and selected(record) == old_slot and type(target_slot) is int
            and target_slot in (0, 1) and target_slot != old_slot):
        return None
    target_bank = 1 - bank(record)
    staged = replace(record, **{f"bank{target_bank}": CODEWORDS[target_slot]})
    published = replace(staged, pointer=POINTERS[target_bank])
    return Transaction(record, staged, published, old_slot, target_slot)


def consistent(txn):
    return (isinstance(txn, Transaction)
            and begin(txn.before, txn.old_slot, txn.target_slot,
                      Origin.VERIFIED_SAME_POWER_SESSION,
                      Activity.VERIFIED_STOPPED_STATIONARY, True) == txn)


def stage(current, txn, origin, activity, evidence):
    if qualified(origin, activity, evidence) and consistent(txn) and current == txn.before:
        return txn.staged
    return None


def publish(current, txn, origin, activity, evidence):
    """The pointer store is the sole logical publication point."""
    if qualified(origin, activity, evidence) and consistent(txn) and current == txn.staged:
        return txn.published
    return None

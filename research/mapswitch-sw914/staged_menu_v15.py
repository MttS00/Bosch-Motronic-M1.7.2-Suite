"""Virtual MCS-51 request-only menu. No physical RAM or EPROM allocation.

The host supplies a decoded, committed active slot. The menu cannot change
it, including on reset. A confirmation is a one-tick request (0 or 1);
0xff means no request. This is a relocated test fragment, not firmware.
"""
import menu_v06 as menu

BASE = 0xa000  # beyond the verified ECU image: emulator only
CORE = BASE + 3
REQUEST = 0x65
NONE = 0xff


def build():
    raw, labels = menu.build(CORE)
    code = bytearray(raw)
    old = bytes((0xe5, menu.PACK, 0x54, menu.PENDING, 0xc4, 0xf5, menu.ACTIVE))
    assert code.count(old) == 1
    code[code.index(old) + len(old) - 1] = REQUEST
    # Reset used to overwrite ACTIVE with slot zero. Retain the supplied
    # selector instead; clear only the one-tick request and transient state.
    reset = labels["reset"] - CORE + 4
    assert code[reset:reset+3] == bytes((0x75, menu.ACTIVE, 0))
    code[reset:reset+3] = bytes((0x75, REQUEST, NONE))
    assert labels["tick"] == CORE
    # Clear previous request before falling through to the relocated tick.
    return bytes((0x75, REQUEST, NONE)) + bytes(code), {**labels, "tick": BASE}


CODE, LABELS = build()

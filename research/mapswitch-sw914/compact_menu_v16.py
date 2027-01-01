"""Offline control-flow compaction of the v0.15 request-only MCS-51 fragment.

The original fragment is decoded once; only equivalent branch patterns
and jumps to the following instruction may be removed. No new opcode or
CPU emulator behavior is introduced. No ECU image is created or modified.
"""
from dataclasses import dataclass
import staged_menu_v15 as baseline
from sw914_audit import decode

BASE = baseline.BASE
REQUEST, NONE = baseline.REQUEST, baseline.NONE
CANDIDATE = 0x9d52  # location arithmetic and isolated test only
CANDIDATE_END = 0x9ee5  # exclusive

INVERSE = {0x40: 0x50, 0x50: 0x40, 0x60: 0x70, 0x70: 0x60}


@dataclass(frozen=True)
class Insn:
    old: int
    raw: bytes
    kind: str
    target: int | None = None


def original():
    image = bytearray(65536)
    start = baseline.BASE
    end = start + len(baseline.CODE)
    image[start:end] = baseline.CODE
    rows = []
    pc = start
    while pc < end:
        n, edges, kind = decode(image, pc)
        raw = bytes(image[pc:pc+n])
        assert kind in ("linear", "conditional", "jump", "return")
        if kind == "conditional":
            assert raw[0] in (*INVERSE, 0xb4, 0xb5) and edges[1] == pc+n
        if kind == "jump":
            assert raw[0] == 0x80 or raw[0] & 31 == 1
        if kind == "return":
            assert raw == b"\x22" and pc+n == end
        rows.append(Insn(pc, raw, kind, edges[0] if kind in ("conditional","jump") else None))
        pc += n
    assert pc == end
    boundaries = {r.old for r in rows}
    assert set(baseline.LABELS.values()) <= boundaries
    assert all(r.target in boundaries for r in rows if r.target is not None)
    return rows


def positions(rows, base):
    p = base
    mapped = {}
    for r in rows:
        mapped[r.old] = p
        p += len(r.raw)
    return mapped, p


def shorten(rows):
    """Monotonic relaxation. Internal entries and named labels are pinned."""
    events = []
    while True:
        explicit = {r.target for r in rows if r.target is not None}
        pinned = explicit | set(baseline.LABELS.values())
        change = False
        for i, a in enumerate(rows[:-1]):
            b = rows[i+1]
            # An unconditional transfer to the next existing instruction is
            # equivalent to fall-through. Only remove an unreferenced entry.
            if a.kind == "jump" and a.target == b.old and a.old not in pinned:
                del rows[i]
                events.append(("jump_to_next", len(a.raw)))
                change = True
                break
            if i+2 >= len(rows):
                continue
            c = rows[i+2]
            # Conditional inverse-over-AJMP: invert again and branch directly.
            if (a.kind == "conditional" and a.raw[0] in INVERSE
                and a.target == c.old and b.kind == "jump"
                and b.old not in pinned):
                new = Insn(a.old, bytes((INVERSE[a.raw[0]], 0)), "conditional", b.target)
                proposal = rows[:i] + [new] + rows[i+2:]
                kind = "inverse_branch"
                removed = len(a.raw)+len(b.raw)-len(new.raw)
            # CJNE skip; SJMP after; AJMP destination. The middle AJMP is
            # referenced by CJNE alone: no other entry can target it.
            elif (i+3 < len(rows) and a.kind == "conditional" and a.raw[0] == 0xb4
                  and a.target == c.old and b.kind == "jump" and b.raw[0] == 0x80
                  and b.target == rows[i+3].old and c.kind == "jump"
                  and b.old not in pinned and c.old not in baseline.LABELS.values()
                  and sum(r.target == c.old for r in rows) == 1):
                new = Insn(a.old, bytes((0xb4, a.raw[1], 0)), "conditional", c.target)
                proposal = rows[:i] + [new] + rows[i+3:]
                kind = "direct_cjne"
                removed = len(a.raw)+len(b.raw)+len(c.raw)-len(new.raw)
            else:
                continue
            mapped, _ = positions(proposal, BASE)
            if new.target not in mapped:
                continue
            def relative_ok(target):
                return -128 <= mapped[target]-(mapped[new.old]+len(new.raw)) <= 127
            if not relative_ok(new.target):
                # Share an existing unconditional jump to the same target.
                # This does not add a call, stack use, register/flag write,
                # or dependence on any instructions beyond that single jump.
                # Prefer the nearest valid unchanged trampoline. A new
                # incoming edge pins it against removal on later passes.
                candidates = [r for r in proposal if r.kind == "jump"
                              and r.target == new.target and relative_ok(r.old)]
                if not candidates:
                    continue
                trampoline = min(candidates, key=lambda r:abs(mapped[r.old]-mapped[new.old]))
                new = Insn(new.old,new.raw,new.kind,trampoline.old)
                proposal[i] = new
                kind += "_shared_jump"
            rows = proposal
            events.append((kind, removed))
            change = True
            break
        if not change:
            return rows, events


def build(base=BASE):
    rows, events = shorten(original())
    mapped, end = positions(rows, base)
    out = bytearray()
    for r in rows:
        raw = bytearray(r.raw)
        p = base+len(out)
        assert p == mapped[r.old]
        if r.kind == "conditional" or (r.kind == "jump" and raw[0] == 0x80):
            delta = mapped[r.target]-(p+len(raw))
            assert -128 <= delta <= 127
            raw[-1] = delta & 255
        elif r.kind == "jump":
            dest = mapped[r.target]
            assert (p+2)&0xf800 == dest&0xf800
            raw[:] = (0x01 | ((dest>>3)&0xe0), dest&255)
        out.extend(raw)
    assert base+len(out) == end
    assert len(baseline.CODE)-len(out) == sum(size for _, size in events)
    labels = {name:mapped[old] for name, old in baseline.LABELS.items()}
    # Round-trip all instructions, edges and entry labels through the existing
    # independent decoder. No branch into an operand is permitted.
    image = bytearray(65536)
    image[base:end] = out
    boundary = set(mapped.values())
    for r in rows:
        p = mapped[r.old]
        n, edges, kind = decode(image,p)
        assert n == len(r.raw) and kind == r.kind
        if r.target is not None:
            assert edges[0] == mapped[r.target] in boundary
        if kind in ("conditional", "linear"):
            assert p+n in boundary
    assert set(labels.values()) <= boundary
    return bytes(out), labels, events


CODE, LABELS, CHANGES = build()

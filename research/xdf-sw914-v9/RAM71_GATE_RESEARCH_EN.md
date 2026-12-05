# SW914: conditional RAM71 inhibition and counter parameters

27 October 2026. Derived from the owner's external EPROM read only:

`Bin ori E36.BIN`, 32768 bytes, SHA256
`defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a`.

## Established behavior

The two words previously labelled as speed-limiter candidates are read as
little-endian thresholds in a conditional path that can write zero to RAM71.
The mathematical comparison and flag handling are established directly from
the external instructions. Their conversion to engine RPM is still unresolved.

| Variant | Selected parameter block | Threshold offset | Threshold bytes | Raw threshold |
|---|---|---|---|---|
| A | 4294 | 2F/30 | 42C3/42C4 = 97 03 | 919 |
| B | 42CD | 2F/30 | 42FC/42FD = 97 03 | 919 |

CODE 76C4..76D5 selects these block bases using indirect RAMBA bit 1. The
full selector entry at 76B3 first preserves A and updates indirect RAMBC bit 1
from indirect RAMBB bit 0. These are indirect upper-RAM addresses, not direct
SFR accesses. The following gate analysis applies when the corresponding
parameter block is selected in DPTR.

## Exact comparison and gate

CODE 30AC..30B7 reads the high byte at block+30 first and compares it with
RAM3E. If equal, it reads the low byte at block+2F and compares it with RAM3D.
The resulting carry is the unsigned comparison:

    M = (RAM3E << 8) | RAM3D
    T = (BIN[block+30] << 8) | BIN[block+2F]
    carry = (T < M)

Subsequent instructions at 30B8..30D4 apply flags. Before the indirect RAM7E
handling, the pass condition simplifies to:

    selected_flag = bit5E if (bit5C and not bit59) else bit5F
    pass = (M > T) and not bit38 and not indirect_RAMBC.bit1 and selected_flag

If that condition is false, CODE 30E2 writes zero to RAM71 and jumps to 327D.
If it is true, CODE 30D5..30E0 examines indirect RAM7E bit 3. When set, that bit
is cleared in RAM7E and the path still writes zero to RAM71. Otherwise execution
continues at 30EE without the zero write from this section.

Thus `M == T`, as well as `M < T`, takes the zero-write path regardless of the
later flags. With the later flags permissive and RAM7E bit 3 clear:

| M | T | Result from this section |
|---|---|---|
| 918 | 919 | RAM71 = 0 |
| 919 | 919 | RAM71 = 0 |
| 920 | 919 | Continue at 30EE |

This is a local control-flow result. It does not prove the full downstream
actuator behavior, actual vehicle cut-off or engine-speed conversion.

## RAM71 is used as an event counter

At CODE 2338, `DJNZ 71,233E` decrements RAM71. A result of zero selects 2412;
a nonzero result selects the return at 233E. In particular, zero decrements to
255, so writing zero is not a generic permanent disable operation. The complete
interrupt and foreground scheduling determines how long suppression lasts.

Two parameter pairs used by the same external reader are now included in v2:

| Parameters | Original raw byte | Conditional use |
|---|---|---|
| 42C1 / 42FA | 44 hex = 68 | With bit41 set, RAM71 = byte AND 1F hex = 4 |
| 4295 / 42CE | 1E hex = 30 | With bit41 clear and bit31 set, adjusts the counter |

The first rule is directly implemented at CODE 3252..325B. The XDF displays the
entire 8-bit byte, not a masked editing view: use of the upper bits elsewhere
has not been excluded.

The second rule is implemented at CODE 3262..3279:

    S = (indirect_RAMB6 + 4 + RAM48) & 255
    RAM71 = max(1, S - parameter_at_block_plus_01)

The sum wraps to 8 bits before comparison and subtraction. If bit41 and bit31
are both clear, this particular loading section leaves RAM71 unchanged.
These counts are not expressed as seconds or RPM.

## Why an RPM scale has not been assigned

The writer at CODE 62B7..62C5 passes A=0F to internal routine 054E, then sets
R4=0 and calls internal routine 05CB. The returned A and R4 are assigned to
RAM3D and RAM3E. The external code does not establish the actual algorithms of
those internal routines, and the owner's actual internal ROM is unavailable.

There is a second uncertainty for the RAM3B axes: CODE 64B1..64E8 snapshots
RAM3D/3E, indexes an internal-ROM lookup starting at 044E and calls internal
helper 05A7 before assigning RAM3B. The lookup bytes are also unavailable from
the external EPROM. A reference internal ROM cannot be substituted silently
to establish the owner's physical scale.

Therefore neither the old empirical SW591 display formula `52200 - 50 * raw`
nor a reciprocal-period formula is asserted for this SW914 XDF. No oscillator
frequency or crank-tooth/event count has been assumed for the tests below.

## Validation

`research/test_sw914_limit_gate.py` interprets the actual external opcodes of
the isolated comparison/gate and counter-loading sections. It does not call or
emulate either unavailable internal helper.

- 131072 cases check every unsigned 16-bit M for each original threshold word.
- 5376 cases check all combinations of seven relevant flags at boundary values
  for thresholds 0, 255, 256, 919 and 65535, across both block bases.
- 2560 counter-loading cases cover all possible reload bytes, the preserved
  path and boundary/wrapping examples for the conditional adjustment parameter.
- The simplified mathematical models agree with the interpreted instruction
  paths, including equality and the RAM7E pending-bit acknowledgement.
- Original ECU inputs remain byte-for-byte unchanged.

These are isolated bytecode tests, not full-firmware, interrupt-timing or
vehicle tests. The existing checksum DLL is unchanged at version 1.1.0.

## XDF v2 changes

The 180 table definitions, axes, equations and cell addresses are unchanged.
The threshold words at 42C3/42FC keep the same 16-bit little-endian identity
conversion; their descriptions now explain the verified gate instead of only
inheriting the SW591 function label. Four 8-bit raw parameters were added.
The first category is now named `RAM71 inhibition and counter controls`.
The checksum association and DLL bytes are unchanged.

The owner has confirmed that the v1 XDF opens in TunerPro and that saving an
unchanged original produces the same 32768 bytes and C6A2 checksum. The owner subsequently confirmed that v2 also continues to work in TunerPro.
No new checksum algorithm or DLL installation was introduced by v2.

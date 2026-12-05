# SW914 v3: conditional map-pair selection

29 October 2026. Owner external EPROM SHA256:
`defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a`.

## Evidence levels

1. **Directly verified external code:** descriptor setup at 787A, selector
   list selection at 7812/7772, and the R2 choice made from the RAM40 comparison
   at 3B5A/378D. All byte values of RAMBA and RAM40 were exercised.
2. **Conditional pointer association:** resolving those selectors to map
   headers follows the dispatch contract of internal routine 0400 in a reference
   M1.7 ROM. That reference dispatch was executed separately in tests. The actual
   Bosch/AMD internal ROM has not been read, so this is an explicit inference,
   not an executed test of the owner's internal routine.
3. **Physical function and units:** injection/spark names remain candidates
   inherited from the prior SW591 research. The tests do not establish final
   injector duration, ignition angle, RPM or physical load.

The conclusions below require the descriptor context produced by 787A to be
retained at the call sites. Intervening internal helpers, concurrent interrupt
contexts and the full callers are not emulated.

## Descriptor setup and reference dispatch

CODE787A..78D0 sets RAM73:74 to 4698. Indirect RAMBA.bit1 selects parameter
block 4333 when clear and 4347 when set. Its first selector lists are
4117/411E/4125/412C, depending on other BA bits.

The family-specific external selectors below subsequently replace RAM75:76
with a list at 4133..4141, without changing RAM73:74 or DPTR.

Under the reference ROM0400 dispatch contract:

    selector = BIN[list_address + R2]
    pointer_address = 4698 + (selector & FEh)
    map_header = big_endian_word(BIN[pointer_address:pointer_address+2])

The selector's bit0 is the two-axis flag in that reference implementation.
All selectors in the 16 associations below have that bit set. The definition
of actual interpolation and the actual internal helper's compatibility still
require the owner's internal ROM.

There is external call-context evidence for 4698, including the setup at
65C8 and the setup wrapper through 64A8/215A. However, 65CB calls 3844, which
jumps into internal CODE1F1C; several other calls are also internal. Therefore
this revision does not claim to prove uninterrupted descriptor lifetime over
all foreground/interrupt paths or that every mode is reachable on the car.

## Five candidate injection pairs

The selector routine is CODE7812..7846. `bN` below means bit N of **indirect
RAMBA**, not a direct SFR. It is not assigned a temperature, gear or throttle
meaning in this revision.

| Pair | BA condition | Selector list | RAM40 > split: R2=0 | RAM40 <= split: R2=1 |
|---|---|---|---|---|
| I1 | b4=1, b1=0 | 4133 | 56E0 | 574B |
| I2 | b4=1, b1=1 | 4135 | 57A9 | 5814 |
| I3 | b4=0 and (b3=1 or b2=0) | 4137 | 5872 | 58DD |
| I4 | b4=0, b3=0, b2=1, b1=0 | 4139 | 593B | 59A6 |
| I5 | b4=0, b3=0, b2=1, b1=1 | 413B | 5A04 | 5A6F |

Header addresses are file/CODE addresses in the external calibration window.
The first member of each pair has 12 rows x 7 columns; the second has
12 rows x 6 columns. Header addresses are distinct from cell-data starts.

CODE3B5A..3B65 initializes R2=0, reads parameter block+06 and compares it with
RAM40. If the parameter is less than RAM40, R2 stays zero; otherwise R2 becomes
one. Equality therefore selects the second member, not the first.

| Parameter block | Split address | Original raw split |
|---|---|---|
| 4333 | 4339 | 104 |
| 4347 | 434D | 104 |

The first call is at 3B65 to internal 0400. After it, CODE3B68 calls 3B19,
which calls internal helpers 054E and 05C8. CODE3B6B..3B77 then writes R7, R6,
and R4 to XDATA0020, 0021 and 0022 respectively. Without those internal helpers,
the final numeric representation cannot be assigned a physical time scale.

This table describes the first R2=0/1 selection at 3B5A, not all entries into
3B65. For example, the other external branch at 3B23 sets R2=6 and may reach
3B65 directly. Those other accesses are not reclassified as the first pair read.

## Three candidate spark pairs

The selector routine is CODE7772..77A6.

| Pair | BA condition | Selector list | RAM40 > split: R2=0 | RAM40 <= split: R2=1 |
|---|---|---|---|---|
| S1 | (b4=1 or (b3=0 and b2=1)), b1=0 | 413D | 5ACD | 5B7A |
| S2 | (b4=1 or (b3=0 and b2=1)), b1=1 | 413F | 5BF4 | 5CA1 |
| S3 | b4=0 and (b3=1 or b2=0) | 4141 | 5D1B | 5DC8 |

Each first member has 16 rows x 9 columns; each second member has
16 rows x 6 columns.

CODE378D..379B reads parameter block+0E. It sets R2=0 when RAM40 exceeds the
threshold and R2=1 otherwise. The equality case again selects the second member.

| Parameter block | Split address | Original raw split |
|---|---|---|
| 4333 | 4341 | 80 |
| 4347 | 4355 | 80 |

After the first internal 0400 call, CODE379E calls external helper 3815, which
combines the returned value with R5 around a raw center of 60 with saturation.
There are additional conditional corrections and internal 0400 reads later in
the routine. The path at 3803 can store the combined A value into RAM56, while
other flags take alternative branches. It is not established that a table cell
is directly an ignition angle in degrees.

## Software validation

`research/test_sw914_map_selection.py` uses an original subset interpreter of
the actual external instruction bytes:

- 131072 selector/split cases: 256 values of indirect RAMBA x 256 RAM40 values
  x two candidate families.
- 1024 separate dispatch cases using the **reference** ROM0400 dispatch only,
  stopping before interpolation. All resolved addresses agree with the table
  above under that convention.
- Byte assertions verify external post-call operations, including the three
  XDATA writes and calls to the unresolved internal helpers.
- The original owner BIN remains unchanged.

These tests do not validate full-firmware execution, the actual internal ROM,
which modes occur in the vehicle, final actuator behavior or physical units.

## XDF changes

Version 3 keeps all 180 table cell definitions, reconstructed axes, numerical
equations and all 33 existing parameters unchanged. Sixteen table titles,
descriptions and categories now show pair membership and the RAM40 split,
with the reference-helper assumption explicitly retained.

Four raw threshold parameters were added: 4339, 434D, 4341 and 4355. They are
displayed as raw RAM40 thresholds, not percent load. Total: 180 tables and
37 parameters. The checksum association and version 1.1.0 DLL are unchanged.

No ROM-reader firmware is developed or modified in this revision; that work
is kept in the separate acquisition project.

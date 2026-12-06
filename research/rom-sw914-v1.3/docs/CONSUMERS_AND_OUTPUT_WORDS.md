# Captured data consumers and output-word arithmetic — v1.1

This update follows the previously verified producer beyond XDATA0020–0022.
The local contracts below are backed by actual instruction execution in the
limited interpreter. They do not form an uninterrupted simulation of the main
loop, interrupts, or physical outputs. All tests enter in register bank 0.

## Correcting the investigation route

The presence of `LCALL 6C3F` after the producer does not itself make 104C the
direct consumer of the three-byte result. The verified 104C prefix reads a
different group of bytes. A direct reader of XDATA0020–0022 is at 12F4.
This narrows the next investigation without asserting that all deeper calls
reachable from 104C are independent of the producer.

| Local path | Observed operation | Evidence boundary |
|---|---|---|
| 104C → 217E | Copies XDATA0043–004A into RAM2E–35; replaces bit73 from indirect RAMBE.bit2 | Prefix executed; stop before 217E |
| 217E → 7956 → 106B | Sets a descriptor context and returns to the internal control path | Static bytes; remaining control path not fully emulated |
| 6650 → 69CC, 6A45 → 12EF | External path into the numeric consumer | Static call/jump relationship; earlier helpers not included in the consumer tests |
| 12F4 → 0686 | Copies XDATA0020–0022 into RAM0B–0D | Executed as part of 12EF |
| 12EF → 1340 | Transforms the input and publishes RAM57–59 | Executed with controlled inputs |
| 3140 → 314C | Uses RAM57–59 in another multiplication/shift | Isolated downstream branch executed |
| 323B → 3252 | Adds an offset, saturates and complements a word into RAM5B:5C | Isolated numeric fragment executed |
| 244E/2489/24D5 | Uses complement of RAM5B:5C in SFR-pair additions | Isolated SFR arithmetic; no peripheral model |

## 104C prefix

104C sets P2=0, copies the byte at XDATA0043 into indirect RAM2E and calls
0686 to copy the next seven bytes. It temporarily loads RAM2E from indirect
RAMBE, extracts bit72, restores RAM2E, then writes that bit to bit73.
In byte terms, only bit3 of the copied RAM2E byte is replaced with RAMBE.bit2.
The final jump is to external CODE217E.

65,536 cases cover every first source byte and every RAMBE byte. The remaining
seven copied bytes use a distinct fixed pattern. The recorded MOVX read list
is exactly 0043..004A, with no MOVX writes. P2 and stack pointer are checked.
This proves only the prefix up to the external trampoline.

## 0562 — word-by-word multiplication with truncation

Input word `x = R7:R6`; second word `y = R1:A` (high:low).
Output `R7:R6:R5 = floor(x*y / 256)`, retaining the upper 24 bits of the
32-bit product. The lowest eight product bits are discarded, not rounded.
The prior R5 value is not part of the multiplication input.

69,713 cases: all 65,536 x values against y=65535; 81 combinations of nine
boundary values; 4,096 deterministic random pairs. This does not claim an
exhaustive test of all 2^32 word pairs.

## 05A7 — signed shift entry

Input `v=R7:R6:R5`, control byte `k=A`:

- If k is 128..255, logically shift right by `256-k`; return A=0. Bits shifted
  out are discarded. A shift exceeding 23 bits produces zero.
- If k is 0..127, use the bounded left-shift behavior already verified at 05C8:
  stop when the budget is exhausted or bit23 is set, and return unused budget.

For zero input the full budget is consumed. The right-shift interpretation is
specific to entry 05A7; entry 05C8 treats its input as an unsigned left budget.
7,680 cases cover every control byte for 14 boundary values and 4,096 random
value/control pairs.

## 12EF — direct consumer of the produced packet

Preconditions used by the tests: register bank 0, P2=0, DPTR points to the
external descriptor at 43BA or 43F2. Input state before entry includes direct
RAM08,09,0A,30,31, bit44 and bit78. Bit44 is RAM28.bit4; bit78 is RAM2F.bit0.
The full upstream preparation of those values remains outside these tests.

At entry the routine writes RAM2E into XDATA002C. The copy at 12F4 then obtains:

| XDATA | Temporary RAM | Role in this local calculation |
|---|---|---|
| 0020 | 0B | High byte of multiplier word |
| 0021 | 0C | Low byte of multiplier word |
| 0022 | 0D | Shift-control source byte |

Define `packet = (XDATA20<<8)|XDATA21` and `exponent=XDATA22`.
The independently checked integer model is:

```text
c = CODE[DPTR+0x1A]
word = (((RAM08 + RAM0A - c) & 255) << 8) | RAM09
m = 128 if bit44 else RAM30
if not bit78:
    m = (128 - floor(RAM31/2) + floor(m*RAM31/256)) & 255
p = m * word
q = floor(floor(p/256) * packet / 256)
k = (exponent + 2) & 255
(v, remaining) = signed_shift_05A7(q, k)
RAM57 = (v >> 16) & 255
RAM58 = (v >> 8) & 255
RAM59 = remaining
```

The calibration byte c is 128 at both original CODE43D4 and CODE440C.
The separate truncations are intentional. The low byte of v remains in R5
but is not published to RAM57–59. The raw name `exponent` describes its role
in this model, not a fully established physical floating-point format.

The code sets bit2C before publishing RAM57–59 and clears it afterwards. A
later branch checks bit2C, but these tests do not establish atomicity or real
interrupt interleavings. P2=0 is required for the initial MOVX write; the copy
helper subsequently sets P2=0 itself.

12,048 cases cover both actual descriptors, every packet exponent under all
four bit44/bit78 combinations, and 10,000 deterministic random inputs. They
check the numeric result, RAM57–59, bit2C, stack, DPTR and exact MOVX access list.
Another 512 cases execute the actual producer at 3B19, writer at 3B6B, and then
this consumer using the generated packet under a controlled consumer context.
This is a test harness sequence, not a proof of an uninterrupted scheduler path.

## 3140 — downstream use of RAM57–59

One external branch loads the word `RAM57:RAM58`, calls 0562 using the current
R7:R6 word, and then calls 05C8 with RAM59. In equations:

```text
q = floor((input_R7:R6) * (RAM57:RAM58) / 256)
(result24, remaining) = bounded_left_shift_05C8(q, RAM59)
```

4,501 cases cover selected word/budget boundaries and deterministic random
inputs. Execution stops at 314C, before later conditional corrections. Other
paths near 312A and 3134 use different live state. The 3134 path tests bit2C
and can use current registers/RAM0D instead of the published RAM57–59.
No claim is made here about which branch is taken at a particular engine state.

## 323B — saturated complemented output word

For input `word=R7:R6` and raw byte `r=RAM6C`:

```text
delta = min(65535, word + 5*r)
RAM5B:RAM5C = 65535 - delta
```

12,560 cases cover every RAM6C byte at representative words, the overflow
boundary and its adjacent values for each byte, plus 10,000 random pairs.
This fragment is downstream in the external code but intervening branches and
corrections between 314C and 323B are not represented by this formula.

## SFR addition fragments

The following instructions recover the complemented word and add it modulo
65536 to a pair of special-function-register bytes:

| Entry → stop | Low SFR | High SFR |
|---|---|---|
| 244E → 245C | C6 | C7 |
| 2489 → 2497 | C4 | C5 |
| 24D5 → 24E3 | C6 | C7 |

```text
pair_out = (pair_in + (65535 - RAM5B:RAM5C)) & 65535
```

196,608 calls exhaust the current word for each of the three fragments, rotating
among offsets 0,1,8000,FFFF. SFRs are plain byte storage in these tests. The
surrounding code also writes C1 and control bits; those peripheral effects,
free-running counters and hardware timing are not modeled.

This is evidence that the derived word reaches arithmetic on SFR pairs. It is
not enough to name those peripherals conclusively, derive a tick period, or
convert a table cell into injection milliseconds. Exact MCU/SFR documentation,
clock configuration, output routing and branch conditions remain needed.

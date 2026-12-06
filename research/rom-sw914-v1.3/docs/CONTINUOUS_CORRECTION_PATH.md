# Continuous correction path 314C–3252 — v1.2

The new validator executes the actual instructions continuously from CODE314C
up to, but not including, CODE3252. Calls to 054E, 05C8 and the 2106/76EE
trampoline run normally. This closes the previously unexecuted gap between
314C and the RAM5B:5C publication. It does not extend to an uninterrupted
main-loop/interrupt/output simulation.

## Preconditions and test domain

Register bank 0, controlled RAM/flags, input word R7:R6. The original captured
ROM and original external SW914 code are hash-checked. The 32 correction-table
bytes at CODE4770–478F are original. Descriptor thresholds at offsets31–35 are
synthetic, placed at CODEA000+offset to explore their byte domain. This is not
a claim that A000 is a real hardware descriptor or that every synthetic state
is reachable on the engine. No input firmware file is modified.

16,864 trials cover all 32 combinations of activation, initial mode, bypass,
sign and doubling flags at selected word/counter boundaries; every raw
adjustment/coefficient byte at representative words; and 12,000 deterministic
random states. Numeric output, selected flag/counter effects, DPTR, stack
restoration and absence of MOVX accesses are checked.

## Numeric contract, in execution order

Let W be the input unsigned word R7:R6. SAT(x) clamps x to 0..65535.
All named bit numbers below are 8051 bit addresses, not byte addresses.

1. If bit3A is set and RAM5A < 16, select a table byte and apply the optional
   correction. The initial mode comes from indirect RAMBD.bit0. If it is zero,
   set it when either CODE[DPTR+31] < RAM46 or CODE[DPTR+32] < indirect RAM9F.
   These comparisons are strict; equality alone does not set the mode.

   `factor = CODE[4770 + RAM5A + (16 if mode else 0)]`

   Multiply W by factor to obtain a 24-bit product. Apply the bounded left
   shift at 05C8 with budget 2, then discard the low byte. The resulting
   upper word becomes W. This is not simply an unrestricted W*factor/64:
   the shift stops early when bit23 is already set.

2. If bit41 is clear, adjust W by RAM5E. Bit51 chooses subtraction when set,
   addition when clear. Saturate at both unsigned-word bounds:

   `W = SAT(W + (-RAM5E if bit51 else RAM5E))`

3. Still only when bit41 is clear, use RAM60 as sign-and-magnitude, with
   bit7 as sign and bits0..6 as magnitude. This is not two's-complement:

   `W = SAT(W + (-1 if RAM60&128 else 1) * 5*(RAM60&127))`

4. Apply the calibration-derived **minimum**, regardless of bit41:

   `W = max(W, 25 * CODE[original_DPTR+35])`

   The comparison direction is supported by executed cases. Calling this
   coefficient an upper cap would be incorrect. No physical meaning or unit
   is assigned to it here.

5. If indirect RAMB5.bit6 is set, double and saturate W. Bit5C mirrors whether
   this doubling path was requested:

   `W = SAT(2*W)` if the flag is set; otherwise W is unchanged.

6. Apply the already documented final offset/complement:

   `RAM5B:RAM5C = 65535 - min(65535, W + 5*RAM6C)`

Bit41 therefore bypasses the two signed adjustments, but not the optional
lookup correction, calibration minimum, doubling or final offset.

## Selected state effects

314C loads the indirect RAMBD flags into direct RAM2E. If bit3A is clear,
mode bit70 (RAM2E.bit0) is cleared; otherwise the initial mode can stay latched
or become set by the two comparisons. At 31B8, the resulting RAM2E byte is
written back through R1 to indirect RAMBD. Other bits of that byte are retained.

When active, the threshold is CODE[DPTR+33] in mode1 or CODE[DPTR+34] in mode0,
clamped to 127. If that threshold is strictly below RAM5A, bitD5 is set; if
bit36 was set, it is cleared and RAM52 becomes 1. For RAM5A >=16, that exceeded
condition also clears bit3A. For RAM5A <16, lookup correction still occurs.

The following counter branches are verified for initial RAM6F=17 and RAM70=23:

| Condition, in order | Effect |
|---|---|
| bit41 set | RAM5A becomes 128 if its high bit was set, otherwise increments |
| bit41 clear, bit31 set, bit39 clear | Same increment/clamp behavior |
| bit41 clear, bit31 set, bit39 set | Clear bit39 and zero RAM6F/RAM70; retain RAM5A |
| bit41 clear, bit31 clear, bit32 set | Change RAM5A from 0 to 1; retain nonzero values |
| Otherwise | Retain RAM5A |

The bit32 case includes an additional RAM6F test in the actual code. The
current fixture uses nonzero RAM6F, so the zero-RAM6F alternative is not
claimed as executed coverage. RAM70 is a direct byte address; bit70 resides
in RAM2E and must not be confused with that byte.

Bit29 is set by the numeric path. No inference is made here about its physical
purpose. Interrupt effects and concurrent publication are outside the model.

## Limits and next step

This establishes a continuous software transformation and selected side effects
from a controlled 314C entry. The upstream selection of the word at 3140 and
the downstream scheduling/SFR writes remain separate validated fragments.
Next priorities are connecting these contexts and identifying the exact MCU,
SFR behavior and clock configuration. Physical injection milliseconds cannot
be inferred solely from this arithmetic.

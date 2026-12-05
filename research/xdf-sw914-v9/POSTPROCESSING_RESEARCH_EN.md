# SW914 map consumers and correction gates

29 October 2026. Owner SW1267357914 external BIN SHA256:
`defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a`.

## Established external combine operation

CODE3815..3828 implements:

`R5_out = A_out = clamp(R5_in - A_in + 60, 0, 255)`

This was checked by executing the actual external instruction sequence for
all 65536 input pairs. For this helper, correction input A=60 is neutral,
A>60 lowers the result and A<60 raises it, subject to saturation. This is a
statement about the accumulator returned by an upstream producer, not proof
that every stored map cell has a direct angle interpretation.

Example: R5=100 and incoming A=70 gives90; A=50 gives110; A=60 gives100.
These are unsigned raw quantities. A scale in crank degrees or an absolute
advance/retard convention is not established.

CODE379B calls unread internal0400; CODE379E then calls3815. Thus, if the
candidate pair and reference dispatch convention established in v3 apply,
its returned accumulator is combined with the current R5 this way. Actual
interpolation, helper register preservation and physical signal meanings
remain unverified. The six candidate spark-table descriptions now state this
explicitly. The ten candidate injection-table numerical definitions are unchanged.

## Added raw gate parameters

Block A is4333; block B is4347 in the 787A descriptor context, selected using
indirect RAMBA.bit1. External branch conditions below are established with
DPTR pointing to that block. The reads after internal0400 additionally depend
on DPTR retaining that context across the call.

| Offset | File A | File B | Original A/B | External condition/use |
|---|---|---|---|---|
| +0B | 433E | 4352 | 105 /105 | Before the main lookup: RAM40 > byte enables XDATA022A correction. After the lookup: RAM40 > byte OR PSW.F0 enables the first part of the P2:2C gate. |
| +0C | 433F | 4353 | 163 /163 | RAM3B <= byte is required for XDATA0229 correction. |
| +0D | 4340 | 4354 | 200 /200 | RAM40 <= byte is also required for XDATA0229 correction. |
| +0F | 4342 | 4356 | 0 /0 | RAM3B > byte is required for the P2:2C correction after lookup. |

No RPM, percentage-load, temperature or angle conversions have been applied
to these eight bytes. They are gates, not correction magnitudes, and each can
affect more than one path. Equality matters: +0C/+0D permit equality, whereas
the strict +0B/+0F comparisons do not.

### Before the lookup: CODE3751..378A

3751..3763 loads R5 from XDATA0064, sets P2=02, and conditionally combines
XDATA0228 if XDATA0224 is nonzero. These operations are not assigned a sensor
or actuator meaning. In the following tested section:

1. 3766..3771 combines XDATA022A when RAM40 > block+0B.
2. 3774..3787 combines XDATA0229 when both RAM3B <= block+0C and
   RAM40 <= block+0D.
3. 378A jumps through212A to selector7772, then returns via a jump to378D.

The second correction operates on the result of the first, so intermediate
saturation matters. They must not be algebraically merged into one final
clamp without further proof. The tests include the sequential behavior.

### After the lookup: CODE37A1..37B9

The correction is applied only when:

`(RAM40 > block[0B] OR PSW.F0) AND RAM3B > block[0F]`

If true, the code reads MOVX @R0 with R0=2C and calls3815. The full XDATA
address is **P2:2C**; this section itself does not establish P2=02. Tests use
an explicit incoming P2=02 fixture, without claiming that unread0400 retains
P2 on the ECU. Other paths reaching this region must be treated separately.

PSW.F0 (bit address D5) is distinct from indirect RAMBA. Its physical meaning
is not inferred here. With the original +0F byte zero, the second condition
is RAM3B>0 in the stated descriptor context.

### Additional lookup gate: CODE37CB..37EA

When bit45=1, bit41=0, bit3B=0 and bit38=0, the external code sets P2=0,
reads XDATA0044 and computes its difference from RAM3C. It writes the absolute
difference into direct RAM03 and supplies R2=4 when XDATA0044 >= RAM3C,
otherwise R2=5, before calling internal0400 at37E7. Equality selects R2=4.
The return value is subsequently passed to3815 at37EA.

Tests stop before0400: neither the selected physical structure nor the
meaning of RAM03/RAM3C is established by this gate. If the four-bit condition
fails, this section does not make that call.

## Final visible writes in the candidate spark path

CODE37ED loads A=R5. Bit39=1 skips the RAM56 update. Otherwise RAM56 is
written, with an additional bit35/RAM52 initialization on the bit3B=1,
bit35=0 branch. If bit40=1, RAM50 and RAM51 also receive A, RAM52 becomes1
and bit25 is set. P2 is finally cleared at3811.

These are visible software writes, not a verified hardware ignition-output
conversion. Other entry paths and internal-ROM consumers may process them.

## Candidate injection path: boundary remains unresolved

After internal0400 at3B65, external3B68 calls3B19:

`LCALL054E; A=R4; INC A; LCALL05C8; R4=A; RET`

The increment wraps modulo256. Both internal helpers are unread, so the
transformation cannot yet be derived as pulse duration, multiplier, or a
complete numeric formula. The visible tail3B6B..3B7B sets P2=0 and writes
R7, R6, R4 to XDATA0020,0021,0022 respectively. Their byte roles and physical
units are not inferred. The tail was tested independently of the unknown
helpers with explicit incoming register values.

## Verification and release scope

POSTPROCESSING_TEST_RESULTS.json records bounded actual external-bytecode
tests for the combine helper, gate comparisons/equality, sequential
corrections, extra-lookup index selection, final RAM writes and injection
candidate XDATA writes. Internal0400,054E,05C8 are not emulated. CPU fixtures
assume register bank0 and inactive interrupts. This is not a full ECU emulator
or a proof of vehicle-mode reachability.

v5 contains180 tables,45 raw constants,1 checksum association. Eight new
constant byte addresses are within4000..5FFF and do not overlap table cells.
All pre-existing numerical definitions, axes, addresses and checksum data
match v4; only six table descriptions change. The DLL is byte-identical.
The owner confirmed v4 works in TunerPro. v5 awaits a GUI opening check.
Neither original BIN was modified; no ECU BIN is included in this package.

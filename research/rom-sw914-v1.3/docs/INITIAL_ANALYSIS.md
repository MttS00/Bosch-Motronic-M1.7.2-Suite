# Mappa B16 — Captured internal ROM: first analysis

Date: 5 December 2026. Read-only analysis; no firmware or XDF changes.

## Sources and identity

Owner reports extraction through the purchased eBay ADS interface with the tool developed in another chat. The prior diagnostics handoff records two identical reads using reader v1.2. The supplied dump matches that recorded hash.

| Image | Length | SHA-256 |
|---|---:|---|
| ROM_0000_1FFF_VERIFICATA.bin | 8192 | 7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62 |
| Original external SW914, recovered from private archive | 32768 | defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a |

Use SW914 for this image. Earlier SW591 research is a separate software variant.

## Reset and external code mapping

Interpreting the bytes as the 8051 instruction set:

| CODE | Bytes | Instruction |
|---|---|---|
| 0000 | 02 00 73 | LJMP 0073 |
| 0073 | E5 A9 | MOV A,A9 |
| 0075 | A2 E6 | MOV C,ACC.6 |
| 0077 | 92 D5 | MOV PSW.5,C |
| 0079 | D2 BE | SETB BE |
| 007B | 02 20 E0 | LJMP 20E0 |
| 20E0 | 02 60 00 | LJMP 6000 (external image) |

The derivative-specific meaning of SFR A9 and bit BE is not assigned here.

Other entry stubs include 0003->2000, 000B->2010, 0013->2030,
001B->2050, 0023->2060 and 002B->2070. Peripheral names beyond the
instruction decoding require the exact MCU variant.

The existing SW914 research uses this CODE mapping:

| CODE range | Source |
|---|---|
| 0000–1FFF | Internal dump offsets 0000–1FFF |
| 2000–7FFF | External EPROM offsets 2000–7FFF |
| 8000–9FFF | External EPROM offsets 0000–1FFF |

Thus the analysis image is `internal + external[0x2000:] + external[:0x2000]`.
Do not concatenate the unmodified external file after the internal dump:
that would shift the established addresses. This mapping follows the existing
external-code research and is consistent with the observed reset handoff;
it is not a new electrical address-decoder measurement.

## Actual axis decoder validated

The existing v9 archive includes the v6 limited instruction interpreter for
046A–0492 and the axis audit. The interpreter function was reused unchanged,
with the captured internal bytes replacing the historical reference ROM.
The existing external SW914 bytes supply the axis data.

All 256 possible input bytes were exercised for each of 226 axis instances:
**57,856 passing cases**. Index, point count, residual, interval width and
final DPTR were checked against an independent interval lookup in the audited
coordinates. Inputs outside the axis domain returned zero interval width as
expected.

The axis representation is therefore supported by the actual captured decoder:

`point[i] = 256 - sum(step[i:])`

This confirms the existing raw coordinate interpretation for the tested axes.
It does not validate physical units, full interpolation, all map dispatch
contexts, interrupts or the complete CPU. The interpreter is a research model,
not execution on the ECU.

## Dispatch observations

At 0400 the code saves PSW, B and DPTR, reads a selector through RAM75:76 using
R2 and increments R2. Selector FF takes a special path. Otherwise bit 0 is
saved in carry and cleared from the selector before a big-endian pointer is
read through RAM73:74. The carry selects the one/two-axis route. The routine
restores saved PSW, B and DPTR at its common exit.

These are static observations from the captured bytes. Complete dispatch and
interpolation execution tests remain a subsequent step, especially before
changing any XDF descriptions or numeric conversions.

## RAM BA helper: a newly visible boundary

Captured 0B92–0BCA reads three successive CODE bytes into indirect addresses
2, 3 and 4, compares R2/R3/R4, and selects a return byte using R1. The straight
instruction sequence does not write R0 or PSW and ends in RET. It does write
R1, R6, B, A and advances DPTR by three. Whether the indirect writes to 2–4
correspond to the active R2–R4 depends on the active register bank.

Consequently the old uncertainty about direct R0 clobbering by this helper
can be narrowed: ignoring asynchronous interrupt effects, the helper preserves
R0. The external caller's `R0=BA; LCALL 0B92; MOV @R0,A` therefore targets BA.
This does not yet identify physical meanings for BA bits, prove the complete
caller context, or establish the table source and fault handling semantics.

## Checksum cross-check

Actual captured internal SUM16: **B51F**.

Using the existing SW914 checksum model:

`(sum(internal) + sum(external[:0x1F00]) + sum(external[0x2000:])) & 0xFFFF`

Calculated: **C6A2**. Stored big-endian word at external offset 1F00: **C6A2**.
This reproduces the previously documented checksum result using the supplied
bytes. It is not a new proof of the complete firmware checksum algorithm.

## Next research steps

1. Execute and test actual 0400/0493 dispatch and interpolation, including
   register/flag preservation and the special selector FF path.
2. Follow 054E/05C8 numeric transformations and 104C downstream consumers.
3. Reconstruct the 0AF2/0B92 caller with its actual register-bank context and
   lookup data before naming RAM BA modes.
4. Trace RAM3B/RAM40 production before assigning RPM or load units.

Keep the current research XDF unchanged until these findings are incorporated
with precise evidence boundaries. No new tuning validation is claimed.

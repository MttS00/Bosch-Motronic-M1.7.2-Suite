# ROM, EPROM and SW914X integration boundaries

## Intended programmable artifact

The project targets the existing W27C257-10 external 32 KiB EPROM
(32,768 bytes / 0x8000 bytes). The captured internal ROM is **read-only
in this workflow**. Neither MapSwitch prototype modifies it nor asks for
writing it into the external chip.

The current reconstruction model is:

| CPU CODE range | Source | Physical file offset |
|---|---|---|
| 0000–1FFF | verified 8 KiB internal ROM | same offset in internal dump |
| 2000–7FFF | external EPROM | same offset |
| 8000–9FFF | external EPROM | CODE minus 8000h |

The analysis-only combined image is internal ROM followed by external
offsets 2000–7FFF, then external offsets 0000–1FFF (40 KiB altogether).
This is not a programming image and must never be written to the 32 KiB
chip. The correct future artifact, once validated, must have exactly
32,768 bytes and preserve all unrelated original external contents.
The mapping is firmware-consistent rather than a new electrical
measurement; don't assume that unused CODE addresses or a higher-density
chip are automatically available.

The external checksum model includes the internal ROM's contribution:
SUM16 B51F for the verified internal prefix plus the external bytes in
0000–1EFF and 2000–7FFF, modulo 65536. The original stored word is
C6A2 at external offset 1F00 (CODE9F00). A final patch would require a
correctly recomputed checksum using the unchanged internal ROM.
That is not a reason to write the internal ROM.

## Why read the internal ROM then?

Several routines are internal; the primary interpolation dispatcher at
CODE0400 is an example. External call sites 379B and 3B65 can call the
unchanged dispatcher using an alternative pointer context. Knowing the
internal routine's exact behavior is essential to preserving its ABI,
stack and state. A read-only capture also allows verifying the serial
interrupt path and other internal callers.

For the distinct Extended Logging research, the observed serial vector
path 0023 -> 2060 -> 0B68 passes through an external trampoline at CODE2060.
This suggests a point to investigate for an external-only diagnostic
extension; it does not establish a safe hook, protocol implementation
or compatibility with K+DCAN. Candidate serial SFR 98/99 accesses are
consistent with an 8051-family UART, subject to hardware confirmation.
The intended goal is to preserve original diagnostics and use additional
external code, not to replace or write the internal MCU ROM.

No larger EPROM is required by the existing isolated MapSwitch layout.
A larger chip could become useful when combining extensions, but its
pinout, extra address lines and ECU address decoder would need validation.
If a function genuinely required changing immutable internal code with
no suitable external hook, it would not be achievable merely by writing
the current EPROM. That has not been established for the planned features.

## Release expectations

No flashable BIN exists at this milestone. Before a hardware-ready
release, determine the real RAM and tick and I/O contract, confirm
interrupt-safe implementation, audit the candidate memory, verify
checksum and compare the final bytes with the original. Bench validation
must precede any engine test. The internal dump remains an analysis
reference throughout.

V9: Open M43B16_276_SW914_Raw_Research_v9.xdf. See SW914_V9_RESEARCH.md. 183 tables, 47 constants. Direct-curve X axes are memory indices, not physical units. inspect_sw914.py is read-only.

Historical notes follow. `SHA256.json` records the original v9 archive. The [root manifest](../../FILE_MANIFEST.json) lists the current English documents and their hashes. The original XDF descriptions retain their release-era document names.

V8: Open M43B16_276_SW914_Raw_Research_v8.xdf. See SW914_V8_RESEARCH.md and V8_RESEARCH_AUDIT.json.
Earlier release notes follow.

V7 SIGNAL ORIGINS: open M43B16_276_SW914_Raw_Research_v7.xdf. See SIGNAL_ORIGIN_RESEARCH.md and SIGNAL_ORIGIN_TEST_RESULTS.json. No physical units added. The following text is revision history.

V6 AXIS AUDIT: see AXIS_RESEARCH.md, AXIS_AUDIT.json and AXIS_TEST_RESULTS.json. Open M43B16_276_SW914_Raw_Research_v6.xdf. The following text is revision history; prior filenames refer to prior revisions.

# BMW M43B16 / Bosch 0261203276 / SW1267357914

Raw Research XDF v5, 29 October 2026.

This is a separate definition for the owner's actual 32 KiB EPROM read. It
contains 180 raw tables, 45 raw parameters and one automatic checksum
association. Neither original EPROM read has been modified. No ECU BIN is
included in this package.

## Installation and first opening

1. Close TunerPro.
2. Replace the existing `BMW_M172_276_914_Checksum.dll` in your TunerPro Plugins
   directory with this package's DLL, version **1.1.0**. Do not leave two copies
   of the same SW914 plugin in the Plugins directory.
3. Restart TunerPro. Open `M43B16_276_SW914_Raw_Research_v5.xdf` and your original
   `Bin ori E36.BIN` (the actual chip read, not a checksum test copy).
4. The checksum module is associated in XDF Header Info / Checksums. Its
   calculator is `SW914 SUM16 - automatic correction`.
5. For the first GUI check, Save As to a new filename without editing cells.
   The expected result is byte-for-byte identical to the original, checksum
   C6A2. The programmatic verifier can confirm the checksum, but this unchanged
   save alone does not establish that the plugin was invoked.

The previous 1.0.1 DLL only accepts calibration edits through 5AFF. Some SW914
maps are located above that address. Version 1.1.0 changes the permitted edit
window to 4000..5FFF, updates the immutable-profile CRC, and retains the same
checksum algorithm, plugin identifier and filename. The existing checksum-only
XDF remains compatible. Do not use the SW591 DLL for this firmware.

## What was adapted

- Source definition: the earlier SW1267358591 research XDF.
- Target: owner SW1267357914, SHA256
  `defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a`.
- All 170 distinct existing table cell layouts were relocated and checked.
  Duplicate physical display views were collapsed to one raw view per layout.
- Ten additional two-axis structures were decoded from the SW914 pointer
  vector: six with 12 rows and four with 16 rows. Their specific functions are
  left unassigned.
- Each encoded table's signal selectors, axis counts, reconstructed breakpoints,
  data start, dimensions and bounds were checked against the actual target BIN.
- The homologous external selector section is 7369..76CE in SW591 and
  76C4..7A29 in SW914. All 362 instructions were decoded and compared. Opcodes,
  direct-register operands and relative branch bytes agree; absolute
  destinations and calibration pointer immediates relocate. This comparison
  establishes structural correspondence of that section, not the semantics of
  all its callers or all ECU functions.
- Parameter-block addresses relocate by 0110. Pointer-vector and table-data
  relocations are segmented because SW914 inserts additional maps. A uniform
  address offset would associate some definitions with the wrong structures.
- All cells and scalar conversions are identity (`X`). Old ECM RPM/load labels
  and provisional degree/time conversions are not carried over.

Selected address correspondences (hex file offsets):

| Inherited research label | SW591 header / cells | SW914 header / cells | Shape |
|---|---|---|---|
| Injection family, variant 1 | 54C2 / 54D9 | 56E0 / 56F7 | 12 x 7 |
| Injection extension, variant 1 | 552D / 5543 | 574B / 5761 | 12 x 6 |
| Injection family, variant 2 | 558B / 55A2 | 57A9 / 57C0 | 12 x 7 |
| Injection extension, variant 2 | 55F6 / 560C | 5814 / 582A | 12 x 6 |
| Spark family | 5654 / 5671 | 5ACD / 5AEA | 16 x 9 |
| Spark extension | 5701 / 571B | 5B7A / 5B94 | 16 x 6 |
| Limiter candidate A, raw LE word | 41B3 | 42C3 | 16-bit |
| Limiter candidate B, raw LE word | 41EC | 42FC | 16-bit |

The injection/spark names above are inherited research labels, originally
informed by a SW591 ECM driver. Matching table structure does not by itself
prove the same branch-specific physical function on SW914.

## Interpretation limits

This is an address- and structure-audited research definition, not a completed
physical calibration definition. RAM signal names and function labels remain
hypotheses unless independently established on SW914. Table cells are unsigned
raw bytes. Encoded axis breakpoints use `256 - sum(remaining step bytes)`, as
reconstructed from the reference M1.7 internal decoder. The actual internal MCU
ROM has not been read, so decoder compatibility remains an explicit inference.

There are no validated RPM, load-percent, ignition-degree or millisecond
conversions in this XDF. In particular, the prior ECM expression
`52200 - 50 * raw` is deliberately omitted from the two limiter candidates: it
was an empirical SW591 display relationship, not a validated SW914 speed scale.
The XDF does not inventory every constant or every newly introduced function.

Descriptions do not repeat old SW591 code addresses as if they referred to
SW914. `ADDRESS_AUDIT.csv` and `ADDRESS_AUDIT.json` provide the old/new cell
addresses, dimensions, reconstructed axes and pointer evidence where applicable.
Axis labels are display values and are not written back to the BIN.

## Checksum and validation

The external checksum routine at CODE 860E..8655 sums CODE 0000..9EFF, modulo
65536, and compares the stored high and low bytes at CODE 9F00/9F01.
For this profile the corresponding file formula is:

    (sum(BIN[0000:1F00]) + sum(BIN[2000:8000]) + B51F) & FFFF

The result is stored big-endian at file 1F00/1F01. B51F is the internal-ROM
aggregate inferred from the original checksum, not a direct read of those
internal bytes.

Version 1.1.0's profile guard is CRC32 06A84D98 over the concatenation of
`BIN[:1F00]`, `BIN[1F02:4000]` and `BIN[6000:]`. The two checksum bytes and the
4000..5FFF calibration window may change. The guard protects the remaining
code/identification profile; it does not validate cell meanings, calibration
quality or authenticity. Writes are restricted to the checksum bytes. The
plugin rejects SW591, wrong file sizes and protected-code changes before writes.

The Windows x86 DLL's real exported machine code was executed under Unicorn.
Tests cover the original, eight single-byte edits, 24 deterministic random
30-byte edit cases, all table/parameter first and last cell addresses in one
combined mutation, idempotency, invalid arguments, protected-code rejection,
SW591 rejection, checksum-only writes and optional XDF hints. Corrected accepted
images were also checked by an independent interpreter of the actual external
8051 checksum routine. The interpreter uses a surrogate internal block with
the inferred aggregate and keeps interrupts inactive. See TEST_RESULTS.json.

The owner already demonstrated v1.0.1 in TunerPro: a change at 54D9 from 21 to
50 was retained and the checksum changed correctly from C6A2 to C6D1, with no
other changes. That file was a plugin test at an old SW591 map address, not a
validated SW914 calibration edit. The owner confirmed that the full v1 XDF opens and saves an unchanged original
byte-for-byte with C6A2. The owner also confirmed that v2 continues to work in TunerPro. The owner subsequently confirmed v3 and v4 work in TunerPro.
No vehicle validation is claimed.

## Optional independent verifier

With Python 3 installed, verification is read-only by default:

    python verify_checksum_914.py "Bin ori E36.BIN"

`--fix-out NEW_FILENAME.bin` writes a new exclusive-create output; it never
overwrites an existing file. The plugin and verifier share the same profile
restriction. Correct checksum arithmetic does not establish calibration safety.

## Research source files

`research/build_sw914_xdf.py` and `research/test_sw914_xdf_package.py` preserve
the generation and test workflow. They are developer sources, not required to
use the XDF. To rerun, place them at the root of the original research workspace
alongside `dis51.py`, the original upload inputs and earlier output definitions.
The tests require pefile and Unicorn; the DLL was built with Zig 0.13.0 for
`x86-windows-msvc`, freestanding, without runtime imports. Input ECU binaries and
third-party SDK headers are intentionally not redistributed.

## New in XDF v2

See `RAM71_GATE_RESEARCH_EN.md` and `GATE_TEST_RESULTS.json`. The comparison
and flag logic using thresholds 42C3/42FC is now verified from external code.
Four counter parameters were added at 42C1, 42FA, 4295 and 42CE. There are now
33 constants; all 180 tables are unchanged. No RPM scale is claimed.

If version 1.1.0 of the DLL is already installed, retain it; this revision does
not change the DLL. To reproduce v2 after building/testing v1 in the original
workspace layout, place `test_sw914_limit_gate.py` and `revise_sw914_gate_xdf.py`
from `research` at the workspace root, run the test first and the revision
script second. The report and package metadata document the resulting revision.

## New in XDF v3

See `MAP_SELECTION_RESEARCH_EN.md`, `MAP_SELECTION.json` and
`SELECTION_TEST_RESULTS.json`. External BA-bit selectors and RAM40 splits were
checked for all byte inputs. Under the explicitly stated reference ROM0400
contract, sixteen maps form five candidate injection pairs and three candidate
spark pairs. Their descriptions now show selector context and equality handling.
Four raw split parameters were added; the definition now has 180 tables and
37 parameters. All existing numerical definitions and DLL bytes are unchanged.
The candidate family names do not establish physical injector/ignition units.

If DLL 1.1.0 is already installed, keep it. This revision only requires loading
the new v3 XDF with the original SW914 BIN. No new unchanged-save upload is
required merely to repeat the already completed v1/v2 baseline check.

To reproduce the new analysis in the original workspace layout, place
`test_sw914_map_selection.py` and `revise_sw914_selection_xdf.py` from
`research` at the workspace root, run the test and then the revision script.
The reference `TotalCombinedROM.bin` is required for the explicitly conditional
reference-dispatch test; its bytes are not redistributed in this package.

## v4: BA source boundary

The 16 selected-map descriptions now link to the candidate BA update at CODE760C-7611. See BA_ORIGIN_RESEARCH_EN.md. Numeric definitions and checksum DLL are unchanged. No physical names were inferred from unknown internal helpers. Both v3 and v4 were confirmed to open and work in TunerPro by the owner.

## v5: correction gates and postprocessing

Eight raw correction-gate bytes were added; six spark-candidate descriptions now explain the actual external helper3815 operation. See POSTPROCESSING_RESEARCH_EN.md and POSTPROCESSING_TEST_RESULTS.json. The DLL and all existing numerical definitions are unchanged. v4 was confirmed working in TunerPro by the owner; v5 has programmatic validation and awaits a GUI check. No BIN is modified or included.

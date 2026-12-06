# Evidence ledger — 2026-12-05

`PASS` below means the assertions passed in the limited interpreter. It does
not mean a vehicle or ECU hardware test was performed during this work.

| ID | Claim | Evidence | Cases | Remaining boundary |
|---|---|---|---:|---|
| E01 | Correct capture identity | Exact length and SHA-256 | 2 images | Physical capacity/MCU variant not inferred |
| E02 | Axis interpretation | Actual 046A instructions vs independent interval lookup | 57,856 | Tested fixtures only |
| E03 | Interpolation rounding | Actual 0493 vs rational integer oracle | 96,512 | Observed widths; endpoint product not fully exhaustive |
| E04 | Full 0400 results/context | Actual dispatch vs sequential interpolation oracle | 35,444 | Bank 0; sampled 2D inputs |
| E05 | FF sentinel behavior | Four indices × four PSW patterns | 16 | No interrupt context |
| E06 | Majority/fallback helper | Actual 0B92 vs equality oracle | 6,647 | Bank 0; caller/search not fully executed |
| E07 | Byte × word product | Actual 054E vs integer multiplication | 2,304 | Representative input words |
| E08 | Bounded left shift | Actual 05C8 vs bit-length oracle | 6,400 | Entry 05C8 only |
| E09 | Numeric composition | Actual external 3B19 calls internal helpers | 6,400 | Controlled inputs; units unresolved |
| E10 | Selector split | Actual external code for both families, all BA/RAM40 bytes | 131,072 | Locally reconstructed descriptor context |
| E11 | Sixteen map associations | External setup/selector/split plus actual 0400 | 1,024 | Controlled state, no scheduler/interrupt path |
| E12 | SW914 checksum agreement | Captured SUM16 and existing checksum model | 1 image pair | Algorithm not newly reverse engineered |

Additional interpreter checks: 16 synthetic tests, requiring no firmware.
Reports: `results/validation.json`, `results/selection.json` and
`results/release_checks.json`. New v1.1 results are in `results/consumers.json`
and `results/output_words.json`. Input identities and tool-source hashes are
recorded in `results/provenance.json`.

## What changed relative to v9

The prior v9 axis fixture and map addresses are unchanged. The main advance is
that the owner's captured instructions replace a reference-ROM assumption for
these tested paths. The original XDF has not been edited, and its old warnings
must not be removed wholesale: unsupported physical interpretations remain
unsupported.

The initial report in this package is historical. Its statement that complete
dispatch/interpolation tests were still outstanding was true at that stage;
E03/E04/E11 above document the subsequent progress. Its static 0B92 observation
is refined by the bank-0 majority contract and executed tests here.

## Rejected or narrowed interpretations

- 054E does not return the product in B:A. The product is in R7:R6:R5;
  B is preserved and A receives input B. The executable tests encode this.
- 05C8 and 05CB cannot be treated as interchangeable function starts. The actual
  external call is to a loop-tail entry at 05C8.
- Preserving PSW does not imply preserving accumulator parity despite changing A.
- Physical RPM, percent load, degrees and milliseconds are not established by
  agreement with raw numeric formulas.
- Observed interpolation behavior must not be generalized to all byte widths.
- Majority behavior at 0B92 assumes bank 0, because it mixes fixed indirect
  RAM02..04 writes with register addressing.

## Additional v1.1 evidence

| ID | Claim | Executed cases | Boundary |
|---|---|---:|---|
| E13 | 104C copies XDATA43–4A and substitutes bit73 | 65,536 | Prefix only, stop before 217E |
| E14 | 0562 retains upper 24 bits of word product | 69,713 | Not all word pairs |
| E15 | 05A7 signed shift contract | 7,680 | Isolated routine |
| E16 | 12EF consumes packet and publishes RAM57–59 | 12,048 | Controlled inputs and descriptor context |
| E17 | Producer/writer/consumer sequence | 512 | Harness sequencing, not scheduler proof |
| E18 | 3140 uses published packet | 4,501 | Isolated branch before further corrections |
| E19 | 323B saturated complement | 12,560 | Later branches not executed |
| E20 | Three SFR addition fragments | 196,608 | Storage-only SFR model |

See CONSUMERS_AND_OUTPUT_WORDS.md for equations and exact address boundaries.
Total current firmware-fragment trials: 712,833, including the rerun v1.0
checks. Synthetic instruction checks: 16. Trial counts are not a count of
unique firmware paths or a measure of whole-ECU coverage.

## Open research backlog

1. Reconstruct the intervening control/correction paths between 314C and 323B,
   including conditions selecting the published RAM57–59 versus live registers.
2. Identify exact MCU/SFR semantics, counter configuration, oscillator/divider
   and output routing before naming time units or peripherals conclusively.
3. Follow the remaining 104C control path as a separate task, beyond its prefix.
4. Trace RAM3B/RAM40 production before assigning RPM or percent-load axes.
5. Execute 0AF2 and the complete 75E7 caller with actual 9F48 data and bank context.
6. Extend synthetic 2D boundary coverage and assess interpolation domain limits.
7. Update XDF evidence text separately; preserve numeric definitions until
   supported by additional physical evidence.

No new vehicle test, INPA test, ROM read, firmware write, or GitHub push was
performed in this research release.

## v1.2 extension

E21: 16,864 continuous executions from 314C to 3252 against an independent
numeric/state oracle. Actual table4770 and synthetic descriptor thresholds.
See CONTINUOUS_CORRECTION_PATH.md and results/correction_path.json.
All prior firmware suites rerun with the current interpreter. Current total:
729,697 firmware-fragment trials plus 18 synthetic tests. Earlier counts in
this document describe the preceding release.

This closes the local 314C–323B arithmetic gap listed above, but not the
main-loop/interrupt integration or hardware timebase. The calibration at
descriptor+35 supplies a minimum (25 times its byte), not an upper cap.

## v1.3 bridge and XDF

E22:12,216 continuous3140–3252 executions; results/bridge.json. Total represented
firmware trials741,913. Interpreter unchanged; prior v1.2 reports retained.
XDF TEST v10:185 tables,47 constants; metadata updates and two raw arrays.
Numeric/label preservation and32 synthetic edits checked in results/xdf_test.json.
These32 checks are not added to the firmware execution total. GUI/hardware untested.

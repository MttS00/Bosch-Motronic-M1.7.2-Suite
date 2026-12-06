# Test XDF v10 and research v1.3

This release joins actual CODE3140 through CODE3252 in one execution and adds
12,216 controlled cases. The oracle composes the previously independently
checked word multiplication, bounded shift and correction-path equations.
No CPU interpreter change was needed relative to v1.2. Prior reports are
retained from the v1.2 regression run; the new bridge and 18 instruction tests
were executed for this release. Total firmware trials represented:741,913.

## XDF change contract

The exact v9 XDF is retained as `data/BASE_SW914_v9.xdf`. Its hash is checked by
`research/build_test_xdf.py`. The builder updates evidence descriptions and raw
axis unit text, retaining inherited addresses, formulas, labels, dimensions,
IDs and titles. Checksum configuration is unchanged.

Two non-overlapping 16-byte raw arrays are added at4770 and 4780, with indices
0..15 and identity conversion X. The original code selects these by mode and
RAM5A. Neither is represented as a time, percentage, or interpolated encoded
axis. No new scalar is inferred from synthetic descriptor+35.

Existing map physical-function names remain research hypotheses. Updated
captured-ROM evidence applies to the tested numeric paths and contexts, not
the entire ECU. The test definition contains 185 tables and 47 constants.

Rebuild from the supplement root with the original external image:

```powershell
py -3 research/build_test_xdf.py --base data/BASE_SW914_v9.xdf --external "C:\path\original_SW914.bin" --output xdf/M43B16_276_SW914_TEST_v10.xdf --report results/xdf_test-local.json
py -3 research/validate_bridge.py --internal "C:\path\ROM_0000_1FFF_VERIFICATA.bin" --external "C:\path\original_SW914.bin" --output results/bridge-local.json
```

The builder verifies the unchanged numerical definitions and 32 in-memory cell
edits against the existing SW914 checksum/profile model. The JSON report
records output/source hashes, new array values and validation boundaries.
GUI loading and actual Windows plugin invocation remain untested here.

The delivery archive has two directories: the cumulative research supplement
for repository integration, and TunerPro-Test for the test definition plus the
existing project checksum plugin/source and verifier. Neither contains ECU
firmware dumps or proprietary diagnostic runtimes. The plugin DLL is copied
byte-for-byte from v9; its source and MIT license accompany it. No repository
publication was performed.

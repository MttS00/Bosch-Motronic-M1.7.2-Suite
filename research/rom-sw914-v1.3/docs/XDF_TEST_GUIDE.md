# SW914 test XDF v10

Use `M43B16_276_SW914_TEST_v10.xdf` with the original 32,768-byte SW1267357914 external EPROM for Bosch 0261203276. The 8 KiB internal ROM, combined 40 KiB image and earlier SW591 are different inputs.

Original binary SHA-256: `defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a`.

## Contents

- 185 tables, including the 183 inherited definitions and two verified correction arrays.
- 47 constants with the same numerical definitions as v9.
- Inherited addresses, dimensions, formulas and coordinates preserved.
- Descriptions distinguish captured-ROM verification from earlier reference-ROM hypotheses.
- The checksum definition and v1.1.0 plugin carry forward.

Injection and ignition names remain candidate assignments. Cells use raw units. Existing map axes are static labels; editing a label leaves the BIN's axis encoding intact.

## New curves

Category: **09 - TEST - captured ROM output correction**.

| Address | Mode | Stock values for indices 0–15 |
|---|---:|---|
| 4770 | 0 | 45, 46, 47, 48, 49, 50, 54, 59, 64, 66, 67, 68, 67, 66, 65, 64 |
| 4780 | 1 | 71, 71, 69, 68, 68, 67, 64, 61, 59, 62, 63, 63, 64, 64, 64, 64 |

RAM5A supplies the index, from 0 to 15. The branch requires bit3A set and RAM5A < 16. The mode depends on RAMBD.bit0 and the comparisons at 3157. The factor enters multiplication, bounded shifting and further corrections, so it cannot be read as a direct output percentage.

The minimum `25*CODE[DPTR+35]` has no new constant definition. The formula is verified, but a fixed calibration address needs further evidence. The test uses a synthetic descriptor.

## Initial TunerPro test

1. Open a copy of the external SW914 BIN and select this XDF.
2. Check both new curves against the table and verify that the earlier maps and 47 constants are present.
3. For a save or checksum check, use a dedicated test copy.
4. Use checksum plugin `BMW_M172_276_914_Checksum.dll` v1.1.0. The v10 package carried the same DLL as v9. Keep an existing installation of that version.
5. Verify the saved file independently with `verify_checksum_914.py`.

The stock checksum is C6A2. Saving without edits and seeing the same checksum does not establish that TunerPro called the plugin. The verifier checks the supported checksum model.

## Checks and limits

Validated XML, unique top-level IDs, address and dimension bounds, inherited numerical definitions, and absence of overlap between the new arrays and older cells. Tested one synthetic in-memory modification per new cell (32 in total) against the profile and checksum. Modified BINs are outside the release.

TunerPro GUI and ECU verification were pending at release. The existing DLL was reused without compilation or a fresh Windows run. The current checksum check was in Python. This research XDF is for verification and comparison.

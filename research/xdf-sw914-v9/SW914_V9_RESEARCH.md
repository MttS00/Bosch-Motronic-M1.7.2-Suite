# SW914 - v9 research

v9 adds three direct-read curves, executable external-instruction checks and a BIN comparison tool. It contains 183 tables and 47 parameters. All 227 v8 definitions preserve addresses, formulas, axes and descriptions. The checksum DLL is v1.1.0. The v9 package did not modify or include the stock BIN.

## Direct curves

| Base | Last cell | Cells | RAMBA selection condition |
|---|---|---:|---|
| 4974 | 4A11 | 158 | bit4 = 1 |
| 4A12 | 4AAF | 158 | bit4 = 0 and (bit3 = 1 or bit2 = 0) |
| 4AB0 | 4B4D | 158 | bit4 = 0, bit3 = 0, bit2 = 1 |

The selector at 7A12 loads a literal address into DPTR. The three stock curves are byte-identical. They occupy independent areas, so edits need separate synchronization if matching is desired.

Code at 224A calls 7A12 and jumps to 3B3E. At MOVC 3B50 the index is `max(0, min(157, 175 - RAM3B))`. The branch reads one cell without invoking 0400. This index can be verified from external code alone.

| RAM3B | Selected index |
|---|---|
| 0–18 | 157 |
| 19–174 | 175 - RAM3B |
| 175–255 | 0 |

The XDF displays memory indices 0–157 in ascending order while RAM3B decreases. At the ends, ranges of RAM3B map to a single cell. The XDF labels the raw axis `Direct index`. DIRECT_CURVE_INPUTS.csv lists the 256 inputs, addresses and stock values. The definition has no rpm or millisecond conversion.

## Branch conditions and output

The branch at 3B32 reaches the direct path if bit45=0, bit44=1 and bit4D=0. These 8051 bit addresses are RAM28.bit5, RAM28.bit4 and RAM29.bit5 respectively. They establish local conditions. Main-loop scheduling on the engine requires further evidence.

The cell goes to 3B19, which calls 054E and 05C8. These routines were outside this simulation. At 3B6B, P2 is cleared and R7, R6 and R4 are written to XDATA 0020, 0021 and 0022. Controlled-register tests verify the writes. Physical meaning remains open.

The caller at 65DF invokes 3B23 and then 6C3F. At 6C3F it jumps to internal ROM 104C. The external bytes verify that link. Establishing consumption of XDATA0020–0022 and output control requires 104C and any routines it calls.

## SW591 comparison

For the 256 RAMBA values, SW591 selector 76B7 returns 47F4 in 224 cases and 4892 in 32. SW914 returns 4974 in 128, 4A12 in 96 and 4AB0 in 32. For each input, the selected 158-byte curves match in the two tested BINs. This comparison covers those curves in those BINs.

## Comparison tool

`inspect_sw914.py` compares a BIN to the stock SW914 SHA-256 reference. It checks size, code/identification profile and checksum. It lists changed definitions with address and stock/modified values, reports changed bytes outside definitions, flags divergence among direct curves and copies of the candidate families, and compares boundary cells in all eight v8 pairs.

When encoded axes change, a report flags the original coordinates as inapplicable without verification. If the code profile differs, the tool omits a valid/invalid classification under the SW914 checksum model. Divergence may be intentional. The tool reads the input without modifying it or synchronizing copies.

    python3 inspect_sw914.py modified.BIN --original Original_SW914.bin

The output is JSON. Exit status 0 means a supported profile with a valid checksum, 1 means an invalid checksum, and 2 means an unsupported profile or input error. Map findings are included even with status 0. These checks cover file structure.

## Reproduction

Python 3 standard library and original SW914 and SW591 BINs are required.

    python3 research/audit_v9.py --bin Original_SW914.bin --sw591 Original_SW591.bin
    python3 research/test_inspect_v9.py --bin Original_SW914.bin --package .

See V9_RESEARCH_AUDIT.json, V9_INSPECT_TEST_RESULTS.json and V9_PACKAGE_CHECKS.json. Tests cover 131,072 selector/read combinations, 768 reads on distinct synthetic cells, all eight branch-bit combinations and 768 writes. Synthetic data is confined to test memory. The comparison test introduces checksum, code, cell and axis errors to check detection.

Historic results remain with their original revisions. Repeat the v8 audit with its 180-table package. v9 verification covers fragments, while full CPU, interrupts, real timing, TunerPro opening and ECU behavior remained unverified.

## Open internal ROM work

Priorities were the encoded axis decoder (0400/046A/0493), numerical transforms (054E/05C8), the path after 104C, and RAMBA bit sources (0AF2/0B92). Physical signal mapping, timing and actuator response need further evidence. The three curves represent the verified behavior of external code.

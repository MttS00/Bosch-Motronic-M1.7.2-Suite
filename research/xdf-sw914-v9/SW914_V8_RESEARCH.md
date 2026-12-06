# Bosch 0261203276 SW914 - v8 research

v8 documents map variants, the path to Timer 0 and two curves compared against RAM98. Inputs were the stock 32,768-byte external SW914 BIN and the SW591 BIN used in earlier revisions.

## Variants and map boundaries

| Candidate family | Below/above-threshold pairs | Boundary RAM40 | Matching boundary cells |
|---|---|---:|---:|
| Injection | 56E0 / 574B, 57A9 / 5814, 5872 / 58DD, 593B / 59A6, 5A04 / 5A6F | 104 | 60 of 60 |
| Ignition | 5ACD / 5B7A, 5BF4 / 5CA1, 5D1B / 5DC8 | 80 | 48 of 48 |

All high-branch copies within a family match from headers to cells, and the same holds for low-branch copies. The ten additional SW914 structures belong to the eight v3 selector pairs. Each has a separate address. Equality applies to the stock BIN.

The high branch's first RAM40 point matches the low branch's last, and the boundary cells match for each RAM3B point. Engine response also depends on firmware selection, interpolation and corrections.

Selector bytes 4133–4142 and pointers 46AE–46CD were verified. Association with actual calls assumes the reference ROM's verified 0400 convention. The audit records both columns and each address.

## SW591 and SW914 comparison

Of 170 matched structures, 159 are identical, seven differ only in cells and four differ in encoded axes and cells. Matches use the address audit. The ten additional structures are covered above.

| SW914 header | SW591 header | Different axis bytes | Different cells |
|---|---|---:|---:|
| 4EDD | 4CBF | 0 | 2 |
| 4EFF | 4CE1 | 0 | 2 |
| 5054 | 4E36 | 0 | 5 |
| 5081 | 4E63 | 0 | 3 |
| 5205 | 4FE7 | 0 | 1 |
| 5409 | 51EB | 0 | 2 |
| 556F | 5351 | 2 | 6 |
| 557D | 535F | 8 | 25 |
| 55E5 | 53C7 | 0 | 18 |
| 5FAD | 58E6 | 3 | 2 |
| 5FBF | 58F8 | 5 | 6 |

Counts refer to encoded axis bytes. One byte can change multiple reconstructed points. The comparison covers structures in the XDF and the two reference BINs.

## Candidate ignition result to the timer

The path through 379B and 3815 can store the combined result in RAM56 at 37FA or 3803. At 2B9B–2BBB, when the update runs, RAM51 approaches RAM56 by at most the step from the calibration block. If the distance is at most the step, RAM51 takes RAM56. The preceding branch controls cadence with RAM52.

At 2C4D and 2C5F, one path adds signed RAM10 and RAM7B corrections, saturating each addition separately to 0–255. Later comparisons and branches intervene. RAM56 is an intermediate target on the path to timer programming.

At 2D26 and 2D2F, routine 34AC builds RAM4C:4B and RAM4E:4D. For the tested R3 values 0–3, B:A returns:

    65535 - min(65535, (input_A * R2) * 2^R3)

At 2DAC–2DB1 or 2DBB–2DC0, instructions copy the selected word to Timer 0 registers 8A and 8C. Runtime state selects the branch. Conversion to degrees requires crankshaft reference, actual timing and branch conditions.

On the candidate injection path, 3B19 calls 054E and 05C8. External code writes R7, R6 and R4 to XDATA 0020–0022. Their numerical meaning and duration scale remain open.

## RAM98 curves and new parameters

Context 79AB sets DPTR to 44FC, pointer base to 46D6 and selectors to 4149. Indices 15 and 16 resolve headers 5FAD and 5FBF under the 0400 convention. The consecutive call using the second index assumes the reference R2 advance.

At 9540–9547 with DPTR=44FC, the branch enters curve evaluation when RAM38 exceeds the byte at 4508 (stock 144). At 954F and 9557, SUBB compares indirect RAM98 with the returned thresholds. The desired flag is clear in the window `T2 - C2 < RAM98 <= T1 - C1`, with C1 and C2 the respective returned carries. It is set outside. The interpretation depends on the register context returned by 0400.

If the desired flag differs from XDATA0407.bit0, the branch decrements XDATA0402. The flag changes when the decrement reaches zero. If the flag matches or just changed, the byte at 4509 (stock 20) reloads the counter. A zero counter was also tested and wraps to 255 when decremented. Other firmware paths can manage it.

| Added XDF address | Stock value | Verified role |
|---|---:|---|
| 4508 | 144 | Raw RAM38 threshold for RAM98 comparison |
| 4509 | 20 | XDATA0402 counter reload |

The XDF presents 4509 as a raw count. Call cadence and the physical flag function remain open.

## Internal ROM priorities

| Area | Evidence required |
|---|---|
| 0400, 046A, 0493 | Verify dispatch, R2 advance, axis interpretation and carry on actual firmware |
| 044E + RAM3D, 054E, 05CB, 05A7 | Reconstruct the period representation and the calculation feeding RAM3B |
| 054E, 05C8 | Reconstruct the candidate injection result and other calculations using 054E |
| 0AF2, 0B92 | Verify RAMBA bit origins and the returned R0 pointer |
| 1F1C | Verify context preservation along the path from 65CB |

## Verification and use

The JSON lists addresses, 108 boundary cell pairs, 170 compared structures and the controlled instruction-fragment results. RAM98 tests provide the 0400 outputs, including both carry values. TunerPro opening and ECU behavior remained unverified.

Open `M43B16_276_SW914_Raw_Research_v8.xdf` with the stock SW914 BIN. It contains 180 tables, 47 parameters and raw units. The supplied DLL is v1.1.0.

    python3 research/audit_v8.py --bin /path/SW914.BIN --sw591 /path/SW591.BIN --package .

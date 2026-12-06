# SW914 v7 - Axis signal origins

## Results

External code establishes a numerical relationship between RAM40 and W = 256 * RAM41 + RAM42. It connects two internal representations without assigning a physical scale. For RAM3B, external preparation and result handling are verifiable. Conversion still depends on an internal ROM read and internal helpers unavailable from the owner's ECU at this stage.

## RAM40: verified formula

At 654D–6553, code takes R7=RAM41 and R6=RAM42 using synchronization via addressed bit 2A. At 6556–6569 it computes the result with MUL AB, ADD, ANL, ADDC and SWAP. The write to RAM40 is at 6568.

With P = 164 * W, the exact relation over all 16-bit inputs is:

    V = (((P >> 8) & 0xF0) + (P >> 16)) & 255
    RAM40 = ((V << 4) | (V >> 4)) & 255

For W from 0 through 6393:

    RAM40 = floor(164 * W / 4096)

The average interval is about 24.976 W units per RAM40 unit, so different W values can give the same byte. At W=6394 the code returns 1, demonstrating the limit of the simplified formula. This fragment does not saturate at 255. Actual operating inputs and whether other code limits W to 6393 remain unverified. Factor 164 (A4 hex) is a code immediate. Changing it would require editing program instructions.

## Map boundaries

Within the linear domain:

| Raw RAM40 | Corresponding W interval |
|---:|---:|
| 40 | 1000–1023 |
| 80 | 1999–2023 |
| 104 | 2598–2622 |

The external thresholds RAM40 <= 104 and RAM40 <= 80 are equivalent to W <= 2622 and W <= 2023 in that domain. Equality stays on the branches verified in v3. The CSV lists all 256 raw intervals. Sequence 6308–6314 sets RAM40 to 40 and W to 40*25=1000, consistent with floor(164*1000/4096)=40. This establishes no physical unit for either value.

## Source of W

External 2F01–2F69 updates RAM41:42. One branch copies R7:R6. Others compare the new value with RAM41:42 and apply positive or negative updates with fractional accumulation in RAM61. The update calls internal routine 054E, whose formula on the owner's ECU was still unverified.

Before the update, 2E59–2E8D starts from RAM43, applies a raw minimum of 12, uses MOVC reads and passes RAM3D/3E to internal processing. At 2E47, RAM43 receives the value read from direct register D9 at 2DE3. Its electrical source remains open. Alternate branch 2E49–2E56 uses block+2E*25.

RAM40 is the result of this chain. The RAM40-to-W relationship alone gives neither value a physical scale. MOVC reads depend on DPTR and alternate paths require separate analysis.

## RAM3B boundary of evidence

External writers:

- 62C7–62FA uses RAM3D/3E after the 054E and 05CB calls at 62B9 and 62BE.
- 64B1–64E9 reads RAM3D/3E with synchronization.

Both read internal CODE[044E + RAM3D], combine it with immediate B7 (183 decimal) and call 05A7. The representation of RAM3D/3E depends on these routines. A physical period scale was not established.

The code following 05A7 implements:

    if returned A == 0: RAM3B = returned R7
    else:               RAM3B = 255

All abstract A and R7 combinations were tested on the two external fragments. Their reachability from the real helper and A's meaning remain open. The confirmed 60-2 wheel gives pulse geometry, while conversion still depends on internal processing.

## 8051 address notation

Bit 41h in JNB/JB/SETB is RAM28.bit1, separate from direct byte RAM41 in W. Bit 40h is RAM28.bit0, separate from direct RAM40. The calculation uses direct bytes 40h, 41h and 42h.

## v7 verification and changes

- 65,536 executions of external instructions 6556–6569.
- Simplified formula verified for all 6,394 inputs from 0 to 6393.
- 131,072 tests of the two fragments after 05A7.
- Executed initialization at 6308–6314 and checked its RAM40 projection.
- No internal routine emulation or substitution was used.
- BIN SHA-256: `defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a`.

v7 updates RAM40 axis unit text to document the RAM41:42 origin. The title and description refer to this report. Cells, numeric labels, formulas, addresses, dimensions, parameters and checksum carry forward from v6: 180 tables and 45 parameters. The DLL is identical to v6. The fragment checks do not model the full ECU, and opening the XDF in TunerPro remained unverified.

    python3 research/test_signal_origins_v7.py --bin /path/original.BIN --output /path/results

Prior reports document earlier revisions. Next evidence is the ECU's internal ROM or paired diagnostic measurements that connect raw and physical quantities.

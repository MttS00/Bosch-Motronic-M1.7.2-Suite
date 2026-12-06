# Additional scales for Bosch 0261203276 SW914

The analysis uses the captured internal ROM, the SW914 EPROM and the disassembly of the DME13_4 PRG included with the logger. Addresses refer to CODE unless specified.

## Coefficients verified in firmware

| Byte or table | Nominal scale | Unity |
|---|---|---|
| 4770–477F, mode 0 | raw / 64 | 64 |
| 4780–478F, mode 1 | raw / 64 | 64 |
| 9F45–9F47, EPROM offsets 1F45–1F47 | raw / 128 | 128 |

In 31A5–31B2, 05C8 shifts the 24-bit product P = W × raw left up to twice. The caller reads the high word. For the original coefficients and a 16-bit W, the result is floor(P / 64) for P < 2²² and floor(P / 128) for P ≥ 2²². The second shift stops when bit 23 is already set. Original cells above 64 and sufficiently high W can enter this case. Engine reachability remains unverified. The stock nominal factors span 0.703125–1.0625 at 4770 and 0.921875–1.109375 at 4780. Subsequent corrections affect the result.

The path 7692–76A9 reads one coefficient from three copies via the vote at 0B92 and writes RAM36 = min(255, floor(previous RAM36 × coefficient / 128)). All stock copies are 0x80. This establishes the coefficient scale. The physical conversion of RAM36 remains ambiguous because the PRG uses it for two channels.

## Candidate ignition map cell scale

For the six candidate maps at 5ACD, 5B7A, 5BF4, 5CA1, 5D1B and 5DC8, routine 0400 returns interpolated C at 379B. Caller 3815 combines it with base B in R5:

    RAM50 = clamp(B + 60 - C, 0, 255)

This is the result on the verified path with the additional correction disabled or neutral and the RAM50 update enabled. Other branches apply further corrections before publishing the value.

The PRG uses advance = 108 - 0.75 × RAM50 in crankshaft degrees. With that convention, all other conditions equal and away from clipping, the map contributes **+0.75 × (C - 60) degrees** relative to the base. The neutral cell value is 60. Increasing C advances ignition on this path. For example, C = 80 contributes +15°. The scale follows from the diagnostic formula and firmware path. Absolute advance depends on the base and active branches and still requires engine confirmation.

## Other PRG conversions

Fault environment table FUMWELTTEXTE independently reports speed and load factors of 40 rpm and 0.05 ms. The PRG applies them to fault-record fields. The link to the SW914 axis addresses still needs to be traced.

| Quantity | Live BETRIEBSWMATRIX | Fault record FUMWELTTEXTE |
|---|---:|---:|
| Engine speed | 10 × raw rpm | 40 × raw rpm |
| Load LAST | 0.05 × raw ms | 0.05 × raw ms |
| Coolant | 0.65 × raw - 32.5 °C | 0.75 × raw - 48 °C |
| Intake air | 0.65 × raw - 33.5 °C | 0.75 × raw - 48 °C |
| Battery | 0.0944 × raw V | 0.068 × raw V |
| Throttle | 0.00488 × raw % | 0.391 × raw % |

Fault-record formulas may use bytes prepared differently from live values. The temperature, battery and throttle differences prevent choosing an axis conversion from the signal name alone.

## Reproduction

Run `python verify_scales.py CODE_0000_9FFF_ANALYSIS_ONLY.bin`. It checks the SHA-256 of the supplied CODE image. The test covers the original 4770/4780 coefficients at selected values and shift boundaries, all byte and coefficient combinations for 9F45 with matching triplets in a synthetic memory copy, and 630 controlled cases for interpolation and RAM50 publication. The MCS-51 simulator is included. Supply the original CODE image separately.

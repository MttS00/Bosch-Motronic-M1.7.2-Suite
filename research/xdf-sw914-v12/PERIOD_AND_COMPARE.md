# Previous SW914 period/compare findings carried into v12

This is an English summary of the earlier `MappaB16-Periodo-e-Compare-SW914.zip` research. No new timer or engine experiment was performed for v12. The diagnostic plateau capture adds context but does not measure the period bytes.

## Encoded period and A/B gate

The firmware compares threshold T at 42C3/42FC against unsigned `M = 256*RAM3E + RAM3D` at CODE30AC–30B7. M>T passes one gate; the final RAM71 result also depends on other conditions.

The previously analyzed CODE6280–62B6 path takes the smaller of two accepted 24-bit timestamp intervals, D. CODE62B7–62C3 multiplies by 15 and invokes normalization at 05CB. For P=15*D:

1. `e = max(0, bit_length(P)-8)`.
2. Round `P / 2^e` to the nearest integer, halfway upward, to get m.
3. If m reaches 256, set m=128 and increase e.
4. Store m in RAM3D and e in RAM3E.

The quantized decoded period is `m*2^e`; the gate compares the encoded word `(e<<8)|m`. Earlier instruction-fragment emulation compared the model for all 65536 D inputs; that historical validation is not a new hardware test.

| Threshold T | Last D not exceeding T | First D exceeding T |
|---|---:|---:|
| Original 919 (0397h) | 80; M=918 | 81; M=920 |
| Test value 2114 (0842h) | 2180; M=2047 | 2181; M=2176 |

2114 lies in an encoded-code gap; it is not an RPM command. Another producer uses a different timestamp/coefficient path, so these crossings are specific to the x15 model.

## Conditional timer interpretation

Prior research found Timer-2 configuration 85h at C8h in the analyzed branches and an alternate 01h branch. Assuming the Bosch B58024 implements the documented Siemens register behavior and the 12-MHz oscillator reference applies, the first configuration gives 2-us ticks. If D spans one regular tooth interval of a 60-position wheel, RPM is `500000/D`.

That model gives roughly 6250/6172.84 rpm at D=80/81, and 229.36/229.25 rpm at D=2180/2181. These are conditional equivalents for the first gate, not validated overall limiter settings.

The earlier reciprocal-table arithmetic yields roughly `RAM3B = 12492/D` in that path, supporting the existing x40 RPM candidate. It does not substitute for a direct measurement of RAM3B or validation of the active branch on the engine.

## Compare delta

The earlier CODE323B–3251 analysis publishes the complement of `N = min(65535, W + 5*RAM6C)` to RAM5B:5C. Other fragments recover N and add it modulo 65536 to compare-register pairs. Under the 2-us branch, that programmed difference is `N*0.002 ms`, and one RAM6C unit contributes `0.010 ms` before saturation.

This describes a register-compare difference. Identifying a physical injector pulse requires the active edge configuration, initial reference, output mapping and a separate measurement. The XDF does not relabel injection cells with this factor automatically.

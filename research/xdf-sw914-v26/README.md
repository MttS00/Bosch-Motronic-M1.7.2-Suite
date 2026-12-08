# SW914 v26 · Standard calibration reference

This English TunerPro definition builds on the v25 file that opened successfully. Each table lists its axis and cell meanings in its description. Use the hexadecimal label to locate each item.

| Calibration task | Main items | Display and firmware interpretation |
|---|---|---|
| Base injection | 56E0/574B, 57A9/5814, 5872/58DD, 593B/59A6, 5A04/5A6F | Cells are nominal injection factors, raw/128. In each pair the first table applies above the load split. Selection between pairs also depends on the active variant. |
| Injection table selection | 4339 / 434D | Stock 5.20 diagnostic ms LAST. The lower-load branch includes equality. |
| Minimum scheduled injection interval | 42C9 / 4302 | Stock 350 compare ticks before optional doubling and the additive offset. That is 0.700 ms on the candidate 2 microsecond timer scale. |
| Battery-dependent timing offset | 4BAA | Five compare ticks per raw count. Display is in milliseconds on the same candidate timer scale. |
| Main spark correction | 5ACD/5B7A, 5BF4/5CA1, 5D1B/5DC8 | Candidate relative contribution in degrees, 0.75 × (raw − 60). The accumulator can clip the result. |
| Spark table selection | 4341 / 4355 | Stock 4.00 diagnostic ms LAST. The lower-load branch includes equality. |
| Spark scheduler angle threshold | 5097 | RPM and battery voltage axes. 369B applies an eight-count floor before 2CBE compares RAM55 with the running angle code. The cell angle uses the diagnostic angle convention. |
| Spark scheduler candidate window | 4328, 4331 and 4332 | The initial code is 144 (0° diagnostic). The stock advance span is 47.25° and retard span is 9.75° on that convention. |
| High-speed inhibition | 42C3 / 42FC | Stock raw word 919. The first gate has a candidate transition around 6173–6250 RPM on the x15 period path. Subsequent flags control whether RAM71 is suppressed. |
| Closed-loop fuel correction | 43C9/4401, 43BD/43F5, 43BE/43F6, 553B | Corrected ADC switching thresholds, fuel correction bounds and load threshold from v25. |

The high-speed inhibition word packs exponent and mantissa. Keep the existing raw-word editing scale. The displayed RPM estimate assumes a 60-position crank reference and 2 microseconds per capture tick. Intervals and angles expressed on diagnostic or candidate scales require confirmation against a physical reference.

## Spark scheduler arithmetic

367F stores `(base − advance_span) mod 256` and `(base + retard_span) mod 256` in XDATA0151 and XDATA0152. The stock outputs are codes 81 and 157. 2C99 clips the incoming candidate code to those endpoints. In this branch RAM50 becomes the smaller of its existing code and the clipped candidate. The window applies to this candidate path and is not a global clamp on every source of RAM50.

## Verification

Run the following with Python 3 and the verified project CODE image.

```sh
python build.py CODE_0000_9FFF_ANALYSIS_ONLY.bin M43B16_276_SW914_TEST_v25.xdf M43B16_276_SW914_TEST_v26.xdf
```

The test exercises 1,536 scheduler lookups and 43,008 window cases, including exact endpoint matches. Existing table dimensions, BIN addresses, axis points and checksum configuration are compared against v25. The opening test in TunerPro applies to v25. TunerPro validation for v26 is pending.

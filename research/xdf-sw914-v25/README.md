# SW914 v25 · Oxygen sensor feedback

This test definition targets Bosch 0261203276, software 1267357914. It starts from v23 COMPAT and adds English functional titles and "X / Y / Cells" descriptions. Unknown functions are marked explicitly. The definition contains 185 tables and 87 scalars.

| ROM address | Function | Stock value or scale |
|---|---|---|
| 43C9 / 4401 | ADC5 switching threshold, blocks A/B | 92 / 103, equivalent to 0.44896 / 0.50264 V on the corrected ADC scale |
| 43BD / 43F5 | Normal upper correction bound | 154, displayed as +26 high-byte counts relative to neutral 128 |
| 43BE / 43F6 | Lower correction bound | 102, displayed as −26 high-byte counts relative to neutral 128 |
| 553B | Load threshold for the feedback branch | 7.65, 7.20, 6.75, 5.85, 5.60 and 0.00 diagnostic ms LAST, in axis order |
| 4B82 / 4E14 | Separate oxygen voltage timing correction | X is ADC5 diagnostic voltage. Cell output is raw minus 128 in signed counts before speed-dependent scaling. |

## Direct feedback path

1385 samples ADC5 independently of RAM3A and forms `clamp(ADC5 + XDATA0026 − 128, 0, 255)`. It sets bit 4C when the result strictly exceeds the threshold. DME diagnostics profile DM172K20 assigns ADC5 to the oxygen sensor and uses 0.00488 V per ADC count. The voltage values in this definition use that diagnostic convention. The physical switching voltage also depends on the active offset and the ADC calibration.

1650 looks up 553B through selector index 3 and stores it in XDATA001E. 1490 takes the lower-load branch at or below that threshold. Other conditions upstream affect whether 1490 runs.

1537 and 154B limit the fuel-correction word RAM08:09. The high byte is centered at 128. The lower clamp also affects the fractional low byte at equality. A separate branch uses the immediate high-byte ceiling 179. The displayed limits use high-byte correction counts. The resulting change in injector time also depends on the remaining terms in 12EF and the downstream compare calculation.

## Separate timing path

6F2E looks up 4B82 or 4E14 via RAM3A. The original signed cells in A are −32, 0 and +32. B is zero throughout. The code applies a speed-dependent factor, limits the magnitude to 60 and passes the result to the timing arithmetic at 31E7. On that path each resulting magnitude count adds or subtracts five compare ticks. These curves set a timing correction from sensor voltage. The closed-loop switching threshold is stored separately at 43C9 and 4401.

## Reproduction

Run with Python 3 and assertions enabled.

```sh
python build.py CODE_0000_9FFF_ANALYSIS_ONLY.bin M43B16_276_SW914_TEST_v23_COMPAT.xdf M43B16_276_SW914_TEST_v25.xdf
```

The script verifies the ROM hash, all 131,072 ADC and offset comparisons, 1,024 correction-bound cases, 2,048 timing cases and 936 load branch comparisons, including equality at the boundary. The v25 file still requires an opening test in TunerPro and on-vehicle validation of physical units.

## TunerPro status

The owner confirmed that this definition opens in TunerPro. See [v26](../xdf-sw914-v26/README.md) for the latest test definition and standard calibration reference.

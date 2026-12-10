# SW914 v27 · ADC7 detection and spark retard

This English test definition builds on the original v26 for Bosch 0261203276, software 1267357914. The captured SW914 code links processed ADC7 to an adaptive spark correction. The physical mapping of ADC7 to the knock sensors and of event slots to cylinders still requires hardware validation.

| Address | Calibration | Stock behavior |
|---|---|---|
| 5ED7 | Load gate | 2.75 to 3.50 diagnostic ms LAST, depending on speed. Load must exceed the interpolated threshold. |
| 5F41 | Temperature gate | Raw 96 at every breakpoint, equivalent to 29.90 °C. Equality leaves the gate clear. |
| 5F1D | Retard increment after a detection | 4 counts, displayed as 3.00° on the diagnostic scale. |
| 5EFB | Accumulated retard ceiling | 18 to 26 counts, displayed as 13.50° to 19.50°. |
| 5EE9 | Retard recovery reload | 5, 4, 4, 7, 10, 25, 40 and 65 handler passes in axis order. |
| 4874 / 48B4 / 48F4 / 4934 | Four ADC7 detection coefficient levels | X is the event index and Y is the speed band. Cells display raw/256. |

## Detection and recovery

99A0 indexes the 8 × 8 tables by level, speed band and event. With processed sample S, coefficient byte K and reference R, the normal comparator detects when S − floor(S × K/256) is at least R. If this test fails, R + K reaching 256 can also trigger detection. A zero coefficient leaves the comparison at S ≥ R.

After detection the handler loads the recovery counter and applies the increment to the selected correction. The same pass decrements the counter. On expiry it can remove one count with the enable flag set. Time between eligible passes depends on runtime scheduling and remains unmeasured.

9AC1 publishes the selected correction to RAM10, which 2C4D adds to the angle code using signed saturation. Another correction, the candidate window and the final RAM50 comparison are downstream. A positive signed count corresponds to 0.75° of retard on the diagnostic convention. Modified bytes at or above 128 enter that add as negative values. Actual crank angle remains to be measured.

## Verification

Build the analysis-only CODE image from the [verified firmware references](../../firmware/sw914/) using the [CODE image builder](../rom-sw914-v1.3/research/build_code_image.py). Then run the command below from this directory.

    python build.py CODE_0000_9FFF_ANALYSIS_ONLY.bin ../xdf-sw914-v26/M43B16_276_SW914_TEST_v26.xdf M43B16_276_SW914_TEST_v27.xdf

The test executes the ROM lookups across all 256 speed codes, exercises both gate boundaries, checks 256 coefficient addresses and tests the comparator, recovery, normal publication and signed spark addition. The definition retains 185 tables and 89 scalars. The generator verifies BIN layouts, axis points, categories and checksum configuration against v26. The project owner confirmed that the v27 XDF opens and works in TunerPro.

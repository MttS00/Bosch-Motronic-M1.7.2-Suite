# M43B16 SW914 — TunerPro TEST v12

For Bosch **0261203276**, software **1267357914**, external **32 KiB EPROM**. This release incorporates the raw/converted diagnostic capture of 6 December 2026 and the owner's stable-idle / approximately 1500-rpm / approximately 2000-rpm / stable-idle sequence.

## Which file to open

- **`M43B16_276_SW914_TEST_v12.xdf`**: candidate engineering-unit display, including the new PRG-equivalent temperature views.
- **`M43B16_276_SW914_RAW_REFERENCE_v12.xdf`**: the same storage definitions with raw audited breakpoints, raw map cells and raw constants. Use it to compare the original numerical codes.
- `provenance/BASE_v11.xdf` is the unchanged source baseline for reproduction, not the new release.

The main file still contains **185 tables and 47 constants**. No calibration addresses, dimensions, byte orders, checksum regions or BIN contents have been changed by generating this release. An XDF does not reset or restore the values in your selected BIN.

## New in v12

| Update | Extent | Evidence and limit |
|---|---:|---|
| Coolant-equivalent temperature axes | 52 RAM38 axes | Static labels use `0.65*raw - 32.5`; PRG arithmetic confirmed, physical calibration not independently measured |
| Intake-air-equivalent temperature axes | 10 RAM37 axes | Static labels use `0.65*raw - 33.5`; same limitation |
| Candidate temperature constants | 5 | 44AB, 44B4, 449E, 44A3 and 4508; raw reference included |
| RPM annotations | Existing RAM3B axes | Separate firmware-derived RAM3B x40 from the logger's RAM003C x10 |
| A/B threshold descriptions | 42C3 and 42FC | Identify encoded-period comparison words; retain raw units and little-endian storage |
| Log evidence | 583 result rows | 571 captured raw rows and 12 IDENT rows; plateau summary and diagnostic conversion audit included |

**The temperature display is explicitly a candidate view.** The log establishes how DME13_4 converts the captured bytes; it does not independently establish a calibrated temperature or prove the identity of every diagnostic address with its firmware RAM selector. The XDF marks these units `deg C (PRG candidate; RAMxx)`. Full-range labels extrapolate the PRG equation beyond the values observed in this session. Curve output cells remain raw unless an earlier, separately documented candidate conversion already existed.

For example, RAM38 raw 114 displays as 41.60 deg C under the PRG formula; RAM37 raw 71 displays as 12.65 deg C. These examples verify arithmetic, not an external thermometer.

## What the RPM plateaus establish

| Owner's sequence | Cycles | Recorded range | Mean |
|---|---:|---:|---:|
| Initial stable idle | 5–9 | 860–910 rpm | 892 rpm |
| Approximately 1500 rpm | 10–13 | 1430–1460 rpm | 1442.5 rpm |
| Approximately 2000 rpm | 14–17 | 1890–1900 rpm | 1897.5 rpm |
| Final stable idle | 19–22 | 840–910 rpm | 867.5 rpm |

Cycle assignment follows the owner's stated order and the observed plateaus; exact event timestamps were not supplied. RPM sampling is approximately every 7.55 seconds with all selected channels, so brief idle drops can fall between samples.

The logger reads diagnostic **003C**, and its PRG returns **10 times one byte**, hence a representable maximum of **2550 rpm**. The owner's earlier observation of over 4000 rpm versus a log near 2500 rpm remains unresolved. This session does not determine saturation, wraparound or a different full-range representation.

The XDF's **RAM3B x40** labels come from previous firmware/timer research and remain candidates. Do not apply x10 to RAM3B axes or fit a new factor from approximate dashboard readings. The new log is not a direct measurement of RAM3B. The raw reference retains the exact RAM3B breakpoint codes for further work.

## Other interpretations kept separate

- **LAST:** the captured diagnostic RAM0040 value matches `0.05*raw`, with `ms` as the PRG's declared unit. This does not measure injector electrical pulse width. Existing candidate load-axis labels are retained.
- **Spark:** `108 - 0.75*RAM0050` is the PRG's reported angle. It is not the same quantity as the existing candidate map contribution `0.75*(cell_raw - 60)`. The six candidate spark maps keep the latter equation.
- **Battery / throttle percent:** DME13_4 reads diagnostic 0036 for both. The approximately 19.5-V result has no independent voltage confirmation. The three RAM36 axes remain raw.
- **Adaptations:** STATUS_INT / ADD / MUL / TEV subtract 128 after the matrix conversion. The audit uses that final job arithmetic, not just the table coefficients. This does not establish a map-cell scale.
- **Digital flags:** three heater-flag rows disagree between the raw mask test and the PRG result. Their semantics remain unresolved; no tuning definition is derived from those flags.

## A/B threshold caution: raw code is not RPM

The constants at **42C3** and **42FC** retain raw equations. The firmware compares T with the **encoded word** `M = 256*RAM3E + RAM3D`. In the previously analyzed x15 timestamp path, RAM3D is a normalized mantissa and RAM3E an exponent. The decoded period is `m*2^e`; the comparison word is `(e<<8)|m`. These are different numerical representations.

In that path, original T=919 crosses between D=80 and 81; T=2114 crosses between D=2180 and 2181. Under the conditional 2-us/tick and one-tooth-per-60-position model, the latter is about 229 rpm, **not 2114 rpm**. These are conditional first-gate equivalents, not a validated overall engine limiter. Other branches and downstream flags matter. The new RPM plateau log does not measure RAM3D/3E.

See [PERIOD_AND_COMPARE.md](PERIOD_AND_COMPARE.md). The XDF titles now identify these as encoded-period thresholds rather than implying an ordinary RPM setting.

## Checksum and BIN handling

The verified original SW914 EPROM SHA-256 is:

```text
defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a
```

The existing [SW914 checksum DLL v1.1.0](../xdf-sw914-v9/BMW_M172_276_914_Checksum.dll) and its [C source](../xdf-sw914-v9/BMW_M172_276_914_Checksum.c) are byte-identical to the files in the original v12 package. The XDF checksum definition is unchanged. Install/use the plugin as for the existing setup and check a saved BIN rather than assuming the plugin loaded. The independent Python verifier is read-only unless `--fix-out` is explicitly supplied:

```bash
python verify_checksum_914.py "your_SW914.bin"
```

No BIN is bundled or written during XDF generation. Keep your original and modified BINs separately. No new flash or engine calibration test is claimed.

## Evidence and reproduction

- `evidence/LOG_ANALYSIS.json`: input hash, request/response validation, complete diagnostic formulas, quality limits and plateau statistics. It omits the private local trace paths from the original CSV.
- `evidence/RPM_PLATEAUS.csv`: compact numerical comparison.
- `evidence/VALIDATION.json`: XDF structure and regression checks.
- `evidence/AXIS_CHANGES.csv`: exact raw-to-candidate labels for each new temperature axis.
- `axis_audit_v9.json`: existing captured-ROM breakpoint audit, unchanged.

Python 3.9+ with only its standard library is sufficient:

```bash
python generate_v12.py provenance/BASE_v11.xdf axis_audit_v9.json .
python validate_v12.py
```

The definitions were parsed and checked offline, including every 8-bit temperature conversion/inverse and unchanged storage/checksum definitions. The user had confirmed that v11 displayed correctly in TunerPro; **v12 has not been opened in TunerPro here or tested as a modified calibration on the engine**. All new units retain their candidate status.

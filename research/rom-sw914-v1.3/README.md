# Mappa B16 — Captured ROM research v1.3

Reproducible research on the captured internal ROM of Bosch Motronic M1.7.2,
0261203276, with the owner's SW914 external EPROM. Prepared 2026-12-05.

This is a self-contained research supplement for the **Bosch Motronic M1.7.2
Suite**, with a separate test XDF; it does not replace the existing repository.
Source documentation is in English; an Italian summary is in
[docs/RISULTATI_IT.md](docs/RISULTATI_IT.md).

## Findings

New in v1.3: continuous3140–3252 bridge and TEST v10 XDF with185 tables and47
constants. Read [the XDF release notes](docs/XDF_TEST_RELEASE.md) and
[Italian test guide](docs/XDF_TEST_GUIDE_IT.md).

New in v1.2: continuous execution of 314C–3252, including optional lookup
correction, signed saturated adjustments, a calibration-derived minimum,
doubling and final publication. See [the full contract](docs/CONTINUOUS_CORRECTION_PATH.md).

- Actual captured axis decoder: 226 axis instances, all 256 byte inputs each.
- Full actual-ROM dispatch/interpolation: 174 encoded-axis maps tested.
- Sixteen map associations joined to actual external setup and split code.
- Three-byte majority/fallback behavior of helper 0B92, under bank 0.
- 054E multiplication and 05C8 bounded left shift; external 3B19 composition.
- Direct packet consumer at 12EF, publication of RAM57–59 and downstream 3140 use.
- Local saturation/complement and SFR-word addition contracts.
- Original checksum reproduced: C6A2.

Release v1.3 represents 741,913 firmware-fragment test cases and 18 synthetic
instruction tests. Counts are trials and may include repeated boundary inputs.
Prior validator results are retained from v1.2; the interpreter is unchanged. The new bridge and XDF checks were run for v1.3.

See [the evidence ledger](docs/EVIDENCE.md) for precise coverage and boundaries.
Family names such as injection and spark remain candidates; RPM, physical load,
ignition angle and injector duration are not established by this release.
A separate TEST v10 XDF is included under xdf/. Its inherited numeric definitions are preserved; two raw arrays are added. See docs/XDF_TEST_RELEASE.md.

## Requirements and quick start

Python **3.10 or later**, standard library only. No ECU connection required.
Supply your own two original files; exact hashes are checked before validation.
The verified [SW914 EPROM](../../firmware/sw914/Original_SW914.bin) and [internal ROM](../../firmware/sw914/ROM_0000_1FFF_VERIFICATA.bin) are available in the repository. Diagnostic runtime dependencies are supplied separately.

From this directory, on Windows:

```powershell
py -3 -m unittest discover -s tests -v
py -3 research/validate_rom.py --internal "C:\path\ROM_0000_1FFF_VERIFICATA.bin" --external "C:\path\original_SW914.bin" --output results/validation-local.json
py -3 research/validate_selection.py --internal "C:\path\ROM_0000_1FFF_VERIFICATA.bin" --external "C:\path\original_SW914.bin" --output results/selection-local.json
py -3 research/validate_consumers.py --internal "C:\path\ROM_0000_1FFF_VERIFICATA.bin" --external "C:\path\original_SW914.bin" --output results/consumers-local.json
py -3 research/validate_output_words.py --internal "C:\path\ROM_0000_1FFF_VERIFICATA.bin" --external "C:\path\original_SW914.bin" --output results/output-words-local.json
py -3 research/validate_correction_path.py --internal "C:\path\ROM_0000_1FFF_VERIFICATA.bin" --external "C:\path\original_SW914.bin" --output results/correction-path-local.json
```

On Linux/macOS, substitute `python3` for `py -3`. Run without `-O`; the
validators deliberately reject optimized mode because their assertions are
the test oracles. A nonzero exit means failure. Reports are written only after
all assertions in that validator pass; an old report may remain if a later run
fails, so check the process exit code and use a new output name.

Committed reports are research results from this release, not evidence that a
fresh local run succeeded. Full validation takes longer than the synthetic
instruction tests. No changes are made to the supplied firmware files.

## Layout

| Path | Purpose |
|---|---|
| `research/mcs51_subset.py` | Fail-closed instruction interpreter for tested paths |
| `research/validate_rom.py` | Axis, interpolation, helper and composition checks |
| `research/validate_selection.py` | External selector/split + internal dispatch checks |
| `research/validate_consumers.py` | Prefix, packet consumer and downstream numeric checks |
| `research/validate_output_words.py` | Saturation/complement and SFR-word arithmetic checks |
| `research/build_code_image.py` | Optional private CODE image for disassembly |
| `tests/test_cpu.py` | Synthetic instruction tests without firmware |
| `data/axis_audit_v9.json` | Prior v9 axis fixture, retained unchanged |
| `results/` | Observed validation results and provenance |
| `docs/` | Contracts, equations, limitations and integration instructions |
| [Repository file manifest](../../FILE_MANIFEST.json) | SHA-256 values for the Git source tree |

## Documentation

- [New consumer and output-word findings](docs/CONSUMERS_AND_OUTPUT_WORDS.md)
- [Release history](CHANGELOG.md)
- [Routine contracts and equations](docs/ROUTINES.md)
- [Evidence and open questions](docs/EVIDENCE.md)
- [Source identity and memory layout](docs/SOURCES_AND_MAPPING.md)
- [Reproduction and GitHub integration](docs/REPRODUCTION_AND_GITHUB.md)
- [Italian results summary](docs/RISULTATI_IT.md)
- [Initial analysis, preserved as historical context](docs/INITIAL_ANALYSIS.md)

The MIT license is carried forward from the prior research package and applies
to this research code/documentation, not to third-party firmware. This package
has been prepared locally; it has not been published or pushed to GitHub.

# Reproduction and repository integration

## Run the checks

Use Python 3.10+ and the commands in README. The synthetic CPU tests need no
firmware. The five validators require the exact hashed internal and external
images. Neither validator opens a hardware port or modifies a firmware input.
Use fresh output names to distinguish new results from the committed snapshot.

Expected summaries:

- Axis: 57,856; interpolation: 96,512; full table dispatch: 35,444.
- Sentinel: 16; majority: 6,647; multiply: 2,304; shift: 6,400;
  composed external helper: 6,400.
- External splits: 131,072; joined dispatch: 1,024; unique associations: 16.
- New consumer/helper trials: 159,990; output-word trials: 209,168.
- Total firmware-fragment trials: 712,833; synthetic interpreter tests: 16.
- Checksum: C6A2; all validators exit with code 0.

The emulator refuses unimplemented instructions. Its supported paths are
covered by tests, but it is not an independently certified CPU simulator.
Arithmetic or state-model errors remain possible; evidence should be extended
with independent implementations or hardware observations where needed.

## Optional private disassembly image

```powershell
py -3 research/build_code_image.py --internal "C:\path\ROM_0000_1FFF_VERIFICATA.bin" --external "C:\path\original_SW914.bin" --output "C:\private\CODE_0000_9FFF_ANALYSIS_ONLY.bin"
```

The destination directory must exist. The script refuses to overwrite an
existing file and checks both input hashes. Expected size/hash are in
SOURCES_AND_MAPPING.md. Keep this output with the private firmware sources.

## Integrate into the existing Suite repository

This package is a complete **subdirectory**, not a replacement root for the
Suite. For example, copy its contents under:

```text
research/internal_rom_capture/
```

Preserve the relative `research/`, `data/`, `tests/`, `results/` and `docs/`
layout inside that folder: the validator locates its fixture relative to its
own path. Run the documented commands from that folder. Add a link from the
Suite README to this supplement's README; preserve the existing Suite files,
XDF versions and release history.

Before committing, review the staged list. Expected contents are Python,
Markdown, JSON, LICENSE and .gitignore. Firmware dumps, analysis images,
Api32.dll, PRGs, IPOs, capture archives and hardware trace files are not included
in this package. The nested .gitignore ignores common binary firmware/runtime
extensions but does not replace review of the staged files, especially files
already tracked in an existing repository.

Suggested commit title:

`Document captured SW914 internal ROM contracts and add reproducible tests`

Suggested description:

> Validate the captured internal-ROM axis decoder, dispatch/interpolation,
> map selection, majority helper, numeric multiplication/shift path, packet
> consumers and local output-word arithmetic.
> Add exact source hashes, deterministic tests and evidence boundaries.
> Preserve existing XDF definitions and keep physical-unit interpretation open.

No repository remote is configured by these scripts. Publication remains a
separate action. Existing remote state was not checked during this release.
The package can also serve as the starting content of a dedicated research
repository if that is later preferred.

## v1.2 reproduction addendum

Run the fifth command in README for 16,864 continuous-path cases.
Expected current total is 729,697 firmware trials and 18 instruction tests.
Prior totals above describe v1.1. All five result JSON files must report PASS.

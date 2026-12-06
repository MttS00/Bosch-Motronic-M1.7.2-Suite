# Software and XDF versions

| Component | Current project version | Source and notes |
|---|---|---|
| ADS ROM Reader | v1.3 English | [C# reader and launcher](../src/rom-reader-ads/README.md), [release notes](ROM_READER_ENGLISH.md). The double ROM capture was performed with v1.2. |
| ADS Logger | v1.2 Raw | [Live acquisition and raw CSV export](../src/logger/README.md). Saves EDIABAS values and, when captured, the raw fields. Requires a local EdiabasLib wrapper and PRG for live use. |
| Log Viewer | v1.0 | [Offline Windows CSV viewer](../src/log-viewer/Leggimi.md). Opens Logger v1.2 CSVs and plots `value_ediabas`. The `raw_*` fields remain available in the CSV. |
| INPA capture | v1.2 | [PowerShell capture tool](../tools/inpa-capture/Readme.md). Use with a local INPA/Tool32 installation. |
| INPA portable diagnostic wrapper | v1.5 English | [Launcher and read-only probe](../tools/inpa-portable/Readme.md). Supply the matching runtime files locally. The earlier attempts are recorded in the [ADS documentation index](ads-interface/README.md). |
| Internal ROM research | v1.3 | [Reproduction tools and results](../research/rom-sw914-v1.3/README.md), [first capture analysis](../research/rom-sw914-v1.3/docs/INITIAL_ANALYSIS.md), [interval timing analysis](../research/rom-sw914-v1.3/docs/CAPTURED_INTERVAL_TIMING.md) and [additional scale research](../research/sw914-additional-scales/README.md). |
| TunerPro SW914 XDF | TEST v12 | [Candidate engineering-unit XDF and raw reference](../research/xdf-sw914-v12/README.md). The package carries the v11 source definition for reproduction. |
| SW914 checksum plugin | v1.1.0 | [Existing C source](../research/xdf-sw914-v9/BMW_M172_276_914_Checksum.c) and [DLL](../research/xdf-sw914-v9/BMW_M172_276_914_Checksum.dll), shared with the v12 test package. |

The TEST v12 definitions target Bosch **0261203276**, software **1267357914**, with a 32 KiB external EPROM. See the [v12 instructions](../research/xdf-sw914-v12/README.md) for what the log establishes and which units remain candidates. The [v9 research snapshot](../research/xdf-sw914-v9/README_EN.md) remains available for comparison.

The repository includes original sources, reproducible XDFs, aggregate evidence and a simulated Viewer sample. See the [third-party notices](../THIRD_PARTY_NOTICES.md) for runtime and firmware handling.

## File manifest

The [root manifest](../FILE_MANIFEST.json) hashes the bytes stored in Git. For text converted to CRLF on checkout, use `git show HEAD:<path>` or a repository source archive to verify those bytes. The manifest omits its own entry.

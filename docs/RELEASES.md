# Software and XDF versions

| Component | Current project version | Source and notes |
|---|---|---|
| ADS ROM Reader | v1.3 English | [C# reader and launcher](../src/rom-reader-ads/README.md), [release notes](ROM_READER_ENGLISH.md). The double ROM capture was performed with v1.2. |
| ADS Logger | v1.2 Raw | [Live acquisition and raw CSV export](../src/logger/README.md). Saves EDIABAS values and, when captured, the raw fields. Requires a local EdiabasLib wrapper and PRG for live use. |
| Log Viewer | v1.0 | [Offline Windows CSV viewer](../src/log-viewer/README.md). Opens Logger v1.2 CSVs and plots `value_ediabas`. The `raw_*` fields remain available in the CSV. |
| INPA capture | v1.2 | [PowerShell capture tool](../tools/inpa-capture/Readme.md). Use with a local INPA/Tool32 installation. |
| INPA portable diagnostic wrapper | v1.5 English | [Launcher and read-only probe](../tools/inpa-portable/Readme.md). Supply the matching runtime files locally. The earlier attempts are recorded in the [ADS documentation index](ads-interface/README.md). |
| Internal ROM research | v1.3 | [Reproduction tools and results](../research/rom-sw914-v1.3/README.md), [first capture analysis](../research/rom-sw914-v1.3/docs/INITIAL_ANALYSIS.md), [interval timing analysis](../research/rom-sw914-v1.3/docs/CAPTURED_INTERVAL_TIMING.md) and [additional scale research](../research/sw914-additional-scales/README.md). |
| TunerPro SW914 XDF | TEST v29 for injector configuration and TEST v30 for airflow research | [SW914 XDF history](#sw914-xdf-history). |
| SW914 MapSwitch | v0.2 development (offline only) | [Research index](../research/mapswitch-sw914/README.md), [development results](../research/mapswitch-sw914/V0.2_DEVELOPMENT.md). No flashable BIN. |
| SW914 checksum plugin | v1.1.0 | [Existing C source](../research/xdf-sw914-v9/BMW_M172_276_914_Checksum.c) and [DLL](../research/xdf-sw914-v9/BMW_M172_276_914_Checksum.dll), shared with the v12 test package. |

The TEST v12 definitions target Bosch **0261203276**, software **1267357914**, with a 32 KiB external EPROM. See the [v12 instructions](../research/xdf-sw914-v12/README.md) for what the log establishes and which units remain candidates. The [v9 research snapshot](../research/xdf-sw914-v9/README_EN.md) remains available for comparison.

The repository includes original sources, reproducible XDFs, aggregate evidence and a simulated Viewer sample. See the [third-party notices](../THIRD_PARTY_NOTICES.md) for runtime and firmware handling.

See [Injector configuration](INJECTOR_CONFIGURATION.md) for the SW914 flow scalars, voltage-offset curve and recorded injector tests.

## SW914 XDF history

| Version | Changes and validation |
|---|---|
| [TEST v30 Airflow](../research/xdf-sw914-v30/README.md) | Adds three native airflow tables in raw units. Research snapshot. |
| [TEST v29](../research/xdf-sw914-v29/README.md) | Successfully used by the owner for injector configuration. The estimated RPM thresholds still need a separate TunerPro save and readback check. |
| [TEST v28](../research/xdf-sw914-v28/README.md) | Reorganizes the TunerPro categories by function. |
| [TEST v27](../research/xdf-sw914-v27/README.md) | ADC7 detection and spark retard research. |
| [TEST v26](../research/xdf-sw914-v26/README.md) | Standard calibration reference. |

## File manifest

The [root manifest](../FILE_MANIFEST.json) hashes the bytes stored in Git. For text converted to CRLF on checkout, use `git show HEAD:<path>` or a repository source archive to verify those bytes. The manifest omits its own entry.

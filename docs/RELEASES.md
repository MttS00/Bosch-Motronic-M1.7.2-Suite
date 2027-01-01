# Software and XDF versions

| Component | Current project version | Source and notes |
|---|---|---|
| ADS ROM Reader | v1.3 English | [C# reader and launcher](../src/rom-reader-ads/README.md), [release notes](ROM_READER_ENGLISH.md). The double ROM capture was performed with v1.2. |
| ADS Logger | v1.2 Raw | [Live acquisition and raw CSV export](../src/logger/README.md). Saves EDIABAS values and, when captured, the raw fields. Requires a local EdiabasLib wrapper and PRG for live use. |
| SW914 Extended Logging | v0.9 Windows, experimental | [Virtual K-Line timing lab and logger](../research/extended-logging-sw914/logger-v09/README.md), [milestone history](../research/extended-logging-sw914/README.md). Virtual timing/failure scenarios, USB-only preflight and historical ADS/IFH comparison are available; live ECU transport remains unvalidated. |
| SW914 K+DCAN logger | RC39 Unico and separate ADC04 profile (Windows), Android 0.1.6 | [Windows](../research/extended-logging-sw914/logger-rc35/README.md), [Android](../research/extended-logging-sw914/logger-android/README.md), [ADC04 qualification](../research/mapswitch-sw914/V0.10_KDCAN_ADC04_LOGGER.md). Stock direct ADC04 observed in two vehicle captures; current sources/RC39 cross-regressions pass offline. RC39/RC40 physical and phone UI qualification remain open. [RC40 wake model](../research/extended-logging-sw914/rc40_image.js) and existing Windows MapSwitch pipe tests pass offline; no new runtime release in v0.14. |
| Log Viewer | v1.0 | [Offline Windows CSV viewer](../src/log-viewer/README.md). Opens Logger v1.2 CSVs and plots `value_ediabas`. The `raw_*` fields remain available in the CSV. |
| INPA capture | v1.2 | [PowerShell capture tool](../tools/inpa-capture/Readme.md). Use with a local INPA/Tool32 installation. |
| INPA portable diagnostic wrapper | v1.5 English | [Launcher and read-only probe](../tools/inpa-portable/Readme.md). Supply the matching runtime files locally. The earlier attempts are recorded in the [ADS documentation index](ads-interface/README.md). |
| Internal ROM research | v1.3 | [Reproduction tools and results](../research/rom-sw914-v1.3/README.md), [first capture analysis](../research/rom-sw914-v1.3/docs/INITIAL_ANALYSIS.md), [interval timing analysis](../research/rom-sw914-v1.3/docs/CAPTURED_INTERVAL_TIMING.md) and [additional scale research](../research/sw914-additional-scales/README.md). |
| TunerPro SW914 XDF | TEST v29 for injector configuration and TEST v30 for airflow research | [SW914 XDF history](#sw914-xdf-history). |
| SW914 MapSwitch | v0.14 research (calibration ownership and RC40 reconciliation; firmware not released) | [Research index](../research/mapswitch-sw914/README.md), [v0.14 calibration layout and RC40](../research/mapswitch-sw914/V0.14_CALIBRATION_OWNERSHIP_AND_RC40.md). No flashable BIN or released XDF. |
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

## ROM reader and logger version check

On 26 December 2026, the published ROM Reader v1.3 English and ADS Logger v1.2 Raw source implementations were compared with their latest saved release archives. Their executable code structure and diagnostic identifiers/hash guards match after the existing English filename and UI adaptations. Extended Logging 0.9 was published during this audit and is also already present, including its timing-lab sources and offline results. The archived 0.8 and 0.9 validation records were checked against their repository copies. No application source update was needed for this check.

See the [version audit](../evidence/SOFTWARE_VERSION_AUDIT_2026-12-26.json) for the checked repository commit, archive hashes and scope. The ADS Logger, offline Log Viewer and experimental Extended Logging application are separate components with separate version numbers.

## File manifest

The [root manifest](../FILE_MANIFEST.json) hashes the bytes stored in Git. For text converted to CRLF on checkout, use `git show HEAD:<path>` or a repository source archive to verify those bytes. The manifest omits its own entry.

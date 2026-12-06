# ADS interface and diagnostics

These notes record the hardware setup and diagnostic experiments for the BMW E36 M43B16 with Bosch Motronic M1.7.2 hardware 0261203276 and DME identification 1739134.

| Document | What it covers |
|---|---|
| [INPA diagnostics handoff](INPA_DIAGNOSTICS_HANDOFF.md) | Original 20-pin adapter, physical COM1, initial IFH-0009, successful Tool32 identification and two matching ROM reads. |
| [DME13_4 conversion notes](PRG_DIAGNOSTIC_CONVERSIONS.md) | Conversion formulas and their limits, including the shared battery and throttle source byte. |
| [ADS log and 12 MHz timer](ADS_LOG_AND_12MHZ_TIMER.md) | Log timing and the timer prescaler hypothesis, with its validation limits. |
| [English ROM reader v1.3](ROM_READER_ENGLISH_V1.3.md) | Version-specific behavior and offline validation. The verified hardware capture used v1.2. |

The working Do-it-Auto ADS setup used a physical RS-232 port, the original BMW adapter and the verified EdiabasLib build. An adapter rewired to route BMW pin 15 to OBD pin 15 failed in the recorded test. Verify continuity for the particular adapter before treating the measurements as a wiring reference. A later test with a Prolific USB-to-serial converter did not establish equivalent communication.

The original repository has related notes on the [API32 change](../API32_PATCH.md), [experiments](../EXPERIMENTS.md) and [setup and extraction](../SETUP_AND_EXTRACTION.md).

The [software and XDF version list](../RELEASES.md) links to the current source releases and their local dependencies.

## Historical package notes

These archived readmes describe their own package revisions. References to scripts, EDIABAS objects and traces refer to the original test kits and installations.

- ADS serial test [v1](historical/ads-serial-test-v1.txt).
- ROM reader [v1](historical/rom-reader-v1.txt), [v1.1](historical/rom-reader-v1.1.txt) and [v1.2](historical/rom-reader-v1.2.txt).
- Initial INPA ADS tests [v1](historical/inpa-ads-test-v1.md) and [v1.1](historical/inpa-ads-test-v1.1.md).
- INPA 1739134 [initial notes](historical/inpa-1739134.md), [English release](historical/inpa-1739134-english.md), [v1.1](historical/inpa-1739134-english-v1.1.md), [v1.2](historical/inpa-1739134-english-v1.2.md) and [portable v1.5 test](historical/inpa-1739134-english-v1.5.md).
- [English reader v1.3 validation summary](historical/ENGLISH_READER_VALIDATION.json).

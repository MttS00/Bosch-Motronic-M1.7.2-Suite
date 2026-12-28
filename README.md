# BMW M43B16 / Motronic M1.7.2 research

Reproducible research, ADS diagnostics and internal-ROM extraction for a **1994 BMW E36 316i, M43B16**, using Bosch **0 261 203 276**, without EWS on the owner's vehicle.

**Hardware result, 5 December 2026:** two independent reads of CODE `0x0000–0x1FFF` produced identical 8,192-byte files. Their SHA-256 is:

```text
7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62
```

The directly read ROM has SUM16 **`B51F`**, confirming the aggregate previously inferred by the SW914 checksum research. With the original 32-KiB EPROM, the calculated checksum is **`C6A2`**, matching its stored checksum. This does not validate physical map units or engine calibration changes.

## Start here

| Goal | Document |
|---|---|
| Trace the ADS setup and INPA experiments | [ADS documentation index](docs/ads-interface/README.md) |
| Find current source versions and test releases | [Software and XDF versions](docs/RELEASES.md) |
| Download the original SW914 data | [32 KiB EPROM](firmware/sw914/Original_SW914.bin), [verified 8 KiB internal ROM](firmware/sw914/ROM_0000_1FFF_VERIFIED.bin) |
| Review the 1000 rpm idle-reference test | [Binary comparison](docs/VALIDATION.md#1000-rpm-idle-reference-test) |
| Evaluate the latest SW914 definitions | [TunerPro XDF versions](docs/RELEASES.md#sw914-xdf-history) |
| Follow SW914X Map Switching development | [MapSwitch research and offline tests](research/mapswitch-sw914/README.md) |
| Follow SW914X Extended Logging development | [Extended Logging research and offline tests](research/extended-logging-sw914/README.md) |
| Configure replacement injectors on SW914 | [Injector configuration](docs/INJECTOR_CONFIGURATION.md) |
| Repeat the successful extraction | [Setup and ROM extraction](docs/SETUP_AND_EXTRACTION.md) |
| Understand the failures and successful fix | [Experiment history](docs/EXPERIMENTS.md) |
| Reproduce the exact DLL patch | [ADS DLL patch](docs/API32_PATCH.md) |
| Verify the two captures and EPROM checksum | [Validation](docs/VALIDATION.md) |
| Understand the XDF snapshot and memory model | [XDF status](docs/XDF_STATUS.md) |
| Create the Git repository | [Git setup](docs/GIT_SETUP.md) |
| Identify software, dependencies and provenance | [Software inventory](docs/SOFTWARE_INVENTORY.md) |

## Repository layout

- `src/rom-reader-ads/`: v1.3 English C# reader, Windows launcher and CLR configuration, based on the hardware-tested v1.2 reader. See the [English reader update](docs/ROM_READER_ENGLISH.md).
- `tools/`: Python patch and capture verification utilities, plus INPA capture and local test wrappers.
- `src/logger/` and `src/log-viewer/`: Windows source releases for raw/converted ADS logging and offline CSV viewing.
- `research/rom-sw914-v1.3/` and `research/xdf-sw914-v12/`: captured-ROM research and the v12 candidate Test XDF, with a raw reference.
- `research/mapswitch-sw914/`: MapSwitch development v0.1–0.4, executable offline tests, pointer-preserving dispatcher, optional stock table reuse, TPS/engine-off menu, signal provenance, shared candidate CODE allocation and firmware boundaries. No programmable modified BIN is released.
- `research/extended-logging-sw914/`: Extended Logging 0.9 Windows logger with a virtual K-Line timing lab, USB-only preflight, offline ADS/IFH trace comparison, synthetic replay and reproducible tests. Start with the [0.9 logger instructions](research/extended-logging-sw914/logger-v09/README.md). The 0.5 owner bench BIN is not in the public tree; live ECU transport remains unvalidated.
  Latest milestone: [1.0 RC35](research/extended-logging-sw914/V1.0_RC35_QUALIFICATION.md), with an emulation-tested [read-only K-Line logger](research/extended-logging-sw914/logger-rc35/README.md) for the unmodified firmware; not yet tried on hardware.
- `research/xdf-sw914-v9/`: unchanged research snapshot: XDF with 183 tables / 47 scalar definitions, checksum plugin 1.1.0, plugin source, audits and research scripts.
- `legacy/rom-reader-python-v0.5/`: earlier Python/Tkinter serial/BMR1 prototype and tests. It is not the successful extraction method.
- `evidence/`: hashes, measured validation results and a sanitized extract of the initial failed handshake.
- `tests/`: offline rejection tests for the new packaging tools.
- `.github/workflows/`: offline checks and a Windows x86 build check; no vehicle is accessed by CI.

The separate **private archive** contains runtime DLLs, diagnostic PRGs/IPOs, full capture sessions, configurations, photos and earlier release archives.

## Known-good session

| Component | Session evidence |
|---|---|
| ECU | Bosch `0261203276`, `ID_MOTOR=M43_172` |
| EPROM profile | SW `1267357914` / SW914, 32,768 bytes |
| Interface | do-it-auto ADS/OBD; physical RS-232; COM1 |
| Adapter | Original 20-pin adapter that communicates with other modules |
| Runtime | Supplied EdiabasLib Api32 wrapper, resource version `7.3.0.500`, with the exact two-byte patch |
| Diagnostic job file | `DME13_4.prg`, revision 1.0, exact hash documented in the reader |
| Reader | v1.2, x86 process; CLR `4.0.30319.42000` in the capture log |
| Jobs | `IDENT`, then `ROM_LESEN` in 16-byte blocks |
| Result | Two complete identical passes; final verified 8-KiB BIN |

`DME13_4` is labelled “DME 1.3 for M43 / test purposes” internally. The successful result on this exact ECU is stronger evidence than guessing compatibility from the filename. It is not a general compatibility claim for every M1.7.2.

## Quick extraction

1. Retain the original DLL backup and use the exact modified DLL already tested in this session.
2. Keep the existing working ADS/COM1 configuration. Close INPA, Tool32 and other serial applications.
3. Extract the reader source files into one writable folder. Keep `RomReader.exe.config` next to the executable built by the launcher.
4. With ignition on and engine stopped, run `src/rom-reader-ads/Start-ROM-Reader.cmd`.
5. If asked, enter the folder containing `DME13_4.prg`. Type `READ` to start.
6. Wait for both passes. Results are saved under `Documents/MappaB16_ROM/<session>/`.

The reader checks the exact DLL/PRG hashes, ADS/COM1 settings, ECU identity, known initial bytes, response length and trailing `03`. It only removes the extra response terminator, not `03` values inside ROM data. It does not write ECU firmware.

## Offline commands

```sh
python -m unittest discover -s tests -v
python tools/patch_api32.py /path/to/original/Api32.dll --check
python tools/patch_api32.py /path/to/original/Api32.dll /new/path/Api32.dll
python tools/verify_artifacts.py /path/to/read_1.bin /path/to/read_2.bin --eprom /path/to/original_SW914.BIN
```

The patch tool refuses any original DLL except the exact supported hash and never overwrites an output file. The verifier is specific to this project's known capture, not a generic ECU verifier.

## Limits

The double capture verifies repeatability of the requested 8-KiB range. It does not by itself prove the chip's entire physical capacity. The hardware/variant identification remains based on markings, family references, firmware consistency and diagnostic results. No engine-operation test of a modified calibration is claimed. Do not write the internal-ROM dump to the external EPROM as a replacement firmware.

Original research notes, particularly the unmodified XDF v9 snapshot, contain historical statements that the internal ROM was unavailable. [XDF status](docs/XDF_STATUS.md) records what the new capture establishes and what remains unresolved.

## Licensing

The root [MIT license](LICENSE) covers original project code/documentation subject to the scope in [Third-party notices](THIRD_PARTY_NOTICES.md). It does not relicense BMW/Bosch firmware, diagnostic files or EdiabasLib. The latter is an upstream GPLv3 project; its runtime binaries are deliberately not included in the publication-oriented source tree.

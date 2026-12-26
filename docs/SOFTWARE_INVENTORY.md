# Software and artifact inventory

[Current project versions](RELEASES.md) links to the ROM Reader, ADS Logger, offline Viewer, experimental Extended Logging application, INPA tools, ROM research and current SW914 XDF releases. The table below records the original ROM extraction environment and research provenance.

| Component | Role | Location / dependency | Status |
|---|---|---|---|
| T48 programmer / XGpro | Physical external-EPROM read | Owner's installation | Owner-supplied 32-KiB read; no internal-MCU T48 procedure established |
| Tool32 / EDIABAS API | Run IDENT and ROM_LESEN manually | Owner's installation | Hardware success with exact patched wrapper |
| EdiabasLib Api32 wrapper 7.3.0.500 | Diagnostic transport runtime | Separate private archive; GPLv3 upstream | Exact binary build commit unknown |
| ADS wrapper patch test v1 | Two fallback IL changes | `tools/patch_api32.py`; manifests in evidence | Hardware success on documented setup |
| DME13_4.prg rev. 1.0 | Job definitions and decoder | Owner's DME.zip, private archive | Successful IDENT/ROM reads despite historical test label |
| Other PRG/IPO candidates | Variant investigation | Private archive | Not all are compatible or physically tested |
| ADS reader v1.3 (English) | Automated two-pass read | `src/rom-reader-ads/`; .NET Framework 4, csc, x86 | Presentation update of hardware-tested v1.2; no new ECU run |
| ADS Logger v1.2 Raw | Live STATUS acquisition with interpreted and captured raw CSV columns | `src/logger/`; .NET Framework 4, csc, x86; matching locally supplied runtime and PRG | Current ADS acquisition source; raw capture and quality limits documented in its README |
| SW914 Extended Logging v0.9 | Virtual K-Line timing lab, USB-only preflight, offline replay and ADS/IFH comparison | `research/extended-logging-sw914/logger-v09/`; build script and offline tests | Current experimental host milestone; virtual scenarios are not measured ECU timing; live ECU transport remains unvalidated |
| ADS reader v1.2 (historical) | Original two-pass capture | Exact original release in the private archive | Successful full physical extraction |
| ADS readers v1/v1.1 | Earlier launchers | Private release archives | PowerShell startup failures; superseded |
| Python ROM reader v0.1–0.5 | Synthetic core, BMR1 reception, serial observation | Latest source in legacy; original releases private | Exploratory, not the successful extraction method |
| Python capture GUI | Tkinter serial UI | Python 3; pyserial per requirements.txt | Earlier local/prototype tests; do not confuse with v1.2 |
| Tiny ADS revision 2 material | Prior electrical/receiver research | Original schematics/PDF/archive private | Does not establish compatibility of arbitrary adapters |
| TunerPro | XDF viewing/editing | Owner's installation | Prior package GUI observations are recorded historically |
| SW914 raw XDF v9 | Calibration research definitions | `research/xdf-sw914-v9/` | Historical audited research snapshot; physical units unresolved |
| SW914 checksum plugin 1.1.0 | Supported checksum correction | DLL and C source in XDF snapshot | Previous emulated-code tests recorded in original reports |
| verify_checksum_914.py | Read-only checksum verification; optional explicit new output | Python 3 standard library | Existing research tool |
| inspect_sw914.py | Original-profile comparison | Python 3 standard library | Existing XDF research tool; not the same module as the legacy reader's extractor |
| verify_artifacts.py | Match two captured ROM reads and confirm checksum | Python 3.8+ standard library | New packaging verification utility |
| dnfile / dncil | Inspect supplied .NET methods and IL | Analysis-time optional packages | Not required by the extractor or fixed-offset patch reproducer |
| pefile / Unicorn | Earlier DLL/checksum emulation tests | Historical research environment | Needed for some older tests, not for extraction |
| Zig 0.13.0 / SDK declarations | Historical checksum DLL build | Original workspace, not fully reproduced here | See original XDF README; SDK headers not bundled |
| Ghidra / 8051 disassembly tools | Wider reverse-engineering work | External installation | No newly completed full ROM disassembly is claimed |

## Data dependencies

Current extraction and new verification do not need a newly programmed EPROM or a BMR1 transmitter. Old prototype tests may use synthetic memory; old research builders may expect a SW591 reference and the original workspace layout. Do not assume that preserving a script and its historical result file makes all external inputs available.

The publication-oriented source tree excludes the Api32 runtime and BMW diagnostic PRG/IPO files. The owner-authorized original SW914 EPROM and verified internal-ROM backup are published under `firmware/sw914/`; original working runtime packages remain separate. The private archive retains the supplied originals and earlier release packages. Hash inventories enable later comparison without treating filenames as proof of identity.

## Reference links

- [EdiabasLib](https://github.com/uholeschak/ediabaslib)
- [EdiabasLib configuration](https://github.com/uholeschak/ediabaslib/blob/master/docs/EdiabasLib.config_file.md)
- [API declarations](https://github.com/uholeschak/ediabaslib/blob/master/EdiabasLib/Api32/Api.h)
- [Native API wrapper](https://github.com/uholeschak/ediabaslib/blob/master/EdiabasLib/Api32/ApiDll.cpp)
- [do-it-auto documentation](https://doitauto.de/Blog/)
- [First-hand M1.7 reverse engineering](https://www.r3vlimited.com/board/forum/e30-technical-forums/engine-drivetrain/alternative-tuning-w-a-r-megasquirt-etc/375887-documentary-motronic-1-7-diy-reverse-engineering)
- [First-hand discussion of diagnostic internal-ROM extraction](https://www.r3vlimited.com/board/forum/e30-technical-forums/engine-drivetrain/alternative-tuning-w-a-r-megasquirt-etc/376767-e30-m42-to-motronic-1-7-3-conversion-project/page5)
- [Siemens 80515/80C515 family manual](https://www.keil.com/dd/docs/datashts/infineon/80x515_um.pdf)

These links explain the research trail. They do not replace the exact local binary hashes and session evidence. In particular, standard-family datasheets are not proof that every Bosch-custom variant has identical readout behavior.

# Mappa B16 — INPA diagnostics handoff

Prepared on 5 December 2026. This record captures the state at the end of the ADS and ROM extraction work. See the [later INPA test notes](historical/inpa-1739134-english-v1.5.md) for a subsequent test package.

## 1. Objective and present state

The next task is **INPA diagnostics**, initially identification and read-only fault/status information. The goal is not another ROM extraction or an ECU replacement.

| Item | Status |
|---|---|
| Physical ADS link to this DME | Demonstrated with the patched wrapper |
| Tool32 `DME13_4 / IDENT` | Successful, `JOB_STATUS=OKAY` |
| Tool32 `DME13_4 / ROM_LESEN` | Successful |
| Automatic internal-ROM capture | Two matching 8192-byte passes using reader v1.2 |
| INPA diagnosis of this DME | Owner reports it still does not work |
| Exact current INPA error, chosen menu and IPO | Not recorded in the available conversation |
| INPA loaded DLL path/hash | Not established |
| INPA active PRG/job/result contract | Not established |
| Successful fault-memory or live-data read from this DME | Not demonstrated in this conversation |

Do not treat the original Tool32 IFH-0009 as the confirmed current INPA error. Obtain the actual INPA failure and its accompanying trace.

## 2. Vehicle and ECU

- BMW E36 316i, 1994, M43B16 / engine designation 164E2.
- Bosch Motronic M1.7.2, hardware number **0261203276**.
- BMW identification number returned by the DME: **1739134**.
- Owner states this ECU has **no EWS**. Do not start an EWS alignment or immobilizer modification.
- External EPROM label photographed: **1 267 357 914**, abbreviated **SW914**.
- External AMD chip marking: **B58014-19**. It was read separately using a T48 programmer.
- Candidate MCU photograph: AMD logo, `BD 267648`, `B 58024`, `A 332BCLY`, copyright Siemens 1984. The family has been associated with 80C515, but the exact Bosch variant and total physical ROM capacity are not proven by this alone.
- Some older project notes refer to other software numbers. For this documented unit, use the photographed SW914 label and the recorded hashes rather than silently merging earlier variants.

## 3. Interface and adapter: preserve the working arrangement

- do-it-auto orange ADS/OBD interface.
- **Physical RS-232 serial port, COM1**. The owner explicitly confirmed that this is not a USB-to-serial converter.
- Original working BMW 20-pin adapter: BMW pin 15 connects to OBD pin 8.
- Earlier owner measurements also reported BMW pins 17 and 20 joined to OBD pin 7; verify actual continuity before using this as a wiring reference.
- The owner modified a **different adapter** so BMW pin 15 went to OBD pin 15. That adapter stopped accessing all modules and the ADS IGN LED no longer lit.
- The successful DME work used the **original adapter**, not the rewired one.
- Earlier successful communication with other modules, including an MS41 in prior interface troubleshooting, did not prove that the DME's KW71/KWP1281 initialization worked.

These are observations of the owner's hardware, not a universal adapter pinout. Further speculative rewiring is not the next step now that direct DME communication works.

Use ignition on and engine stopped for diagnostic checks. Close Tool32, INPA and the ROM reader between tests so that only one application owns the interface.

## 4. Working PC configuration

Known installation directories:

```text
C:\EDIABAS\BIN
C:\EDIABAS\ECU
C:\EDIABAS\TRACE_ADS
```

The user-supplied `EdiabasLib.config` explicitly contains:

```xml
<configuration>
  <appSettings>
    <add key="Interface" value="ADS"/>
    <add key="AdsComPort" value="COM1"/>
    <add key="ApiTrace" value="1"/>
    <add key="IfhTrace" value="3"/>
    <add key="IfhTraceBuffering" value="0"/>
    <add key="TracePath" value="C:\EDIABAS\TRACE_ADS"/>
  </appSettings>
</configuration>
```

Relevant values in the supplied `EDIABAS.INI`:

```ini
[Configuration]
Interface=ADS
Simulation=0
EcuPath=C:\EDIABAS\ECU
ApiTrace=0
IfhTrace=0
TraceBuffering=0
TracePath=C:\EDIABAS\TRACE
IgnitionHandling=0
UbattHandling=0
```

The INI and wrapper config have different trace settings. The recorded failing trace confirmed that the explicit wrapper settings were active in that session. The ROM reader also checks `Interface=ADS` and `AdsComPort=COM1` at runtime.

The successful ROM reader reports a **32-bit process** and CLR **4.0.30319.42000**. Earlier prototype documentation referred to Windows 7; the final capture did not establish the exact Windows release. Confirm the current OS, INPA version, executable location and architecture rather than assuming them.

Do not replace this working EdiabasLib setup with a different native BMW ADS runtime or change serial timings without a specific observed reason and a rollback copy.

## 5. Original failure and exact DLL correction

Before the correction, this Tool32 call failed:

```text
apiJob("DME13_4","ident","","")
EDIABAS Error 19: IFH-0009: NO RESPONSE FROM CONTROLUNIT
```

The trace was not electrically silent. It contained:

```text
Read key bytes
Establish connection
Baud rate 43520 detected
Key bytes: 81 55
(R): 00 81
*** Block end invalid: 00
*** No data ack received: 0
```

The unusual value 43520 equals `(0x5500 << 1)`. It supported an interpretation/capability problem during initialization; it was not established as the actual wire baud rate and must not be copied blindly into Windows port settings.

The supplied file is an **EdiabasLib Win32 API wrapper**, resource version **7.3.0.500**, size **843776 bytes**.

| Build | SHA-256 |
|---|---|
| Original `Api32.dll` | `632af43d5d8adde08546a0534e478fb155f779f3c03b07f0b2f8fd01c0234379` |
| Working patched `Api32.dll` | `db58d789c7eac7d2f0d58cecbf4ffab2c975c36e871c4e80393a55ed0beda7c6` |

Inspection with `dnfile` / `dncil` found two no-delegate fallback returns in `EdInterfaceObd`:

| File offset | Getter | Original IL byte | Patched IL byte |
|---|---|---|---|
| `0x12751` | `get_HasAutoBaudRate` | `17` (`ldc.i4.1`) | `16` (`ldc.i4.0`) |
| `0x12771` | `get_HasAutoKwp1281` | `17` (`ldc.i4.1`) | `16` (`ldc.i4.0`) |

Only those two bytes changed. Existing capability delegate paths were retained. These are DLL **file offsets**, not ECU addresses. The repository has an exact-hash-guarded reproduction script, `tools/patch_api32.py`.

After this patch, Tool32 identification and ROM reading succeeded, followed by two complete captures. Both changes were made together, so their separate causal contributions were not isolated. The patch can affect shared initialization paths; success here is not a universal compatibility claim.

**For INPA:** the working DLL hash is the reference, but it has not been proven that the INPA process loads that same file. Merely seeing a copy in `C:\EDIABAS\BIN` does not resolve the loaded-module question.

## 6. PRG and IPO findings

The user supplied several files. Earlier inspection read internal strings, including their XOR-F7 representation; the files were not edited.

| File | Recorded finding | Current significance |
|---|---|---|
| `DM172K20.prg` | DME 1.72, M42/M43, with EWS, revision 1.9 | Relevant family; not demonstrated as working on this non-EWS ECU |
| `DM172K20(1).prg` | Byte-identical duplicate of `DM172K20.prg` | Not another variant |
| `DM173K20.prg` | DME 1.73, M43, with EWS | Different variant |
| `DM17_2L1.prg`, `DM17_2R1.prg` | M70 left/right | Not the intended engine |
| `DME17.IPO` | Refers to `DM172K20` / `DM173K20`; has a Memory / Read ROM UI | Candidate INPA script to inspect, not a proven compatible front end |
| `DME17R.IPO` | M70-side script | Not the intended engine |
| `DME13_4.prg`, from `DME.zip` | Internal description “DME 1.3 fuer M43”, revision 1.0; “nur fuer Testzwecke”; ROM_LESEN available | **The file demonstrated to work for IDENT and ROM reading on this ECU** |
| `DME13_6.prg`, from `DME.zip` | Five metadata/build bytes differ from DME13_4 | No functional difference was established |

Required known-good `DME13_4.prg` SHA-256:

```text
777bf36668a8fa950e41ad5d679ec17f0ca2368ee0d0ab4343e27e17addd267b
```

The name `DME13_4` is not a reason to relabel the physical ECU as Motronic 1.3. This particular diagnostic file works on the identified M1.7.2 hardware.

**Do not simply rename DME13_4.prg to DM172K20.prg.** An INPA script may expect different jobs, argument formats, result names, types and units. First inventory what the IPO invokes and what each PRG actually implements. An existing `INFO` or job listing is local metadata, not proof of communication with the ECU.

## 7. Successful Tool32 identification

Exact successful call:

```text
apiJob("DME13_4","ident","","")
```

Selected returned values:

```text
JOB_STATUS          = OKAY
ID_BMW_NR           = 1739134
ID_DATUM_JAHR       = 370
ID_HW_ZULIEFERER    = 0261203276
ID_SW_ZULIEFERER    = 4197537621
ID_MOTOR            = M43_172
ID_EWS_SS           = 2
```

Interpretation boundaries:

- Hardware and engine identification confirm the intended ECU in the successful session.
- Date `370` and software value `4197537621` are retained as raw returned values; no reliable date/software-number decoding was established.
- Earlier PRG/trace inspection showed `ID_EWS_SS=2` being assigned before the handshake. It does **not** prove EWS is installed. Preserve the owner's explicit no-EWS information.
- Battery/ignition summary fields in the API output were `-1`. Their exact meaning for this runtime was not established; neither those fields nor interface LEDs alone are a sufficient INPA fault diagnosis.

## 8. ROM extraction: completed evidence, not the next task

Manual reads succeeded:

```text
apiJob("DME13_4","rom_lesen","0x0000;0x10","")
ROM_LESEN_WERT = 17 bytes:
02 00 73 02 20 00 FF FF FF FF FF 02 20 10 FF FF 03

apiJob("DME13_4","rom_lesen","0x0000;0x01","")
ROM_LESEN_WERT = 02 03
ROM_LESEN_DATA = 0

apiJob("DME13_4","rom_lesen","0x0001;0x01","")
ROM_LESEN_WERT = 00 03
ROM_LESEN_DATA = 1
```

`ROM_LESEN_WERT` contains the bytes. `ROM_LESEN_DATA` is not the payload. The reader accepts exactly N+1 bytes with a trailing `03`, strips only that extra byte and retains any payload `03` values.

Reader history:

- v1: PowerShell startup failed because a path was null.
- v1.1: startup still failed on the installed PowerShell because `Out-File -LiteralPath` was unsupported.
- **v1.2:** CMD launcher compiles and runs an x86 .NET Framework 4 console program. Two full hardware reads succeeded.
- **v1.3 English:** translated application strings, comments, launcher text, confirmation and output filenames; executable structure outside literals/comments was compared with v1.2. No new Windows compilation or hardware test was performed for this translation.

Verified capture session: `20261205_112759_ab5cc4`.

| Property | Verified result |
|---|---|
| Address range | CODE `0x0000–0x1FFF` inclusive |
| Length per pass | 8192 bytes |
| Comparison | Both passes and final BIN identical |
| SHA-256 | `7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62` |
| Internal ROM SUM16 | `B51F` |
| Original SW914 checksum with captured ROM | `C6A2`, matching stored checksum |

Original v1.2 filenames include `avvio.txt`, `sessione.txt`, `lettura_1.bin`, `lettura_2.bin`, `ROM_0000_1FFF_VERIFICATA.bin`. The v1.3 equivalents are `startup.txt`, `session.txt`, `read_1.bin`, `read_2.bin`, `ROM_0000_1FFF_VERIFIED.bin`; its confirmation is `READ`.

The external EPROM is 32768 bytes, SHA-256:

```text
defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a
```

No ECU firmware write, MCU removal, new calibration test or complete physical-capacity measurement was required for the successful capture.

## 9. Recommended next investigation, in order

These are proposed diagnostic steps, not completed findings.

1. **Record the current INPA failure.** Obtain the exact selected vehicle/engine menu, the opened IPO filename if known, full error text and when it occurs: script loading, identification, status page or first job. Record INPA's battery/ignition indicators as observations only.
2. **Preserve the working baseline.** Back up current configuration and runtime files. With INPA closed, repeat only the known-good DME13_4 IDENT in Tool32 to confirm communication still works. Close Tool32 afterwards.
3. **Establish INPA's actual runtime.** Identify its executable path, loaded Api32.dll path/hash, process architecture, active EdiabasLib configuration and ECU directory. Inspect loaded modules or equivalent evidence rather than assuming all installed BMW tools share a DLL.
4. **Capture one clean failing INPA session.** Preserve previous traces, start a fresh identifiable trace, reproduce one failure and close INPA. Record the PRG, job, arguments, state/error and returned results shown by the trace. Compare with the successful Tool32 IDENT path.
5. **Compare the IPO/PRG contract.** Determine whether the INPA engine script invokes DM172K20, DM173K20 or another PRG. Inventory job names and required result fields. Separately inspect the actual DME13_4 job list and argument/result descriptions; do not assume live-data or fault-memory support exists because ROM_LESEN works.
6. **Test a minimal read-only diagnostic function in Tool32.** Select an identification/status/fault-read job only after its semantics and arguments are understood. Record the complete output. Do not guess clear-memory, actuator, coding, alignment or write jobs.
7. **Choose the smallest supported INPA change.** If the issue is the loaded runtime or menu selection, correct that specific mismatch. If it is a script/PRG mismatch, adapt or develop a minimal INPA front end only after confirming the available script source/toolchain and actual result contract. Do not claim that a compiled IPO can simply be edited as text.
8. **Expand from identification.** Prove identification in INPA first, then fault reading, then selected live values with verified decoding/units. Record each successful job and keep the Tool32 baseline available.

The next assistant should request the missing INPA evidence early while inspecting available PRG/IPO/configuration files. Avoid repeating cable, EWS or ROM-extraction experiments without evidence that the baseline has changed.

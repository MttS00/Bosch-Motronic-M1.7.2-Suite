# Experiment history

This document separates recorded results from hypotheses. The final extraction session was performed on **5 December 2026**, using the owner's local clock in Europe/Rome. Earlier prototype dates come from their existing manifests, not reconstructed timestamps.

## 1. External EPROM and research baseline

The owner read the external AMD chip marked **B58014-19** with a **T48 programmer**. The supplied `Bin ori E36 2.BIN` is 32,768 bytes, SHA-256 `defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a`. ECU photographs show Bosch `0 261 203 276` and EPROM label `1 267 357 914`. The already-developed XDF v9 is retained unchanged.

The missing item was the MCU's internal code, not another external-EPROM read.

## 2. Earlier Python development

The workspace includes versions 0.1–0.5 of a Python ROM receiver, an 8051 MOVC/CRC model, serial observation and Tiny ADS research. Version 0.5 provides continuous observation until STOP. Its BMR1 receiver needs a corresponding transmitter/firmware and does not extract ROM by itself from an unmodified ECU.

Earlier raw serial captures exist at 9600 baud, parity N and E. They contain zero to a few bytes (`F8`, `FF F8`, `E0 F8 F8`, `00 F8 F8`). Those observations do not constitute a ROM dump or proof of a functioning diagnostic session. Original logs and release archives are preserved in the private archive. Historical automated tests used simulated ports/controls and synthetic memory.

## 3. Identifying the relevant chip

The 8-pin TI/Bosch `B57554` was initially considered by the owner; it was not established as the MCU or ROM target. Later photographs clearly show the candidate MCU near the quartz:

```text
AMD logo
BD 267648
B 58024
A 332BCLY
copyright SIEMENS 1984
```

Family references associate B58024 with 80C515. Standard-family ROM verification modes were researched, but no verified chip-removal/T48 procedure for this Bosch variant was established. No MCU was desoldered in the successful procedure. Exact variant capacity is not inferred solely from the standard datasheet.

Other photographed markings include Bosch `30106`, Bosch `30237`, Fujitsu `B58115`, and Philips/Bosch `30074 / CC151 V1`. Their complete functions were not required to obtain the dump and are not newly certified here.

## 4. PRG/IPO inspection

| File | Internal description / finding | Outcome |
|---|---|---|
| `DM172K20.prg` | DME 1.72, M42/M43, with EWS; rev. 1.9 | Relevant family, but not declared as the owner's non-EWS variant |
| `DM172K20(1).prg` | Identical size and SHA-256 to previous file | Duplicate, not another variant |
| `DM173K20.prg` | DME 1.73, M43, with EWS | Different DME variant |
| `DM17_2L1/R1.prg` | M70 left/right | Not the intended engine |
| `DME17.IPO` | Refers to DM172K20/DM173K20; includes Memory / Read ROM | Confirms a ROM-reading UI exists |
| `DME17L/R.IPO` | M70 left/right | Not the intended engine |
| `DME13_4.prg`, `DME13_6.prg` | “DME 1.3 fuer M43”, “nur fuer Testzwecke”; ROM_LESEN available | DME13_4 later succeeds on this ECU |

The DME13 pair differ in five bytes: build timestamp and metadata. No functional distinction was established from that difference. PRG inspection used the simple XOR `F7` representation to inspect internal strings; it did not alter the files.

## 5. Adapter experiment

The original adapter had BMW pin 15 connected to OBD pin 8, and could access other modules. The owner modified a separate adapter to BMW 15 → OBD 15. It then accessed no modules and its IGN LED did not light. The DME attempt failed with both adapters at that stage.

The successful later work used the **original adapter**. This does not establish a universal 20-pin/OBD pinout: pin use depends on the specific ADS hardware, and the IGN LED alone does not identify a fault. No further speculative rewiring was needed.

## 6. Original wrapper failure

The direct attempt was:

```text
apiJob("DME13_4","ident","","")
EDIABAS Error 19: IFH-0009: NO RESPONSE FROM CONTROLUNIT
```

Configuration and trace inspection established ADS on **COM1**, with a physical RS-232 port, not a USB converter. EdiabasLib's API/IFH trace settings were being loaded. `INFO` succeeded locally, but this only reads PRG metadata, not ECU identification.

The IFH log showed:

```text
Read key bytes
Establish connection
Baud rate 43520 detected
Key bytes: 81 55
(R): 00 81
*** Block end invalid: 00
*** No data ack received: 0
```

Thus the generic no-response error did not mean the receive path was completely silent. The failure occurred during initial synchronization/block exchange. EWS absence was not demonstrated to be the cause.

## 7. Exact two-byte wrapper patch

The supplied wrapper resource version is `7.3.0.500`. Its IL was inspected. The no-delegate fallback in `HasAutoBaudRate` and `HasAutoKwp1281` returned true. Both fallback opcodes were changed from `ldc.i4.1` (`17`) to `ldc.i4.0` (`16`), preserving existing delegate paths and all other bytes.

The baud calculation would turn `55 00` into 43520. This arithmetic and the trace support an adapter-capability/initialization interpretation problem, rather than a measured wire speed of 43520. The patch also changes the default acknowledgement path: the separate causal contribution of each byte was not isolated.

After the patch, the owner obtained `JOB_STATUS=OKAY`, hardware ID `0261203276`, BMW part `1739134`, and `ID_MOTOR=M43_172` with DME13_4.

Raw fields `ID_DATUM_JAHR=370`, `ID_SW_ZULIEFERER=4197537621` are retained as returned values, not trusted decoded date/software identity. `ID_EWS_SS=2` is not proof of installed EWS: the trace shows the PRG assigning that value before the handshake. The owner's ECU is documented as without EWS.

## 8. Establishing ROM result framing

| Arguments to ROM_LESEN | Result |
|---|---|
| Empty | `OKAY`, `02 00 73 03`; default request not used as a dump specification |
| `0x0000;0x10` | `OKAY`, 17 bytes: the known 16-byte prefix plus `03` |
| `0x0000;0x01` | `OKAY`, `02 03`; ROM_LESEN_DATA=0 |
| `0x0001;0x01` | `OKAY`, `00 03`; ROM_LESEN_DATA=1 |

The one-byte tests confirm both address advancement and an extra trailing `03` in this PRG result. ROM_LESEN_WERT contains the bytes to save; ROM_LESEN_DATA is not the ROM payload. The reader accepts only N+1 bytes with that final terminator and preserves all payload bytes, including payload `03` values.

## 9. Reader implementation and Windows compatibility

| Version | Change | Recorded result |
|---|---|---|
| DLL test v1 | Exact wrapper patch | IDENT and manual ROM reads succeed |
| ADS reader v1 | C# P/Invoke reader launched from PowerShell | Path-null failure before the reader started |
| ADS reader v1.1 | Explicit package path and startup diagnostics | Older PowerShell rejects Out-File -LiteralPath |
| ADS reader v1.2 | CMD compiles/runs an x86 .NET Framework 4 console application | Two full hardware reads succeed |

The working `.NET` executable is built locally from source by the launcher. No Python or PowerShell is needed for extraction v1.2. The capture log reports CLR `4.0.30319.42000` and a 32-bit process. The exact Windows version was not read from that final capture; earlier prototype documentation refers to Windows 7.

## 10. Verified final capture

Session folder: `20261205_112759_ab5cc4`.

- Pass 1 completed at 11:33:07 local session time.
- Pass 2 completed at 11:38:22 local session time.
- Both files are 8,192 bytes and identical to the final verified BIN.
- SHA-256: `7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62`.
- The recorded starting bytes match manual Tool32 reads.
- Direct SUM16 is B51F; the original external-EPROM checksum recalculates to C6A2.

No additional measurement of total internal capacity, no waveform capture of serial timing, no ECU flash write and no modified-calibration vehicle test are claimed.

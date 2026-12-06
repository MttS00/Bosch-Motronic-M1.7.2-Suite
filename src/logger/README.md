# Mappa B16 Logger v1.2 — converted values and captured raw data

This version adds raw-data columns **only to the CSV**. The live table and channel selection keep the v1.1 presentation. The application still performs the existing IDENT and selected STATUS jobs; no second RAM/ADC read is added to obtain raw data.

The [Log Viewer v1.0](../log-viewer/README.md) opens v1.2 CSV files and plots the converted `value_ediabas` column. Read the captured `raw_*` fields directly from the CSV.

## Run

1. Use the files in this folder together in a **writable directory**. For live logging, supply your own exact `Api32.dll` beside the launcher and `ECU/DME13_4.prg` under `ECU/`. The demo can run without either dependency.
2. Close INPA, Tool32, ROM readers and other programs that use the ADS port.
3. Set the desired port in `ADS-Port.txt`, for example `COM1`. Use the same interface/adapter arrangement that already communicates successfully with the ECU. This release does not establish USB-to-serial compatibility.
4. Run `Start-Logger.cmd`. It recompiles the x86 Windows application using the installed .NET Framework 4 compiler, preventing accidental use of an old executable.
5. Select the channels as before, click **Start logging**, and choose a new CSV filename. Existing CSV files and existing `.raw` destinations are refused.
6. Record a short first session and click **Stop**. Inspect the new `raw_status` column: supported successful STATUS samples should say `CAPTURED` and have populated raw values. Report other statuses together with the CSV and its trace folder.
7. Keep both `your-session.csv` and `your-session.csv.raw/ifh.trc` together. The latter is the evidence used for raw extraction. Keep the application closed before switching off ignition.

`Open-Demo.cmd` still runs without serial communication. Demo rows have `DEMO_NO_ECU_BYTES` and blank raw values; simulated values are never presented as captured ECU bytes.

Requirements are unchanged: Windows, .NET Framework 4 or later with its compiler, a locally supplied hash-checked patched Api32 wrapper and DME13_4.prg for live acquisition. See the [ADS DLL notes](../../docs/API32_PATCH.md). No Python or PowerShell is needed to run the logger.

## What “raw” means here

The existing PRG performs conversion before returning `value_ediabas` to C#. This logger leaves that value unchanged and **does not invert the conversion formula** to invent a raw sample.

Instead, it enables unbuffered IFH level-3 tracing for its own API session. Immediately before each job it records the trace byte position. After the job finishes, it examines only the newly appended trace window and finds the completed `XSEND` entry for the request declared by that channel's exact PRG profile.

The request and response are the **diagnostic VM buffers at XSEND**, before the PRG converts the payload. They are not a full electrical capture of the serial line: framing, echoes, transport acknowledgements or timing below XSEND may differ. The complete trace is retained for investigation.

Only one matching completed exchange is accepted. Missing, incomplete, duplicate, malformed or wrong-service responses do not produce an invented raw number. The converted EDIABAS result can still be saved while `raw_status` reports why raw decoding was unavailable. Trace offsets link each row to the corresponding job window; the offsets are byte offsets, with the end exclusive.

The channel jobs remain sequential. Values from different jobs are not simultaneous measurements. Raw and converted columns in one row refer to the same diagnostic request. Detailed tracing adds disk I/O, can reduce sample rate, and can produce large trace files during long sessions. Use fewer selected channels for a shorter acquisition cycle.

## CSV format

UTF-8 with BOM, semicolon-separated. Existing columns are retained in the same order:

```text
mode;timestamp;elapsed_ms;cycle;job;result;value_ediabas;unit;job_status;quality;duration_ms;error
```

Fifteen columns are appended:

| Column | Meaning |
|---|---|
| `raw_status` | Capture/decoding outcome, separate from the PRG job status |
| `raw_value_dec` | Unscaled byte or word as an unsigned decimal integer |
| `raw_value_hex` | The same integer in hexadecimal |
| `raw_bytes_hex` | The exact byte(s) consumed for this field, in response order |
| `raw_payload_hex` | All response bytes after the three-byte XSEND header; no arbitrary stripping |
| `raw_source` | Source declared by the PRG profile: RAM, ADC or DIGITAL |
| `raw_address` | PRG-declared address; digital fields use the relevant byte address |
| `raw_byte_order` | `--` for a single byte, `HL` for a high-byte-first word, `BITS` for digital fields |
| `raw_mask_hex` | Digital field mask; blank for analog channels |
| `raw_bit_value` | Digital bit test (0/1); blank for analog channels |
| `raw_request_hex` | Matching XSEND request buffer |
| `raw_response_hex` | Complete captured XSEND response buffer |
| `raw_trace_file` | Trace location for this session |
| `raw_trace_start` | Beginning of this job's trace window, in bytes |
| `raw_trace_end` | End of this job's trace window, in bytes |

For digital signals, `raw_value_dec` is the **whole source byte**, not a copy of the interpreted 0/1 flag. The mask and bit result are separate columns. All fields returned by the same digital job share a timestamp and response.

Example of a numerical relationship already found in this PRG: raw byte `208` (`0xD0`) corresponds to the PRG's battery conversion `19.6352 V`. This demonstrates the formula, **not** a physically validated battery voltage. Version 1.2 captures the raw byte from the trace instead of reconstructing it from 19.6352.

`duration_ms` retains the diagnostic job duration. It does not measure total CSV/trace-processing overhead; session elapsed times reflect the actual acquisition progression.

## Profiles and limits

The 17 analog profiles are checked against the exact DME13_4 `BETRIEBSWMATRIX` table and corresponding job code. ADC fields with `ORD=HL` consume two bytes, high byte first. The ten digital fields use the exact BITS table masks and the block requested from address 0x0020.

These are **PRG-declared locations and interpretations**. They do not independently prove correct labels or physical calibration for SW914. In particular:

- UBATT and DKP percent both refer to RAM 0x0036 in this PRG. This is retained and documented rather than silently corrected.
- Voltage still carries `UNVERIFIED_VOLTAGE`.
- The declared one-byte RPM formula is not a demonstrated full-range engine-speed decoder.
- RAM/ADC raw values must not automatically be used as XDF axis or table scale factors.
- The logger does not alter the PRG, the DLL, or ECU firmware.

Expected capture statuses include `CAPTURED`, `NOT_APPLICABLE` (IDENT), `DEMO_NO_ECU_BYTES`, `NO_MATCHING_RESPONSE`, `AMBIGUOUS_RESPONSES`, `JOB_ERROR_RESPONSE`, `SHORT_RESPONSE`, `UNEXPECTED_RESPONSE_CODE`, `TRACE_MISSING`, `TRACE_TRUNCATED`, `TRACE_IO_ERROR`, `TRACE_ACCESS_ERROR`, `TRACE_WINDOW_TOO_LARGE`, and `UNSUPPORTED_TRACE_FORMAT`. An 8 MiB per-job parsing bound avoids unbounded memory use; the original trace remains on disk.

## Configuration and provenance

The packaged runtime and PRG are unchanged from v1.1:

| File | SHA-256 |
|---|---|
| Patched `Api32.dll` | `db58d789c7eac7d2f0d58cecbf4ffab2c975c36e871c4e80393a55ed0beda7c6` |
| `ECU/DME13_4.prg` | `777bf36668a8fa950e41ad5d679ec17f0ca2368ee0d0ab4343e27e17addd267b` |

Raw tracing is configured for this API handle with its new CSV-specific destination. The installed INPA/Tool32 configuration files are not changed. The logger's existing local port-setting routine is corrected to actually write the selected COM port into the packaged EdiabasLib.config before initialization.

This is a private working runtime package, as was v1.1. Do not publish the included third-party DLL/PRG or vehicle traces to a public Git repository without resolving their redistribution requirements. For source integration, use the `source/`, `tests/` and documentation files and supply runtime dependencies separately.

## Validation

- Complete WinForms application compiled as x86 using Mono's C# compiler against the classic framework assemblies.
- 106 offline checks passed: all analog/digital raw profiles, byte order, digital masks, CSV pairing, missing/short/ambiguous/error cases, per-job trace boundaries, demo separation and port configuration.
- Parser syntax was checked against an existing wrapper trace. That trace used another diagnostic job; its request was adapted solely for a parser fixture. This is not a DME13_4 hardware raw-capture test.
- The UI column definitions and result renderer are unchanged from v1.1.
- This release has **not** been run on the owner's ECU or tested under Windows here. First verify a short real capture before relying on long recordings.

Run `tests/Run-tests.cmd` on Windows for the 104 self-contained offline checks (the two additional recorded-trace syntax checks require the optional historical fixture), without loading the ADS DLL or communicating with a vehicle. No new USB/Prolific synchronization fix is claimed.

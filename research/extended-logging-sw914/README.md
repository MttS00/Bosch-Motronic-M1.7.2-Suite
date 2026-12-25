# SW914 Extended Logging — development research

**Milestone 0.4: K-Line wake and compact read-only prototype; offline only.**
Target: Bosch 0 261 203 276 / BMW M43B16 / SW 1267357914 (SW914).
The objective is fast, read-only logging without breaking stock diagnostics,
eventually usable from a laptop or mobile logger using the existing K+DCAN
adapter's K-Line side. Native D-CAN and standard OBD-II compatibility are
separate later investigations, not features of this milestone.

**Do not program this into an ECU.** The experimental handler is assembled only
in memory for tests; no modified firmware or live transport implementation is
produced. The prospective programmable artifact remains the 32 KiB external
EPROM; the verified 8 KiB internal ROM is an immutable reference. See the
[firmware boundaries](../mapswitch-sw914/FIRMWARE_BOUNDARIES.md).

## Milestones

| Stage | Status | Evidence |
|---|---|---|
| 0.1 | Complete offline | [Serial and signal investigation](V0.1_RESEARCH.md), [static results](serial-audit.json), [host payload tests](test-results.json) |
| 0.2 | Complete offline prototype | [Handler and evidence](V0.2_DEVELOPMENT.md), [dispatcher audit](dispatcher-evidence-v02.json), [handler tests](handler-results-v02.json), [host block tests](host-block-results-v02.json) |
| 0.3 | Offline byte-session prototype complete; hardware gates open | [K+DCAN development](V0.3_KDCAN.md), [stock wake audit](wake-evidence-v03.json), [session results](kline-session-results-v03.json), [capture validation](kline-capture-results-v03.json) |
| 0.4 | Four offline wake profiles tested; physical gates remain open | [Wake prototypes and compact design](V0.4_KLINE_WAKE.md), [wake tests](wake-results-v04.json), [compact tests](compact-results-v04.json) |
| 0.5 | Pending physical evidence and verified memory allocation | Passive stock wake and UART capture, cable feasibility, relocation and timing proof before bench EPROM |
| 1.0 | Pending | Hardware tests of unmodified and experimental ECU, then vehicle validation |

## Reproduce the offline results

Node.js 18+; no dependencies. From this directory in the repository:

```sh
node audit_serial.js
node test_snapshot.js
node audit_dispatcher_v02.js
node test_handler_v02.js
node test_host_block_v02.js
node audit_wake_v03.js
node test_kline_session_v03.js
node test_kline_capture_v03.js
node test_wake_v04.js
node test_compact_v04.js
```

The audit accepts an optional directory containing known original firmware files.
It verifies both SHA-256 hashes, lengths and stock checksum before constructing
an analysis-only CODE image in memory. It prints evidence to stdout and does
not write any binary. The handler test models selected MCS-51 instructions,
including the original parser, memory-read and response paths; it is not a full
ECU emulator. The host codec has no serial dependency and cannot talk to a real
ECU. Its tests use synthetic samples only. The v0.3 host byte-session engine
requires an explicitly supplied backend and has no physical I/O implementation.
The capture analyzer is passive, accepts direction-tagged post-wake records,
and rejects unknown profiles. The Windows COM inventory helper opens no ports.

## Maintenance and integration

- Keep stock firmware, ADS logger and existing MapSwitch development unchanged.
- Preserve raw values, evidence and unknown quality states, rather than inventing
  conversions or treating a diagnostic label as a verified signal.
- Coordinate address allocations, RAM, scheduler and interrupts with
  [MapSwitch](../mapswitch-sw914/README.md) before generating any combined patch.
- Retain the currently working physical ADS interface as a recovery/baseline
  instrument. USB-serial, K+DCAN and other interfaces need separate physical
  and protocol compatibility tests.
- Store only sanitized research and reproducible offline code here; keep private
  full diagnostic traces and unvalidated programming images out of the public tree.

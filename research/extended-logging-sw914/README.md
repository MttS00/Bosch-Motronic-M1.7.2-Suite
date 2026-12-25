# SW914 Extended Logging — development research

**Milestone 0.1: static investigation and offline host prototype only.**
Target: Bosch 0 261 203 276 / BMW M43B16 / SW 1267357914 (SW914).
The objective is fast, read-only logging without breaking stock diagnostics,
eventually usable from a laptop or mobile logger. Standard OBD-II compatibility
is a separate later investigation, not a feature of this milestone.

**Do not program this into an ECU.** No modified firmware or transport command
is produced. The prospective programmable artifact remains the 32 KiB external
EPROM; the verified 8 KiB internal ROM is an immutable reference. See the
[firmware boundaries](../mapswitch-sw914/FIRMWARE_BOUNDARIES.md).

## Milestones

| Stage | Status | Evidence |
|---|---|---|
| 0.1 | Complete offline | [Serial and signal investigation](V0.1_RESEARCH.md), [static results](serial-audit.json), [host payload tests](test-results.json) |
| 0.2 | Pending | Trace the real diagnostic command dispatcher and memory-read service; identify a writable hook and its exact calling contract |
| 0.3 | Pending | Confirm signal producers, widths and timing; validate application frame capture/transport and allocate memory jointly with MapSwitch |
| 0.4 | Pending | Implement and emulate isolated read-only handler, verify checksum, latency and resource usage; only then consider a bench-only EPROM |
| 1.0 | Pending | Hardware tests of unmodified and experimental ECU, then vehicle validation |

## Reproduce the offline results

Node.js 18+; no dependencies. From this directory in the repository:

```sh
node audit_serial.js
node test_snapshot.js
```

The audit accepts an optional directory containing known original firmware files.
It verifies both SHA-256 hashes, lengths and stock checksum before constructing
an analysis-only CODE image in memory. It prints evidence to stdout and does
not write any binary. The host codec has no serial dependency and cannot talk
to a real ECU. Its tests use synthetic samples only.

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

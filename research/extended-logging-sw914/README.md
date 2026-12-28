# SW914 Extended Logging — development research

**Milestone 1.0 RC36: the [read-only logger](logger-rc35/README.md) logs from the car with the unmodified firmware. An emulated 12-byte change would remove the need to separate the wake line after connecting ([RC36](V1.0_RC36_QUALIFICATION.md)); a private candidate image exists, not tested on the car. RC15 remains the unchanged private sync-only candidate.**
Target: Bosch 0 261 203 276 / BMW M43B16 / SW 1267357914 (SW914).
The objective is fast, read-only logging without breaking stock diagnostics,
eventually usable from a laptop or mobile logger using the existing K+DCAN
adapter's K-Line side. Native D-CAN and standard OBD-II compatibility are
separate later investigations, not features of this milestone.

**Do not use the candidate on a vehicle or running engine.** V0.5 builds a
32 KiB external EPROM bench candidate, without a live transport driver.
The verified 8 KiB internal ROM is an immutable reference. V0.6 introduces no new firmware image and does not open a physical COM port. See the
[firmware boundaries](../mapswitch-sw914/FIRMWARE_BOUNDARIES.md).

## Milestones

| Stage | Status | Evidence |
|---|---|---|
| 0.1 | Complete offline | [Serial and signal investigation](V0.1_RESEARCH.md), [static results](serial-audit.json), [host payload tests](test-results.json) |
| 0.2 | Complete offline prototype | [Handler and evidence](V0.2_DEVELOPMENT.md), [dispatcher audit](dispatcher-evidence-v02.json), [handler tests](handler-results-v02.json), [host block tests](host-block-results-v02.json) |
| 0.3 | Offline byte-session prototype complete; hardware gates open | [K+DCAN development](V0.3_KDCAN.md), [stock wake audit](wake-evidence-v03.json), [session results](kline-session-results-v03.json), [capture validation](kline-capture-results-v03.json) |
| 0.4 | Four offline wake profiles tested; physical gates remain open | [Wake prototypes and compact design](V0.4_KLINE_WAKE.md), [wake tests](wake-results-v04.json), [compact tests](compact-results-v04.json) |
| 0.5 | Physically sized, checksum-corrected candidate; bench only and hardware unvalidated | [Bench candidate](V0.5_BENCH.md), [results](bench-results-v05.json) |
| 0.6 | Windows portable logger; offline only | [Logger and adapter inventory](logger-v06/README.md), [tests](logger-v06/logger-results-v06.json) |
| 0.7 | USB preflight implemented; ECU hardware gates remain open | [Logger and USB preflight](logger-v07/README.md), [offline tests](logger-v07/logger-results-v07.json), [USB-only measurements](V0.7_USB_PREFLIGHT_2026-12-26.md) |
| 0.8 | Offline trace comparison implemented; hardware gates remain open | [Logger and comparison](logger-v08/README.md), [historical baseline](V0.8_ADS_HISTORICAL_BASELINE.md), [offline tests](logger-v08/logger-results-v08.json) |
| 0.9 | Virtual post-wake transport and timing/failure tests complete; hardware gates remain open | [Timing lab](logger-v09/README.md), [offline tests and model-only scenarios](logger-v09/logger-results-v09.json) |
| 1.0 RC1 | USB-only RX wait confirmed on owner adapter; physical ECU gates remain open | [Qualification and isolated RX tests](logger-v10rc/README.md), [offline results](logger-v10rc/logger-results-v10rc.json), [USB-only RX observations](V1.0_RC1_USB_RX_2026-12-26.md) |
| 1.0 RC2 | Offline dual-input wake audit; no programming image | [RC2 evidence and release gates](V1.0_RC2_WAKE_AUDIT.md), [results](wake-audit-results-rc2.json) |
| 1.0 RC3 | One-byte state, relocated in memory, cancellation gap identified; no programming image | [RC3 evidence and release gates](V1.0_RC3_WAKE_AUDIT.md), [results](wake-audit-results-rc3.json) |
| 1.0 RC4 | Scheduler cancellation tested offline; expanded XDATA audit; no programming image | [RC4 evidence and release gates](V1.0_RC4_WAKE_AUDIT.md), [results](wake-audit-results-rc4.json) |
| 1.0 RC5 | Exclusive logging layout; quarantine recovery and limited interrupt/dataflow audit; no programming image | [RC5 evidence and release gates](V1.0_RC5_WAKE_AUDIT.md), [results](wake-audit-results-rc5.json) |
| 1.0 RC6 | Additional ISR qualification and stack/RAM exclusion audit; no programming image | [RC6 qualification and release gates](V1.0_RC6_QUALIFICATION.md), [results](wake-audit-results-rc6.json) |
| 1.0 RC7 | Stock interrupt and context barrier trials; conditional RAM alias audit; no programming image | [RC7 qualification and release gates](V1.0_RC7_QUALIFICATION.md), [results](wake-audit-results-rc7.json) |
| 1.0 RC8 | Bounded startup and XDATA audits; optional global read-only diagnostic policy tested offline; no programming image | [RC8 qualification and release gates](V1.0_RC8_QUALIFICATION.md), [results](wake-audit-results-rc8.json) |
| 1.0 RC9 | Standalone K-only logical wake and zero-new-state model; offline tests only; no programming image | [RC9 qualification and limitations](V1.0_RC9_QUALIFICATION.md), [results](wake-audit-results-rc9.json) |
| 1.0 RC10 | Complex IRQ trials, decoder ownership and sampling-domain negative witness; unchanged RC9 model, no programming image | [RC10 qualification and limitations](V1.0_RC10_QUALIFICATION.md), [results](wake-audit-results-rc10.json) |
| 1.0 RC11 | Strict sampled-pattern decoder; private offline candidate verified, no public programming image | [RC11 qualification and limitations](V1.0_RC11_QUALIFICATION.md), [results](wake-audit-results-rc11.json), [file verifier](verify_rc11_offline.js) |
| 1.0 RC12 | Sync-only probe candidate; private 32 KiB image checked offline; hardware gates open | [RC12 qualification](V1.0_RC12_QUALIFICATION.md), [results](wake-audit-results-rc12.json), [file verifier](verify_rc12_offline.js) |
| 1.0 RC13 | Deferred diagnostic initialization; private 32 KiB candidate verified offline; hardware gates open | [RC13 qualification](V1.0_RC13_QUALIFICATION.md), [regression results](wake-audit-results-rc13.json), [deferred-init and synthetic timing results](deferred-results-rc13.json), [file verifier](verify_rc13_offline.js) |
| 1.0 RC14 | Bounded synthetic sampling envelope and counter guards; hardware gates open | [RC14 qualification](V1.0_RC14_QUALIFICATION.md), [regression](wake-audit-results-rc14.json), [timing](deferred-results-rc14.json), [bounds](bounds-results-rc14.json), [verifier](verify_rc14_offline.js) |
| 1.0 RC15 | Observed UART gap cancellation and original cadence evidence; hardware gates open | [RC15 qualification](V1.0_RC15_QUALIFICATION.md), [regression](wake-audit-results-rc15.json), [gap tests](gap-results-rc15.json), [cadence audit](cadence-results-rc15.json), [verifier](verify_rc15_offline.js) |
| 1.0 RC16 | Stock timing arithmetic; RC15 unchanged; offline documentation only | [RC16 qualification](V1.0_RC16_QUALIFICATION.md) |
| 1.0 RC17 | Shared event-latch loss and negative controls; offline documentation only | [RC17 qualification](V1.0_RC17_QUALIFICATION.md) |
| 1.0 RC18 | Independent timer/epoch investigation; offline documentation only | [RC18 qualification](V1.0_RC18_QUALIFICATION.md) |
| 1.0 RC19 | Virtual time-continuity guard; offline documentation only | [RC19 qualification](V1.0_RC19_QUALIFICATION.md) |
| 1.0 RC20 | Split CODE relocation experiment; offline documentation only | [RC20 qualification](V1.0_RC20_QUALIFICATION.md) |
| 1.0 RC21 | Shared trampolines, 643/702 arithmetic occupancy; offline documentation only | [RC21 qualification](V1.0_RC21_QUALIFICATION.md) |
| 1.0 RC22 | Isolated seven-byte response and additional CODE inventory; offline documentation only | [RC22 qualification](V1.0_RC22_QUALIFICATION.md) |
| 1.0 RC23 | Computed jump and fixed read-only admission model; offline documentation only | [RC23 qualification](V1.0_RC23_QUALIFICATION.md) |
| 1.0 RC24 | Virtual parser preflight and counter-bypass evidence; offline documentation only | [RC24 qualification](V1.0_RC24_QUALIFICATION.md) |
| 1.0 RC25 | Compact virtual predicate and raw-state provenance; offline documentation only | [RC25 qualification](V1.0_RC25_QUALIFICATION.md) |
| 1.0 RC26 | Call-aware CODE audit and raw-state arithmetic; offline documentation only | [RC26 qualification](V1.0_RC26_QUALIFICATION.md) |
| 1.0 RC27 | Conditional split-pointer evidence, virtual response staging and release gates; offline documentation only | [RC27 qualification](V1.0_RC27_QUALIFICATION.md) |
| 1.0 RC28 | Natural serial output path evidence and delayed-completion/transient-fault qualification; offline documentation only | [RC28 qualification](V1.0_RC28_QUALIFICATION.md) |
| 1.0 RC29 | Original countdown arithmetic, early RX extra-output witness and conditional abort test; offline documentation only | [RC29 qualification](V1.0_RC29_QUALIFICATION.md) |
| 1.0 RC30 | Early RX suppression, shared legacy behavior witness and 32-byte virtual external-CODE alternative; offline documentation only | [RC30 qualification](V1.0_RC30_QUALIFICATION.md) |
| 1.0 RC31 | In-memory external CODE placement, combined regression and session provenance negative witness; offline documentation only | [RC31 qualification](V1.0_RC31_QUALIFICATION.md) |
| 1.0 RC32 | Virtual active-session tag and lifecycle, stale-state/activation witnesses; offline documentation only | [RC32 qualification](V1.0_RC32_QUALIFICATION.md) |
| 1.0 RC33 | Exclusive sync-only path and independent logical-input sweep; offline documentation only | [RC33 qualification](V1.0_RC33_QUALIFICATION.md) |
| 1.0 RC34 | Offline finite-set IRAM analysis; 59 additional conditional exclusions and stock helper bank-alias witness | [RC34 qualification](V1.0_RC34_QUALIFICATION.md) |
| 1.0 RC35 | Register-bank provenance; stock-firmware wake over a joined K line and read-only logger; emulated only | [RC35 qualification](V1.0_RC35_QUALIFICATION.md), [logger](logger-rc35/README.md) |
| 1.0 RC36 | Wake decoder held off during a session; emulated only | [RC36 qualification](V1.0_RC36_QUALIFICATION.md) |
| K-Line Probe 0.1 | USB-only Windows host BREAK qualification; no ECU wake generator or live transport | [Probe README](kline-probe-v01/README.md), [offline analyzer results](kline-probe-v01/test-results.json) |
| K-Line Probe 0.2 | USB-only absolute-deadline host profile; Windows mock tests passed; physical transport locked | [Probe 0.2 README](kline-probe-v02/README.md) |
| 1.0 stable | Pending physical validation | Hardware tests of unmodified and experimental ECU, then vehicle validation |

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
node test_bench_v05.js
node test_wake_rc2.js
node test_wake_rc3.js
node test_wake_rc4.js
node test_wake_rc5.js
node test_wake_rc6.js
node test_wake_rc7.js
node test_wake_rc8.js
node test_wake_rc9.js
node test_wake_rc10.js
node test_wake_rc11.js
node test_wake_rc12.js
node test_wake_rc13.js
node test_rc13_deferred.js ../../firmware/sw914
node test_wake_rc14.js
node test_rc14_deferred.js ../../firmware/sw914
node test_rc14_bounds.js ../../firmware/sw914
node test_wake_rc15.js
node test_rc15_deferred.js ../../firmware/sw914
node test_rc15_bounds.js ../../firmware/sw914
node test_rc15_gaps.js ../../firmware/sw914
node audit_rc15_cadence.js ../../firmware/sw914
node audit_rc35_bank.js
node test_rc35_stock_line.js
```

The tests and audit accept an optional directory containing known original firmware files. The v0.5 builder requires an explicit bench-only invocation and a matching owner injector input; see its milestone page.
It verifies both SHA-256 hashes, lengths and stock checksum before constructing
an analysis-only CODE image in memory. It prints evidence to stdout and does
not write any binary. The v0.1–0.4 tests do not write binaries; the v0.5 builder is a separate explicit operation. The handler test models selected MCS-51 instructions,
including the original parser, memory-read and response paths; it is not a full
ECU emulator. The host codec has no serial dependency and cannot talk to a real
ECU. Its tests use synthetic samples only. The v0.3 host byte-session engine
requires an explicitly supplied backend and has no physical I/O implementation.
The capture analyzer is passive, accepts direction-tagged post-wake records,
and rejects unknown profiles. The Windows COM inventory helper opens no ports.

## Maintenance and integration

- Keep stock firmware, ADS logger and existing MapSwitch development unchanged. Retain original diagnostic compatibility where feasible; RC8 separately evaluates a logging-only policy at the owner's request, without removing engine-control protections. Neither model is authorized for physical use.
- Preserve raw values, evidence and unknown quality states, rather than inventing
  conversions or treating a diagnostic label as a verified signal.
- Owner priority is Extended Logging. RC5 uses part of a prior MapSwitch candidate reservation; do not combine this layout with [MapSwitch](../mapswitch-sw914/README.md). A combined patch would require a separate reallocation and validation.
- Retain the currently working physical ADS interface as a recovery/baseline
  instrument. USB-serial, K+DCAN and other interfaces need separate physical
  and protocol compatibility tests.
- Store only sanitized research and reproducible offline code here; keep private
  full diagnostic traces and unvalidated programming images out of the public tree.

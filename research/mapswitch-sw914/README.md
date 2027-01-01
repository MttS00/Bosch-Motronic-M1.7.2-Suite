# SW914 MapSwitch — development research

Target: BMW E36 M43B16, Bosch 0 261 203 276, external software 1267357914
(SW914; 32 KiB). **Current milestone: 0.16, compact staged menu and read-only code-room audit; no MapSwitch firmware release.**

**DO NOT PROGRAM AN ECU WITH THIS RESEARCH.** No modified EPROM BIN is
provided. The prototypes operate on analysis buffers, not on a vehicle.
Their synthetic selector bit and RAM locations are already used by the
original firmware. A physical implementation requires further validation.

## Status and documents

| Milestone | Document | Evidence |
|---|---|---|
| 0.1 | [Isolated dispatcher proof of concept](V0.1_POC.md) | [Results](results.json) |
| 0.2 | [Guarded hooks, shared calibration groups and menu](V0.2_DEVELOPMENT.md) | [Dispatcher](results-v02.json), [menu](menu-results-v02.json), [layout and host bridge](integration-results-v02.json), [static audit](audit-v02.json) |
| 0.3 / 0.3b | [Pointer-preserving dispatcher and experimental stock-block reuse](V0.3_DISPATCHER_AND_REUSE.md) | [Dispatcher](results-v03.json), [reuse](reuse-results-v03.json), [joint placement and static audit](audit-v03.json) |
| Control decision | [Accelerator-only, engine-off selection contract](CONTROL_CONTRACT.md) | Owner-approved requirement; physical signal qualification pending |
| 0.4 | [TPS and engine-off menu, stock signal paths](V0.4_TPS_CONTROL.md) | [Machine-code menu and bridge tests](menu-results-v04.json), [control signal audit](controls-audit-v04.json) |
| 0.5 | [Original pre-start TPS path and qualified-frame guard](V0.5_PRESTART_SIGNAL_GUARD.md) | [Stock fragment evidence](prestart-audit-v05.json), [frame guard tests](frame-guard-results-v05.json) |
| 0.6 | [Compact menu and stock state lifetime](V0.6_COMPACT_MENU_AND_LIFETIME.md) | [Compact core tests](menu-results-v06.json), [startup/lifetime audit](lifetime-audit-v06.json) |
| 0.7 | [Powered-session provenance and retention](V0.7_POWER_SESSION_RETENTION.md) | [XDATA/marker audit](retention-audit-v07.json), [host lifetime contract tests](session-contract-results-v07.json) |
| 0.8 | [Stock ADS capture preparation and RC36 coordination](V0.8_ADS_CAPTURE_AND_RC36.md) | [Synthetic analyzer tests](ads-analysis-test-results-v08.json), [RC36 interval audit](rc36-compatibility-v08.json) |
| 0.9 | [Vehicle K+DCAN capture and stock ADC04 model](V0.9_KDCAN_CAPTURE_AND_ADC04.md) | [Aggregate observations](kdcan-observations-v09.json), [CSV tests](kdcan-analysis-test-results-v09.json), [ADC04 model](stock-adc-model-results-v09.json) |
| 0.10 | [Experimental Windows/Android ADC04 host capture](V0.10_KDCAN_ADC04_LOGGER.md) | [Windows protocol tests](../extended-logging-sw914/mapswitch-logger-windows-results.json), [Android protocol tests](../extended-logging-sw914/mapswitch-logger-android-results.json) |
| 0.10 field evidence | [First on-car ADC04 capture](V0.10_FIELD_ADC04_20261229.md) | 36 complete rows; repeatable direct ADC04 excursion; explicit pedal markers and firmware gates pending |
| 0.10 marked field evidence | [Marked ADC04 capture](V0.10_FIELD_ADC04_MARKED.md) | 76 complete rows; pedal-state correlation supported; offline classifier candidates, firmware gates open |
| 0.11 | [ADC context and virtual return observer](V0.11_ADC_CONTEXT_AND_OBSERVER.md) | [CPU model tests](adc-observer-results-v11.json); autonomous later-wait producer and clock still open |
| 0.12 | [RC39 alignment and bounded ADC contract](V0.12_RC39_ALIGNMENT_AND_ADC_CONTRACT.md) | [RC39 interval audit](rc39-compatibility-v12.json), [logger cross-regressions](logger-alignment-results-v12.json), [observer replay](observer-rc39-results-v12.json), [producer model](adc-producer-results-v12.json) |
| 0.13 | [Real wait-context diagnostics, resource exclusions and passive phase discriminator](V0.13_WAIT_CONTEXT_AND_PASSIVE_SIGNATURE.md) | [Wait-context tests](wait-context-results-v13.json), [resource audit](resource-audit-results-v13.json), [passive logger](passive-signature-results-v13.json) |
| 0.14 | [Calibration ownership and RC40 reconciliation](V0.14_CALIBRATION_OWNERSHIP_AND_RC40.md) | [Cell-isolation/layout results](calibration-layout-results-v14.json), [RC40 logger regression](rc40-mapswitch-logger-results-v14.json) |
| 0.15 | [Staged selector and powered-session transaction](V0.15_STAGED_SELECTOR_AND_SESSION_TRANSACTION.md) | [Request-only menu and lifecycle results](session-bridge-results-v15.json) |
| 0.16 | [Branch compaction and code-room audit](V0.16_BRANCH_COMPACTION_AND_CODE_ROOM.md) | [Compact menu/lifecycle results](compact-menu-results-v16.json), [read-only room audit](room-audit-results-v16.json) |
| Next | [Hardware boundaries and integration gates](FIRMWARE_BOUNDARIES.md) | Pending bench evidence |

The original ECU ROM/EPROM files have not been modified. All experiments
use the [owner's verified firmware pair](../../firmware/sw914/):
the captured 8 KiB internal ROM and the original 32 KiB external EPROM.
The eventual programmable image is intended to be **only the external
32 KiB EPROM**, not the combined CODE reconstruction.

## Project direction

- Two selectable calibrations with independent main fuel/spark maps. V0.3 tests a pointer-preserving alternate dispatcher; optional v0.3b reuses four byte-identical stock map blocks, requiring dedicated XDF and ownership verification.
- Accelerator/TPS selection: hold to enter, short press to advance, hold
  to confirm. Owner-approved permanent restriction: ignition on, engine
  stopped, vehicle stationary. No switching at idle, during cranking or
  while driving. See the [control contract](CONTROL_CONTRACT.md); raw
  TPS correlation is supported by marked field evidence; independent RPM/motion, validity, freshness and internal cadence remain open.
- Preserve the original diagnostic services, original corrections
  and normal engine operation.
- Future XDF, diagnostics and the separate SW914X Extended Logging
  workstream must coordinate code caves, RAM, scheduler and checksums.
- No on-car test of MapSwitch or hardware compatibility claim until the release
  gates in the development notes are met.

## Run offline

Python 3.10+; no external dependencies; do not use `python -O`.
From this directory:

```sh
python mapswitch_poc.py
python sw914_audit.py
python mapswitch_v02.py
python menu_v02.py
python integration_v02.py
python mapswitch_v03.py
python mapswitch_reuse_v03.py
python audit_v03.py
python test_menu_v04.py
python audit_controls_v04.py
python audit_prestart_v05.py
python test_frame_guard_v05.py
python test_menu_v06.py
python audit_lifetime_v06.py
python audit_retention_v07.py
python test_session_contract_v07.py
```

The v0.16 compact menu and read-only CODE-room qualification runs with Python and Node.js: `python test_compact_menu_v16.py` and `python audit_room_v16.py`. The [partitioned alternative](V0.16_BRANCH_COMPACTION_AND_CODE_ROOM.md) uses shorter foreground tests. The 379-byte fragment fits arithmetically, but no real CODE/RAM ownership is established and no BIN is emitted.

The v0.15 staged menu/journal and RC40 lifecycle bridge runs with Python and Node.js: `python test_session_bridge_v15.py`. This host-only transaction does not allocate actual RAM, prove atomic stores or emit firmware.

The v0.14 cell/descriptor regression runs with Python and Node.js: `python test_calibration_layout_v14.py`. The [offline calibration ownership plan](V0.14_CALIBRATION_OWNERSHIP_AND_RC40.md) does not export an XDF or firmware image. The v0.13 field capture remains deferred.

The v0.13 offline tests are `node test_wait_context_v13.js`, `node audit_resources_v13.js` and `node test_passive_signature_v13.js <compiled-Windows-console-exe>`. The [passive RAM-only field discriminator](V0.13_WAIT_CONTEXT_AND_PASSIVE_SIGNATURE.md) uses the already working firmware/logger.

The v0.12 Node.js 18+ alignment/contract tests run separately: `node audit_rc39_v12.js`, `node test_observer_rc39_v12.js`, `node test_adc_producer_v12.js`. All are offline; no physical allocation or firmware output.

The v0.11 Node.js 18+ experiment runs separately: `node test_adc_observer_v11.js`. It uses original CODE, synthetic peripheral and preemption effects, and a virtual observer with no physical allocation.

The v0.9 Node.js 18+ utilities run separately: `node test_kdcan_v09.js`, `node analyze_kdcan_v09.js <private-log-directory>`, and `node test_stock_adc_v09.js`. The stock protocol CPU test uses the adjacent Extended Logging model; its ADC peripheral is synthetic.

The v0.8 Node.js 18+ capture utilities run separately: `node test_ads_v08.js`, `node audit_rc36_v08.js`, and `node analyze_ads_v08.js session.csv --trace session.csv.raw/ifh.trc`.

The loader uses the original BINs in `../../firmware/sw914/` when run
in the repository, or accepts the same two verified files beside the
scripts when run in a standalone research folder. It checks their exact
SHA-256 hashes and original checksum `C6A2`. No source firmware is
modified. Scripts write only the JSON research results listed above.
The MCS-51 subset model was developed for isolated routines and does not
simulate the ECU hardware, peripherals, interrupts or real-time scheduling.

## Maintenance

Preserve milestone evidence and label new observations as static,
isolated executable tests, or hardware measurements. Update this index
and the root release catalog as milestones are validated. Keep
unvalidated BINs and private raw diagnostic traces outside the public
source tree. A completed offline test is not a flash recommendation.

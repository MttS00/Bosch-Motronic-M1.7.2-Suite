# Changelog

## Experimental direct ADC04 MapSwitch capture (2026-12-29)

- Windows RC35 logger and Android 0.1.2: dedicated fixed ADC04 profile, exact reply validation, both raw RPM references and speed checked before the ADC query, separate direct raw/voltage and host timestamps, first-error stop without automatic retry. [Capture and model qualification](../mapswitch-sw914/V0.10_KDCAN_ADC04_LOGGER.md).
- 15 new and six legacy pipe scenarios per platform pass; Windows GUI/console and signed APK built. ADC04 physical capture still open; existing firmware and wake behavior unchanged.

## RC40 private candidate (2026-12-30)

- RC39 with the wake speed limit removed (`rc40_image.js`, `test_rc40.js`). Emulation only; not programmed ([details](SW914_WAKE_STUDY.md)).

## Wake speed limit study (2026-12-30)

- The 2000 rpm limit on the 5-baud wake is calibration byte `0x4457`. Raising it works in emulation; no candidate built, real behaviour at speed unverified ([study](SW914_WAKE_STUDY.md)).

## RC39 road test (2026-12-29, logged from the phone)

- 1,359 records over 7.5 min at 3.0/s without gaps: up to 96 km/h and 4,400 rpm, load up to 8.4 ms, coolant 35-78 C. Knock retard stayed 0 (105 records at load >= 6 ms; throttle never above 3.0 V, so not full throttle).
- The session ended while driving with a read timeout followed by a USB control failure on the phone. A second, stationary session (360 records) ended with a mid-frame stop and one unanswered wake before it was stopped by hand. Causes not established.

## INPA over K+DCAN prototype (2026-12-29)

- [EdiabasLib echo patch](inpa-kdcan/README.md) for concept 2; 21 read jobs pass on the emulated ECU. Not tried on the car.

## Unified logger profile (2026-12-29)

- **Unico RC39** replaces Battito: fast read with knock signals plus direct throttle reading while stopped (Android 0.1.6). No firmware change; emulated only.

## RC39 candidate and knock signals (2026-12-29)

- [Knock control signals](SW914_KNOCK.md) identified; RC39 adds them to the fast read; loggers gain the **Battito RC39** profile. Emulated only.

## RC38 candidate (2026-12-29)

- [RC38](V1.2_RC38_QUALIFICATION.md): RC37 had no timeout in the fast read state and could stay deaf after a fault; fixed and emulated. Road drive with RC37: one disconnection, cause not established.

## RC37 first car test (2026-12-29)

- Stationary engine: no drop with the selector joined, fast read 3.97 records/s. One dip to 400 rpm after revs, attributed by the owner to a known engine fault.

## RC37 candidate (2026-12-29)

- [RC37](V1.1_RC37_QUALIFICATION.md): RC36 plus a fast read of 19 signals from the main loop (title `0x42`), no interrupt, stack or external RAM changes. Private candidate, emulated only.
- Loggers: **Rapido RC37** profile (Android 0.1.4). [Car test sheet](PROVA_RC37.md) (Italian).

## Wake timing on retries (2026-12-29)

- Both loggers rotate the 5-baud bit duration (200, 210, 190 ms) after failed wakes (Android 0.1.3). Emulated only.

## Wake failure study (2026-12-29)

- [Study](SW914_WAKE_STUDY.md): an abandoned session does not block a new wake (emulated); the wake decoder accepts only 19-21 samples per bit.

## Car test and 12-byte read limit (2026-12-29)

- First car test of the signals: [results](SW914_LIVE_SIGNALS.md). Reads longer than 13 bytes collide with engine RAM when running; limit is now 12 (PC logger and Android 0.1.1).

## Android logger 0.1.0 (2026-12-29)

- [Android logger](logger-android/README.md): Java port of the protocol, tested against the emulated ECU; APK builds; not yet run on a phone or in the car.

## Fast stream prototype (2026-12-28)

- [Emulated prototype](SW914_FAST_STREAM.md) of a continuous signal reply sent from the serial interrupt. No BIN; stack and interrupt timing still open.

## Priority reading (2026-12-28)

- The complete profile reads the fast block every sample and one slow block in rotation (about 2.7 times fewer bytes per sample in the emulated run). Not timed on the car.

## Signal table and logger profiles (2026-12-28)

- The stock read service also reaches external RAM; the BMW test file's signal table gives idle air, lambda integrator, adaptations, air mass and speed addresses.
- Logger profiles (fast, complete, full RAM), test step marker, and a [car test sheet](PROVE_IN_AUTO.md) (Italian). Emulated only.

## Live signals (2026-12-28)

- Throttle, oxygen sensor, injection time and fuel trim addresses identified from the firmware and added to the logger and viewer; [evidence and car checks](SW914_LIVE_SIGNALS.md). Not yet verified on the car.

## Logger window and viewer (2026-12-28)

- `SW914-Logger.exe`: double-click version of the K-Line logger with a K+DCAN / ADS selector.
- The Log Viewer opens K-Line logger CSV files.

## RC36 (2026-12-28)

- In-memory model that holds off the wake decoder while a diagnostic session is open (stub at `41C0`), so the cable selector would not need to move. A private candidate image was built from the injector-corrected base and checked in emulation only.

## 2026-12-28 — SW914 Extended Logging 1.0 RC35 offline qualification

- Register-bank analysis: the four unresolved copy contexts and the store at 068A are reached with bank 0 only; indirect writers are now 131 excluded / 80 unresolved (conditional).
- Emulation shows the unmodified firmware accepts the 5-baud wake and serves RAM reads over a joined K line, provided the join is opened after the session starts; leaving it joined lets the wake decoder reset the session.
- New read-only K-Line logger for the stock protocol, tested against the emulated firmware only. No firmware image.
- Cable bench checks by the owner, car disconnected: K pull-up present, static BREAK passes, 256/256 bytes echoed at 9600 baud. No ECU test at that point.
- First car sessions: stock firmware answered the logger through the K+DCAN cable and the original ADS adapter. All samples were taken without evidence of a running engine.
- A session opened with the engine stopped dropped at engine start. The logger now saves the last exchanged bytes to a `.trace.txt` file after every drop.
- First data with the engine running through the stock protocol; sessions are still short and drop repeatedly. Battery scaling from the job file is wrong on this car.
- Logger tolerates disturbed local echoes, which caused six of nine session drops in the second running-engine run; tested in emulation only.
- First stable running-engine session on the car (about two minutes, five tolerated echoes). Battery calibrated at one point (0.0678 V per count); new `rpm_wide` column from `3B`.

## 2026-12-28 — SW914 Extended Logging 1.0 RC34 offline qualification

- Finite-set IRAM analysis conditionally excludes 130 of 211 known decoded indirect writer sites from byte 0x29, versus 71 previously; 81 remain unresolved.
- Cross-checked exact-set controls in 5,120 isolated CPU trials and 53 newly excluded sites in 304 isolated executions.
- Stock copy-helper seeded bank-alias witness identifies four unresolved calling contexts for RC35; no real-state reachability claim.
- RC15 binary and physical release gates unchanged.

## 2026-12-28 — SW914 Extended Logging 1.0 RC33 offline qualification

- Re-evaluated the existing RC31 exclusive sync-only model without the RC32 persistent tag. Known direct CFG activation has only the K-wake success edge; 140 unresolved indirect IRAM writers, unknown computed flow and stack/IRQ constraints prevent a physical provenance claim.
- Executed 1,024 independent K/legacy logical-input combinations (258 complete modeled sync sessions, 766 inactive/silent outcomes), 255 nonzero raw-state seeds, eight direct-cleanup recovery cuts and 16 repeated wakes. Synthetic imported raw-zero active legacy state remains a negative control.
- Exclusive policy avoids the 79-byte RC32 experimental addition, retaining 675/702 nominated arithmetic occupancy. No new firmware image, CODE allocation, or RAM; RC15 and injector correction unchanged.

## 2026-12-28 — SW914 Extended Logging 1.0 RC32 offline qualification

- Evaluated a virtual active-session label using the existing wake cache. Normal sync/close and restart, all 256 modeled key responses, all 256 active tag seeds and 128 isolated stamp ABI checks passed their expected outcomes.
- Direct stock cleanup can leave a stale marker, blocking a fresh wake until cache reset; a seeded intermediate legacy activation with stale marker can pass the gate before stock resets it. The label is not proven independent session provenance.
- Conservative wrappers cost 79 bytes before placement, 52 over the prior arithmetic remainder. No new persistent address or CODE placement; internal ROM, RC15 and injector correction unchanged.

## 2026-12-28 — SW914 Extended Logging 1.0 RC31 offline qualification

- Verified 16 possible starts for the 32-byte external routine within the nominated 47-byte interval; combined in-memory occupancy 675/702, with 27 arithmetic remainder. No bounded literal/conditional MOVC overlap, but computed references and physical ownership remain unresolved.
- Re-ran 1,536 early-RX scenarios after relocation plus full RC21 timing, overflow, sync and cache lifecycle regressions. Internal ROM unchanged, stock checksum model deliberately rejects the experimental image.
- A synthetic raw-zero clone of legacy-wake state can enter the selected sync path; independent session provenance is not established. RC15 file and injector correction unchanged.

## 2026-12-28 — SW914 Extended Logging 1.0 RC30 offline qualification

- Evaluated the stock early RX cleanup reuse and a 32-byte virtual external-CODE equivalent preserving all internal ROM bytes. Each passed 3,072 alternate fault scenarios across two CPU models, including all-byte, repeated-event, instruction-edge and delayed-completion checks.
- The zero-size shared-tail alternative is inside internal ROM and not deployable by EPROM. The external alternative is unallocated and still uses a shared dispatcher branch; nominal legacy identification matched but early RI changed shared behavior.
- Exact physical echo provenance, ownership, timing and release gates remain open. No programming image generated; RC15 and injector correction unchanged.

## 2026-12-28 — SW914 Extended Logging 1.0 RC29 offline qualification

- Verified the original countdown helper in 327,680 one-step cases and 64 full sequences. The natural sync-only model writes at scheduler calls 20, 22 and 23, without measured time or wire completion evidence.
- 414 RX/TX flag scenarios across two models identified an additional SBUF write under early RI injection. Separate all-byte sweeps verified the conditional cache-value output in 2,048 cases; an offline cleanup-interception experiment suppressed it in the same 2,048 seeded cases.
- The interception is not a proposed deployed patch; legitimate echo, actual UART behavior, runtime state and physical ownership remain unresolved. RC15 image and injector correction unchanged.

## 2026-12-28 — SW914 Extended Logging 1.0 RC28 offline qualification

- Distinguished the three natural SBUF output paths: AC after the scheduler is 0, 0, 1 respectively; not physical TX-idle evidence.
- Executed 156 delayed-completion and fault scenarios across two offline models. Transient invalidation can be forgotten when artificially pending early paths resume; persistent faults close after modeled completion. 102 fresh-wake checks passed.
- Evaluated 6,912 abstract sticky-cancellation cases; no firmware implementation or persistent allocation. RC15 image, injector correction and physical release restrictions unchanged.

## 2026-12-28 — SW914 Extended Logging 1.0 RC27 offline qualification

- Additional 24 MOVC sites conditionally bounded on the cached table pointer; 83/487 remain bounded without this new hypothesis. No allocation of the 457-byte region.
- Composed the isolated virtual preflight, conservative raw serial-enable guard, diagnostic state transition and fixed seven-byte response builder: 163 bytes total before full integration; 5,896 test cases passed, with 1,967 expected stages and 3,929 expected rejects.
- The model stops before the stock save/TX scheduler; stock nominal context remains rejected, and raw zero is not an engine-off proof. Physical transport, memory ownership, complete session lifecycle and execution safety remain release gates. RC15 image and injector correction unchanged.

## 2026-12-28 — SW914 Extended Logging 1.0 RC26 offline qualification

- Added conditional call-aware DPTR summaries: 79 preserving targets, 65 balanced but clobbering and 93 unresolved. Bounded MOVC sites increased from 61 to 83 of 487, without observed candidate overlap. The 457-byte region remains unallocated.
- Tested the original raw-state comparator on all 65,536 pairs and modeled 2,064 selected nonzero arithmetic interval seeds. Demonstrated raw-zero outputs and a related threshold flag that is not an independent engine-off witness.
- No new firmware, hardware access or vehicle-use authorization. RC15 image and injector correction unchanged.

## 2026-12-28 — SW914 Extended Logging 1.0 RC16–RC25 offline qualification

- Added documentation for all ten milestones, from stock timing and shared event-latch analysis through the virtual preflight, without publishing private EPROM images.
- RC21 shared trampoline layout uses 643/702 nominated bytes in the offline model; additional 457-byte candidate remains unallocated.
- RC24 found a counter-bypass mode in the original parser; RC25 shrinks the isolated predicate from 114 to 107 bytes with unchanged checks. 8,332 comparisons (16,664 emulator executions) completed, including combined fault tests.
- Identified direct raw 3B writers and constant overrides; zero is not a verified engine-off signal. Physical K+DCAN, memory ownership, integrated logging, and vehicle-use gates remain open. RC15 image and injector correction unchanged.

## 2026-12-28 — SW914 Extended Logging 1.0 RC15 offline sync-only candidate

- Cancel observed pending UART TX interruptions during partial wake reception in the qualified logical context. Reproduced the RC14 discontinuity witness and verified fresh-wake recovery.
- Identified two stock decoder callers and a one-bit timer latch; seeded ISR tests do not establish physical sampling cadence or whole-ECU timing.
- Private 32 KiB model-checked image; no public binary or vehicle-use authorization.

## 2026-12-28 — SW914 Extended Logging 1.0 RC14 offline sync-only candidate

- Derived a bounded logical sampling envelope from hypothetical timing scenarios and added pre-increment counter bounds.
- Reproduced scheduler, interrupt, malformed-pattern and synthetic sample tests; no physical probability or compatibility claim.
- Private 32 KiB model-checked image; injector correction retained. No public binary or vehicle-use authorization.

## 2026-12-28 — SW914 Extended Logging 1.0 RC13 offline sync-only candidate

- Deferred diagnostic initialization until complete logical wake recognition; pending serial TX guards wake entry. The scheduler and parser remain restricted to sync/key output; no service or logging session is enabled.
- Reproduced inherited regression and focused malformed-pattern tests; synthetic timing sweep completed with both accepted and rejected scenarios, not a physical timing validation.
- Private 32 KiB candidate verified against the calibrated base and stock checksum; injector correction unchanged. No public binary, private measurements, or vehicle-use authorization.

## 2026-12-28 — SW914 MapSwitch 0.7 powered-session retention research

- Executed 65,536 original marker-pair, 256 counter and 256 conditional-clear test cases; demonstrated identical logical observations from synthetic histories with identical marker bytes. No physical power-cycle provenance inferred.
- Expanded RC8 partial XDATA constraints and startup writes. The 196 wholly unknown MOVX sites prohibit positive storage qualification; no new physical address claimed.
- Added separate host-only active session/temporary menu contract: 2,304 initialization cases, 73,728 confirmation cases and 508 invalid codeword mutations; unknown origin cannot write a selector. No programming image or real ECU adapter.

## 2026-12-27 — SW914 MapSwitch 0.6 compact state and lifetime (reproduced 2026-12-28)

- Reduced synthetic persistent menu state from eight to five bytes; classified TPS zone moves to the host producer, with unchanged input width and isolated stack scratch. Actual 402-byte isolated machine-code core fits the candidate interval; +11 CODE bytes relative to v0.4.
- Verified 221,834 model comparisons, 456 invalid packed encodings, 254 invalid active values, 261 confirmation faults, 144 host-bridged dispatch cases and five host-frame recovery cases.
- Traced software reset-vector jumps, two bounded wait restart paths, whole-IRAM self-tests and stock diagnostic countdown reload. Powered-session active selector lifetime, real cadence, physical storage, combined RC12 integration and programmable image remain unqualified.

## 2026-12-27 — SW914 MapSwitch 0.5 pre-start evidence

- Traced the original pre-start ADC04 sampling and raw B0 threshold, separate from the normal IRAM39 cache. Verified 512 isolated original caller comparisons.
- Verified bit2D latch, stock wait service, gated speed-counter and reset-clear behavior (1,024, 512, 65,536 and 1 cases respectively). Zero diagnostic values and one-bit latch timing remain insufficient to qualify stationary engine-off selection.
- Added a host-only qualified-frame guard with two successful gestures and 29 last-confirmation fault/recovery traces through the existing v0.4 machine-code menu. No new resident code, validated physical scheduler, RAM assignment or programmable image.

## 2026-12-27 — SW914 MapSwitch 0.4 offline TPS development

- Added a 391-byte isolated MCS-51 accelerator menu with distinct fresh engine/vehicle/crank inputs, consecutive observation check, release qualification, absolute timeout and no active-slot write on abort; 169,017 model comparisons, 2,048 final-confirmation matrix cases and 144 host-bridged dispatcher cases.
- Traced ADC diagnostic index 04 and normal ADC acquisitions to candidate IRAM39; confirmed upper IRAM A4 diagnostic read and stock counter-derived producer in isolated caller tests. Physical signal identities, freshness and scale remain unverified.
- Verified in-memory v0.3b candidate layout compatibility with the earlier RC12 sync-only probe intervals. No real RAM or scheduler allocation, combined build, XDF, or programmable image is released.

## 2026-12-27 — SW914 MapSwitch control decision

- Owner approved accelerator/TPS instead of brake pedal, with selection strictly limited to ignition on, engine stopped and vehicle stationary. Documented a fail-closed input contract and next stock diagnostic capture; no firmware or test evidence was modified.

## 2026-12-27 — SW914 MapSwitch 0.3 / 0.3b offline research

- Replaced the temporary shared-pointer wrapper with an isolated dispatcher prefix and verified 12,288 equivalent comparisons, zero observed direct pointer writes and unchanged isolated stack peak.
- Tested optional reuse of four byte-identical original calibration blocks, recovering 496 candidate CODE bytes; recorded mutation isolation, changed pointer relationships and dedicated XDF requirement.
- Added vector-context, unresolved indirect jump, input/RAM and joint RC5/RC12 candidate-placement audit. No physical input, RAM allocation, combined build, or programmable image is released.

## 2026-12-26 — ROM reader and logger version audit

- Confirmed that ROM Reader v1.3 English and ADS Logger v1.2 Raw are already published, including the raw CSV decoder and existing English adaptation.
- Confirmed that the experimental Extended Logging 0.9 source and offline timing results are already present.
- Updated the release index, inventory and root README to show the current components and their separate validation status.
- Recorded archive/source comparison evidence and refreshed the manifest to include the existing Extended Logging 0.7/0.8/0.9 files. Application code was not changed.

## 2026-12-26 — SW914 Extended Logging 0.6 Windows logger

- Added a portable Windows WinForms logger with non-opening adapter inventory and candidate serial profile export; registry-ID fallback omits unique USB instance identifiers.
- Added a read-only C# post-wake host session over synthetic replay with explicit echo policy, abort on mismatch, strict directional trace analysis, raw seven-channel replay, CSV export and legacy ADS log import.
- Verified 121 model-derived records, two echo behaviours, 11,225 logical wire events, 561 invalid cases and a Windows UI smoke test. Existing owner ADS CSV was tested locally; no private data is published.
- No physical port opening, wake transmission, ECU access, updated BIN or measured hardware compatibility is released. Retain the proven D3761FA calibration on the vehicle.

## 2026-12-26 — SW914 Extended Logging 0.5 bench candidate

- Constructed the first 32 KiB checksum-corrected external EPROM candidate from the exact owner-tested D3761FA injector calibration (eight 62h scalars; stock battery offset curve retained).
- Relocated a 152-byte RXD-only wrapper and global read-only stock-RAM guard into two conservative candidate runs, without new persistent RAM. Full ADS coexistence and the physical transport are deferred.
- Executed the stock checksum routine on the relocated candidate (751Ah), tested corruption rejection and 256 full-session compact snapshots, and reproduced all ten earlier offline test outputs exactly.
- Owner bench-only BIN is private; no vehicle operation, measured cable compatibility or live driver is claimed.

## 2026-12-26 — SW914 Extended Logging 0.4 K-Line wake prototypes

- Implemented and tested three virtual wake approaches; prioritize the sampled candidate RXD path which reuses the original slow-word decoder and gives legacy ADS wake priority.
- Added a provenance-aware read-only dispatch guard and compact stock RAM acquisition alternative, with 371 modeled bytes across a 384-byte unallocated candidate set.
- Verified 768 extended and 256 compact synthetic snapshots, exhaustive service-title and bounded-window checks, exact legacy trace comparisons and identical v0.1–0.3 regression results.
- No physical allocation, modified BIN, measured timing, cable validation, or live driver is released.

## 2026-12-26 — SW914 Extended Logging 0.3 K+DCAN target

- Identified and emulated the original stable-sample wake decoder, synchronization, five identification blocks, and byte-complement exchanges using the stock scheduler.
- Added the driver-neutral host session engine with explicit echo policy, timeout/abort behavior, strict counters, passive capture analyzer and read-only Windows COM inventory.
- Verified 512 repeated experimental snapshots, 34 exact stock trace equivalences and all v0.2 regression results. Physical K-Line wake, framing, timing and adapter compatibility remain unverified.
- No new firmware image, live serial driver or OBD-II/D-CAN compatibility is released.

## 2026-12-25 — SW914 Extended Logging 0.2 offline handler

- Traced the original diagnostic parser, dispatch and response paths; added a guarded experimental application handler and strict host block codec.
- Added reproducible MCS-51 subset tests covering the original parser, fallback, memory reads, shared response tail and repeated modeled sessions; optimized the CRC implementation.
- Investigated the adjacent high-range engine-speed raw byte and a contiguous 220-byte candidate module layout, retaining unresolved table, stack and scheduler risks.
- All testing is offline. No modified BIN, on-wire service assignment, live transport, measured logging rate or OBD-II compatibility is claimed.

## 2026-12-25 — SW914 Extended Logging 0.1 research

- Added a dedicated research section with hash-locked serial-vector and candidate raw-signal static audit.
- Identified the seven-instruction serial interrupt path and documented why the external trampoline is not yet a logging command hook.
- Recorded FF-run conflicts with MapSwitch, unresolved data references, and raw signal verification gates.
- Added a transport-independent synthetic snapshot codec with 1,038 passing offline tests. No ECU access, modified EPROM, measured logging rate or OBD-II compatibility is claimed.

## 2026-12-25 — SW914 Map Switching research

- Added a dedicated research section preserving v0.1 and v0.2 notes, original project test sources and reproducible offline evidence.
- Documented four distinct calibration blocks across 16 main stock header associations, two guarded external call-site experiments, and the 200-byte synthetic pedal-menu routine.
- Recorded 12,288 dispatcher equivalence comparisons, 103,739 menu tick comparisons and the memory/physical-input/interrupt blockers.
- Clarified that the intended eventual programming artifact is the external 32 KiB EPROM only; the captured internal ROM remains read-only. No modified BIN, hardware test or road-ready release is claimed.

## 2026-12-06 — Public documentation and source updates

- Added an index for existing ADS documentation and a catalog of current tools.
- Added Logger v1.2 Raw, Log Viewer v1.0, INPA capture v1.2 and portable v1.5 wrapper sources.
- Added ROM Research v1.3, the additional scaling notes, and SW914 TunerPro TEST v12 with its raw-reference XDF.
- Regenerated the root file manifest from Git blob bytes, excluding the manifest itself.

## Documentation/source package 1.0.1 — 2026-12-05

- Added ADS reader v1.3 with English console messages, errors, comments, launcher text and output filenames.
- Changed the explicit start confirmation from `LEGGI` to `READ`.
- Added a self-contained English reader guide and migration instructions.
- Updated current setup instructions; preserved historical capture evidence and XDF v9.
- Confirmed unchanged C# executable structure outside strings/comments. No new Windows or ECU execution is claimed.

## Documentation/source package 1.0.0 — 2026-12-05

- Organized the verified ADS reader v1.2, patch recipe, original XDF v9 and earlier Python receiver v0.5.
- Recorded failed adapter/PRG/runtime experiments and successful physical extraction.
- Verified two identical 8192-byte reads and final BIN hash.
- Measured internal SUM16 B51F and independently confirmed the original SW914 checksum C6A2.
- Added English setup, Git, provenance, limits and validation documentation.
- Added offline verification tools, tests and a future CI workflow.
- Separated original runtime/firmware/private evidence from the source tree.

## Historical component versions

| Component | Identifier | Outcome |
|---|---|---|
| Python receiver development | 0.1–0.5 | Synthetic receiver/core tests and raw serial exploration |
| Raw XDF research | v6–v9 in prior work; v9 snapshot included | Raw structures/addresses and selected external-code research |
| Checksum plugin | 1.1.0 | SW914 profile and checksum-window support |
| ADS DLL test | v1 | Two-byte fallback patch; communication succeeds |
| Automatic ADS reader | v1 | PowerShell path failure |
| Automatic ADS reader | v1.1 | Older PowerShell Out-File parameter failure |
| Automatic ADS reader | v1.2 | Native .NET console entry point; two full reads succeed |

This release is documentation and preservation, not a new calibration or new XDF revision.

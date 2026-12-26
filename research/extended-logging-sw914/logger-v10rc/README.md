# SW914 Extended Logging 1.0 RC1 - transport qualification

**Release candidate: ECU transport remains locked.** Target Bosch Motronic M1.7.2 / 0261203276 / SW914 / M43B16. In addition to the v0.9 timing lab, this release implements an isolated USB host RX wait diagnostic and an offline qualification dossier. No new firmware is produced.

## Isolated USB host RX wait

Use the unsigned portable Windows EXE (.NET Framework 4.8). Physically disconnect the adapter from the vehicle, including any BMW 20-pin adapter. Leave USB connected only. In **Test USB FTDI**, choose **Rileva FTDI**, select the currently correlated FT232R COM, confirm disconnection and choose **Test attese RX**. Choose the selector position only as a visual reference; it does not change any wiring. The original open/close button remains available.

The existing FTDI eligibility checks and fresh re-enumeration before each opening remain mandatory. The added test requests 9600 and 10400 baud, 8N1 as host-only settings. After opening and checking for pending data, it requests three sequential RX timeouts of 20, 50 and 100 ms each at each baud. Stopwatch measures wall-clock host duration of each read. A timeout is a recorded API outcome, not proof the requested duration is exact. Unexpected pending data or a returned byte ends the probe without further reads; byte values are not stored. Error or incomplete test aborts the remaining steps. Port closes in finally; no TX API is invoked. Actual driver behavior, cancellation latency and hardware behavior still require measurement. Driver opening may alter control line states even with DTR/RTS requested false. Never use with the OBD plug connected to the vehicle. No registry or driver setting is changed, and no ECU/wire timing claim is made. Read timeouts are host API settings, not hard physical deadlines.

The new JSON report preserves the previous schema and adds isolation confirmation, zero host TX count, RX wait requested and per-step outcomes/durations. The earlier v0.7-0.9 report format remains accepted for its historical USB-opening evidence only. The previous owner USB report was separately checked against the new importer; it was accepted without being used as current evidence or published as raw data.

## Qualification dossier

Open **Qualifica 1.0**. Import a legacy/new isolated USB report or use the latest result from this app; import a normalized capture JSON, or load the clearly synthetic included demo. Export a sanitized dossier JSON with status, counts and timing statistics. An imported file is unverified evidence, even if structurally valid. Unknown values are not promoted to confirmed results. The historical successful native ADS IDENT and failed Prolific path remain distinct historical summaries. Actual IFH text logs can still be imported in the v0.8 comparison page.

### Normalized capture format

Use existing SW914 normalized JSON: source = synthetic or physical; unit = model_tick or us (physical requires us); echoRemoved = true; events = array of {t, dir, byte}, integer timestamp and byte 0..255, dir = ecu or host. The direction must have been established by the capture source; neither echo nor ambiguous host summaries are automatically relabeled. Up to 16 MiB and 100,000 events, nonnegative nondecreasing timestamps, strict complete stock post-wake structure. The optional fields timestamp_origin (wire_byte_end, host_monotonic, unknown), interface (k+dcan, ads_native, ads_usb, other, unknown), baud (integer), framing (8N1) describe the source; they are declarations, not authentication. A full valid post-wake IDENT only is not a measured live logger.

For timestamp origin declared wire_byte_end with 8N1 and a declared baud, the parser checks zero intervals and intervals shorter than 95% of the nominal character duration as a sanity bound. The 5% tolerance is an implementation choice, not a measured Motronic tolerance. No physical verdict is based on this check. Timing summary P95 and maximum for complements sent by PC and by ECU use timestamp differences in imported microseconds, not an instrument of this app; model_tick is not converted into physical milliseconds. Corrected an inversion in the v0.9 and earlier complementary-byte sender labels (PC/ECU). A dedicated fixture gives host/ECU 5/2 ms to verify the corrected direction. The compact mean duration in this dossier is start-to-end within the capture, not the virtual full-session timing lab metric.

Every dossier keeps ECU transport BLOCKED. The dossier cannot enable transmission or certify wake, selector topology, electrical levels, K+DCAN compatibility, or firmware safety. No physical IByteTransport backend or wake generator is included.

## Reproduce

Run Build-Logger.ps1 with Node.js, the Windows .NET Framework C# compiler, and StockDirectory containing the verified stock external EPROM/internal ROM files. The generated synthetic demo is embedded. The results file logger-results-v10rc.json records 26 new qualification and RX test-double checks, 33 timing checks, 23 IFH checks, previous USB gating tests and 561 rejected invalid captures. System tests use fake RX delegates; no actual new FTDI RX test or vehicle test was performed during this build. GUI replay/render smoke test runs offline, including the seventh tab. The owner USB legacy report acceptance was verified separately using the private report; the reproducible default build does not depend on it.

## Remaining hardware gates

The next stage requires independently establishing the electrical paths and wake behavior on the target, obtaining a known-good reference with unambiguous direction/framing/echo, and comparing real adapter timing. Keep the existing injector-adjusted D3761FA EPROM and internal ROM unchanged. The v0.5 bench-only BIN must not be used on the vehicle. No physical commands and no claim of fully functional K+DCAN logging.

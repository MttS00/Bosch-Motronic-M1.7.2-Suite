# SW914 Extended Logging 0.9 - virtual K-Line timing lab

Target unchanged: Bosch Motronic M1.7.2 / 0261203276 / SW914 / M43B16. Host-side transport development with no ECU connection and no new firmware. Retains the five existing tabs, including [v0.8 IFH comparison](../logger-v08/README.md) and [v0.7 isolated FTDI preflight](../logger-v07/README.md).

## Using the timing lab

Extract the portable Windows ZIP; run unsigned SW914-Logger-0.9.exe (.NET Framework 4.8). Open **Timing K-Line**. No cable is needed.

- **Confronta 5 scenari** runs five fixed scenarios with their own defaults, independent of the current controls.
- **Simula profilo** uses the displayed settings, loaded from a preset and individually editable. Hypothetical 9600 or 10400 baud with 8N1 framing, host TX submission delay, RX delivery delay, ECU interbyte gap, local echo presence/delay, deterministic additional TX jitter every fourth write, operation timeout, and assumed host response bound. All delays are integer milliseconds.
- Fault injection: missing first RX, wrong local echo, wrong first block counter, missing RX in the last compact sample. The existing byte-level session validates RX, echo, complements, block length, counter, service and terminator. Only complete sample payloads count; failure aborts the virtual backend, and a failed session refuses subsequent sample requests without consuming more bytes. No automatic retries.
- Select a result to inspect failure stage, virtual time, read/write/echo counts and selected assumptions. Export JSON includes the exact profile, metrics, and explicit non-measured provenance.

## Timing semantics

The new driver-neutral backend implements the existing IByteTransport interface using a monotonic virtual microsecond clock and the **sequence** (not timestamps) of the stock synthetic post-wake demo. Each wire byte occupies ceil(10,000,000 / baud) microseconds. The virtual ECU gap starts at previous wire completion and RX delivery adds an independent host delay; local echo is an observation of an already counted host byte, not another wire byte. Host TX completion includes submission delay, periodic extra jitter and serialization. A read may receive an already buffered virtual byte. An echo that could arrive at or after the next remote byte is considered ambiguous and is rejected rather than relabelled. Waits are bounded per operation, and timeout does not consume the expected byte.

The hypothetical response limit is measured from the preceding virtual ECU byte completion to the candidate host byte completion. If exceeded, the candidate is rejected before recording a virtual transmission; the attempted turnaround is included in max/P95 and identified in the JSON. It is an assumption, not an ECU specification, a measured threshold or an adapter setting. No actual ECU scheduling, oscillator tolerance, K-Line electrical behavior, wake, USB packetization, FTDI latency timer behavior, OS scheduling, or device-specific buffer behavior is modeled. The character framing and all scenario delays are deliberately hypothetical. A Windows LatencyTimer value does not imply a constant RX delay. 10400 baud is an experimental comparison, not a supported/verified ECU rate.

Model-only compact Hz is 1000 / mean completed compact sample milliseconds. It excludes IDENT, the initial pair, and incomplete samples; actual acquisition performance is unknown. The reported historical times in [v0.8](../V0.8_ADS_HISTORICAL_BASELINE.md) remain separate host-side observations, not inputs treated as measured wire timings.

## Offline verification

Build with Build-Logger.ps1 on Windows, Node.js and the .NET Framework compiler. Supply StockDirectory containing the verified stock ROM/EPROM if not in firmware/sw914. See logger-results-v09.json: 33 new timing checks, 23 IFH checks, previous byte/session regressions and USB isolation gates. The synthetic replay has 11,225 wire-byte events, 121 complete samples (120 compact), and 975 validated blocks. 561 invalid capture cases rejected by pre-existing tests. GUI/replay/render smoke test completed on Windows.

The five default scenarios are recorded in the results JSON. With 30 ms *assumed* host response limit, low delays, 16 ms RX delivery and 20 ms periodic jitter individually complete; combined delay/jitter exceeds the hypothetical limit; delayed local echo causes ordering ambiguity. These are sensitivity tests, not predictions of real tolerances or a diagnosis of the Prolific failure.

## Hardware progression

No physical byte read/write backend is compiled. Existing FTDI enumeration and isolated open/close preflight are unchanged, require physical OBD disconnection and send no bytes. Do not enable a hardware backend merely by selecting a timing profile. To progress toward 1.0, first independently identify K and legacy wake paths and selector topology, then obtain a safely isolated stock reference capture/measurement establishing actual serial format, wake mechanism, echo and byte/turnaround timing before designing the real adapter transport. Compare against successful known-good ADS; retain MCU/internal ROM and existing injector-adjusted D3761FA EPROM unchanged. The v0.5 BIN remains bench-only. No claim of K+DCAN, ADS, D-CAN or generic OBD compatibility.

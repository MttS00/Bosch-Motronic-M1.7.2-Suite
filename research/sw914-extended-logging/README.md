# SW914 Extended Logging — phase 0.1: communication reverse engineering

**Status: static research only. No patch, modified BIN, ECU programming or hardware execution.**

Target: Bosch Motronic M1.7.2, Bosch 0261203276, SW914 (1267357914), BMW M43B16.
Goal: a read-only, efficient logging transport on the existing diagnostic electrical interface, with eventual K+DCAN, TunerPro RT and Android clients. The original ADS diagnostic functions must remain unchanged unless an expressly selected, separate logging session owns the link. Full OBD-II is a separate project.

## Reproduce the evidence

From the repository root, using Node.js 18 or newer (no dependencies):

```sh
node research/sw914-extended-logging/inspect_comm.mjs firmware/sw914 verify
node research/sw914-extended-logging/inspect_comm.mjs firmware/sw914 list 72FF 7349
node research/sw914-extended-logging/inspect_comm.mjs firmware/sw914 list 8105 8544
node research/sw914-extended-logging/inspect_comm.mjs firmware/sw914 sfr 98
node research/sw914-extended-logging/inspect_comm.mjs firmware/sw914 xref 8105
```

The audit rejects nonmatching ROM/EPROM hashes. It emits JSON without writing any output unless the caller redirects stdout.
The checked-in COMM_EVIDENCE.json records the results. The MCS-51 decoder follows explicit control flow from recognized vector stubs; it assumes calls return and does not resolve indirect jumps or peripheral behavior. Data bytes may appear as instructions in a manually selected linear listing. Neither a missing reference nor FF padding proves that an area is available for patch code.

### Input identity

| Image | Length | SHA-256 |
|---|---:|---|
| ROM_0000_1FFF_VERIFIED.bin | 8,192 B | 7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62 |
| Original_SW914.bin | 32,768 B | defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a |
| Constructed analysis CODE | 40,960 B | 16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a |

CODE mapping: 0000–1FFF is the internal capture, 2000–7FFF is EPROM at the same offset, 8000–9FFF maps to EPROM 0000–1FFF. The combined image is internal + external[2000h:] + external[:2000h]; it is not a flash/programming image. Existing checksum model: internal SUM16 B51F, calculated external-plus-internal C6A2, stored C6A2 at EPROM offset 1F00 (CODE 9F00). CODE 860E–8655 independently exposes byte summation and comparison to that word. This corroborates the existing model, not every possible reset condition.

All addresses below are hexadecimal **CODE addresses** unless IRAM, XDATA or EPROM is stated; direct SFR and indirect IRAM are distinct. Bit addresses (e.g. bit 4A) are not byte addresses (e.g. IRAM 4A).

## 1. Communication paths recovered

### Original diagnostic runtime path

```text
Normal loop 65F5...
  6616 -> 809D -> ROM 1C9E: wake/authorization state
  661C -> 8105: diagnostic service state machine
  661F -> 7252 -> 72FF: optional single-byte service, disabled in SW914

Other callers:
  61BF/61E5/6215/624A -> 21C9 -> 8105 (startup/wait loops)
  internal 00B8 -> 2223 -> 8105

Serial interrupt:
  ROM 0023 -> EPROM 2060 -> ROM 0B68 -> RETI
```

The serial interrupt is not a conventional queueing RX handler. It clears IE.4, writes SCON=90h, and if bit address 4A is set writes SCON=FAh before returning. It reads no SBUF byte. Much of the original reception and transmission is handled cooperatively by the software state machine.

### Serial configuration and response timing

| Address | Observed operation | Interpretation (conditional on MCU compatibility) |
|---|---|---|
| 60E2–60E7 | SCON=90h, D8=C0h | Normal initialization; 9-bit mode 2 on conventional MCS-51, receiver enabled. |
| 06B7–06CE | PCON=80h, SCON=E8h, SBUF=55h | Sync/start of a serial session; mode 3 on 80C515. |
| 06E7–06EA, 06F6–06F9 | Read CODE[4431+18h], CODE[4431+19h] | Key-byte candidates 00 and 81; verify the wire order and acknowledgement. |
| 0B21–0B40 | Save state; short delay; write SCON 90h or 68h; SBUF=IRAM35; enable IE.4 | Per-byte send path; mode differs according to bit 4A. |
| 0B68–0B73 | Disable IE.4; SCON=90h or FAh; RETI | Mode/flag switch after interrupt. |
| 7526–7531 | Wait TI, clear TI, TB8=PSW.P, write SBUF | Explicit parity/9th-bit handling in an auxiliary transmit path. |
| 0B4B–0B67 | Cleanup (can restart ECU on a particular condition), clear PCON/IE.4/bit 4A | Legacy exit; not a generic safe callback for arbitrary new traffic. |
| 7C6D–7C75 | SCON=70h, PCON=80h, D8 OR 80h | Separate bootstrap serial configuration, 8-bit mode 1 candidate. |

The source reports a 12 MHz crystal and a B58024 marking related to the Siemens 80515 family, but the exact Bosch derivative has not been electrically characterized. Section 7.2.3 of the Siemens 80(C)515 manual specifies a dedicated baud prescaler selected by ADCON.7 (D8.7) and doubled by PCON.7. If this derivative has that behavior, the observed settings support **9600 baud** during modes 1/3, without repurposing Timer 1. At 60E5 and 63DC D8=C0h sets bit 7; the ADC channel-selection sequences inspected preserve the upper bits. This is a strong candidate, not an observed baud or framing guarantee. Mode 2 has different clocking; the idle configuration is not a permanent 9600 8N1 receiver. No Timer 0/1/2 or ADC control should be changed speculatively.

Primary reference: [Siemens 80(C)515 user manual](https://www.keil.com/dd/docs/datashts/infineon/80x515_um.pdf), printed pp. 47–54, especially section 7.2.3 and figures 7-9/7-10. The original ADS capture's reported 43520 baud was a known capability/autobaud interpretation failure, not a measured physical baud rate.

### Wake/init state machine

- 0085–008D loads XDATA A040 and XORs 9Eh into IRAM20; bit address 03 is therefore sampled from that transformed hardware-input byte in this path.
- 1C9E–1CC6 restores the ROM configuration pointer from IRAM7D:6D, checks a threshold, restores state from XDATA 0080–0085 into IRAM2E–33, then transfers through 223B -> 80A0.
- 1CC9–1D77 repeatedly samples bit address 03, shifts bits into IRAM32, uses counters IRAM30/33 and compares with the CODE table.
- The default pointer is 4431h (60A7/60AA). Table offsets 2Ch and 2Dh contain 14h and 10h. At 1D33–1D3D the match to table offset 2Dh sets bit 4A, clears bit 53 and calls 0B74 to initialize the communication state.

This is consistent with a slow-address/wake event preceding the UART session. A fixed bit period, the direction of the external transceiver and K-vs-L assignment are **not** demonstrated by the static firmware. The observed legacy protocol is consistent with the previously successful ADS/KW71 session, but it does not prove that a K+DCAN interface triggers the wake path.

### Diagnostic byte and block handler

| CODE range | Reconstructed role |
|---|---|
| 8105–8133 | Test legacy flags (bit 53; bit 4A); route alternative 744C handler or poll SCON.RI and restore XDATA state. |
| 8136–8185 | Dispatch higher-level state IRAM33. |
| 818E–8210 | Dispatch transmit/receive phase IRAM34; pull next outbound byte from XDATA. |
| 8213–825E | Check complemented sent byte against SBUF; retry/timeout state. |
| 8270–82A8 | Receive length candidate in IRAM35; reject values at or above 11h. Not a complete buffer-safety proof. |
| 82A9–82E0 | Store received bytes in XDATA from A1, advance pointer and send complement. |
| 82E3–831E | Poll next received byte / timeout handling. |
| 831F–8342 | Compare block counter and terminator 03. |
| 8342–8543 | Dispatch original service by code table, prepare next operation, legacy cleanup. |
| 838F–8398 -> IRAM33=05 -> 0829 | Original data/memory read handler (when B matches table entry 01). |
| 083E–08B2 | Build response in XDATA B1 onward; count, counter, response ID, data, 03. Reads IRAM by indirect addressing, selected SFRs, or XDATA depending on the address class. |
| 8486–848F -> IRAM33=06 -> 08B5 | Original CODE-read handler (table entry 03); special identification ranges handled separately. |
| 0951–096D | Generic MOVC read loop in the CODE-read path. |
| 744C–7523, 33CD–3488 | Alternate transmit/memory polling paths, including multi-value transfer, parity-bit handling and some bounded-by-hardware busy waits. Not yet fully characterized. |

State storage is shared/reused with other firmware contexts. Examples: IRAM2E is the block counter in the diagnostic context, IRAM2F is the transmit pointer, 30 the receive pointer, 31 the count, 32 retry, 33 session state, 34 byte phase and 35 the pending byte. 0B21 saves eight bytes IRAM2E–35 into XDATA 0095–009C; 8133 restores them via 0686. Receive buffer starts XDATA A1 (A2 counter, A3 service, A4 payload observed); response starts XDATA B1. These locations are **not available scratch space**. No new state bytes are allocated in this phase.

Cross-check against the previous ADS log research: the PRG request buffer for two RAM bytes at 003C is 06 00 01 02 00 3C; one existing response was 05 B7 FE BE F6 03. That response is consistent with the length/counter/ID/payload/03 construction in 083E–08B2. The PRG buffer is not claimed to be a full electrical bus capture; byte complements and initialization must be measured independently.

## 2. Most promising observation: optional single-byte telemetry path

This unused stock configuration already contains a short serial request/response path. It is not a ready-made Extended Logging implementation.

```text
661F  12 72 52      LCALL 7252
7252  12 72 FF      LCALL 72FF
72FF  90 44 C3      MOV DPTR,#44C3
7302  E4            CLR A
7303  93            MOVC A,@A+DPTR
7304  70 01         JNZ 7307
7306  22            RET
```

CODE 44C3 (EPROM offset 44C3) is **00** in the verified original, so the routine returns before touching the UART. If nonzero, the code reads flags from CODE 4240, clears bit 49 and TI, polls RI, reads SBUF and responds via SBUF. With stock flags FFh, B.0 selects the branch at 7331–7333: the received byte becomes R0, and MOV A,@R0 reads IRAM (including indirect upper IRAM, not direct SFR). At 733F–7348 it transmits and waits for TI, then clears both flags.

Why not enable 44C3 alone:

- It has no framing, explicit activation, length, sequence, checksum or allowlisted channel IDs.
- It exposes arbitrary IRAM reads in the stock flag configuration; other flag paths read different address spaces.
- It clears shared legacy state/flags and runs **after** 8105, so it can collide with legacy RX/TX and lose bytes.
- It waits indefinitely for TI if transmission fails and does not itself configure a new UART mode or baud rate.
- Its register and P2 clobbering depends on the selected branch; complete caller/interrupt contracts are not yet proven.

This is evidence that the processor already supports a low-overhead request/read/reply pattern from external code. It gives a concrete research lead and a disabled scheduled call site, not permission to change that calibration byte.

## 3. Bootstrap path is separate: exclude from Extended Logging

6000 -> 7BB2 conditionally reaches the alternate startup path at 7C09–7C83, which tests internal RAM and firmware checksum, configures UART differently, and reaches 7F51 from 7CD4. 7F89 polls RI; 7F15 builds a reply and 7F42 transmits, waits for RI, and updates XOR. 7E7A is a separate command dispatcher. It shares serial registers but has different framing and startup context; the exact boot-entry electrical conditions remain unverified. Do not patch this path, use its command handlers as the logging API or change the startup checksum routine.

## 4. Candidate integration architecture (not implemented)

**Primary candidates for hook review:**

1. 661C (external call to 8105) and 661F (external call to 7252): adjacent scheduling boundaries in the normal loop. A logging scheduler must arbitrate ownership *before* legacy processing can consume the pending byte. Merely replacing 72FF after the original handler is not sufficient.
2. 8105 entry: one shared external routine reached through 21C9, 2223 and the normal-loop call. A hook here would also affect startup and other call contexts, making it a higher-risk alternative; leave original bytes unmodified until those contracts are known.
3. 2060 external serial interrupt stub: possible future transport ISR trampoline but high-risk because the legacy ISR changes modes and flags. No replacement in the initial proof of concept.

No hook or cave is allocated. In particular, FF-filled areas, vector padding, calibration tables and the checksum-excluded EPROM region are not evidence of unused executable storage.

Proposed logic:

```text
LEGACY / idle (boot default)
    | explicitly recognized, distinct activation; UART idle; no legacy session
    v
EL session -> bounded parser -> coherent read-only channel snapshot -> bounded TX
    | inactivity, timeout, malformed traffic, ECU reset or explicit exit
    v
LEGACY / idle (restore validated UART and state; no control side effects)
```

The exact activation signal is intentionally undecided: legacy idle mode 90h is not a default 9600 8N1 UART receiver, and the stock wake samples a hardware-input bit. A different K-line-only wake must be validated on the real hardware before designing detection or switching SCON. Original diagnostics always win ownership; exclusive sessions, never simultaneous ADS and EL. Do not alter timers used for ignition, injection, watchdog, acquisition or engine scheduling. No blocking waits on serial state in new code; use finite work per tick and validated timeout/exit behavior.

First bench proof: read-only VERSION/PING and a fixed synthetic response, then fixed diagnostic IDs; no arbitrary memory address, memory read/write service, actuator, coding, DTC clearing, EEPROM, ignition/fuel/map switching commands or firmware programming.

### Channel candidates (raw values first)

| ID proposal | Source | Status |
|---|---|---|
| RPM diagnostics | IRAM3B–3E together | Firmware producer at 64B1–64FC and earlier timer research. 3C alone saturates at 255 (2550 rpm on old PRG scale); mantissa/exponent and coarse byte included; full-range conversion requires validation. |
| Load | IRAM40–42 | Previous producer analysis, raw 16-bit intermediate plus 8-bit selection value. Avoid labelling it actual injection duration. |
| Ignition | IRAM50 | Existing PRG convention 108 - 0.75*x degrees; physical angle still needs comparison. |
| Temperature | IRAM37/38 | Existing diagnostic codes; prior common lookup verified, units conditional. |
| Battery | IRAM36 | Competing PRG scales; calibrate against measured voltage. |
| Airflow | indirect IRAM B3/B4 | Verified coarse/fine relationship in prior analysis; avoid fine-byte saturation. |
| Active map ID | reserved protocol field | Only after Map Switching owns a validated state location and versioned read-only contract. |

Take a bounded coherent snapshot, not per-channel requests at different times. Define fixed versioned channel IDs, lengths, endian convention and quality flags. Use framed packets with length, message type, counter/sequence and checksum/CRC, and a published data dictionary. A client can request a supported fixed group; arbitrary addresses are not part of EL. Protocol design details are deferred until serial access is measured.

At 9600 baud with 8N1 (candidate only), 960 bytes/s is the raw serial ceiling. A 32-byte total transaction would have a theoretical 30 Hz ceiling before ECU processing, transport gaps, wake, retries and echo. An initial measured target of 5–10 Hz is reasonable for a bench prototype, without claiming throughput or scheduler latency. Grow only after measuring worst-case execution time and engine-control timing.

### Future Map Switching / clients

- Maintain a shared manifest of code ranges, overwritten original bytes, data/IRAM/XDATA ownership, interrupt changes, stack usage, checksum, revision and compatibility.
- Require the exact Map Switching 0.2 patch manifest and combined-diff checks before assigning a logging cave or RAM slot. The prior 0.2 package was not available locally in this analysis; coexistence is a pending requirement, not a verified result.
- Export active map ID as read-only data, not a logging command that changes fuel/ignition state.
- Transport-independent decoder shared by a Windows test logger, future TunerPro ADX (serial framing/fields) and Android using USB serial/OTG. CSV/TunerPro conversions compare against raw bytes and timestamp/sequence gaps. TunerPro serial compatibility and Android settings need bench tests.
- Standards-compatible OBD-II protocol/services are deferred; a K+DCAN cable using K-line does not make the protocol OBD-II or implement CAN.

## 5. Next gates before creating a patch BIN

1. **Stock physical baseline:** use the original firmware, vehicle diagnostic harness (or properly fused bench setup) and the already-working ADS configuration. Capture one IDENT and one short known read-only status transaction. Preserve raw timestamps at K and L separately, including wake, sync and complements, with automotive-rated test equipment. Confirm board transceiver and MCU input routing; do not connect logic-level equipment directly to a 12 V diagnostic line.
2. Confirm K+DCAN cable variant, 20-pin adapter continuity, whether K and L are independently reachable, USB serial capabilities including echo and parity. A connector adapter alone is not evidence that the ECU's wake input is reachable.
3. Verify nominal baud, 8/9-bit/parity representation, mode transitions and timeout. If stock K-only activation is impossible, evaluate a clearly distinct K-only wake or a supported interface path only after the hardware evidence.
4. Resolve all candidate hook caller contexts, stack/register bank, interrupt latency and peripheral effects. Audit actual free code and data jointly with Map Switching; generate a read-only collision report first.
5. Only then author an exact-hash-guarded **bench-only** PING/VERSION prototype. Preserve every original diagnostic path; do not program the original EPROM. Test rollback using the original chip/image; verify checksum and byte-level diff. No vehicle road testing until independent bench regression, engine-output timing, watchdog and safety validation pass.

**Acceptance for phase 0.1:** exact original images identified, verified address model/checksum, explicit UART vector / wake / RX / TX / dispatcher / optional path evidence and unresolved assumptions. This phase satisfies static analysis only; the physical transport, Map Switching coexistence, and firmware implementation remain unvalidated.

## Repository references

- [Verified capture](../../evidence/VERIFIED_CAPTURE.json)
- [Internal ROM source and address mapping](../rom-sw914-v1.3/docs/SOURCES_AND_MAPPING.md)
- [Original internal ROM analysis](../rom-sw914-v1.3/docs/INITIAL_ANALYSIS.md)
- [ADS diagnostic handoff](../../docs/ads-interface/INPA_DIAGNOSTICS_HANDOFF.md)
- [Diagnostic conversions](../../docs/ads-interface/PRG_DIAGNOSTIC_CONVERSIONS.md)
- [ADS timing evidence](../../docs/ads-interface/ADS_LOG_AND_12MHZ_TIMER.md)
- [Raw values and signal validation v13](../xdf-sw914-v13/README.md)
- [Existing logger raw profile definitions](../../src/logger/source/RawCapture.cs)

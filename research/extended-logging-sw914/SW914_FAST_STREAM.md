# SW914 fast signal stream (prototype)

2026-12-28. **Emulation only. No BIN has been built from this prototype; nothing here may be programmed.** Superseded by the simpler main-loop variant in [RC37](V1.1_RC37_QUALIFICATION.md).

## Why the stock link is slow

The serial state machine at `8105` runs once per main loop pass (`661C`) and handles one byte. In the car traces the ECU answers each byte after about 9 ms, while a byte takes about 1 ms on the line.

## Idea

A new block title, `0x42`, makes the ECU reply with a fixed list of values sent back to back from the serial interrupt:

```
host: 03 counter 42 03      (acknowledged byte by byte, as usual)
ECU:  13 v1 .. v19 sum      (no per-byte acknowledge; sum = one's complement of the values)
```

Afterwards the ECU waits for the next block exactly as after a stock reply. Stock firmware answers this title with a `0x0A` block, so a logger can detect which firmware it is talking to.

Signals: `3B 3C 40 43 39 3A 36 37 38 50 5B 5C` (internal RAM), `0211 0201 0207 0248 0262` (external page 0), `A4 B3`.

## Changes

| Code address | Change |
|---|---|
| `8381` | 5 bytes: jump to the new dispatcher |
| `2060` | serial interrupt vector target: jump to the new routine, which falls back to `0B68` |
| `3EC4-3FE8` area | address table, dispatcher and interrupt routine (218 bytes); ends before the MapSwitch candidate at `3FE9` |

The interrupt routine keeps its state in external RAM `B1-B3`, inside the stock transmit buffer, which is idle during the stream.

## Emulated result

`node test_stream_prototype.js` ([results](stream-prototype-results.json)): stock read requests give identical bytes with and without the change; 100 streams correct, with the main loop running between bytes; registers and stack pointer restored.

## Estimated speed (not measured)

About 27 ms for the request and 22 ms for the 21-byte reply at 9600 baud: in the order of **10-15 full records per second**, against about 2 samples per second estimated for the current complete profile.

## Open points before any BIN

1. **Stack:** the interrupt routine needs 8 bytes; the worst-case stock stack depth has not been measured.
2. **Interrupt latency:** about 60 machine cycles (60 us) once per byte while streaming, against a few in stock. The priority registers are set at `60D0` (`IP0=3A`, `IP1=26`); which engine interrupts can be delayed must be established.
3. **EPROM space:** `3EC4-3FE8` is `FF` in the image, which does not prove it is unused.
4. **External RAM `B1-B3`:** no other writer found in the emulated paths only.
5. **Real line:** turnaround, baud rate in this transmit mode and adapter behaviour are not modelled.
6. The logger does not yet request the stream.

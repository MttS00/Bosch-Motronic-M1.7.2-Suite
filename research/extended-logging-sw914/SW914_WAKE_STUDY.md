# Why the ECU sometimes ignores the wake

2026-12-29. Question: in the car the ECU ignored every wake for about 2.5 minutes (warm idle), then connected again. No BIN was built.

## Results

`node test_rewake_after_drop.js` ([results](rewake-results.json)):

1. **An abandoned session does not block the next wake** (emulated). Session dropped after 1-140 bytes, four pause lengths, engine at raw speed 21: all 560 cases answered at the first new attempt. The model runs only the wake decoder and the serial scheduler.
2. **The decoder has little timing margin.** It is sampled once per main loop pass and expects 20 samples per 200 ms bit; it accepts only **19 to 21**, that is a loop of about 9.5-10.5 ms.

## Loop period estimated from the car logs

Sample interval divided by the scheduler passes counted in emulation (estimate):

| Condition | Loop period |
|---|---|
| engine off and warm idle | about 9.9 ms |
| driving around 2100 rpm | about 10.5 ms |

So at idle the nominal wake fits; at higher speed it is on the edge (and above 2000 rpm the firmware does not decode at all).

## Conclusion

The idle silence is **not explained**. Not excluded: the selector contact (the wake travels through it), electrical noise on the wake line, or loop timing that the logs do not show. In the engine-off traces there are also wake failures right after a drop, which a selector left in position 1 would produce.

Logger-only mitigation, implemented in both loggers (Android 0.1.3), tested against the emulated ECU, not tried in the car: failed wakes rotate the bit duration 200, 210, 190 ms, covering loop periods of about 9.1-11.1 ms; a successful connection restarts from 200 ms. The duration used is written in the message and in the trace. RC36 uses the same decoder, so the same margin applies to it.

## Selector left joined (2026-12-29)

The owner kept the selector in position 2 (pins 7 and 8 joined) during the 2026-12-29 runs. So the silent periods were not caused by a selector left in position 1, and the data traffic was also reaching the wake input, where a low level long enough to look like a start bit closes the open session.

`node test_joined_line_duty.js` ([results](joined-line-duty-results.json)), each wake sample low with probability p, 12-byte reads, 20 runs of at most 200 reads:

| p | idle: median reads before the drop | above 2000 rpm |
|---|---|---|
| 0 - 0.02 | 200 (no drop) | no drop |
| 0.05 | 134 | no drop |
| 0.10 | 15 | no drop |
| 0.20 | 0 | no drop |

The real p is not measured (order of 0.05-0.1 from the byte times). This is **compatible** with the repeated mid-session timeouts of that day, and with the earlier stable 121 s run made after moving the selector to position 1. Not proven: to test, move the selector to 1 after connecting and compare the drops at idle. RC36 ignores the wake input during a session.

Car check (2026-12-29, stock firmware): with the selector moved to position 1 after connecting, the full RAM profile at warm idle ran 115 s in a single session with no drop, the profile that before had not held a link for more than about a second. One short run, consistent with the joined-line explanation.

## Engine speed limit on the wake (2026-12-30)

Question: can a dropped link be reopened above 2000 rpm? No BIN was built.

**Where it is (static).** The wake decoder at `1C9E` reads code byte table `4431 + 0x26` (`0x4457`, value `0x32` = 50, speed byte x 40 = 2000 rpm) and returns without decoding when `3B` is greater. The only other `MOVC` with index `0x26` (`9824`) is reached with `DPTR = 44FC`, so it reads a different byte. No other use of `0x4457` was found; static search cannot exclude computed accesses.

**Raising it (emulated, RC39 image patched in memory, `node test_wake_speed_limit.js`).** With `0xFF` the wake is accepted at 2040-6400 rpm, wrong addresses are still rejected, and at 4400 rpm the ECU sends `55 00 81` and the first identification block. The decoder accepts 18.9-21.1 samples per bit, the same margin as before.

**Loop timing (estimate from the 2026-12-29 road log).** Median record interval: 322 ms up to 2000 rpm, 344 ms at 2500, 356 ms at 4000 (only 6 samples). The main loop would go from about 9.9 to about 10.9 ms, inside the range covered by the loggers' 200/210/190 ms rotation only up to 11.1 ms. A 220 ms attempt would add margin.

**Not known.** Why Bosch set the limit (one plausible reason: the decoder is timed by the main loop); wake reliability with real ignition noise and loop jitter at speed; any effect of starting a session above 2000 rpm on a running engine. Sessions already open have run up to 4400 rpm on the car, but the session start has not.

**Cost of the change.** One byte at `0x4457` plus the external checksum, on top of RC39: a new EPROM write.

### RC40 candidate (2026-12-30)

The owner chose to remove the limit entirely: `rc40_image.js` is RC39 with `0x4457` = `0xFF`. Private candidate, never committed: SHA-256 `7da71603a0ec99fab320060f60d8977c7c2288eb4c88ccd8e843c4a7f19700c7`, checksum `37D6`; it differs from the RC39 image on the car only in `0x4457` and the checksum byte `0x1F01`.

Emulated on that file: wake accepted for all 256 speed values with only address `0x10`; the RC39 session, stack, joined-line and lost-interrupt checks pass (its final changed-byte check flags `0x4457`, as expected). **Not programmed, no physical test.** Keep the RC39 EPROM for recovery.

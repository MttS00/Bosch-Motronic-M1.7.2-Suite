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

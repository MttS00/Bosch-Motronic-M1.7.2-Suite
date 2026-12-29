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

Possible logger-only improvement (not implemented, not tried): change the bit duration on retries, for example 200, 210, 190 ms. It costs nothing on the ECU side and widens the accepted loop period. RC36 uses the same decoder, so the same margin applies to it.

# SW914 live signals readable with the stock protocol

2026-12-28. Internal RAM addresses usable with the existing read service; nothing is reprogrammed. Addresses come from the firmware; scales are only as good as their source.

| Signal | RAM | Conversion | Evidence |
|---|---|---|---|
| Throttle | `39` | 0.0196 V/count | Acquisition loop `9CC7` stores ADC1-4 in `36`-`39`. Earlier manoeuvre log: 37 at idle, 42-46 on two pedal steps. Car logs: 37 at idle, rises on a blip. |
| Oxygen sensor | `3A` | 0.00488 V/count | `9CD7` stores ADC5 in `3A`; diagnostic profile DM172K20 assigns ADC5 to the sensor. Cold car logs start near 92 (0.45 V) and climb to about 166 without switching. Closed-loop switching not yet seen. |
| Injection time | `5B:5C` | (65535 - word) x 0.002 ms | `323B`-`3249` stores the complement of the compare delay. Assumes the 2 us timer branch. Not measured on the injector. |
| Fuel trim | `08:09` | high byte 128 = neutral | Written at `1530`, `12A9`, clamped at `1537`-`1556`; identified in the v25 XDF study. Percent scale is an assumption. |

## Checks to run on the car

1. Engine off, key on: press the pedal slowly to the floor. `39` must rise smoothly and return.
2. Engine fully warm at idle for two minutes: `3A` should switch repeatedly between low and high values, and `08` should move around 128.
3. Injection selected: at warm idle expect a few milliseconds, rising with a blip. A value far from that means the scale or the address is wrong.

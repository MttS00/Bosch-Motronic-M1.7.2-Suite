# SW914 knock control signals

2026-12-29. Derived from the firmware; values seen in car RAM dumps. Meanings and scales are **not yet verified against a physical reference**.

## Evidence

- ADC channel 7 is converted in an ignition-event interrupt (`9BBD`-`9BD1`) into IRAM `77`; outputs `P4.0`/`P4.1` (bits `E8`/`E9`) are switched per event, as for a two-input selection.
- Code at `987E`-`9AD8` keeps a per-cylinder value, updates an adaptive background level, compares, adds a retard step with a limit, and removes it again after a delay: the structure of knock control. Cylinder event index in IRAM `11` (1-4).
- The BMW diagnostic table for this ECU (DME13_4) exposes no knock value.
- Engine-running dumps: `77` varies around 229-246, `87`-`8A` settle near 54-55, `10` and `80` are 0 (no retard). Engine off all are 0. So the function is running on this car.

## Signals added to the fast read (RC39)

| Address | CSV name | Reading |
|---|---|---|
| `10` | `knock_retard_raw` | retard to apply; 0 = none. Unit probably the ignition step (0.75 deg), unverified |
| `11` | `knock_cylinder_raw` | cylinder event index |
| `77` | `knock_sensor_raw` | raw conversion of the last event |
| `87`-`8A` | `knock_noise_a`..`d` | background level ring, one per cylinder; the slot order rotates |

About 3 records per second against some 28 ignition events per second at idle: short events can be missed. Further candidates, not logged: external page 4 (`0409` event counter, `040A` retard-limit counter, `0421`-`0424` last value per cylinder, `04A0` area retard table).

## RC39

[`rc39_image.js`](rc39_image.js): RC38 with seven more table entries (208 bytes, `4170`-`423F`, the whole area up to the configuration data). `node test_rc39.js` ([results](rc39-results.json)), also run on the candidate file: all RC38 checks pass, 32 passes per record. Private candidate SHA-256 `06cf2e8d75298b7e16dda885511f1d4e618bc44bd23224e65846cbf23107bc24`, checksum `3709`. **Emulated only.** Loggers: profile **Unico RC39** (Android 0.1.6, default), which also reads the throttle directly (stock service `08`, ADC04) while raw rpm and speed are zero, into `adc04_raw` / `adc04_v_prg`; **Rapido RC37/38** stays for the shorter table.

# SW914 live signals readable with the stock protocol

2026-12-28. Everything here uses the existing read service (title `01`); nothing is reprogrammed.

## Addressing

The request is `[count, high, low]`, 1-16 bytes. The handler at `083E` selects the memory by the high byte:

| High byte | Memory | Used by the logger |
|---|---|---|
| `00` | internal RAM, including the upper half | yes |
| `01` | ports | no (excluded) |
| `02` and above | external RAM page `high - 2` | `02` and `05` only (pages 0 and 3) |

External reads were checked on the emulated firmware (`node test_xdata_read.js`, [results](xdata-read-results.json)). Higher pages can reach memory-mapped hardware and are refused by the logger.

## Signals

Source: the `BETRIEBSWMATRIX` table of `DME13_4.prg` (SHA-256 `777bf366...d267b`), a BMW test file for DME 1.3 / M43 that identifies this ECU. A row in that table is not proof for SW914 until checked on the car.

| Signal | Address | Conversion | Firmware cross-check |
|---|---|---|---|
| Engine speed | `3C` | x 10 rpm | car: equals 4 x `3B` |
| Coolant / intake temperature | `38` / `37` | 0.65x - 32.5 / - 33.5 °C | ADC3 / ADC2, linearised |
| Battery | `36` | 0.0678 V (car, one point; table says 0.0944) | ADC1 |
| Load | `40` | 0.05 ms | map input |
| Ignition advance | `50` | 108 - 0.75x ° | |
| Throttle voltage | `39` (table: ADC4) | 0.0196 V | ADC4 stored at `9CCE`; car logs react to the pedal |
| Oxygen sensor | `3A` (table: ADC5) | 0.00488 V | ADC5 stored at `9CDC`; switching not yet seen |
| Airflow meter voltage | `43` (table: ADC0) | 0.0194 V | ADC0 history `43`-`45` at `2E41`-`2E47` |
| Air mass | `B3` | 0.2 kg/h | written at `65B4`, near the load calculation |
| Vehicle speed | `A4` | 1.102 km/h | not confirmed in firmware |
| Lambda integrator | `0211` | raw, 128 neutral | copy of `08:09` made at `12D6` |
| Additive / multiplicative adaptation | `0207` / `0201` | raw | used by the firmware, meaning from the table |
| Purge adaptation | `0262` | raw | as above |
| Idle air demand | `0248` | 0.2 kg/h | as above |
| Injection time (estimate, not in the table) | `5B:5C` | (65535 - word) x 0.002 ms | complement written at `323B`-`3249`; assumes the 2 us timer branch |

## Logger profiles

| Profile | Content | Approximate rate |
|---|---|---|
| fast | `36`-`43` | about 3 samples/s |
| complete | all signals above; `36`-`43` every sample, one slower block per sample in rotation | about 2 samples/s (estimate) |
| dump | internal RAM and external pages 0 and 3 | one sample every 10 s or so (estimate) |

In the complete profile the first sample of a session reads everything; later rows repeat the last value of the blocks not read in that cycle, so a slow value can be a few seconds old.

Every row carries `mark`, the test step number set with the **Segna passo** button.

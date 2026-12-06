# Mappa B16 - ADS log and timing reference

Analysis dated 6 December 2026. The owner reported a Siemens B58024 marking and a 12 MHz crystal. The exact relationship to the Siemens derivative and the AMD license attribution were outside this analysis.

## Log

- File: `m43-20261205-150331.csv`
- SHA-256: `775d9518c720b7c242951dd2fdb0c640387cd36b6b324a1412224340cb763612`
- 668 rows, 5 December 2026, 15:03:43–15:06:52 (+01:00).
- EDIABAS had already converted the values. The CSV has no raw telegram or RAM address columns.
- 667 results returned OKAY. `STATUS_ZUENDWINKEL` returned `API_ERROR: IFH-0009` at 15:06:12. OKAY reports job completion independently of conversion accuracy.
- The 13 nonzero speed samples from 15:04:36 to 15:05:59 range from 870 to 1,610 rpm. Speed is zero before and after that interval, and several channels return to fixed values. Vehicle conditions required owner confirmation.
- Jobs run in sequence. Channels in one cycle are sampled at different times. Speed samples are typically about seven seconds apart, too far apart to reconstruct fast transients.

| Signal | Log minimum | Log maximum | Reported unit |
|---|---:|---:|---|
| STATUS_MOTORDREHZAHL_WERT | 0 | 1610 | 1/min |
| STATUS_MOTORTEMPERATUR_WERT | -32.5 | 26 | Grad C |
| STATUS_AN_LUFTTEMPERATUR_WERT | -33.5 | 4.85 | Grad C |
| STATUS_UBATT_WERT | 0 | 19.824 | V |
| STATUS_ZUENDWINKEL_WERT | 14.25 | 108 | [Grad KW] |
| STATUS_LAST_WERT | 0 | 4.45 | ms |
| STATUS_LMM_WERT | 0 | 40.4 | kg/h |

Voltage in the active samples was 19.5408–19.824 V and was already marked `UNVERIFIED_VOLTAGE`. Calibration requires comparison with a multimeter or a validated diagnostic instrument. The fixed temperatures at the beginning and end and the 108-degree value are insufficient to establish faults or physical conditions. The logger reports LAST in ms. Its relationship to actual injector command duration remains unverified.

## Timer hypothesis

Byte sequences in the existing combined CODE image:

- 0x60DF: `75 C8 85`, consistent with `MOV T2CON,#85h`.
- 0x63CD: `53 C8 C5` and 0x63D0: `43 C8 85`, consistent with AND/OR operations on T2CON.
- 0x7C4C: `75 C8 01`, consistent with `MOV T2CON,#01h`.

The byte search leaves instruction boundaries, reachability and other possible writes to verify. Trace initialization and the context of the alternative configuration.

The Siemens SAB80515/80C515 manual places T2CON at C8h. Bit 7, T2PS, selects fosc/24 when set and fosc/12 when clear. With timer selected (bits 1:0 = 01) and a 12 MHz crystal:

- Configuration 85h: 500 kHz, 2 microseconds per tick.
- Configuration 01h: 1 MHz, 1 microsecond per tick.

These results depend on B58024 register compatibility and execution of the corresponding branch. For an interval of N ticks at 2 microseconds, `t_ms = N * 0.002`. The relationship between N and individual XDF cells remains open.

Primary source: Siemens User's Manual 08.95, section 7.5.1, printed pages 86–88 (PDF pages 85–87): https://www.keil.com/dd/docs/datashts/infineon/80x515_um.pdf

## Next evidence

Capture the raw diagnostic replies alongside the converted values, recording the PRG name, version and logger formulas, or inspect the tool source. Match each field to the code that produces its RAM value and confirm the start and stop times. The CSV identifies useful conditions and signals. Map addresses require separate evidence.

This analysis made no ROM or XDF scale changes.

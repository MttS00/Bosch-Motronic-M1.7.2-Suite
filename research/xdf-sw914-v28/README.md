# SW914 v28 · TunerPro category layout

[Download the v28 XDF](M43B16_276_SW914_TEST_v28.xdf).

For Bosch 0261203276, software 1267357914. The v28 definition reorganizes v27 into functional categories inspired by the Siemens MS43 reference XDF.

| Category | Examples |
|---|---|
| Engine Start | 4D72, 4DFA and 4D8C |
| Injection | Main fuel maps, load split, minimum compare interval |
| Injection - Transient Corrections | Transient weights, increments and decay |
| Ignition | Main spark maps, spark corrections and scheduler window |
| Idle Speed | Temperature-dependent speed references and correction gains |
| Engine Speed | Encoded high-speed thresholds and associated counters |
| Knock - ADC7 Research | Detection coefficients, gates, retard and recovery |
| Lambda Controller | Switching thresholds, correction bounds and load gate |
| Lambda Sensor - Timing Correction | 4B82 and 4E14 voltage-indexed timing corrections |

Battery Voltage, Checksums, Coolant Temperature, Load Calculation and Sensor Definitions have dedicated categories. Experimental test definitions and unconfirmed functions are grouped under Research. Engine Start tables also appear under Injection. The battery-voltage injection timing offset appears under Battery Voltage and Injection. These cross-references point to the same XDF items.

The generator compares the complete XML against v27 after excluding the header title, header description and category data. The result retains 185 tables, 89 scalars and one checksum definition. Category references and memberships were checked offline. The category display in TunerPro remains to be verified.

    python organize_categories.py M43B16_276_SW914_TEST_v27.xdf M43B16_276_SW914_TEST_v28.xdf

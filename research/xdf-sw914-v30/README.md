# SW914 TEST v30 Airflow

[Download the v30 Airflow XDF](M43B16_276_SW914_TEST_v30_Airflow.xdf).

For Bosch 0261203276, software 1267357914, with a 32 KiB external EPROM. This research snapshot is based on [TEST v29](../xdf-sw914-v29/README.md) and adds three native airflow input tables under **Load Calculation**.

| Address | Table | Entries |
|---|---|---:|
| `0x4700` | Group multiplier | 8 |
| `0x4708` | Group offset byte | 8 |
| `0x4710` | Within-group multiplier | 32 |

The values are raw calibration bytes. Physical airflow scaling and E46 HFM compatibility remain open research. Vehicle validation of these airflow tables is pending.

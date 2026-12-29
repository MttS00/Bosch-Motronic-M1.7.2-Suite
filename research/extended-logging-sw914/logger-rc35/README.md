# SW914 K-Line logger (RC35 + ADC04 capture)

Read-only logger for the **unmodified** SW914 diagnostic protocol. Previous RAM profiles have been used on the car with the engine stopped and running; the new MapSwitch ADC04 profile has only been checked in the stock CPU model. Console messages are in Italian. Background and evidence: [RC35 qualification](../V1.0_RC35_QUALIFICATION.md), [ADC04 capture](../../mapswitch-sw914/V0.10_KDCAN_ADC04_LOGGER.md).

## Window version

`SW914-Logger.exe` starts with a double click. Choose the cable and the COM port, then press **Avvia**; **Ferma** ends the recording. Logs go to the `Log SW914` folder next to the program.

- **K+DCAN**: reads the ECU itself, with the same engine as the command line (`Engine.cs`). Prior RAM-only versions were used on the car; direct ADC04 is experimental.
- **ADS**: writes the chosen port to `ADS-Port.txt` and starts the existing [EDIABAS logger](../../../src/logger/README.md). The first time it asks for its `Start-Logger.cmd`. That logger still needs its own `Api32.dll` and `DME13_4.prg`. Direct reading over ADS is not implemented.

## Profiles

`--profile fast|complete|dump|mapswitch`, or the list in the window. See [live signals](../SW914_LIVE_SIGNALS.md) and the [car test sheet](../PROVE_IN_AUTO.md). **Segna passo** writes a step number in the `mark` column.

**MapSwitch ADC04** is a separate, read-only experimental capture profile, only for a secured, stationary vehicle, ignition on and engine off. Never crank or start the engine during this profile. It sends RAM reads 39:4 and A4:1 before the fixed ADC04 read, verifies the exact FB reply plus ACK, and stops on a nonzero raw RPM/speed or any diagnostic error without attempting reconnect. Diagnostic zeros are not a physical interlock. It logs direct `adc04_raw`, `adc04_v_prg` (provisional voltage scale), independent host completion times and both start/end markers, without replacing `throttle_v_prg` (RAM cache). It does not change any calibration or enable a MapSwitch. See the [specific test procedure](../../mapswitch-sw914/V0.10_KDCAN_ADC04_LOGGER.md).

## Build

```powershell
.\Build-Logger.ps1
```

Uses the C# compiler shipped with Windows. Output: `build\SW914-KLine-Logger.exe`.

## Step 1 - adapter continuity (multimeter, adapter unplugged)

The wake route needs the 20-pin adapter with BMW 15 to OBD 8 and BMW 17/20 to OBD 7. An adapter wired BMW 15 to OBD 15 will not work.

## Step 2 - cable check, away from the car

Power the cable on its OBD side (pin 16 = +12 V through a small in-line fuse, pins 4/5 = ground) with nothing else connected, plug in USB, then:

```powershell
.\build\SW914-KLine-Logger.exe loopback COM3
```

Expected: 256/256 echoed bytes, and OBD pin 7 moving between supply voltage and about 0 V on the announced cycles. If either fails, stop here.

## Step 3 - logging (only after steps 1 and 2 pass)

Ignition on, engine stopped, selector in **position 2**:

```powershell
.\build\SW914-KLine-Logger.exe log COM3
```

When the program reports an active session, move the selector to **position 1**. Leaving the lines joined can reset the session. To reconnect, go back to position 2.

Set the FTDI latency timer to 1 ms (Device Manager, COM port, advanced settings) before judging timeouts.

| Option | Meaning |
|---|---|
| `--out file.csv` | Output file; default is a timestamped name |
| `--samples N` | Stop after N samples; default runs until Ctrl+C |
| `--read AA:NN` | RAM range (hex address, 1-12 bytes), repeatable; default is the fast profile |
| `--retries N` | Consecutive failed connections before giving up (default 5) |
| `--no-echo`, `--dtr`, `--rts` | Adapter-specific line behaviour |

After every dropped connection the last 300 bytes exchanged, the driver line errors and the error message are appended to a `.trace.txt` file next to the CSV. Nothing is written while the link is healthy.

A local echo that differs from the byte sent does not close the session; the ECU complement and block counter decide. The number of tolerated echoes is printed at the end.

The CSV holds raw bytes (`ram_XX`) and columns ending in `_prg`, converted with the DME13_4 job file formulas. Those conversions are [not verified on the vehicle](../../../docs/ads-interface/PRG_DIAGNOSTIC_CONVERSIONS.md); `rpm_prg` covers only up to 2550 rpm; `rpm_wide` (from `3B`, 40 rpm per step) goes higher. `battery_v` uses 0.0678 V per count, calibrated on the car at one point (14.10 V for raw 208). Ranges are read one after another, so a row is not an atomic snapshot.

## Rapido RC37

Profilo per la sola centralina con il firmware candidato [RC37](../V1.1_RC37_QUALIFICATION.md): legge 19 segnali con una sola richiesta. Con la centralina originale il logger lo segnala e si ferma. Provato in emulazione e in auto da ferma, non ancora in marcia.

## Unico RC39

Profilo predefinito, per la centralina con RC39: lettura veloce con i segnali del battito; a motore e vettura fermi aggiunge la farfalla letta direttamente (colonne `adc04_raw` e `adc04_v_prg`, vuote in moto). Provato in emulazione.

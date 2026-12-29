# SW914 logger for Android (0.1.2 — ADC04 capture)

Read-only K-Line logger for the phone, same protocol, signals and CSV format as the [PC logger](../logger-rc35/README.md), so the log viewer opens its files.

## Status

| Part | State |
|---|---|
| Protocol, signals, profiles (Java, no Android imports) | previous profiles pass [regression](../legacy-regression-android-adc04.json); new [ADC04 pipe tests](../mapswitch-logger-android-results.json) pass |
| USB cable, background service, screen | compiles and the 0.1.2 APK signature verifies; not tested on a phone in this milestone |
| Phone and car | prior version reported working by the owner on 2026-12-29; ADC04 not yet physically tested |

## Requirements

- Android 10 or later with USB host (OTG adapter).
- K+DCAN cable with FTDI FT232R (`0403:6001`), wired as for the PC logger, including the selector.

## Use

Ignition on, engine off, selector in position 2, **Avvia**, then position 1 when asked. Files are written to `Download/Log SW914`. The original profiles use only ACK (`09`) and RAM read (`01`). The new **MapSwitch ADC04** profile adds only the fixed stock ADC04 read (`08`, parameter `04`), not generic ADC or hardware access. Use it only with the vehicle immobilized and engine stopped; no starting/cranking. It stops on nonzero diagnostic RPM/speed or first communication error and does not reconnect automatically. These are host observations, not physical safety interlocks. [Capture procedure and CSV format](../../mapswitch-sw914/V0.10_KDCAN_ADC04_LOGGER.md).

## Build

`Build-Apk.ps1`, with JDK 17 and the Android SDK (build-tools 34.0.0, platform android-34) under `%USERPROFILE%\AndroidTools`. No Gradle. The signing key is local and not in the repository.

## Protocol test

Compile `ByteLink.java`, `DiagnosticException.java`, `DiagnosticSession.java`, `Signals.java`, `LogEngine.java` and `tests/PipeMain.java` into a runnable jar, then `node test_rc35_logger.js <jar>` and `node test_mapswitch_logger.js <jar>` from the Extended Logging directory (set `JAVA` to the Java executable).

## Rapido RC37

Profilo per la sola centralina con il firmware candidato [RC37](../V1.1_RC37_QUALIFICATION.md): legge 19 segnali con una sola richiesta. Con la centralina originale il logger lo segnala e si ferma. Provato in emulazione e in auto da ferma, non ancora in marcia.

## Unico RC39

Profilo predefinito, per la centralina con RC39: lettura veloce con i segnali del battito; a motore e vettura fermi aggiunge la farfalla letta direttamente (colonne `adc04_raw` e `adc04_v_prg`, vuote in moto). Provato in emulazione.

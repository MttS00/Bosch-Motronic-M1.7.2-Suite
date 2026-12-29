# SW914 logger for Android (0.1.1)

Read-only K-Line logger for the phone, same protocol, signals and CSV format as the [PC logger](../logger-rc35/README.md), so the log viewer opens its files.

## Status

| Part | State |
|---|---|
| Protocol, signals, profiles (Java, no Android imports) | passes the PC logger tests against the emulated ECU ([results](protocol-results.json)) |
| USB cable, background service, screen | compiles and the APK signature verifies |
| Phone and car | reported working by the owner on 2026-12-29 (phone model, version and log files not recorded) |

## Requirements

- Android 10 or later with USB host (OTG adapter).
- K+DCAN cable with FTDI FT232R (`0403:6001`), wired as for the PC logger, including the selector.

## Use

Ignition on, engine off, selector in position 2, **Avvia**, then position 1 when asked. Files are written to `Download/Log SW914`. The app only sends the acknowledge (`09`) and RAM read (`01`) services.

## Build

`Build-Apk.ps1`, with JDK 17 and the Android SDK (build-tools 34.0.0, platform android-34) under `%USERPROFILE%\AndroidTools`. No Gradle. The signing key is local and not in the repository.

## Protocol test

Compile the four non-Android classes and `tests/PipeMain.java` into a jar, then `node test_rc35_logger.js <jar>` (set `JAVA` to the Java executable).

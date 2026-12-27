# SW914 K-Line Probe v0.1.0 — USB-only host qualification

Target: owner FT232RL-based K+DCAN for Bosch 0261203276 / SW914 / M43B16. RC12 firmware is unchanged. This portable Windows PowerShell 5.1 utility uses the .NET Framework SerialPort API; no administrator, IDE, driver installation or persistent execution-policy change is requested. The launcher applies the policy only to its PowerShell process. Source is provided, not a compiled EXE.

**Physical isolation is mandatory. Disconnect the OBD plug, including the BMW round 20-pin adapter, from the vehicle. Do not feed external power. Only USB is connected. Do not use the test with any ECU, vehicle, or external circuitry attached. Opening a COM port and requesting BREAK may alter electrical signals. This software cannot verify physical isolation.**

## Run

1. Extract the entire ZIP into a writable Windows folder. Disconnect the adapter from the vehicle.
2. Double-click `Avvia-Probe.cmd`. Ten simulated self-test checks run first; any reported failure prevents port discovery and opening.
3. Select the K+DCAN COM from the FTDI VID 0403 PID 6001 allowlist. Only active PnP COM entries with exactly one matching identity are accepted, and the same identity is checked again before each opening. This is a conservative host identifier and not proof of authenticity, actual device type, or K-line routing. Selector position is a note only.
4. Choose 1 for USB RX-only observation, or 2 for USB RX observation and bounded standalone BREAK requests. Type `ISOLATO` only if the physical isolation instruction is satisfied.
5. The script opens at 9600 and 10400 (8N1), requests no DTR/RTS/handshake, listens before any BREAK, then in mode 2 issues 100/200/400 ms requests for each baud. It does NOT generate an encoded slow-init word or send bytes. It releases BREAK in finally, attempts a final release if needed, closes the port and halts all remaining tests after RX, errors, or a changed identity. Driver calls are not hard real-time deadlines, and abrupt process termination may prevent cleanup; disconnect USB if cleanup is uncertain. Up to 64 RX bytes per port-open are retained in the report. No origin is assigned.
6. Share the JSON written into `Reports` (it omits the PnP identifier and contains only COM, VID/PID, selector annotation, host observations, errors and scope flags). If no report is created, send the console error. Do not reconnect to the car for this test.

## Meaning

`set_call_us` and `clear_call_us` are elapsed host API call times. `host_hold_us` is elapsed host time from successful assertion return to release request, including scheduler error. RX `t_us` is observation time from that port-open test's monotonic clock, not a wire timestamp; no buffering/echo inference. If bytes appear, they stop the run, including a contiguous 55 00 81 pattern. That pattern in this USB-only test is **not an ECU response**. An accepted API call is not a measured electrical BREAK on OBD pin 7; the intervening ATmega162 and transceiver remain unqualified. No vehicle mode exists.

`Autotest.cmd` executes only fake-port checks without inventory or a COM port. `node test-analyze.js` validates the offline JSON analyzer (6 accepted synthetic reports, 27 rejected cases); `node analyze-report.js <report.json>` summarizes a report without serial access. The analyzer rejects a claimed physical origin or enabled ECU transport. It is not required on Windows.

## Validation boundary

The current development environment has Node.js and Python but no Windows PowerShell runtime or real FTDI hardware. The offline analyzer tests and archive integrity checks were executed; the ten PowerShell fake-port checks are implemented and run automatically on the owner's Windows machine but have **not** been executed here. No live opening, BREAK, or wake result is claimed. No firmware changes or programming image supplied in this release. The RC12 physical test and ECU transport remain blocked until electric path, physical isolation and wake/return evidence are established.

## 0.1.1 launcher hotfix (Windows)

Both CMD launchers resolve Windows PowerShell from `%SystemRoot%` (with the Sysnative fallback) instead of relying on PATH. The PS1 core and JSON report version remain 0.1.0. On Windows 10, Windows PowerShell 5.1.19041.1682, all ten fake-port self-tests passed both by direct invocation and via the corrected Autotest.cmd; exit code 0. No COM port was opened. No changes were made to system PATH, drivers, ECU transport or firmware.

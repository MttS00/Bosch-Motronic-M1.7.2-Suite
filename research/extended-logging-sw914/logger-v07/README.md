# SW914 Extended Logging 0.7 - Windows logger and USB preflight

Bosch Motronic M1.7.2, SW914. This host-side milestone adds a separate USB-only FTDI preflight tab while retaining the offline replay, existing ADS CSV import and non-opening COM inventory.

## Changes

- Enumerate the installed D2XX library using FT_CreateDeviceInfoList and FT_GetDeviceInfoDetail, without opening the D2XX device.
- Restrict the opening probe to the observed FT232R (D2XX type 5, VID/PID 0403:6001), currently enumerated and uniquely correlated with a present FTSER2K COM port. Match the exact D2XX serial internally, including the observed FTDIBUS A suffix. Do not retain or export the serial number or instance path.
- Report the VCP driver version, provider and registry LatencyTimer; no registry writes.
- User-confirmed USB-only VCP opening/closing at requested 9600 and 10400 baud, 8N1, no hardware handshake, DTR/RTS configured false. No serial bytes are sent. Actual line timing, line state and vehicle electrical behavior are not measured.
- Record physical selector presence/position as a visual reference only; bridge state is not detected or inferred.
- Export sanitized FTDI inventory and opening-test JSON. A fresh correlation and explicit disconnection confirmation are required before the opening test.

## Run

Extract the portable Windows ZIP and run SW914-Logger-0.7.exe (.NET Framework 4.8, unsigned). Use **Test USB FTDI**, then **Rileva FTDI**. Select the verified COM, set the selector reference if known and confirm that the OBD plug is disconnected from the vehicle. Only then run **Test apertura USB**, and export the test if needed. The test can affect control line states even without serial data; never use this tab with the OBD connector plugged into the vehicle.

## Build and verification

Run Build-Logger.ps1 from Windows with Node.js and the .NET Framework compiler installed. Provide StockDirectory if the verified stock ROM/EPROM files are outside the repository firmware/sw914 directory. The old replay and import regression tests and new pure USB gates run offline during the build.

The actual adapter was enumerated locally through the v0.7 code and correlated with COM5, driver 2.12.36.4 and LatencyTimer 16. The earlier independent USB-only opening tests are documented [here](../V0.7_USB_PREFLIGHT_2026-12-26.md). The compiled application's opening workflow has not yet been exercised on an ECU or used to measure wire timing.

## Limits

No physical ECU transport, wake sequence, firmware flashing, calibration modification, or K-Line/D-CAN compatibility claim. Retain the proven D3761FA injector calibration. The v0.5 BIN remains bench-only. Selector wiring must be independently identified with the adapter unplugged from both PC and vehicle before vehicle-side tests.

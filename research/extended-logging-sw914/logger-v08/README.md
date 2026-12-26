# SW914 Extended Logging 0.8 - offline ADS/IFH comparison

Bosch Motronic M1.7.2, SW914. This host-side milestone retains v0.7 offline replay, ADS CSV import, non-opening COM inventory, and isolated FTDI preflight. It adds a fifth tab, **Confronto ADS / IFH**. No live ECU transport, wake sequence, pinout change, firmware image or calibration change is included.

## Evidence workflow

- **Storico dicembre** loads three separately identified historical summaries: native ADS COM1 with successful IDENT and F2 -> 01, USB Prolific with reported repeated 0D instead of 01, and separate anomalous wrapper baud/key report. See [the historical baseline](../V0.8_ADS_HISTORICAL_BASELINE.md). The archive was not reopened in this milestone; unavailable bytes remain unknown.
- **Importa TRC / LOG** imports one extracted .trc, .log or .txt file from disk. Limits: 16 MiB, 400,000 lines, 16,384 characters per line, 256 attempts. Recognizes selected EdiabasLib-style IFH markers: reported sync/baud/key bytes, individual received-byte records, grouped receives with reported delays, complemented ACK logs, aggregates and selected error markers. Attempts split at explicit/repeated initialization markers. Ambiguous or failed prefixes are not continued by guessing.
- The model reference is generated from verified stock SW914 firmware by the existing simulator; comparison covers its initial handshake/IDENT prefix only. Unreported bytes are not filled from the model. Reported baud and delays are host evidence, not physical measurements. Normalized ACK values and grouped/aggregate records never become individual transmitted bytes.
- **Esporta confronto** writes a structured JSON for the selected attempt; no raw payload, VIN/ID, input filename, input path or unrecognized trace text is exported. Imported traces stay local. The parser is conservative and has not been validated against the original archived raw trace in this milestone.

## Run

Extract the portable Windows ZIP and run the unsigned executable SW914-Logger-0.8.exe (.NET Framework 4.8). Open the comparison tab and choose a historical attempt or import an extracted IFH trace. No hardware connection is needed.

The retained **Test USB FTDI** tab must be used only with the OBD plug disconnected from the vehicle. It inventories the FT232R driver and permits user-confirmed isolated opening/closing at requested 9600 and 10400 baud without writing serial bytes. Opening may affect control lines; this is not a K-Line electrical test. See [v0.7](../logger-v07/README.md).

## Build and verification

Run Build-Logger.ps1 from Windows with Node.js and the .NET Framework compiler installed. Provide StockDirectory if the verified stock ROM/EPROM files are outside firmware/sw914. See logger-results-v08.json for offline regression results: 23 new trace-evidence checks, 561 rejected invalid captures, previous replay and USB-gating checks retained. GUI render/replay smoke test completed on Windows; no actual ECU transport test or new physical connection.

## Limits

The approach deliberately preserves missing evidence. The reported difference in USB Prolific communication is not proof of the cause or K+DCAN behavior. No claims of ADS/K-Line/D-CAN compatibility or measured wire timing. Retain the proven D3761FA injector calibration. The v0.5 BIN remains bench-only.

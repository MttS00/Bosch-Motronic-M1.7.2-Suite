# INPA / Tool32 over a K+DCAN cable

2026-12-29. **Emulated only**: not yet tried on the car or with INPA itself.

## Finding

`DME13_4.prg` asks for EDIABAS concept 2 (KWP1281, 9600 baud, 5-baud address `0x10`). The EdiabasLib wrapper already used for the ADS interface (assembly version `1.0.7442.32037`, SHA-256 `db58d789c7ea…`) implements it but refuses cables that echo their own transmission, such as K+DCAN.

## Patch

[`patch_ediabaslib_echo.py`](patch_ediabaslib_echo.py) `<original Api32.dll> <output>` edits a copy (the DLL is mixed native/managed, so it cannot be rebuilt with `ilasm`):

1. removes the concept-2 refusal in `set_CommParameter`;
2. relocates `SendData(byte[], int, bool)` so that, on an echoing adapter and concept 2 only, it reads the echo after sending.

Output SHA-256 `affe0f25610d4319…`. No DLL is published here (EdiabasLib is a GPL-3.0 project by U. Holeschak).

## Verification

[`Host.cs`](Host.cs) and [`run_jobs.js`](run_jobs.js) run the real PRG jobs through the library against the emulated SW914 (stock and RC39), with send/receive redirected to the emulator and the echo left for the library. 21 read jobs return `OKAY` with one wake; values match a run where the echo is removed outside the library.

Not covered: the serial-port code path (5-baud wake through `BreakState`, FTDI timing), INPA's own screens, `FS_LOESCHEN` and `STEUERN_*`.

## Configuration

`EdiabasLib.config` next to the DLL: `Interface` = `STD:OBD`, `ObdComPort` = the cable's `COMx`, `IfhTrace` = `3` for the first tests.

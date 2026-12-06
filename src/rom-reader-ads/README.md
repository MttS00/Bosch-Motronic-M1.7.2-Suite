# Mappa B16 ADS ROM Reader v1.3 — English

English edition of the v1.2 reader used for the successful Bosch 0261203276 / M43_172 internal ROM capture. Console messages, errors, comments, launcher instructions and new output filenames are English. The source and launcher filenames are retained for compatibility.

## Requirements

- Windows with .NET Framework 4 and its 32-bit compiler at `%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe`.
- do-it-auto ADS/OBD interface on physical RS-232 COM1 and the original working 20-pin adapter.
- Ignition on, engine stopped, adequately charged battery.
- Close Tool32, INPA and other diagnostic applications before starting.
- The previously tested patched `Api32.dll` and working `EdiabasLib.config` in `C:\EDIABAS\BIN`.
- The analyzed `DME13_4.prg` in `C:\EDIABAS\ECU`.

Required SHA-256 digests:

| File | SHA-256 |
|---|---|
| Patched `Api32.dll` | `db58d789c7eac7d2f0d58cecbf4ffab2c975c36e871c4e80393a55ed0beda7c6` |
| `DME13_4.prg` | `777bf36668a8fa950e41ad5d679ec17f0ca2368ee0d0ab4343e27e17addd267b` |

Runtime files are supplied by the owner's installation; they are not included. No Python, NuGet or PowerShell is required for extraction. Keep a backup of the original DLL.

## Start a read

1. Extract the package into a writable directory. Do not run it inside the ZIP.
2. Keep `RomReader.cs`, `Start-ROM-Reader.cmd` and `RomReader.exe.config` together.
3. Connect the interface and prepare the vehicle as above.
4. Double-click `Start-ROM-Reader.cmd`. It compiles and runs `RomReader.exe` as an x86 process. The title must say `ADS ROM Reader v1.3`.
5. If asked, enter the directory containing the DLL or PRG, without the filename.
6. Type `READ` exactly and press Enter to start both passes.
7. Wait for completion. The previous hardware session took roughly ten minutes including checks. Keep other diagnostic applications closed.
8. Keep the entire output directory displayed by the reader, including both pass files and logs. Close the reader before switching off ignition.

If you previously compiled v1.2, run the launcher again to rebuild. Launching the old executable directly does not update it.

## Checks and read scope

The reader checks the exact DLL/PRG hashes, ADS/COM1 settings, Bosch hardware number `0261203276`, motor identification `M43_172`, and the prefix bytes previously confirmed in Tool32. It reads CODE addresses `0x0000–0x1FFF` inclusive (8192 bytes), twice, in 16-byte blocks.

For each result it requires N+1 bytes and a final `03`, then saves only the first N bytes. Other `03` values inside the ROM payload are preserved. The final verified BIN is created only when both full passes match byte for byte.

The explicit jobs are `IDENT` and `ROM_LESEN`. Opening the PRG also invokes its normal `INITIALISIERUNG`. The reader sets `EcuPath` for its session. It does not patch the installed DLL or change configuration files.

## Output

Each run creates a new directory under `Documents\MappaB16_ROM\<timestamp>_<id>`.

| File | Contents |
|---|---|
| `startup.txt` | Runtime architecture, paths and startup errors |
| `session.txt` | Identity, progress, hashes and success/failure messages |
| `read_1.bin` | Complete first pass, 8192 bytes |
| `read_2.bin` | Complete second pass, 8192 bytes |
| `ROM_0000_1FFF_VERIFIED.bin` | Final copy, created only after both full passes match |
| `SHA256.txt` | SHA-256 digest and final filename |
| `*.part` | Incomplete pass; never treat it as a complete ROM |

`VERIFIED` means the two passes match. The selected address range alone does not establish the full physical capacity of the Bosch chip. This utility does not combine the capture with the external EPROM or produce a flash image.

## Errors and interruption

If compilation fails, preserve the complete compiler output. If extraction fails, preserve `startup.txt`, `session.txt` if present, partial files and ADS traces. Do not bypass identity/hash guards or change a working ADS setup to silence an error.

To stop deliberately, close the console window rather than switching off ignition during communication. Partial data is retained. The next run starts from the beginning in a new directory; there is no resume or automatic retry.

## Alternate installation paths

After compilation, run from a command prompt:

```cmd
RomReader.exe "D:\EDIABAS\BIN" "D:\EDIABAS\ECU"
```

## Validation

The successful physical two-pass extraction used v1.2. Version 1.3 changes presentation strings, the confirmation input and output filenames; C# executable structure outside strings/comments is unchanged. The English revision has not been compiled or executed on Windows here and has not undergone another ECU run. Framework or operating-system errors may follow the Windows language even though application messages are English.

Historical captures keep their original Italian filenames; they are not renamed. The complete repository includes the experiment history, patch recipe, setup guide and migration mapping in `docs/`.

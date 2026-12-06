# Repeating the successful ROM extraction

## Prerequisites

- The documented Bosch `0261203276` / M43_172 ECU, with its normal external EPROM fitted.
- do-it-auto ADS/OBD interface, physical RS-232 **COM1**, original working 20-pin adapter.
- The exact patched Api32 wrapper described in [API32_PATCH.md](API32_PATCH.md).
- The original DME13_4.prg supplied in the owner's DME.zip. Required SHA-256: `777bf36668a8fa950e41ad5d679ec17f0ca2368ee0d0ab4343e27e17addd267b`.
- Installed .NET Framework 4 compiler: `%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe`.

The software refuses a different DLL/PRG hash, even if the filename is the same. A documented source change and new validation would be needed to support another build.

## PC configuration

Keep `EdiabasLib.config` next to the installed wrapper in `C:\EDIABAS\BIN`. The relevant working settings are:

```xml
<configuration>
  <appSettings>
    <add key="Interface" value="ADS"/>
    <add key="AdsComPort" value="COM1"/>
    <add key="ApiTrace" value="1"/>
    <add key="IfhTrace" value="3"/>
    <add key="IfhTraceBuffering" value="0"/>
    <add key="TracePath" value="C:\EDIABAS\TRACE_ADS"/>
  </appSettings>
</configuration>
```

The existing EDIABAS.INI also uses `Interface=ADS`, `Simulation=0` and `EcuPath=C:\EDIABAS\ECU`. Its trace settings differ, but the explicit EdiabasLib config values were confirmed active by the recorded trace. Do not mix this setup blindly with a native BMW ADS32 driver installation or a different interface.

The original INI/config files are preserved in the private archive. The example in `examples/EdiabasLib.config.example` is documentation, not an instruction to replace a working installation.

## Manual confirmation in Tool32

Use ignition on, engine stopped. Run one diagnostic application at a time.

```text
apiJob("DME13_4","ident","","")
```

Expected: `JOB_STATUS=OKAY`, `ID_HW_ZULIEFERER=0261203276`, `ID_MOTOR=M43_172`.

```text
apiJob("DME13_4","rom_lesen","0x0000;0x10","")
```

Expected 17-byte result:

```text
02 00 73 02 20 00 FF FF FF FF FF 02 20 10 FF FF 03
```

The first 16 bytes are ROM data. The final `03` is the extra result terminator in this PRG/session. The one-byte confirmation reads were:

```text
0x0000;0x01 -> 02 03
0x0001;0x01 -> 00 03
```

Close Tool32 before starting the automatic reader.

## Automatic reader v1.3 (English)

1. Extract `src/rom-reader-ads/` into a writable folder. Keep the `.cmd`, `.cs` and `.exe.config` together.
2. Keep the battery adequately charged for the session; ignition on, engine stopped.
3. Double-click `Start-ROM-Reader.cmd`. It compiles the source as an **x86** executable using the installed .NET Framework compiler, then runs it.
4. If the standard path does not contain DME13_4.prg, enter the directory containing it. Enter a directory, not the PRG filename.
5. At the prompt, type **READ** and press Enter.
6. Wait for both passes. In the successful session each pass took several minutes; total time was approximately ten minutes including setup and checks.

The application checks the DLL and PRG hashes before opening jobs, then ADS/COM1 settings and ECU identity. It rechecks the known initial bytes before reading 512 blocks per pass. It invokes only IDENT and ROM_LESEN, plus the PRG's normal INITIALISIERUNG during opening.

## Output files

Results are written to `Documents\MappaB16_ROM\<timestamp>_<id>\`:

| File | Meaning |
|---|---|
| `startup.txt` | Runtime architecture, paths and startup errors |
| `session.txt` | Identity, progress, hashes, success or failure |
| `read_1.bin` | Complete first pass, 8192 bytes |
| `read_2.bin` | Complete second pass, 8192 bytes |
| `ROM_0000_1FFF_VERIFIED.bin` | Created only after byte-for-byte equality |
| `SHA256.txt` | Final BIN digest |
| `*.part` | Incomplete pass, not a complete ROM |

The app validates N+1 response bytes and exactly one trailing `03`, then saves only the first N. It never removes matching bytes from inside the payload. Every run creates a new output directory. Failed or incomplete reads are not padded or silently treated as valid.

Close the reader before switching off ignition. For a deliberately interrupted session, closing the console leaves partial data; a new run starts from the beginning. Keep the two original pass files, not only the final copy.

## Troubleshooting boundaries

| Symptom | Next evidence |
|---|---|
| csc.exe missing | Copy the launcher message; no ECU job has started |
| C# compile error | Copy the full compiler output |
| DLL/PRG hash rejected | Compare the inventory and actual filenames; do not bypass the guard by renaming arbitrary files |
| Configuration rejected | Check active EdiabasLib.config; the reader expects the documented ADS/COM1 setup |
| IFH-0009 | Save TRACE_ADS; it can represent a malformed handshake, not only total electrical silence |
| Result length/terminator mismatch | Preserve session.txt and TRACE_ADS; do not trim arbitrary bytes |
| Dumps differ | Keep both files; no verified final BIN should be created |

v1/v1.1 PowerShell launch errors are historical and are avoided by v1.2 and v1.3. No PowerShell upgrade is required for this extraction path.

The English v1.3 changes text, confirmation input and output filenames. Hardware extraction was demonstrated with v1.2; v1.3 has not been run on the ECU. See [the migration guide](ROM_READER_ENGLISH.md).

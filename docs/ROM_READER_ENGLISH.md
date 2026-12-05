# English ROM reader update: v1.2 to v1.3

Version 1.3 translates the active ADS reader and its documentation into English. The historical v1.2 ZIP, original logs, and capture evidence retain their original contents. The XDF research snapshot and earlier Python prototype are separate historical components.

## What changes

- Console title, startup messages, progress, errors and source comments are English.
- The launcher displays English compiler/error messages and an explicit English close prompt. Operating-system or framework-generated messages may still follow the Windows language.
- Start a read by typing `READ` exactly, followed by Enter.
- New output filenames follow the mapping below. Existing captures are not renamed.

| v1.2 filename or input | v1.3 filename or input |
|---|---|
| `LEGGI` | `READ` |
| `avvio.txt` | `startup.txt` |
| `sessione.txt` | `session.txt` |
| `lettura_1.bin` | `read_1.bin` |
| `lettura_2.bin` | `read_2.bin` |
| `lettura_1.bin.part` | `read_1.bin.part` |
| `lettura_2.bin.part` | `read_2.bin.part` |
| `ROM_0000_1FFF_VERIFICATA.bin` | `ROM_0000_1FFF_VERIFIED.bin` |

`SHA256.txt` refers to the new final filename. The output parent remains `Documents\MappaB16_ROM`. Source, class and launcher names (`LettoreRom.cs`, `LettoreRom.exe.config`, `Avvia-Dump.cmd`) are retained for existing build commands and configuration compatibility.

## Update the Git repository

Close the reader first. Extract the update ZIP into the existing repository root, beside `README.md`, allowing replacement of matching files. The update ZIP has repository-relative paths and contains no `.git` directory or runtime DLLs.

```bash
git status
git diff --stat
git add README.md CHANGELOG.md docs src/rom-reader-ads examples evidence/ENGLISH_READER_VALIDATION.json FILE_MANIFEST.json
git commit -m "Translate ADS ROM reader and documentation into English"
git push
```

Alternatively, use the complete English source ZIP as a fresh source copy. Keep your existing `.git` directory and remote settings when updating an existing checkout.

## Run the English reader

Follow [setup and extraction](SETUP_AND_EXTRACTION.md). Run `Avvia-Dump.cmd` to rebuild from the updated source; this replaces any locally compiled v1.2 executable. A separately launched old executable will still show the old prompts. The new title must report `ADS ROM Reader v1.3`.

The reader still requires the exact patched DLL, PRG and ADS/COM1 configuration. The standalone reader ZIP includes source, launcher, CLR config and an English README; it does not bundle third-party runtime files.

## Validation limits

The C# source was compared with v1.2 after masking strings and comments; its executable structure is identical. The allowlist, native API declarations, hash checks, ECU identity, prefix reads, timing, two-pass comparison and response framing are retained. The input/output string changes above are intentional observable differences.

This English revision has not been compiled or executed on Windows here and has not undergone a new ECU extraction. Hardware success belongs to the original v1.2 session. See [validation](VALIDATION.md).

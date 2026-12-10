# Validation record

## Hardware evidence

Download the [original SW914 EPROM](../firmware/sw914/Original_SW914.bin) and the [verified internal ROM](../firmware/sw914/ROM_0000_1FFF_VERIFIED.bin). Their SHA-256 values are recorded below.

The owner's capture archive contains `lettura_1.bin`, `lettura_2.bin`, the final verified BIN, SHA256.txt, avvio.txt and sessione.txt. All three BIN files were independently compared during packaging.

| Check | Result |
|---|---|
| Each BIN length | 8192 bytes |
| Pass 1 versus pass 2 | Byte-for-byte identical |
| Final BIN versus both passes | Identical |
| Declared SHA-256 versus recomputed digest | Match |
| Prefix versus manual Tool32 reads | Match |
| Full-ROM SUM16 | `B51F` |
| Original EPROM stored checksum | `C6A2` at file `1F00/1F01`, big-endian |
| Checksum using measured ROM bytes | `C6A2` |

```text
ROM SHA256:
7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62

Original SW914 EPROM SHA256:
defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a
```

## Checksum derivation

For this exact SW914 profile:

```text
internal_sum = sum(internal_rom[0x0000:0x2000]) & 0xFFFF = 0xB51F
calculated = (sum(eprom[0x0000:0x1F00])
              + sum(eprom[0x2000:0x8000])
              + internal_sum) & 0xFFFF
stored = big_endian_word(eprom[0x1F00:0x1F02])
calculated = stored = 0xC6A2
```

The internal contribution is now measured from the captured bytes. Earlier XDF notes correctly described it as inferred at that earlier stage. This independent consistency check strengthens the ROM/EPROM pairing but does not prove every routine's meaning or absolute read access coverage beyond the captured range.

## 1000 rpm idle-reference test

The comparison uses a 32 KiB SW914 test EPROM for Bosch 0261203276. The engine-speed references below use the XDF conversion of 10 rpm per raw count.

| Table header | Cell offset | Original reference (rpm) | Test reference (rpm) |
|---|---|---|---|
| `0x53F5` | `0x53FB` | 1200 / 900 / 760 / 760 | 1200 / 1000 / 1000 / 1000 |
| `0x53FF` | `0x5405` | 1200 / 900 / 820 / 820 | 1200 / 1000 / 1000 / 1000 |
| `0x5409` | `0x540F` | 1200 / 1000 / 850 / 850 | 1200 / 1000 / 1000 / 1000 |

The binary comparison found eight changed table bytes and two checksum bytes. Using the verified internal ROM, the calculated checksum and the word stored at `0x1F00` both equal `0xC728`. The table axes retain their original bytes. These are offline checks of the file. The active reference and idle response on the vehicle remain unverified.

## Reproduce the checks

After extracting the private capture archive:

```sh
python tools/verify_artifacts.py /path/to/lettura_1.bin /path/to/lettura_2.bin --eprom /path/to/original_SW914.BIN
python tools/patch_api32.py /path/to/original/Api32.dll --check
python -m unittest discover -s tests -v
```

`verify_artifacts.py` is read-only. It requires the known project hashes and rejects identical unrelated 8-KiB files. It does not declare arbitrary captures authentic solely because two files match.

Existing XDF checker:

```sh
python research/xdf-sw914-v9/verify_checksum_914.py /path/to/original_SW914.BIN
python research/xdf-sw914-v9/inspect_sw914.py /path/to/original_SW914.BIN --original /path/to/original_SW914.BIN
```

Some historical research builders need the old workspace layout, reference SW591/combined ROM data or third-party SDK headers. They are retained for traceability, not represented as fully self-contained rebuilds. See SOFTWARE_INVENTORY.md.

## Software tests versus physical tests

- Exact patched DLL: opcode/PE/.NET structural checks and successful owner hardware tests.
- C# reader v1.2: compiled and executed on the owner's Windows machine; full two-pass extraction succeeded.
- Python prototypes: historical synthetic-core/serial tests; earlier GUI/serial observations do not equal full ROM extraction.
- Current packaging tools: offline rejection tests and real artifact checks recorded in `evidence/PACKAGING_VALIDATION.json`.
- GitHub Actions workflow: supplied for future runs. Its presence does not mean CI has already run or passed remotely.

No modified-firmware vehicle test, full MCU emulation, complete axis-unit validation or total internal-chip-capacity measurement is claimed.

## English reader v1.3

The v1.3 source differs from v1.2 only in string values and comments; executable structure was compared after masking those tokens. The `LEGGI` confirmation literal becomes `READ`, and new outputs use English filenames. Hash guards, API signatures, identity checks, timeouts, block sizes, terminator handling and byte comparison are unchanged. The launcher retains its compile/run commands and adds an English close prompt. This revision has not been compiled or run under Windows here and has not been tested on the ECU. The successful hardware capture above remains evidence for v1.2.

# Exact ADS wrapper patch

## Scope and evidence

This is a recipe for one exact user-supplied EdiabasLib Win32 wrapper, resource version **7.3.0.500**. It is not an upstream release or a universal patch for ADS interfaces.

| Property | Original | Modified |
|---|---|---|
| Size | 843,776 bytes | 843,776 bytes |
| SHA-256 | `632af43d5d8adde08546a0534e478fb155f779f3c03b07f0b2f8fd01c0234379` | `db58d789c7eac7d2f0d58cecbf4ffab2c975c36e871c4e80393a55ed0beda7c6` |

| File offset | Method in EdInterfaceObd | Old IL | New IL |
|---|---|---|---|
| `0x12751` | `get_HasAutoBaudRate` no-delegate return | `17`: ldc.i4.1 | `16`: ldc.i4.0 |
| `0x12771` | `get_HasAutoKwp1281` no-delegate return | `17`: ldc.i4.1 | `16`: ldc.i4.0 |

These are **file offsets**, not RVAs or ECU addresses. The actual DLL was inspected using dnfile/dncil; each location was the final default Boolean return before `ret`. Both methods still call an external capability delegate when one is present. The wrapper had no strong-name signature or Authenticode certificate in the inspected image.

The default path now uses the existing non-autobaud/non-automatic-acknowledgement logic. The change can affect other KW71/KWP1281 sessions that share this fallback. DS2 success on other modules before the patch did not prove this initialization path was correct.

## Reproduce without a .NET disassembler

```sh
python tools/patch_api32.py ORIGINAL/Api32.dll --check
python tools/patch_api32.py ORIGINAL/Api32.dll NEW/Api32.dll
```

Python 3.8+ and its standard library are sufficient. The exact input hash is required. The output must not already exist. The script verifies the patched hash before writing and does not connect to a vehicle.

## Install for this documented setup

1. Close all EDIABAS applications.
2. Back up the current `C:\EDIABAS\BIN\Api32.dll` to an unused backup filename. Do not overwrite an existing backup.
3. Install the matching modified DLL in that directory. Keep the original and modified hashes recorded.
4. Keep the documented ADS/COM1 config and original adapter.
5. Use Tool32 and DME13_4 `IDENT` with no arguments first. Confirm the expected ECU identity.
6. Continue only with the read-only ROM procedure.

To roll back, close all EDIABAS applications, remove the modified DLL and restore the preserved original under `Api32.dll`. This changes the PC diagnostic runtime, not ECU firmware.

## What the evidence does and does not show

Original trace: `43520`, key bytes `81 55`, invalid block ending, IFH-0009. Modified wrapper: successful IDENT, manual reads and two full captures. This supports the patch as a working correction for the documented setup. Because both capability fallbacks were changed together, it does not isolate a single-bit causal experiment or establish that arbitrary timing changes are safe.

The fixed value 43520 is exactly `(0x5500 << 1)`. It should not be copied into Windows COM settings as a diagnosed wire baud rate.

## Upstream and licensing

- [EdiabasLib repository](https://github.com/uholeschak/ediabaslib)
- [Interface implementation](https://github.com/uholeschak/ediabaslib/blob/master/EdiabasLib/EdiabasLib/EdInterfaceObd.cs)
- [ADS subclass](https://github.com/uholeschak/ediabaslib/blob/master/EdiabasLib/EdiabasLib/EdInterfaceAds.cs)
- [Upstream GPLv3 license](https://github.com/uholeschak/ediabaslib/blob/master/license.md)

The binary was supplied by the owner; its exact upstream build commit is unknown. A current source link is explanatory, not proof of a reproducible build of that historical DLL. The public source package includes the hash-guarded patch recipe, not a replacement claim for upstream source-compliance obligations. Original and patched runtime copies are in the separate private archive.

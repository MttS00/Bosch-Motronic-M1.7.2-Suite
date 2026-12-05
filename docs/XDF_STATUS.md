# XDF SW914 status after the internal-ROM capture

## Preserved baseline

`research/xdf-sw914-v9/` is an unchanged extraction of `BMW_M43B16_SW914_XDF_Research_v9.zip`:

- `M43B16_276_SW914_Raw_Research_v9.xdf`.
- 183 table definitions and 47 scalar definitions.
- `BMW_M172_276_914_Checksum.dll`, version 1.1.0, plus its C source.
- Address/axis audits, signal-origin research, map-selection research, direct-curve analysis and historical test reports.

No v10 XDF, new unit conversion or firmware patch is produced by this Git packaging task. Original historical documents and tests have not been rewritten to appear as new validations.

## Newly established fact

The internal range CODE `0000–1FFF` is now available from two identical physical diagnostic reads. Its SUM16 is B51F, matching the prior inferred value. The original SW914 external checksum validates as C6A2 when the actual measured bytes are used.

## Analysis memory model

The existing firmware research uses the following reconstruction model:

| CPU CODE address | Source bytes |
|---|---|
| `0000–1FFF` | Captured internal ROM, same offset |
| `2000–7FFF` | External 32-KiB EPROM, same file offset |
| `8000–9FFF` | External EPROM file offsets `0000–1FFF` |

For the external range, file offset is `CODE & 0x7FFF`. This is a firmware-consistent analysis mapping, not a newly measured bus-address trace. A hypothetical combined analysis image would therefore be `internal + eprom[0x2000:] + eprom[:0x2000]`, not a naïve concatenation of the two files. No such image in this package is offered for flashing.

Examples in the captured prefix include `02 00 73` and interrupt vectors jumping to `2000`, `2010`, `2030` and `2050`. Those bytes support the reconstruction but do not validate the complete behavior of the target routines.

## Next research, not yet completed

1. Check the actual decoder and helpers at CODE `0400/046A/0493` against assumptions used by prior axis research.
2. Trace the actual internal helpers called by the external selector, interpolation and postprocessing routines.
3. Resolve the internal consumer at `104C` and its relationship to the previously traced XDATA writes.
4. Establish physical signal scales only from real firmware evidence and supporting measurements.
5. Update the XDF as a distinct reviewed version after those findings, preserving current raw definitions and provenance.

The current XDF deliberately uses raw identity conversions rather than asserting validated RPM, load percentage, ignition degrees or milliseconds. Recovering the ROM enables that analysis; it does not automatically complete it.

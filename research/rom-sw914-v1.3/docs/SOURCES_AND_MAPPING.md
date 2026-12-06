# Source identity and CODE mapping

Hardware context: BMW E36 316i M43B16, Bosch 0261203276. Software image in this
analysis is the photographed SW914 variant, not the earlier SW591 comparison.

| Source | Bytes | SHA-256 |
|---|---:|---|
| Captured internal ROM | 8192 | `7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62` |
| Original external SW914 EPROM | 32768 | `defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a` |
| Optional combined CODE analysis image | 40960 | `16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a` |

The owner reports extraction through the purchased ADS interface and the tool
built in another chat. The earlier handoff records two identical v1.2 reads;
the current attachment matches their hash. This research session did not
perform a third hardware read.

The external image was recovered from the owner's previously saved private
archive. Both archived external copies had the same expected hash. The
`data/axis_audit_v9.json` fixture is copied unchanged from `AXIS_AUDIT.json`
in `BMW_M43B16_SW914_XDF_Research_v9.zip` inside that archive. The prior research
MIT license is retained. The interpreter and current validators were written
for this release; the earlier v6 interpreter supplied a separate first-pass
axis check in the previous analysis session.

## Address spaces

| CODE address | Byte source |
|---|---|
| 0000–1FFF | Internal offsets 0000–1FFF |
| 2000–7FFF | External offsets 2000–7FFF |
| 8000–9FFF | External offsets 0000–1FFF |

`combined = internal + external[0x2000:] + external[:0x2000]`.
The mapping comes from the established SW914 external research and is
consistent with reset `0000 → 0073 → 20E0 → 6000`. It is not a new electrical
address-decoder measurement. The test interpreter uses a 64 KiB CODE buffer;
synthetic test data use A000 and above. Those synthetic bytes are never
written into either input file.

For Ghidra analysis, use CODE base 0000 for the combined image and keep direct
RAM, indirect upper RAM and SFR addressing distinct. This package does not
select or validate a specific Ghidra processor-language definition. In
particular, the older CIP-51 selection should not be treated as proof of the
Bosch MCU derivative. This release's interpretation uses the encountered
MCS-51 instruction encodings and explicitly avoids assigning unknown SFR names.

## Checksum

Internal byte sum modulo 65536 is B51F. The existing SW914 model sums this
with external offsets 0000–1EFF and 2000–7FFF modulo 65536. The result is C6A2,
matching the stored big-endian word at external offset 1F00. That stored word
maps to CODE9F00. External offsets 1F00–1FFF are excluded by this existing model.

The combined CODE image is a **disassembly artifact, not an EPROM programming
image**. Its ordering and length deliberately differ from the physical EPROM.

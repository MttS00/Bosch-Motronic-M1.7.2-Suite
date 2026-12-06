# Changelog

## 1.3 — 2026-12-05

- Execute continuous 3140–3252 bridge in 12,216 cases.
- Add TEST v10 XDF:185 tables,47 constants; two new raw arrays at4770/4780.
- Preserve all inherited numeric definitions and checksum configuration.
- Add reproducible builder and 32 synthetic cell/checksum edit checks.
- Total recorded firmware trials 741,913; 18 instruction tests; no new CPU changes.


## 1.2 — 2026-12-05

- Add continuous 314C–3252 validation and documented state effects.
- Establish descriptor+35 as a calibration-derived minimum.
- Document signed-magnitude RAM60 and bit41 bypass scope.
- Add 16,864 cases and two instruction tests; rerun prior suites.
- Current total: 729,697 firmware trials and 18 synthetic tests.


## 1.1 — 2026-12-05

- Identify the direct packet reader at 12F4 in the 12EF block and document
  its controlled-context transformation into RAM57–59.
- Separate the verified 104C prefix, which reads XDATA0043–004A, from the direct
  packet-consumer investigation. Preserve the untested deeper control path.
- Add 0562 word-product truncation and 05A7 signed-shift contracts and tests.
- Execute the producer/writer/consumer sequence under controlled harness state.
- Validate the local 3140 downstream use, 323B saturated complement and three
  SFR-word addition fragments without claiming a continuous hardware path.
- Extend the interpreter with MOVX and direct/indirect register transfers;
  add four synthetic tests and rerun the previous validation suites.
- Add 369,158 firmware-fragment trials, for a release total of 712,833, plus
  16 synthetic instruction tests. Preserve exact input hashes and XDF fixture.
- Include all v1.0 material; do not change XDF numeric definitions, firmware,
  or any remote repository. Physical units remain unresolved.

## 1.0 — 2026-12-05

- First self-contained captured-ROM research supplement, with axis decoder,
  dispatch/interpolation, selector association, majority helper, multiplication
  and bounded-shift evidence.
- 343,675 firmware-fragment trials and 12 synthetic instruction tests.
- Original source identities and checksum cross-check; private CODE image
  builder; initial evidence boundaries and repository integration instructions.

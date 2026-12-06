# Changelog

## TEST v12 — 2026-12-06

- Add PRG-equivalent candidate temperature labels to 52 RAM38 and 10 RAM37 audited axes.
- Apply the same qualified temperature view to five existing constants; keep a fully raw reference XDF alongside it.
- Record the 15:40 session's four RPM plateaus, raw/converted arithmetic and remaining calibration limits.
- Clarify that diagnostic 003C x10 does not independently establish map-selector RAM3B x40.
- Describe 42C3/42FC as raw encoded-period gate words. Preserve little-endian storage and do not label 2114 as 2114 rpm.
- Preserve all main Z-cell equations, calibration storage descriptors, checksum definition and plugin v1.1.0.
- Add reproducible generation and offline structural/conversion validation.

This revision changes display definitions and evidence annotations. It does not modify or include an ECU BIN and does not resolve full-range RPM decoding or independently validate physical temperature calibration.

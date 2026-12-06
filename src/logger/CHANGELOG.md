# Logger changelog

## 1.2 — 2026-12-06

- Append actual per-job raw response/request bytes and unscaled values to CSV, without changing the live columns or renderer.
- Decode the 17 PRG-declared analog profiles and ten digital fields; preserve trace evidence and explicit missing/ambiguous/error states.
- Keep converted values and their existing quality labels unchanged.
- Keep demo raw values empty and clearly distinguish simulated data.
- Fix local COM-port selection so the selected value is actually written before initialization.
- Always compile from source when launched, avoiding a stale v1.1 executable.
- Add English documentation and offline tests.

No new ECU/Windows execution or USB-adapter compatibility is claimed.

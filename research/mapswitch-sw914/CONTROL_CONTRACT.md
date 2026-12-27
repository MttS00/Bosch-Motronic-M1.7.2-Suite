# SW914 MapSwitch control contract — accelerator only, engine stopped

**Owner-approved scope; implementation and hardware signal qualification pending.**
Supersedes the provisional brake-pedal input in the v0.2/v0.3 research.
There is no requirement to switch maps while the engine is running, including
at idle, while cranking or with the vehicle moving. No brake wiring alteration
or additional switch is planned. The DME has a throttle-position potentiometer
input; the exact physical scaling, diagnostic addresses, firmware raw operands,
update cadence and validity checks for this SW914 still need verification.

## Interaction

1. Ignition on (engine off), vehicle secured and stationary; begin with the
   accelerator fully released. Require verified valid, fresh engine-stopped
   and stationary conditions and a stable released TPS state.
2. Hold the accelerator at a validated near-full-travel threshold for a
   nominal 5 seconds to enter the selection menu. On entry, pending = active.
   Release completely before the next gesture is accepted.
3. A short full press followed by a full release advances the pending slot
   (1 -> 2 -> 1). No change to active calibration on a short press.
4. A separate nominal 5-second hold confirms the pending slot and exits the
   menu, **only** if all enable conditions remain valid throughout. Require
   full release before another menu may be entered. Driver releases the
   accelerator fully before starting the engine.
5. Loss of any enable condition, invalid/stale data, implausible TPS, cranking
   or detected movement, or menu timeout aborts selection without applying
   the pending slot. No software intervention in the starter, ignition,
   throttle or engine-control outputs is proposed.

The timings above are nominal, inherited from the synthetic menu model;
thresholds, hysteresis, debounce, sampling cadence and timeout still need
qualification. A raw zero, missing response, transient data or an unverified
or stale signal must never be treated as proof of engine stopped or stationary.
A sustained or stuck high TPS at key-on cannot arm the menu. A short press
must not be counted repeatedly due to bouncing or a prolonged hold.
The current state concept resets to Map 1 on power-on; a confirmed map
is selected for the powered session, pending dedicated RAM/reset validation.
No nonvolatile persistence or engine-start interlock is requested.

## Implementation and verification gates

- Validate the original throttle sensor path and exact firmware signal;
  calibrate separate pressed/released thresholds with hysteresis against
  measured travel, not assumed ADC values. Confirm plausible range and
  available validity/fault information.
- Independently verify crank/engine stop and vehicle speed/stationarity
  signals, freshness and behavior during crank, reset and abnormal reads.
  No single raw speed-like byte may satisfy both conditions. Use verified
  inhibit logic, not driver intention alone.
- Keep the selected calibration fixed throughout normal engine operation.
  Inhibit menu entry, advance and confirmation during cranking/running or
  motion. An abort must not change the already-confirmed slot. Fault handling
  for corrupt active state must be separately reviewed rather than assuming
  an unvalidated mid-operation slot reset.
- Identify a proven scheduler, physical RAM and reset initialization,
  validate interrupt/stack/timing behavior, checksum and calibration ownership.
  Coordinate with Extended Logging before composing anything.
- Feedback from a verified read-only status is preferred for early testing;
  no cluster, warning lamp or other output manipulation is specified.

## Next non-invasive stock capture

Use the known-working original program logic (the owner's validated injector
calibration may remain installed) and native ADS connection,
engine off, ignition on, vehicle stationary and secured. Capture decoded
and raw available TPS voltage/angle, RPM and vehicle speed continuously:
released for 5 s; make three distinct full presses (about 1 s each), with
at least 3 s released between them; then one approximately 5 s hold and
full release. Keep the engine off throughout; no output commands, no
custom write jobs and no unvalidated firmware. Record event timing.
This is a way to correlate original diagnostic channels; exact MCU RAM
ownership and engine-stopped validity still require separate analysis.
No data from this procedure has yet been collected under this contract.

The v0.2/v0.3 machine-code menu and dispatcher results are historical
offline evidence with a synthetic binary press input. They are not proof
of physical TPS integration. No programming image is supplied.

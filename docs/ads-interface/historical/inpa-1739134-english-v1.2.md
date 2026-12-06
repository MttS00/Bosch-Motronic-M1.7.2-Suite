# INPA English for BMW 1739134 / DME13_4

Extract this ZIP into a new writable folder on the laptop. Connect ADS on COM1, switch the ignition on and leave the engine off. Close Tool32, INPA and the ROM reader, then run Prova-INPA.cmd. Routine use disables detailed EDIABAS tracing in the temporary copy. Run Prova-INPA-con-tracce.cmd only to record a diagnostic session.

In the INPA copy select Shift+F9 > E36 > Engine > DME 1.7 for M42 / M43. The script still identifies itself as DME 1.3. That title comes from the diagnostic script. Select Ident to read the BMW and Bosch identifiers.

The menus, button labels and status screen labels are translated. Data supplied by the ECU or by the EDIABAS diagnostic files can still appear in the original language. The script uses the same 1739134 to DME13_4 mapping as the working test. The changes are confined to the new copy.

## Read-only comparison

Close INPA and Tool32, connect ADS on COM1, turn the ignition on and leave the engine off. Run Controlla-valori.cmd. The probe checks the BMW and Bosch identifiers before it reads the production number, battery voltage, temperatures, ignition angle and throttle voltage from DME13_4. It records each returned value, job status and elapsed time. The report valori.txt and EDIABAS traces are in the tracce folder printed on screen. Send that folder for comparison with the INPA display.

INPA shows Date# as a raw date code. Its calendar encoding is unverified.

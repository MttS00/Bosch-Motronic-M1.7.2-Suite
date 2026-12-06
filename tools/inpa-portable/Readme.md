# INPA English for BMW 1739134 / DME13_4

Copy this source folder to a writable location on the laptop. For live use, supply a local `runtime/` containing the compatible `Api32.dll`, `DME13-English.IPO`, `DME13_4.PRG` and `D_0010.GRP` from your own diagnostic setup. Connect ADS to its serial port, switch the ignition on and leave the engine off. Close Tool32, INPA and the ROM reader, then run Prova-INPA.cmd. Routine use disables detailed EDIABAS tracing in the temporary copy. Run Prova-INPA-con-tracce.cmd only to record a diagnostic session.

In the INPA copy select Shift+F9 > E36 > Engine > DME 1.7 for M42 / M43. The script still identifies itself as DME 1.3. That title comes from the diagnostic script. Select Ident to read the BMW and Bosch identifiers.

The menus, button labels and status screen labels are translated. Data supplied by the ECU or by the EDIABAS diagnostic files can still appear in the original language. The script uses the same 1739134 to DME13_4 mapping as the working test. The launcher writes Interface=ADS and AdsComPort directly to the new copy. Edit Porta-ADS.txt with the Windows port name (for example COM3). The default is COM1 and the same setting is used by all launchers in this ZIP. It works independently of the Interface setting in the installed EdiabasLib.config. The original EDIABAS installation can keep its own settings.

## Read-only comparison

Close INPA and Tool32, connect ADS to the configured port, turn the ignition on and leave the engine off. Run Controlla-valori.cmd. The probe checks the BMW and Bosch identifiers before it reads the production number, battery voltage, temperatures, ignition angle and throttle voltage from DME13_4. It records each returned value, job status and elapsed time. The report valori.txt and EDIABAS traces are in the tracce folder printed on screen. Send that folder for comparison with the INPA display.

INPA shows Date# as a raw date code. Its calendar encoding is unverified.
The original private kit used D_0010.GRP and DME13_4.PRG already verified on the original setup. It copies them to the session folder and leaves the installed EDIABAS objects in place. The laptop must still have INPA OLD in C:\EC-APPS\INPA_OLD and UTILITY.PRG in C:\EDIABAS\ECU.

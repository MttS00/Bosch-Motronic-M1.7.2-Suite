# Second INPA capture for the BMW E36 M43B16

This version uses Windows Toolhelp to list 32-bit modules from 64-bit PowerShell. It writes its output to a new capture folder.

1. Connect the original ADS interface to COM1 on the laptop, switch the ignition on and leave the engine off. Close Tool32, INPA and the ROM reader.
2. Run `Start-Capture.cmd`. In Tool32, open the same copy of `DME13_4.prg` used for the first capture and run IDENT. Close Tool32, press Enter in the console, and enter the job name and result.
3. For the INPA phase, open the same INPA OLD shortcut and select Shift+F9 > E36 > Engine > DME 1.7 for M42 / M43. Leave the error window open for at least three seconds. Close INPA, press Enter and enter the result.
4. Keep the `capture-*` folder locally. To share findings, extract the relevant sections and remove identifiers and private paths. A compatible Process Monitor can record INPALOAD.exe opening `Api32.dll`, `EdiabasLib.config`, `EDIABAS.INI`, `DME17.IPO` and `D_0010.GRP`. The module list identifies the loaded DLL, while file-open events show the actual paths of configuration files and scripts.

In the first capture, Tool32 loaded the PRG from `Documenti BMW\E36` and IDENT returned M43_172. INPA reached D_0010.GRP and stopped at automatic variant identification. The on-disk DLL hash differed from the verified patch. Recording loaded modules identifies the DLL seen by each process before changing the runtime or variant selection.

# INPA OLD test with the verified ADS DLL

Connect the original ADS cable to COM1, turn on the ignition and leave the engine off. Close Tool32, INPA and the ROM reader. Extract the complete archive to a writable folder on the laptop and launch `Prova-INPA.cmd`. The launcher starts a separate INPA OLD copy, sets EcuPath=C:\EDIABAS\ECU in its configuration, and leaves the installation folders intact.

In that copy, select Shift+F9 > E36 > Engine > DME 1.7 for M42 / M43. If the DME screen opens, try F2 (identification). If an error appears, capture the complete message. In either case leave the window open for a few seconds. Close the copy, return to the console and record the result. Share only the `tracce` subfolder and the screenshot.

The console should show the loaded DLL path and hash `DB58D789C7EAC7D2F0D58CECBF4FFAB2C975C36E871C4E80393A55ED0BEDA7C6`. If a different menu appears or the copy fails to start, keep the message and `prova.txt`. Temporary files remain under `prova-*` and can be removed after closing INPA.

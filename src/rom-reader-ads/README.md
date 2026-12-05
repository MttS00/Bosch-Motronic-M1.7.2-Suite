# Hardware-tested ADS reader v1.2

These are the exact source/launcher files used for the owner's successful two-pass capture. Their historical console prompts remain in Italian to preserve the tested artifact. `LEGGI` means READ.

Follow the English [setup guide](../../docs/SETUP_AND_EXTRACTION.md). Run `Avvia-Dump.cmd` on Windows with .NET Framework 4 installed. The launcher compiles an x86 executable. Do not run it while Tool32/INPA owns the serial port.

Required files from the owner's installation: exact patched Api32.dll, EdiabasLib.config and DME13_4.prg. These are hash-checked or configuration-checked; they are not bundled here. There are no NuGet/Python/PowerShell dependencies for extraction.

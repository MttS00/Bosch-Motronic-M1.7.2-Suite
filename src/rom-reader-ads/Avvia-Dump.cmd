@echo off
setlocal
set "ROM_CSC=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%ROM_CSC%" goto noframework
if not exist "%~dp0LettoreRom.cs" goto nosource
echo Compilazione del lettore .NET a 32 bit...
"%ROM_CSC%" /nologo /target:exe /platform:x86 /optimize+ /out:"%~dp0LettoreRom.exe" "%~dp0LettoreRom.cs"
if errorlevel 1 goto compileerror
"%~dp0LettoreRom.exe"
goto finish
:noframework
echo Compilatore .NET Framework 4 non trovato in:
echo %ROM_CSC%
echo Nessun collegamento alla centralina avviato. Riportare questo messaggio.
goto finish
:nosource
echo LettoreRom.cs non trovato. Estrarre tutti i file dello ZIP nella stessa cartella.
goto finish
:compileerror
echo Compilazione non riuscita. Copiare gli errori mostrati sopra.
echo Nessun collegamento alla centralina avviato.
:finish
echo.
pause
endlocal

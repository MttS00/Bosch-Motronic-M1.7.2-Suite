@echo off
setlocal
set "ROM_CSC=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%ROM_CSC%" goto noframework
if not exist "%~dp0RomReader.cs" goto nosource
echo Compiling the 32-bit .NET ROM reader...
"%ROM_CSC%" /nologo /target:exe /platform:x86 /optimize+ /out:"%~dp0RomReader.exe" "%~dp0RomReader.cs"
if errorlevel 1 goto compileerror
"%~dp0RomReader.exe"
goto finish
:noframework
echo .NET Framework 4 compiler not found at:
echo %ROM_CSC%
echo No ECU connection started. Please report this message.
goto finish
:nosource
echo RomReader.cs not found. Extract all ZIP files into the same directory.
goto finish
:compileerror
echo Compilation failed. Copy the errors shown above.
echo No ECU connection started.
:finish
echo.
echo Press any key to close this window.
pause >nul
endlocal

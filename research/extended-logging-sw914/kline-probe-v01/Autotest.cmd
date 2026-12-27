@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0SW914-KLine-Probe.ps1" -SelfTest
set result=%errorlevel%
echo.
echo Codice uscita: %result%
pause
exit /b %result%

@echo off
setlocal
set "collector=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if exist "%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe" set "collector=%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
"%collector%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Prova-INPA.ps1" -ReadValues -TraceDetails
pause

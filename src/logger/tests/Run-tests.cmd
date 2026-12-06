@echo off
setlocal
set "compiler=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
set "testapp=%TEMP%\MappaB16-Raw-Tests-%RANDOM%-%RANDOM%.exe"
if not exist "%compiler%" (
  echo .NET Framework 4 compiler not found.
  pause
  exit /b 1
)
if exist "%testapp%" exit /b 1
"%compiler%" /nologo /target:exe /platform:x86 /r:System.Core.dll /r:System.Xml.dll /out:"%testapp%" "%~dp0RawCaptureTests.cs" "%~dp0..\source\Acquisition.cs" "%~dp0..\source\AdsSettings.cs" "%~dp0..\source\RawCapture.cs"
if errorlevel 1 (
  pause
  exit /b 1
)
"%testapp%"
set "testresult=%ERRORLEVEL%"
del "%testapp%"
pause
exit /b %testresult%

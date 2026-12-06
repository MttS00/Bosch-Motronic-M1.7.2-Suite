@echo off
setlocal
set "app=%~dp0MappaB16-Logger.exe"
set "compiler=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%compiler%" (
    echo .NET Framework 4 compiler not found.
    pause
    exit /b 1
)
echo Compiling x86 Logger v1.2 with raw CSV support...
"%compiler%" /nologo /target:winexe /platform:x86 /optimize+ /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:System.Xml.dll /out:"%app%" "%~dp0source\Main.cs" "%~dp0source\Acquisition.cs" "%~dp0source\AdsSettings.cs" "%~dp0source\RawCapture.cs"
if errorlevel 1 (
    pause
    exit /b 1
)
:run
start "" "%app%" %*

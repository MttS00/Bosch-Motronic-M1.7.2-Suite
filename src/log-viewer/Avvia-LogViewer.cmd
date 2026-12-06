@echo off
setlocal
set "compiler=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
set "app=%`dp0MappaB16-LogViewer.exe"
if not exist "%compiler%" (
    echo Compilatore .NET Framework 4 non trovato.
    pause
    exit /b 1
)
"%compiler%" /nologo /target:winexe /platform:anycpu /optimize+ /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:Microsoft.VisualBasic.dll /out:"%app%" "%`dp0source\Main.cs" "%`dp0source\LogData.cs" "%`dp0source\Timeline.cs"
if errorlevel 1 (
    pause
    exit /b 1
)
start "" "%app%"

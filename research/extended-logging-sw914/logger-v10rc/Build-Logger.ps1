[CmdletBinding()]
param(
    [string]$StockDirectory = (Join-Path $PSScriptRoot '..\..\..\firmware\sw914'),
    [string]$OutputDirectory = (Join-Path $PSScriptRoot 'build')
)
$ErrorActionPreference = 'Stop'
$stock = (Resolve-Path -LiteralPath $StockDirectory).Path
$output = [IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Force -Path $output | Out-Null
$candidates = @(
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
)
$compiler = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $compiler) { throw 'Windows .NET Framework C# compiler not found.' }
$null = Get-Command node.exe -ErrorAction Stop
$demo = Join-Path $output 'demo_capture.json'
$content = (& node.exe (Join-Path $PSScriptRoot 'make_demo.js') $stock) -join "`n"
if ($LASTEXITCODE -ne 0) { throw 'Stock demo generation failed.' }
[IO.File]::WriteAllText($demo, $content + "`n", [Text.UTF8Encoding]::new($false))
$exe = Join-Path $output 'SW914-Logger-1.0-rc1.exe'
$test = Join-Path $output 'Test-Logger-1.0-rc1.exe'
$common = @('/nologo','/platform:anycpu','/optimize+','/r:System.Web.Extensions.dll','/r:System.Management.dll','/r:Microsoft.VisualBasic.dll')
$core = @((Join-Path $PSScriptRoot 'Protocol.cs'),(Join-Path $PSScriptRoot 'Inventory.cs'),(Join-Path $PSScriptRoot 'Session.cs'),(Join-Path $PSScriptRoot 'Preflight.cs'),(Join-Path $PSScriptRoot 'TraceEvidence.cs'),(Join-Path $PSScriptRoot 'TraceEvidenceTests.cs'),(Join-Path $PSScriptRoot 'TimingLab.cs'),(Join-Path $PSScriptRoot 'TimingTests.cs'),(Join-Path $PSScriptRoot 'RxProbe.cs'),(Join-Path $PSScriptRoot 'Qualification.cs'),(Join-Path $PSScriptRoot 'QualificationTests.cs'))
& $compiler @common /target:winexe "/out:$exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll "/resource:$demo,demo_capture.json" (Join-Path $PSScriptRoot 'Program.cs') (Join-Path $PSScriptRoot 'PreflightPage.cs') (Join-Path $PSScriptRoot 'TraceEvidencePage.cs') (Join-Path $PSScriptRoot 'TimingPage.cs') (Join-Path $PSScriptRoot 'QualificationPage.cs') @core
if ($LASTEXITCODE -ne 0) { throw 'GUI build failed.' }
& $compiler @common /target:exe "/out:$test" (Join-Path $PSScriptRoot 'Tests.cs') @core
if ($LASTEXITCODE -ne 0) { throw 'Test build failed.' }
$r = (& $test $demo (Join-Path $output 'test-output')) -join "`n"
if ($LASTEXITCODE -ne 0) { throw 'Protocol tests failed.' }
[IO.File]::WriteAllText((Join-Path $output 'logger-results-v10rc.json'), $r + "`n", [Text.UTF8Encoding]::new($false))
Write-Host "Built $exe (USB-only host preflight; ECU I/O disabled)"
Get-FileHash -LiteralPath $exe -Algorithm SHA256

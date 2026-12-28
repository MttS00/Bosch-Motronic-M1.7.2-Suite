[CmdletBinding()]
param(
    [string]$OutputDirectory = (Join-Path $PSScriptRoot 'build')
)
# Compila il logger con il compilatore C# incluso in Windows; non apre porte seriali.
$ErrorActionPreference = 'Stop'
$output = [IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Force -Path $output | Out-Null
$compiler = @(
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $compiler) { throw 'Compilatore C# di .NET Framework non trovato.' }
$executable = Join-Path $output 'SW914-KLine-Logger.exe'
& $compiler /nologo /warnaserror /optimize+ /target:exe /platform:anycpu "/out:$executable" `
    (Join-Path $PSScriptRoot 'KLine.cs') (Join-Path $PSScriptRoot 'Program.cs')
if ($LASTEXITCODE -ne 0) { throw 'Compilazione non riuscita.' }
Write-Host "Creato $executable"

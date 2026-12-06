param([switch]$TraceDetails, [switch]$ReadValues)

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class InpaModules
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct ModuleEntry
    {
        public uint Size, ModuleId, ProcessId, GlobalUsage, ProcessUsage;
        public IntPtr BaseAddress;
        public uint BaseSize;
        public IntPtr ModuleHandle;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string Name;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Path;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint processId);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool Module32FirstW(IntPtr snapshot, ref ModuleEntry entry);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool Module32NextW(IntPtr snapshot, ref ModuleEntry entry);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    public static string[] Paths(uint processId)
    {
        // Include both native and WOW64 modules from the native PowerShell host.
        IntPtr snapshot = CreateToolhelp32Snapshot(0x18, processId);
        if (snapshot == new IntPtr(-1)) throw new Win32Exception(Marshal.GetLastWin32Error());
        try
        {
            List<string> paths = new List<string>();
            ModuleEntry entry = new ModuleEntry();
            entry.Size = (uint)Marshal.SizeOf(typeof(ModuleEntry));
            if (!Module32FirstW(snapshot, ref entry))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            do { paths.Add(entry.Path); } while (Module32NextW(snapshot, ref entry));
            return paths.ToArray();
        }
        finally { CloseHandle(snapshot); }
    }
}
"@

$ErrorActionPreference = 'Stop'
$kit = Split-Path -Parent $MyInvocation.MyCommand.Path
$source = 'C:\EC-APPS\INPA_OLD'

$ecuDir = 'C:\EDIABAS\ECU'
$patched = Join-Path $kit 'runtime\Api32.dll'
$expected = 'DB58D789C7EAC7D2F0D58CECBF4FFAB2C975C36E871C4E80393A55ED0BEDA7C6'

function SHA256($file) {
    $stream = [IO.File]::OpenRead($file)
    try {
        $sha = [Security.Cryptography.SHA256]::Create()
        try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '') }
        finally { $sha.Clear() }
    } finally { $stream.Close() }
}
if (Get-Process -Name 'INPA','INPALOAD','INPA_IST','Tool32','LettoreRom' -ErrorAction SilentlyContinue) {
    throw 'Chiudi INPA, Tool32 e il lettore ROM prima del test.'
}
if (-not (Test-Path -LiteralPath (Join-Path $source 'BIN\INPALOAD.exe') -PathType Leaf)) {
    throw "INPALOAD.exe non trovato in $source."
}
if ((SHA256 $patched) -ne $expected) { throw 'Hash della DLL di prova non valido.' }

$config = New-Object System.Xml.XmlDocument
$config.LoadXml('<configuration><appSettings/></configuration>')


function Set-Setting($xml, $key, $value) {
    $settings = $xml.SelectSingleNode('/configuration/appSettings')
    $setting = $settings.SelectSingleNode("add[@key='$key']")
    if (-not $setting) {
        $setting = $xml.CreateElement('add')
        $setting.SetAttribute('key', $key)
        [void]$settings.AppendChild($setting)
    }
    $setting.SetAttribute('value', $value)
}
$apiTrace = '0'
$ifhTrace = '0'
if ($TraceDetails) {
    $apiTrace = '1'
    $ifhTrace = '3'
}
Set-Setting $config 'Interface' 'ADS'
$portFile = Join-Path $kit 'Porta-ADS.txt'
$adsPort = 'COM1'
if (Test-Path -LiteralPath $portFile -PathType Leaf) {
    $adsPort = [IO.File]::ReadAllText($portFile).Trim().ToUpperInvariant()
    if ($adsPort -notmatch '^COM[1-9][0-9]*$') {
        throw 'Porta-ADS.txt deve contenere una sola porta, per esempio COM1 o COM3.'
    }
}
Set-Setting $config 'AdsComPort' $adsPort
Set-Setting $config 'ApiTrace' $apiTrace
Set-Setting $config 'IfhTrace' $ifhTrace
$runtime = Join-Path $kit 'runtime'
$group = Join-Path $runtime 'D_0010.GRP'
$prg = Join-Path $runtime 'DME13_4.PRG'
$utility = Join-Path $ecuDir 'UTILITY.PRG'
$englishIpo = Join-Path $runtime 'DME13-English.IPO'
$expectedGroup = 'EE081661C0F1CEA8AD7EE63E5DB2FAC11623AC91C336A105CCDFFCECFC6A22C6'
$expectedPrg = '777BF36668A8FA950E41AD5D679EC17F0CA2368EE0D0AB4343E27E17ADDD267B'
$expectedEnglish = 'A13C7754F90588B3A8CC743A3700656B71355104CE57AD174FFBB0B32CB20999'
foreach ($file in @($group, $prg, $englishIpo, $utility)) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
        throw "File necessario non trovato: $file"
    }
}
if ((SHA256 $group) -ne $expectedGroup) { throw 'Hash del gruppo D_0010.GRP incluso non valido.' }
if ((SHA256 $prg) -ne $expectedPrg) { throw 'Hash di DME13_4.PRG incluso non valido.' }
if ((SHA256 $englishIpo) -ne $expectedEnglish) { throw 'Hash del file IPO inglese non valido.' }
if (-not (Test-Path -LiteralPath (Join-Path $source 'SGDAT') -PathType Container)) {
    throw "Cartella SGDAT non trovata in $source."
}

$work = Join-Path $kit ('prova-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
$clone = Join-Path $work 'INPA_OLD'
$traceDir = Join-Path $work 'tracce'
$testEcu = Join-Path $work 'ECU'
New-Item -ItemType Directory -Path $work,$traceDir,$testEcu -Force | Out-Null
Copy-Item -LiteralPath $utility,$prg,$group -Destination $testEcu
Set-Setting $config 'EcuPath' $testEcu
Copy-Item -LiteralPath $source -Destination $clone -Recurse
$sgdat = Join-Path $clone 'SGDAT'
[IO.File]::Copy($englishIpo, (Join-Path $sgdat 'DME17.IPO'), $true)
$bin = Join-Path $clone 'BIN'
$exe = Join-Path $bin 'INPALOAD.exe'
$localDll = Join-Path $bin 'Api32.dll'
[IO.File]::Copy($patched,$localDll,$true)
Set-Setting $config 'TracePath' $traceDir
$config.Save((Join-Path $bin 'EdiabasLib.config'))
$report = Join-Path $traceDir 'prova.txt'
Add-Content -LiteralPath $report -Encoding UTF8 -Value @(
    "EXE di prova: $exe"
    "DLL preparata: $localDll"
    "SHA256 atteso: $expected"
    "Tracce richieste: $traceDir"
    "ApiTrace=$apiTrace | IfhTrace=$ifhTrace"
    "EcuPath isolato: $testEcu"
    "SHA256 del gruppo incluso: $expectedGroup"
    "Abbinamento: 1739134 => DME13_4"
    "DME17.IPO nella copia contiene DME13.IPO in inglese: $expectedEnglish"
    "Configurazione del runtime: $(Join-Path $bin 'EdiabasLib.config')"
    "Interface=ADS | AdsComPort=$adsPort"
    "EDIABAS_CONFIG_DIR ereditato: $env:EDIABAS_CONFIG_DIR"
)
if ($ReadValues) {
    $compiler = Join-Path $env:SystemRoot 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
    if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'Microsoft .NET Framework 4 compiler not found.' }
    $probe = Join-Path $bin 'ReadValues.exe'
    $sourceCode = Join-Path $kit 'ReadValues.cs'
    & $compiler /nologo /target:exe /platform:x86 "/out:$probe" $sourceCode
    if ($LASTEXITCODE -ne 0) { throw 'Unable to compile the read-only probe.' }
    $results = Join-Path $traceDir 'valori.txt'
    Write-Host "Rapporto: $results"
    & $probe $testEcu $results $adsPort
    exit $LASTEXITCODE
}

Write-Host 'Apertura della copia di INPA OLD.'
Write-Host 'Usa Shift+F9 > E36 > Engine > DME 1.7 for M42 / M43. La schermata della DME dovrebbe mostrare DME 1.3.'
if ($TraceDetails) {
Write-Host 'Lascia la schermata del risultato aperta per almeno tre secondi e salvala.'
Write-Host "Cartella da inviare: $traceDir"
}
$proc = Start-Process -FilePath $exe -WorkingDirectory $bin -PassThru
$seen = @{}
$enumerationMessage = ''
do {
    try {
        foreach ($path in [InpaModules]::Paths($proc.Id)) {
            if ([IO.Path]::GetFileName($path) -notmatch '^api(?:32|64)\.dll$') { continue }
            if ($seen.ContainsKey($path)) { continue }
            $hash = SHA256 $path
            $seen[$path] = $hash
            Add-Content -LiteralPath $report -Encoding UTF8 -Value "DLL caricata: $path | SHA256=$hash"
            Write-Host "DLL caricata: $path | SHA256=$hash"
        }
    } catch { $enumerationMessage = $_.Exception.Message }
    Start-Sleep -Milliseconds 300
    $proc.Refresh()
} until ($proc.HasExited)
if ($seen.Count -eq 0) {
    Add-Content -LiteralPath $report -Encoding UTF8 -Value "DLL non rilevata. Errore enumerazione: $enumerationMessage"
}
if ($TraceDetails) {
    $note = Read-Host 'Indica esito o nome della schermata salvata'
    Add-Content -LiteralPath $report -Encoding UTF8 -Value "Esito: $note"
    Write-Host "Comprimi e invia solo questa cartella: $traceDir"
}
$ErrorActionPreference = 'Stop'
$root = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) ('capture-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
$names = @('INPA','INPALOAD','INPA_IST','Tool32','RomReader','LettoreRom')
if (Get-Process -Name $names -ErrorAction SilentlyContinue) {
    throw 'Close INPA, Tool32 and the ROM reader first.'
}
New-Item -ItemType Directory -Path $root | Out-Null
$script:report = Join-Path $root 'system.txt'
$script:traceDirs = @('C:\EDIABAS\TRACE_ADS','C:\EDIABAS\TRACE',(Join-Path $env:LOCALAPPDATA 'EdiabasLib\Trace'))
$expected = 'DB58D789C7EAC7D2F0D58CECBF4FFAB2C975C36E871C4E80393A55ED0BEDA7C6'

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

function Log($message) {
    Add-Content -LiteralPath $script:report -Value $message -Encoding UTF8
}
function Identify-File($path, $role) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return }
    $stream = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite')
    try {
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $hash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '') }
        finally { $sha.Clear() }
    } finally { $stream.Close() }
    $note = ''
    if ($hash -eq $expected) { $note = ' [known working patched DLL]' }
    Log ('{0}: {1} | SHA256={2} | version={3}{4}' -f $role,$path,$hash,(Get-Item -LiteralPath $path).VersionInfo.FileVersion,$note)
}
function Inventory-Config($directory) {
    foreach ($name in @('EDIABAS.INI','EdiabasLib.config','OBD.INI','INPA.INI','E36.ENG','E36.GER')) {
        $path = Join-Path $directory $name
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { continue }
        Identify-File $path 'Configuration candidate'
        foreach ($line in (Get-Content -LiteralPath $path)) {
            if ($line -match '(?i)Interface|AdsComPort|EcuPath|Simulation|Trace|IgnitionHandling|UbattHandling|DME13|DME17|DM172|DM173|Language|SGDAT|CFGDAT') { Log $line }
            $tracePath = $null
            if ($line -match '^\s*TracePath\s*=\s*(.+?)\s*$') { $tracePath = $Matches[1] }
            if ($line -match '<add\s+key="TracePath"\s+value="([^"]+)"') { $tracePath = $Matches[1] }
            if ($tracePath -and [IO.Path]::IsPathRooted($tracePath)) { $script:traceDirs += $tracePath }
        }
    }
}
function Save-Trace($label, $previous) {
    $directory = Join-Path $root $label
    New-Item -ItemType Directory -Path $directory | Out-Null
    $snapshot = @{}
    $index = 0
    foreach ($dir in ($script:traceDirs | Sort-Object -Unique)) {
        Log "Trace directory candidate: $dir"
        if (-not (Test-Path -LiteralPath $dir -PathType Container)) { continue }
        foreach ($file in (Get-ChildItem -LiteralPath $dir -ErrorAction Continue)) {
            if ($file.PSIsContainer -or $file.Extension -notmatch '^\.(trc|log|txt|xml|gz|zip|old|bak)$') { continue }
            $stamp = '{0}|{1}' -f $file.Length,$file.LastWriteTimeUtc.Ticks
            $snapshot[$file.FullName] = $stamp
            if ($previous.ContainsKey($file.FullName) -and $previous[$file.FullName] -eq $stamp) { continue }
            $index++
            $name = '{0:D3}-{1}' -f $index,$file.Name
            try {
                Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $directory $name)
                Log ('Trace {0}: {1} | modified {2:o} | {3} bytes' -f $name,$file.FullName,$file.LastWriteTimeUtc,$file.Length)
            } catch { Log "Trace copy failed for $($file.FullName) - $_" }
        }
    }
    if ($index -eq 0) { Log "No new or changed files for $label" }
    return $snapshot
}
function Capture($label, $processNames, $instructions) {
    $script:report = Join-Path $root ($label + '.txt')
    $before = Save-Trace ($label + '-trace-before') @{}
    Log ('Started: {0:o}' -f (Get-Date))
    Write-Host ''
    Write-Host $instructions
    Write-Host 'Keep the diagnostic window open for at least 3 seconds. Record the screen before dismissing it.'
    Write-Host 'Close the diagnostic application, then press Enter in this console.'
    $seen = @{}
    $errors = @{}
    do {
        foreach ($proc in @(Get-Process -Name $processNames -ErrorAction SilentlyContinue)) {
            try {
                foreach ($modulePath in [InpaModules]::Paths($proc.Id)) {
                    $moduleName = [IO.Path]::GetFileName($modulePath)
                    if ($moduleName -notmatch '^(api(?:32|64)\.dll|ediabas.*\.dll|inpa(?:load|_ist)?\.exe|tool32\.exe)$') { continue }
                    $key = '{0}|{1}' -f $proc.Id,$modulePath
                    if ($seen.ContainsKey($key)) { continue }
                    $seen[$key] = $true
                    Log ('Observed at {0:o} | PID={1} | process={2}' -f (Get-Date),$proc.Id,$proc.ProcessName)
                    Identify-File $modulePath 'Loaded module'
                    $directory = Split-Path -Parent $modulePath
                    Inventory-Config $directory
                    if ($moduleName -match '^inpa.*\.exe$') {
                        Inventory-Config (Join-Path (Split-Path -Parent $directory) 'CFGDAT')
                    }
                }
            } catch {
                if (-not $errors.ContainsKey($proc.Id)) {
                    Log "Module inspection failed for $($proc.ProcessName) PID $($proc.Id) - $_"
                    $errors[$proc.Id] = $true
                }
            }
        }
        Start-Sleep -Milliseconds 300
        $done = $false
        if ([Console]::KeyAvailable) { $done = ([Console]::ReadKey($true).Key -eq 'Enter') }
        if ($done -and (Get-Process -Name $processNames -ErrorAction SilentlyContinue)) {
            Write-Host 'The application is still open. Close it and press Enter again.'
            $done = $false
        }
    } until ($done)
    Log ('Ended: {0:o}' -f (Get-Date))
    if ($seen.Count -eq 0) { Log 'No matching modules were observed.' }
    $null = Save-Trace ($label + '-trace-after') $before
    Log ('Menu/job: ' + (Read-Host 'Enter exact menu/job selected'))
    Log ('Result: ' + (Read-Host 'Enter exact error or result, or the screenshot filename'))
}

$os = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$collectorX64 = [IntPtr]::Size -eq 8
$osX64 = $collectorX64 -or [bool]$env:PROCESSOR_ARCHITEW6432
Log ('Windows: {0} | build={1} | OS x64={2} | collector x64={3} | PowerShell={4} | CLR={5}' -f $os.ProductName,$os.CurrentBuildNumber,$osX64,$collectorX64,$PSVersionTable.PSVersion,[Environment]::Version)
Log ('Serial ports: ' + ([IO.Ports.SerialPort]::GetPortNames() -join ', '))
Log ('EDIABAS_CONFIG_DIR: ' + $env:EDIABAS_CONFIG_DIR)
$dirs = @('C:\EDIABAS\BIN','C:\EC-APPS\INPA\BIN','C:\EC-APPS\INPA\CFGDAT','C:\EC-APPS\INPA_OLD\BIN','C:\EC-APPS\INPA_OLD\CFGDAT',$env:EDIABAS_CONFIG_DIR)
foreach ($dir in ($dirs | Where-Object { $_ } | Sort-Object -Unique)) {
    Inventory-Config $dir
    Identify-File (Join-Path $dir 'Api32.dll') 'DLL on disk'
}
foreach ($sgdat in @('C:\EC-APPS\INPA\SGDAT','C:\EC-APPS\INPA_OLD\SGDAT')) {
    foreach ($name in @('DME13.IPO','DME17.IPO')) { Identify-File (Join-Path $sgdat $name) 'IPO on disk' }
}
foreach ($name in @('DME13_4.prg','DME13_6.prg','DM172K20.prg','DM173K20.prg','D_0010.GRP')) {
    Identify-File (Join-Path 'C:\EDIABAS\ECU' $name) 'PRG on disk'
}
Write-Host "Capture folder: $root"
Capture '01-tool32' @('Tool32') 'With the original ADS hardware, ignition on and engine stopped, open Tool32 and run DME13_4 / IDENT once. Leave the arguments blank.'
Capture '02-inpa' @('INPA','INPALOAD','INPA_IST') 'Open INPA from the usual shortcut and reproduce the original failure once. Record the exact menu, action, dialog and BAT/IGN indicators.'
Write-Host ''
Write-Host 'Add screenshots and the filtered Procmon capture, if available, then ZIP this folder:'
Write-Host $root

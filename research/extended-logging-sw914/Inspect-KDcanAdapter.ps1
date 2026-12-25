# Read-only Windows COM inventory. Opens no serial port, sends no bytes,
# and excludes full USB instance IDs/serial numbers from its output.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
function Get-UsbId([string]$Id,[string]$Field) {
    if ($Id -match ('(?i)' + $Field + '[_=]([0-9A-F]{4})')) { return $Matches[1].ToUpperInvariant() }
    return $null
}
$records = @()
try {
    $ports = @(Get-PnpDevice -Class Ports -PresentOnly -ErrorAction Stop)
    foreach ($port in $ports) {
        if ($port.FriendlyName -notmatch '\((COM\d+)\)') { continue }
        $com = $Matches[1]
        $vid = Get-UsbId $port.InstanceId 'VID'
        $pid = Get-UsbId $port.InstanceId 'PID'
        $version = $null
        try { $version = (Get-PnpDeviceProperty -InstanceId $port.InstanceId -KeyName 'DEVPKEY_Device_DriverVersion' -ErrorAction Stop).Data } catch {}
        $records += [pscustomobject]@{ port=$com; status=[string]$port.Status; vid=$vid; pid=$pid; driver_version=$version }
    }
    $method = 'PnP present ports'
} catch {
    $method = 'Win32_SerialPort fallback'
    try {
        foreach ($port in @(Get-CimInstance Win32_SerialPort)) {
            $records += [pscustomobject]@{ port=$port.DeviceID; status=[string]$port.Status; vid=(Get-UsbId $port.PNPDeviceID 'VID'); pid=(Get-UsbId $port.PNPDeviceID 'PID'); driver_version=$null }
        }
    } catch {
        $method = 'COM names only (PnP/CIM unavailable)'
        try { foreach ($com in [System.IO.Ports.SerialPort]::GetPortNames()) { $records += [pscustomobject]@{ port=$com; status=$null; vid=$null; pid=$null; driver_version=$null } } }
        catch { $method = 'inventory unavailable (access restricted)' }
    }
}
[pscustomobject]@{
    scope='read-only enumeration; USB VID/PID is not proof of chip authenticity, K-Line support or wake capability'
    source=$method
    ports=@($records | Sort-Object port)
} | ConvertTo-Json -Depth 4

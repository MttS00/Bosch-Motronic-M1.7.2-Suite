# Windows PowerShell 5.1; USB-only, vehicle disconnected. No ECU wake or byte TX.
[CmdletBinding()]
param([switch]$SelfTest)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$Version = '0.2.0'
$MaxRx = 64
function Us($Clock) { return [long][Math]::Round($Clock.ElapsedTicks * 1000000.0 / [Diagnostics.Stopwatch]::Frequency) }
function StopReason($r, [string]$reason) { if ($r.status -eq 'completed') { $r.status = $reason } }
function New-RealPort([string]$Name,[int]$Baud) {
    $serial = [IO.Ports.SerialPort]::new($Name,$Baud,[IO.Ports.Parity]::None,8,[IO.Ports.StopBits]::One)
    $serial.Handshake = [IO.Ports.Handshake]::None
    $serial.DtrEnable = $false
    $serial.RtsEnable = $false
    $serial.ReadTimeout = 50
    $o = [pscustomobject]@{ Port = $serial }
    $o | Add-Member ScriptMethod Open { $this.Port.Open() }
    $o | Add-Member ScriptMethod PendingBytes { return $this.Port.BytesToRead }
    $o | Add-Member ScriptMethod Read { return $this.Port.ReadByte() }
    $o | Add-Member ScriptMethod SetBreak { param([bool]$On) $this.Port.BreakState = $On }
    $o | Add-Member ScriptMethod Close { $this.Port.Dispose() }
    return $o
}
function New-FakePort([string]$Mode = 'normal') {
    $o = [pscustomobject]@{ Mode=$Mode; IsOpen=$false; Closed=$false; Active=$false; On=0; Off=0; Queue=(New-Object 'System.Collections.Generic.Queue[int]') }
    $o | Add-Member ScriptMethod Open {
        if ($this.Mode -eq 'open_fail') { throw 'fake open failure' }
        $this.IsOpen=$true
        if ($this.Mode -eq 'pre_rx') { $this.Queue.Enqueue(85) }
        if ($this.Mode -eq 'overflow') { for($i=0;$i -lt 70;$i++) { $this.Queue.Enqueue(1) } }
    }
    $o | Add-Member ScriptMethod PendingBytes {
        if ($this.Mode -eq 'read_fail') { throw 'fake read failure' }
        return $this.Queue.Count
    }
    $o | Add-Member ScriptMethod Read { return $this.Queue.Dequeue() }
    $o | Add-Member ScriptMethod SetBreak {
        param([bool]$On)
        if ($On) {
            $this.On++; $this.Active=$true
            if ($this.Mode -eq 'set_fail') { throw 'fake set failure after assertion' }
        } else {
            $this.Off++
            if ($this.Mode -eq 'clear_fail') { throw 'fake clear failure' }
            $this.Active=$false
            if ($this.Mode -eq 'post_rx' -and $this.On -eq 1 -and $this.Off -eq 1) {
                foreach($b in @(85,0,129)) { $this.Queue.Enqueue($b) }
            }
        }
    }
    $o | Add-Member ScriptMethod Close { $this.Closed=$true; $this.IsOpen=$false; $this.Active=$false }
    return $o
}
function Drain-Rx($Port,$Clock,$Result,[string]$Phase) {
    while ($Port.PendingBytes() -gt 0) {
        if ($Result.rx.Count -ge $MaxRx) { $Result.rx_truncated=$true; return }
        $value = $Port.Read()
        if ($value -lt 0 -or $value -gt 255) { throw 'RX fuori intervallo' }
        $Result.rx.Add([pscustomobject]@{ t_us=(Us $Clock); byte=[int]$value; hex=('{0:X2}' -f $value); phase=$Phase; origin='unknown' })
    }
}
function Listen-Window($Port,$Clock,$Result,[string]$Phase,[int]$Ms) {
    $end = (Us $Clock) + $Ms*1000
    do {
        Drain-Rx $Port $Clock $Result $Phase
        if ($Result.rx_truncated) { break }
        if ((Us $Clock) -ge $end) { break }
        Start-Sleep -Milliseconds 10
    } while ($true)
}
function Invoke-UsbRun($Port,[int]$Baud,[int[]]$Durations,[int]$ListenMs) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $r = [pscustomobject]@{
        baud=$Baud; framing='8N1'; status='completed'; open_ok=$false; close_ok=$false
        rx=(New-Object 'System.Collections.Generic.List[object]'); rx_truncated=$false
        pulses=(New-Object 'System.Collections.Generic.List[object]'); errors=(New-Object 'System.Collections.Generic.List[string]')
        byte_tx_count=0; attempted_assertions=0; release_retry_attempted=$false
    }
    $releaseNeeded = $false
    try {
        $Port.Open(); $r.open_ok=$true
        Listen-Window $Port $clock $r 'before_break' $ListenMs
        if ($r.rx.Count -gt 0) { StopReason $r 'unexpected_rx_before_break' }
        foreach($duration in $Durations) {
            if ($r.status -ne 'completed') { break }
            $pulse = [pscustomobject]@{
                requested_ms=$duration; set_start_us=$null; set_return_us=$null; clear_start_us=$null; clear_return_us=$null
                set_call_us=$null; clear_call_us=$null; host_hold_us=$null; status='started'
            }
            $r.pulses.Add($pulse)
            $pulse.set_start_us = Us $clock
            $releaseNeeded=$true; $r.attempted_assertions++
            try {
                $Port.SetBreak($true); $pulse.set_return_us=Us $clock
                $pulse.set_call_us=$pulse.set_return_us-$pulse.set_start_us
                Start-Sleep -Milliseconds $duration
            } catch {
                $pulse.status='assert_or_wait_error'
                $r.errors.Add(('BREAK assert/wait: ' + $_.Exception.Message))
                StopReason $r 'break_error'
            } finally {
                $pulse.clear_start_us=Us $clock
                if ($null -ne $pulse.set_return_us) { $pulse.host_hold_us=$pulse.clear_start_us-$pulse.set_return_us }
                try {
                    $Port.SetBreak($false); $pulse.clear_return_us=Us $clock
                    $pulse.clear_call_us=$pulse.clear_return_us-$pulse.clear_start_us
                    $releaseNeeded=$false
                    if ($pulse.status -eq 'started') { $pulse.status='completed' }
                } catch {
                    $pulse.status='release_error'
                    $r.errors.Add(('BREAK release: ' + $_.Exception.Message))
                    StopReason $r 'break_release_error'
                }
            }
            if ($r.status -ne 'completed') { break }
            Listen-Window $Port $clock $r 'after_break' $ListenMs
            if ($r.rx.Count -gt 0) { StopReason $r 'unexpected_rx_after_break' }
        }
    } catch {
        $r.errors.Add(('Port: ' + $_.Exception.Message))
        StopReason $r 'port_error'
    } finally {
        if ($releaseNeeded) {
            $r.release_retry_attempted=$true
            try { $Port.SetBreak($false); $releaseNeeded=$false } catch { $r.errors.Add(('Final release: ' + $_.Exception.Message)) }
        }
        try { $Port.Close(); $r.close_ok=$true } catch { $r.errors.Add(('Close: ' + $_.Exception.Message)); StopReason $r 'close_error' }
    }
    if ($r.rx_truncated) { $r.status='rx_limit_reached' }
    return $r
}
function Has-SyncPattern($Runs) {
    foreach($run in $Runs) {
        for($i=2;$i -lt $run.rx.Count;$i++) {
            if ($run.rx[$i-2].phase -eq $run.rx[$i].phase -and $run.rx[$i-1].phase -eq $run.rx[$i].phase -and
                $run.rx[$i-2].byte -eq 85 -and $run.rx[$i-1].byte -eq 0 -and $run.rx[$i].byte -eq 129) { return $true }
        }
    }
    return $false
}
function Is-FtdiIdentity([string]$Id) { return ($Id -match '^FTDIBUS\\VID_0403\+PID_6001\+') }
function Get-FtdiPorts {
    $names=@([IO.Ports.SerialPort]::GetPortNames())
    $devices=@(Get-CimInstance Win32_PnPEntity -ErrorAction Stop)
    $rows=New-Object 'System.Collections.Generic.List[object]'
    foreach($d in $devices) {
        if ($null -eq $d.Name -or $null -eq $d.PNPDeviceID -or $null -eq $d.ConfigManagerErrorCode -or $d.ConfigManagerErrorCode -ne 0) { continue }
        if (-not (Is-FtdiIdentity ([string]$d.PNPDeviceID))) { continue }
        if ($d.Name -notmatch '\((COM[1-9][0-9]*)\)\s*$') { continue }
        $name=$Matches[1].ToUpperInvariant()
        if ($names -notcontains $name) { continue }
        $rows.Add([pscustomobject]@{ port=$name; id=[string]$d.PNPDeviceID; label=[string]$d.Name })
    }
    return @($rows.ToArray() | Sort-Object port,id)
}
function Assert-Test([bool]$Condition,[string]$Name) { if(-not $Condition) { throw "Self-test failed: $Name" } }
function Run-SelfTests {
    $n=0
    $p=New-FakePort; $r=Invoke-UsbRun $p 9600 @(1,1) 1
    Assert-Test ($r.status -eq 'completed' -and $r.pulses.Count -eq 2 -and $p.On -eq 2 -and $p.Off -eq 2 -and $p.Closed -and -not $p.Active) 'normal'; $n++
    Assert-Test ($r.pulses[0].host_hold_us -ge 0 -and $r.pulses[0].set_call_us -ge 0 -and $r.pulses[0].clear_call_us -ge 0) 'monotonic timing'; $n++
    $p=New-FakePort 'pre_rx'; $r=Invoke-UsbRun $p 9600 @(1) 1
    Assert-Test ($r.status -eq 'unexpected_rx_before_break' -and $p.On -eq 0 -and $r.rx.Count -eq 1 -and $p.Closed) 'pre-RX'; $n++
    $p=New-FakePort 'post_rx'; $r=Invoke-UsbRun $p 9600 @(1,1) 1
    Assert-Test ($r.status -eq 'unexpected_rx_after_break' -and $p.On -eq 1 -and $p.Closed -and (Has-SyncPattern @($r))) 'post-RX'; $n++
    $p=New-FakePort 'set_fail'; $r=Invoke-UsbRun $p 9600 @(1,1) 1
    Assert-Test ($r.status -eq 'break_error' -and $p.On -eq 1 -and $p.Off -eq 1 -and $p.Closed -and -not $p.Active) 'assert failure cleanup'; $n++
    $p=New-FakePort 'clear_fail'; $r=Invoke-UsbRun $p 9600 @(1,1) 1
    Assert-Test ($r.status -eq 'break_release_error' -and $p.On -eq 1 -and $p.Off -eq 2 -and $r.release_retry_attempted -and $p.Closed) 'release failure cleanup'; $n++
    foreach($mode in @('open_fail','read_fail')) {
        $p=New-FakePort $mode; $r=Invoke-UsbRun $p 9600 @(1) 1
        Assert-Test ($r.status -eq 'port_error' -and $p.On -eq 0 -and $p.Closed) $mode; $n++
    }
    $p=New-FakePort 'overflow'; $r=Invoke-UsbRun $p 9600 @(1) 1
    Assert-Test ($r.rx_truncated -and $r.status -eq 'rx_limit_reached' -and $r.rx.Count -eq 64 -and $p.On -eq 0) 'RX cap'; $n++
    Assert-Test ((Is-FtdiIdentity 'FTDIBUS\VID_0403+PID_6001+ABCD\0000') -and -not (Is-FtdiIdentity 'USB\VID_067B&PID_2303') -and -not (Is-FtdiIdentity 'FTDIBUS\VID_0403+PID_6015+ABCD')) 'USB allowlist'; $n++
    return $n
}
function Save-Report($Report) {
    $folder=Join-Path $PSScriptRoot 'Reports'
    if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder | Out-Null }
    $file=Join-Path $folder ('SW914-KLine-Probe-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[Guid]::NewGuid().ToString('N').Substring(0,8)+'.json')
    $Report | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $file -Encoding UTF8
    return $file
}
# Host deadlines only. This experiment is never a measured bus waveform.
function Wait-UntilUs($Clock,[long]$Deadline) {
    while ($true) {
        $remaining=$Deadline-(Us $Clock)
        if ($remaining -le 0) { return }
        if ($remaining -gt 30000) { [Threading.Thread]::Sleep(10) }
        elseif ($remaining -gt 20000) { [Threading.Thread]::Sleep(1) }
        else { [Threading.Thread]::SpinWait(100) }
    }
}
function Invoke-HostSchedule($Port,$Clock,$Result,[string]$Kind,[int]$Index,[long[]]$Offsets,[bool[]]$States,[long]$EndOffset,[long]$Budget,[long]$AbortLimit) {
    if($Offsets.Count -ne $States.Count -or $Offsets.Count -lt 2 -or -not $States[0] -or $States[-1]){throw 'Invalid schedule'}
    $seq=[pscustomobject]@{
        kind=$Kind; index=$Index; anchor_us=(Us $Clock)+30000; end_offset_us=$EndOffset
        host_budget_us=$Budget; host_abort_limit_us=$AbortLimit; status='started'
        edges=(New-Object 'System.Collections.Generic.List[object]'); end_observed_us=$null
        within_host_budget=$false; max_request_late_us=$null; max_return_late_us=$null
        emergency_release_attempted=$false; emergency_release_ok=$null
    }
    $Result.sequences.Add($seq)
    $releaseNeeded=$false
    try {
        for($i=0;$i -lt $Offsets.Count;$i++){
            $deadline=$seq.anchor_us+$Offsets[$i]
            Wait-UntilUs $Clock $deadline
            $request=Us $Clock
            $edge=[pscustomobject]@{
                index=$i; offset_us=$Offsets[$i]; break_requested=$States[$i]
                deadline_us=$deadline; request_us=$request; return_us=$null; call_us=$null
                request_late_us=$request-$deadline; return_late_us=$null; status='started'
            }
            $seq.edges.Add($edge)
            if($edge.request_late_us -gt $AbortLimit){
                $edge.status='deadline_missed_before_call'; $seq.status='deadline_missed'
                StopReason $Result 'deadline_missed'; break
            }
            if($States[$i]){$releaseNeeded=$true; $Result.attempted_assertions++}
            try {
                $Port.SetBreak($States[$i])
                $edge.return_us=Us $Clock; $edge.call_us=$edge.return_us-$edge.request_us
                $edge.return_late_us=$edge.return_us-$deadline; $edge.status='completed'
                if(-not $States[$i]){$releaseNeeded=$false}
            } catch {
                $edge.status='api_error'; $seq.status='break_error'
                $Result.errors.Add(('BREAK edge: '+$_.Exception.Message)); StopReason $Result 'break_error'; break
            }
            if($edge.return_late_us -gt $AbortLimit){
                $seq.status='deadline_missed'; StopReason $Result 'deadline_missed'; break
            }
        }
        if($seq.status -eq 'started'){
            Wait-UntilUs $Clock ($seq.anchor_us+$EndOffset)
            $seq.end_observed_us=Us $Clock
            $seq.status='completed'
        }
    } finally {
        if($releaseNeeded){
            $seq.emergency_release_attempted=$true
            try{$Port.SetBreak($false);$seq.emergency_release_ok=$true}
            catch{$seq.emergency_release_ok=$false;$Result.errors.Add(('Emergency release: '+$_.Exception.Message));$Result.release_uncertain=$true;StopReason $Result 'release_error'}
        }
    }
    $requests=@($seq.edges|ForEach-Object{$_.request_late_us})
    $returns=@($seq.edges|Where-Object{$null -ne $_.return_late_us}|ForEach-Object{$_.return_late_us})
    if($requests.Count -gt 0){$seq.max_request_late_us=($requests|Measure-Object -Maximum).Maximum}
    if($returns.Count -gt 0){$seq.max_return_late_us=($returns|Measure-Object -Maximum).Maximum}
    $seq.within_host_budget=($seq.status -eq 'completed' -and $seq.edges.Count -eq $Offsets.Count -and $seq.max_request_late_us -le $Budget -and $seq.max_return_late_us -le $Budget)
}
function Invoke-TimedUsbRun($Port,[int]$Baud,[int]$Trials,[int]$Scale=1) {
    # Scale=1 for fake tests; Scale=100 for the fixed 200ms/bit host profile.
    $clock=[Diagnostics.Stopwatch]::StartNew()
    $r=[pscustomobject]@{
        baud=$Baud; framing='8N1'; status='completed'; open_ok=$false; close_ok=$false
        rx=(New-Object 'System.Collections.Generic.List[object]'); rx_truncated=$false
        sequences=(New-Object 'System.Collections.Generic.List[object]'); errors=(New-Object 'System.Collections.Generic.List[string]')
        byte_tx_count=0; attempted_assertions=0; release_uncertain=$false
    }
    $budget=10000; $abort=50000; $listen=200; $warmLimit=100000
    if($Scale -eq 1){$budget=1000000;$abort=2000000;$listen=1;$warmLimit=2000000}
    try {
        $Port.Open();$r.open_ok=$true
        Listen-Window $Port $clock $r 'before_break' $listen
        if($r.rx.Count -gt 0){StopReason $r 'unexpected_rx_before_break'}
        if($r.status -eq 'completed'){
            # Single bounded warmup, separate from the measured profile.
            Invoke-HostSchedule $Port $clock $r 'warmup' 0 @([long]0,[long](1000*$Scale)) @($true,$false) (2000*$Scale) $budget $warmLimit
            if($r.status -eq 'completed'){
                Listen-Window $Port $clock $r 'after_warmup' (10*$Scale)
                if($r.rx.Count -gt 0){StopReason $r 'unexpected_rx_after_warmup'}
            }
        }
        for($i=1;$i -le $Trials -and $r.status -eq 'completed';$i++){
            # Address 0x10, logical 5 baud, 8N1 LSB first:
            # break low for 5 cells, released high for 1, low for 3, high stop for 1.
            Invoke-HostSchedule $Port $clock $r 'slow_init_host_profile' $i @([long]0,[long](10000*$Scale),[long](12000*$Scale),[long](18000*$Scale)) @($true,$false,$true,$false) (20000*$Scale) $budget $abort
            if($r.status -eq 'completed'){
                Listen-Window $Port $clock $r 'after_profile' (10*$Scale)
                if($r.rx.Count -gt 0){StopReason $r 'unexpected_rx_after_profile'}
            }
        }
    } catch { $r.errors.Add(('Port: '+$_.Exception.Message)); StopReason $r 'port_error' }
    finally {
        if($r.release_uncertain){
            try{$Port.SetBreak($false);$r.release_uncertain=$false}
            catch{$r.errors.Add(('Final release: '+$_.Exception.Message))}
        }
        try{$Port.Close();$r.close_ok=$true}catch{$r.errors.Add(('Close: '+$_.Exception.Message));StopReason $r 'close_error'}
    }
    if($r.rx_truncated){$r.status='rx_limit_reached'}
    return $r
}
function Run-TimedSelfTests {
    $passed=0
    $p=New-FakePort; $r=Invoke-TimedUsbRun $p 9600 2
    Assert-Test ($r.status -eq 'completed' -and $r.sequences.Count -eq 3 -and $r.attempted_assertions -eq 5 -and $p.On -eq 5 -and $p.Off -eq 5 -and $p.Closed -and -not $p.Active) 'timed normal';$passed++
    Assert-Test ($r.sequences[1].edges.Count -eq 4 -and ($r.sequences[1].edges.offset_us -join ',') -eq '0,10000,12000,18000' -and $r.sequences[1].within_host_budget) 'schedule edge order';$passed++
    $p=New-FakePort 'pre_rx';$r=Invoke-TimedUsbRun $p 9600 1
    Assert-Test ($r.status -eq 'unexpected_rx_before_break' -and $p.On -eq 0 -and $p.Closed) 'timed pre-RX';$passed++
    $p=New-FakePort 'post_rx';$r=Invoke-TimedUsbRun $p 9600 1
    Assert-Test ($r.status -eq 'unexpected_rx_after_warmup' -and $p.On -eq 1 -and $r.rx.Count -eq 3 -and $p.Closed -and (Has-SyncPattern @($r))) 'timed unexpected warmup RX';$passed++
    $p=New-FakePort 'set_fail';$r=Invoke-TimedUsbRun $p 9600 1
    Assert-Test ($r.status -eq 'break_error' -and $p.On -eq 1 -and $p.Off -eq 1 -and $p.Closed -and $r.sequences[0].emergency_release_ok) 'timed assertion failure';$passed++
    $p=New-FakePort 'clear_fail';$r=Invoke-TimedUsbRun $p 9600 1
    Assert-Test ($r.status -eq 'break_error' -and $p.On -eq 1 -and $p.Off -eq 3 -and $p.Closed -and $r.release_uncertain) 'timed release failure';$passed++
    foreach($mode in @('open_fail','read_fail','overflow')){
        $p=New-FakePort $mode;$r=Invoke-TimedUsbRun $p 9600 1
        Assert-Test ($r.status -in @('port_error','rx_limit_reached') -and $p.On -eq 0 -and $p.Closed) "timed $mode";$passed++
    }
    # Deliberately overdue first request: no BREAK must be requested.
    $p=New-FakePort;$p.Open();$clock=[Diagnostics.Stopwatch]::StartNew()
    $fake=[pscustomobject]@{sequences=(New-Object 'System.Collections.Generic.List[object]');status='completed';attempted_assertions=0;errors=(New-Object 'System.Collections.Generic.List[string]');release_uncertain=$false}
    Invoke-HostSchedule $p $clock $fake 'negative' 0 @([long]-100000,[long]1000) @($true,$false) 2000 1000 1000
    $p.Close()
    Assert-Test ($fake.status -eq 'deadline_missed' -and $fake.attempted_assertions -eq 0 -and $p.Closed) 'overdue deadline';$passed++
    return $passed
}
try {
    Write-Host "SW914 K-Line Probe $Version - USB ONLY" -ForegroundColor Cyan
    Write-Host 'OBD/20 pin scollegati dalla vettura, SOLO USB. Nessuna alimentazione esterna.'
    $num=(Run-SelfTests)+(Run-TimedSelfTests)
    Write-Host "Autotest simulati: $num superati." -ForegroundColor Green
    if($SelfTest){exit 0}
    $ports=@(Get-FtdiPorts)
    if($ports.Count -eq 0){throw 'Nessuna COM FTDI VID 0403 PID 6001 rilevata.'}
    for($i=0;$i -lt $ports.Count;$i++){Write-Host ("[{0}] {1} - {2}" -f ($i+1),$ports[$i].port,$ports[$i].label)}
    $choice=Read-Host 'Numero della COM del tuo K+DCAN (Invio per annullare)';$number=0
    if(-not [int]::TryParse($choice,[ref]$number) -or $number -lt 1 -or $number -gt $ports.Count){Write-Host 'Annullato.';exit 0}
    $chosen=$ports[$number-1]
    if(@($ports|Where-Object{$_.port -eq $chosen.port}).Count -ne 1){throw 'Correlazione COM ambigua.'}
    $position=Read-Host 'Posizione fisica selettore 1 o 2 (solo annotazione; Invio = ignota)'
    if($position -notin @('1','2')){$position='unknown'}
    Write-Host 'Il programma richiede una sequenza BREAK temporizzata sul solo host USB.'
    Write-Host 'NON collegare il cavo all auto: non e un test di comunicazione ECU.'
    if((Read-Host 'Conferma OBD completamente scollegato e SOLO USB: digita ISOLATO') -cne 'ISOLATO'){Write-Host 'Annullato.';exit 0}
    $report=[pscustomobject]@{
        schema='sw914-kline-probe-usb-v2';version=$Version;utc=[DateTime]::UtcNow.ToString('o')
        source='host_usb_only';isolation_confirmed_by_operator=$true;physical_isolation_verified=$false
        port=$chosen.port;vid='0403';pid='6001';selector=$position;mode='timed_host_profile'
        timestamp_origin='host_monotonic_per_port_open';timestamp_unit='us';wire_timing_verified=$false
        ecu_transport_enabled=$false;byte_tx_count=0;adapter_identity_verified_on_bus=$false
        selftests_passed=$num;runs=(New-Object 'System.Collections.Generic.List[object]');status='completed'
        sync_pattern_host_rx=$false;sync_origin='unknown';error=$null
    }
    try{
        foreach($baud in @(9600,10400)){
            $now=@(Get-FtdiPorts|Where-Object{$_.port -eq $chosen.port})
            if($now.Count -ne 1 -or $now[0].id -cne $chosen.id){throw 'Identita FTDI cambiata: test interrotto.'}
            Write-Host "Test $baud baud (8N1): warmup + 3 profili host..."
            $port=New-RealPort $chosen.port $baud
            $run=Invoke-TimedUsbRun $port $baud 3 100
            $report.runs.Add($run)
            foreach($seq in $run.sequences){Write-Host ("{0} {1}: {2}, ritardo max richiesta {3} us, ritorno {4} us; budget host {5}" -f $seq.kind,$seq.index,$seq.status,$seq.max_request_late_us,$seq.max_return_late_us,$seq.within_host_budget)}
            if($run.status -ne 'completed'){$report.status=$run.status;break}
        }
    }catch{$report.status='aborted';$report.error=$_.Exception.Message}
    $report.sync_pattern_host_rx=Has-SyncPattern $report.runs
    $file=Save-Report $report;Write-Host "Risultato: $file" -ForegroundColor Green
    Write-Host 'Tempi host, NON tempi elettrici K-line. Nessuna risposta ECU attribuibile.'
    if($report.status -ne 'completed'){Write-Host 'Test interrotto. Scollega USB e invia il JSON.' -ForegroundColor Yellow;exit 2}
    exit 0
}catch{Write-Host ("ERRORE: "+$_.Exception.Message) -ForegroundColor Red;exit 1}

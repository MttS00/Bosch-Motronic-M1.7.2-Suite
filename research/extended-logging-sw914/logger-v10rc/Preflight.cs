using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO.Ports;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;

namespace Sw914Logger {
    internal sealed class FtdiPort {
        internal string Port="", Driver="", Provider="", Latency="", Note="";
        internal uint Type, Id, Flags;
        internal bool CanProbe { get { return Type==5 && Id==0x04036001 && (Flags&1)==0 && Port!="" && Driver!="" && Provider.Equals("FTDI",StringComparison.OrdinalIgnoreCase); } }
        internal string TypeName { get { return Type==5?"FT232R (D2XX type 5)":"D2XX type "+Type; } }
        internal object Data(){return new {port=Port,device_type=Type,vid_pid=Id.ToString("X8"),driver=Driver,provider=Provider,latency_timer=Latency,flags=Flags,eligible=CanProbe,note=Note};}
        public override string ToString(){return Port==""?TypeName+" (non associata)":Port+" - "+TypeName;}
    }
    internal sealed class FtdiScan {
        internal string Status="";
        internal List<FtdiPort> Devices=new List<FtdiPort>();
    }
    internal sealed class ProbeStep {
        internal int Baud, PendingRx=-1;
        internal bool Opened,Closed;
        internal double OpenMs; internal RxWaitReport RxWait;
        internal string Error="";
        internal object Data(){return new {baud_requested=Baud,opened=Opened,closed=Closed,open_ms=OpenMs,pending_rx=PendingRx,error=Error,rx_wait=RxWait==null?null:RxWait.Data()};}
    }
    internal sealed class ProbeReport {
        internal FtdiPort Port; internal bool IsolationConfirmed,RxRequested;
        internal string Selector="", Status="";
        internal List<ProbeStep> Steps=new List<ProbeStep>();
        internal object Data(){return new {version="1.0-rc1",scope="USB-only host opening test; no serial bytes written; no ECU connected by user confirmation",selector=Selector,isolation_confirmed=IsolationConfirmed,host_tx_bytes=0,rx_wait_requested=RxRequested,adapter=Port==null?null:Port.Data(),status=Status,steps=Steps.Select(x=>x.Data()).ToArray(),wire_timing_measured=false,ecu_compatibility_verified=false};}
    }
    internal static class UsbPreflight {
        // Load the installed system DLL only. Never load a third-party DLL from the package or working folder.
        [DllImport("ftd2xx.dll",CallingConvention=CallingConvention.StdCall)]
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
        private static extern uint FT_CreateDeviceInfoList(ref uint number);
        [DllImport("ftd2xx.dll",CallingConvention=CallingConvention.StdCall,CharSet=CharSet.Ansi)]
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
        private static extern uint FT_GetDeviceInfoDetail(uint index,ref uint flags,ref uint type,ref uint id,ref uint loc,StringBuilder serial,StringBuilder desc,ref IntPtr handle);

        internal static bool Matches(string key,string serial){
            return !String.IsNullOrEmpty(serial)&&serial.Length<=16&&Regex.IsMatch(serial,@"^[A-Za-z0-9_-]+$")&&(String.Equals(key,"VID_0403+PID_6001+"+serial,StringComparison.OrdinalIgnoreCase)||String.Equals(key,"VID_0403+PID_6001+"+serial+"A",StringComparison.OrdinalIgnoreCase));
        }
        // Correlation requires the serial from a currently enumerated D2XX device and a unique present COM mapping.
        // Identifiers are consumed transiently, not put in report objects.
        private static void Correlate(FtdiPort p,string serial,HashSet<string> present){
            if(p.Type!=5||p.Id!=0x04036001){p.Note="Tipo diverso dal profilo USB FT232R verificato";return;}
            if((p.Flags&1)!=0){p.Note="Dispositivo D2XX aperto da altra applicazione";return;}
            using(var root=Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Enum\FTDIBUS",false)){
                if(root==null){p.Note="Registro FTDIBUS non disponibile";return;}
                var hits=new List<FtdiPort>();
                foreach(string device in root.GetSubKeyNames()){
                    if(!Matches(device,serial))continue;
                    using(var d=root.OpenSubKey(device,false)){
                        if(d==null)continue;
                        foreach(string instance in d.GetSubKeyNames())using(var k=d.OpenSubKey(instance,false)){
                            if(k==null)continue;
                            using(var dp=k.OpenSubKey("Device Parameters",false)){
                                if(dp==null)continue;
                                string port=Inventory.ComName(Convert.ToString(dp.GetValue("PortName")));
                                if(port==""||!present.Contains(port)||!String.Equals(Convert.ToString(k.GetValue("Service")),"FTSER2K",StringComparison.OrdinalIgnoreCase))continue;
                                var hit=new FtdiPort{Port=port,Latency=Convert.ToString(dp.GetValue("LatencyTimer"))??""};
                                string driver=Convert.ToString(k.GetValue("Driver"));
                                if(Regex.IsMatch(driver??"",@"^\{[0-9A-Fa-f-]{36}\}\\[0-9]{4}$")){
                                    using(var dr=Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\"+driver,false)){
                                        if(dr!=null){hit.Driver=Convert.ToString(dr.GetValue("DriverVersion"))??"";hit.Provider=Convert.ToString(dr.GetValue("ProviderName"))??"";}
                                    }
                                }
                                hits.Add(hit);
                            }
                        }
                    }
                }
                if(hits.Count!=1){p.Note="Associazione COM assente o ambigua";return;}
                var h=hits[0];p.Port=h.Port;p.Driver=h.Driver;p.Provider=h.Provider;p.Latency=h.Latency;
                p.Note=p.CanProbe?"Associazione D2XX/FTDIBUS/COM unica; non prova K-Line":"Driver FTDI non confermato";
            }
        }
        internal static FtdiScan Scan(){
            var r=new FtdiScan();
            try{
                uint count=0,status=FT_CreateDeviceInfoList(ref count);
                if(status!=0){r.Status="D2XX status "+status;return r;}
                if(count>32){r.Status="Troppi dispositivi: inventario rifiutato";return r;}
                var present=new HashSet<string>(SerialPort.GetPortNames(),StringComparer.OrdinalIgnoreCase);
                for(uint i=0;i<count;i++){
                    uint flags=0,type=0,id=0,loc=0;var serial=new StringBuilder(32);var desc=new StringBuilder(128);IntPtr handle=IntPtr.Zero;
                    status=FT_GetDeviceInfoDetail(i,ref flags,ref type,ref id,ref loc,serial,desc,ref handle);
                    if(status!=0){r.Status="Dettaglio D2XX incompleto, status "+status;r.Devices.Clear();return r;}
                    var p=new FtdiPort{Type=type,Id=id,Flags=flags};Correlate(p,serial.ToString(),present);r.Devices.Add(p);
                }
                // Refuse ambiguous port associations even if each individual result appeared unique.
                foreach(var group in r.Devices.Where(x=>x.Port!="").GroupBy(x=>x.Port,StringComparer.OrdinalIgnoreCase).Where(g=>g.Count()>1))
                    foreach(var p in group){p.Port="";p.Note="COM condivisa da piu risultati D2XX";}
                r.Status=count+" dispositivo/i D2XX. Nessuna porta aperta.";
            }catch(DllNotFoundException){r.Status="D2XX non installata: installare il driver FTDI autorizzato.";}
             catch(EntryPointNotFoundException){r.Status="API D2XX non disponibile.";}
             catch(BadImageFormatException){r.Status="Architettura DLL D2XX incompatibile.";}
             catch(Exception e){r.Devices.Clear();r.Status="Inventario bloccato: "+e.GetType().Name;}
            return r;
        }
        internal static bool Permit(bool disconnected,FtdiPort p){return disconnected&&p!=null&&p.CanProbe;}
        internal static ProbeReport Run(string port,bool disconnected,string selector,bool readTimeouts=false){
            var result=new ProbeReport{Selector=selector??"",Status="Test non avviato",IsolationConfirmed=disconnected,RxRequested=readTimeouts};
            if(!disconnected){result.Status="Bloccato: conferma scollegamento veicolo mancante";return result;}
            var latest=Scan();var selected=latest.Devices.SingleOrDefault(x=>x.Port==port&&x.CanProbe);result.Port=selected;
            if(!Permit(disconnected,selected)){result.Status="Bloccato: porta FT232R non piu verificata";return result;}
            foreach(int baud in new[]{9600,10400}){
                var step=new ProbeStep{Baud=baud};result.Steps.Add(step);
                SerialPort s=null;
                try{
                    // Mandatory revalidation before each opening; no byte write operation exists in this class.
                    var now=Scan().Devices.SingleOrDefault(x=>x.Port==port&&x.CanProbe);
                    if(!Permit(disconnected,now)){step.Error="Porta rimossa o non piu verificata";break;}
                    s=new SerialPort(port,baud,Parity.None,8,StopBits.One);
                    s.Handshake=Handshake.None;s.DtrEnable=false;s.RtsEnable=false;s.ReadTimeout=250;s.WriteTimeout=250;
                    var watch=Stopwatch.StartNew();s.Open();watch.Stop();step.OpenMs=Math.Round(watch.Elapsed.TotalMilliseconds,1);step.Opened=s.IsOpen;
                    Thread.Sleep(200);step.PendingRx=s.BytesToRead; if(readTimeouts){if(step.PendingRx!=0)step.Error="RX inatteso: prova interrotta";else{step.RxWait=RxProbe.MeasureSerial(s);if(!step.RxWait.Complete)step.Error="Prova RX interrotta";}}
                }catch(Exception e){step.Error=e.GetType().Name;}
                finally{if(s!=null){try{if(s.IsOpen)s.Close();step.Closed=!s.IsOpen;}catch(Exception e){step.Error="Close: "+e.GetType().Name;}finally{s.Dispose();}}}
                if(!step.Opened||!step.Closed||step.Error!="")break;
            }
            result.Status=result.Steps.Count==2&&result.Steps.All(s=>s.Opened&&s.Closed&&s.Error=="")?(readTimeouts?"Apertura e attese RX host completate; nessuna prova ECU":"Apertura host riuscita; nessuna prova ECU"):"Test incompleto o fallito";
            return result;
        }
    }
}

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace Sw914Logger {
    internal sealed class UsbEvidence {
        internal string Origin="",Version="";
        internal bool OpeningComplete,Quiet,ReadWaitRequested,ReadWaitComplete;
        internal int Opened,Closed,Timeouts,TotalWaits;
        internal double? MaxWaitMs;
        internal object Data(){return new{origin=Origin,report_version=Version,opening_complete=OpeningComplete,quiet_pending_rx=Quiet,opened=Opened,closed=Closed,rx_wait_requested=ReadWaitRequested,rx_wait_complete=ReadWaitComplete,timeouts=Timeouts,wait_results=TotalWaits,max_host_wait_ms=MaxWaitMs,wire_timing_measured=false};}
    }
    internal sealed class CaptureEvidence {
        internal string Origin="",TimestampOrigin="",Interface="",Unit="",Framing="",Error="";
        internal int? Baud;
        internal int Events,Ident,Pairs,Compact,Blocks,ZeroIntervals,ShortIntervals;
        internal bool ProtocolPassed,TimestampConsistent;
        internal double? PcP95Ms,EcuP95Ms,PcMaxMs,EcuMaxMs,CompactMeanMs;
        internal object Data(){return new{origin=Origin,timestamp_origin_declared=TimestampOrigin,interface_declared=Interface,unit=Unit,baud_declared=Baud,framing_declared=Framing,events=Events,ident_blocks=Ident,stock_pairs=Pairs,compact_samples=Compact,blocks=Blocks,protocol_passed=ProtocolPassed,timestamp_consistent=TimestampConsistent,zero_intervals=ZeroIntervals,short_intervals=ShortIntervals,error=Error,pc_ack_p95_ms=PcP95Ms,ecu_ack_p95_ms=EcuP95Ms,pc_ack_max_ms=PcMaxMs,ecu_ack_max_ms=EcuMaxMs,compact_mean_ms=CompactMeanMs,physical_origin_independently_verified=false,wire_timing_measured_by_app=false};}
    }
    internal sealed class QualificationRow {
        internal string Gate,Status,Note;
        internal object Data(){return new{gate=Gate,status=Status,note=Note};}
    }
    internal static class Qualification {
        internal static Dictionary<string,object> Obj(object value){var d=value as Dictionary<string,object>;Protocol.Require(d!=null,"Oggetto JSON richiesto.");return d;}
        private static object Val(Dictionary<string,object> d,string key){object v;return d.TryGetValue(key,out v)?v:null;}
        private static string Text(Dictionary<string,object> d,string key){return Val(d,key) as string??"";}
        private static bool Flag(Dictionary<string,object> d,string key){var v=Val(d,key);return v is bool&&(bool)v;}
        private static int Int(Dictionary<string,object> d,string key){var v=Val(d,key);Protocol.Require(v is int,"Intero richiesto.");return (int)v;}
        private static double Num(Dictionary<string,object> d,string key){var v=Val(d,key);Protocol.Require(v is int||v is long||v is decimal||v is double,"Numero richiesto.");double n=Convert.ToDouble(v,CultureInfo.InvariantCulture);Protocol.Require(!Double.IsNaN(n)&&!Double.IsInfinity(n)&&n>=0,"Numero non valido.");return n;}
        private static object[] Arr(Dictionary<string,object> d,string key,int max){var a=Val(d,key) as object[];Protocol.Require(a!=null&&a.Length<=max,"Array non valido.");return a;}
        private static Dictionary<string,object> ParseObject(string text){Protocol.Require(text!=null&&text.Length<=Protocol.MaxFile,"File troppo grande.");return Obj(Protocol.Json().DeserializeObject(text));}
        internal static UsbEvidence ReadUsb(string json,bool local=false){
            var d=ParseObject(json);string version=Text(d,"version");
            Protocol.Require(new[]{"0.7","0.8","0.9","1.0-rc1"}.Contains(version),"Versione report USB non supportata.");
            Protocol.Require(Text(d,"scope")=="USB-only host opening test; no serial bytes written; no ECU connected by user confirmation","Report diverso dal test USB isolato.");
            Protocol.Require(Val(d,"wire_timing_measured") is bool&&!Flag(d,"wire_timing_measured")&&Val(d,"ecu_compatibility_verified") is bool&&!Flag(d,"ecu_compatibility_verified"),"Provenienza USB incoerente.");
            if(version=="1.0-rc1"){Protocol.Require(Flag(d,"isolation_confirmed")&&Int(d,"host_tx_bytes")==0,"Isolamento USB non confermato.");}
            var e=new UsbEvidence{Origin=local?"current_app":"imported_report_unverified",Version=version,ReadWaitRequested=Flag(d,"rx_wait_requested")};
            var adapter=Obj(Val(d,"adapter"));
            Protocol.Require(Int(adapter,"device_type")==5&&Text(adapter,"vid_pid")=="04036001"&&Text(adapter,"provider").Equals("FTDI",StringComparison.OrdinalIgnoreCase)&&Flag(adapter,"eligible")&&!String.IsNullOrEmpty(Text(adapter,"driver")),"Profilo FT232R non riconosciuto.");
            var steps=Arr(d,"steps",2);e.Quiet=steps.Length==2;bool allOk=steps.Length==2,allWait=e.ReadWaitRequested&&steps.Length==2;
            for(int i=0;i<steps.Length;i++){
                var s=Obj(steps[i]);int baud=Int(s,"baud_requested");
                Protocol.Require(baud==(i==0?9600:10400),"Sequenza baud USB non riconosciuta.");
                bool opened=Flag(s,"opened"),closed=Flag(s,"closed");
                if(opened)e.Opened++;if(closed)e.Closed++;
                Num(s,"open_ms");int pending=Int(s,"pending_rx");Protocol.Require(pending>=-1,"RX in attesa non valido.");
                e.Quiet&=pending==0;
                allOk&=opened&&closed&&Text(s,"error")=="";
                if(e.ReadWaitRequested){
                    object wait=Val(s,"rx_wait");if(wait==null){allWait=false;continue;}
                    var w=Obj(wait);var a=Arr(w,"steps",RxProbe.Plan.Length);bool complete=a.Length==RxProbe.Plan.Length;
                    for(int j=0;j<a.Length;j++){
                        var x=Obj(a[j]);Protocol.Require(Int(x,"requested_ms")==RxProbe.Plan[j],"Piano timeout non valido.");
                        string outcome=Text(x,"outcome");Protocol.Require(new[]{"timeout","unexpected_pending_rx","pending_invalid","unexpected_rx","rx_error","clock_invalid"}.Contains(outcome),"Esito timeout non riconosciuto.");
                        double ms=Num(x,"host_elapsed_ms");e.TotalWaits++;if(outcome=="timeout")e.Timeouts++;else complete=false;
                        if(!e.MaxWaitMs.HasValue||ms>e.MaxWaitMs)e.MaxWaitMs=ms;
                    }
                    allWait&=complete&&Flag(w,"complete");
                }
            }
            e.OpeningComplete=allOk;e.ReadWaitComplete=allWait&&allOk&&e.Quiet;
            return e;
        }
        internal static UsbEvidence FromProbe(ProbeReport report){return ReadUsb(Protocol.Json().Serialize(report.Data()),true);}
        private static double? P95(List<long> x){return x.Count==0?(double?)null:TimingResult.Percentile(x,0.95)/1000.0;}
        private static double? Max(List<long> x){return x.Count==0?(double?)null:x.Max()/1000.0;}
        internal static CaptureEvidence ReadCapture(string text) {
            var d=ParseObject(text);var c=Protocol.Parse(text);
            var e=new CaptureEvidence{Origin=new[]{"physical","synthetic"}.Contains(c.Source)?c.Source:"invalid",Unit=new[]{"us","model_tick"}.Contains(c.Unit)?c.Unit:"invalid",Events=c.Events.Count};
            string timestamp=Text(d,"timestamp_origin");e.TimestampOrigin=new[]{"wire_byte_end","host_monotonic","unknown"}.Contains(timestamp)?timestamp:"unspecified";
            string link=Text(d,"interface");e.Interface=new[]{"k+dcan","ads_native","ads_usb","other","unknown"}.Contains(link)?link:"unspecified";
            if(Val(d,"baud")!=null){int baud=Int(d,"baud");Protocol.Require(baud>=1&&baud<=1000000,"Baud dichiarati non validi.");e.Baud=baud;}
            e.Framing=Text(d,"framing")=="8N1"?"8N1":"unspecified";
            Result r;
            try{r=Protocol.Analyze(c);}
            catch(InvalidDataException ex){e.Error=ex.Message;return e;}
            e.ProtocolPassed=true;e.Ident=r.IdentificationBlocks;e.Pairs=r.PairReads;e.Compact=r.CompactReads;e.Blocks=r.Blocks;
            if(c.Unit=="us"){
                for(int i=1;i<c.Events.Count;i++){
                    long delta=c.Events[i].T-c.Events[i-1].T;
                    if(delta==0)e.ZeroIntervals++;
                    // Nominal 8N1 lower-bound sanity check with explicitly chosen
                    // 5% tolerance; not an electrical or oscillator measurement.
                    if(e.TimestampOrigin=="wire_byte_end"&&e.Baud.HasValue&&e.Framing=="8N1"&&delta*(double)e.Baud.Value<9500000.0)e.ShortIntervals++;
                }
                e.PcP95Ms=P95(r.HostDelay);e.EcuP95Ms=P95(r.EcuDelay);e.PcMaxMs=Max(r.HostDelay);e.EcuMaxMs=Max(r.EcuDelay);
                var compact=r.Samples.Where(x=>x.Kind!="stock_pair").ToList();if(compact.Count>0)e.CompactMeanMs=compact.Average(s=>(double)(s.End-s.Start))/1000;
            }
            e.TimestampConsistent=c.Source=="physical"&&c.Unit=="us"&&e.TimestampOrigin=="wire_byte_end"&&e.Baud.HasValue&&e.Framing=="8N1"&&e.ZeroIntervals==0&&e.ShortIntervals==0;
            return e;
        }
        private static QualificationRow Row(string g,string s,string n){return new QualificationRow{Gate=g,Status=s,Note=n};}
        internal static List<QualificationRow> Gates(UsbEvidence usb,CaptureEvidence c){
            var rows=new List<QualificationRow>();
            rows.Add(Row("USB / FT232R",usb==null?"MANCANTE":usb.OpeningComplete?(usb.Origin=="current_app"?"HOST OK":"REPORT OK"):"INCOMPLETO",usb==null?"Carica test di apertura USB o esegui il test isolato.":usb.Origin=="current_app"?"Apertura e chiusura host; non prova K-Line.":"Report locale importato; origine non autenticata."));
            rows.Add(Row("Attese RX driver",usb==null||!usb.ReadWaitRequested?"MANCANTE":usb.ReadWaitComplete?(usb.Origin=="current_app"?"HOST OK":"REPORT OK"):"INCOMPLETO","Timeout API host senza TX; non latenza elettrica."));
            rows.Add(Row("Riferimento ADS","STORICO","IDENT nativo documentato; Prolific distinto, esito negativo."));
            rows.Add(Row("Cablaggio / selettore","DA VERIFICARE","Nessuna mappa elettrica verificata del K+DCAN e della presa BMW."));
            rows.Add(Row("Wake fisico","DA VERIFICARE","Nessuna cattura verificata del risveglio del target."));
            rows.Add(Row("Protocollo post-wake",c==null?"MANCANTE":!c.ProtocolPassed?"RIFIUTATO":c.Origin=="synthetic"?"MODELLO OK":"DICHIARATO OK",c==null?"Carica cattura con byte e direzione espliciti.":c.ProtocolPassed?c.Ident+" IDENT; "+c.Pairs+" pair; "+c.Compact+" compact; origine non verificata.":"Traccia non conforme al profilo stock."));
            rows.Add(Row("Timing fisico",c==null?"MANCANTE":c.TimestampConsistent?"DICHIARATO":"NON VERIFICATO",c!=null&&c.TimestampConsistent?"Metadati e intervalli compatibili; nessuna verifica indipendente.":"Timestamp host, modello o metadati insufficienti/incoerenti."));
            rows.Add(Row("Trasporto ECU","BLOCCATO","Nessun backend fisico TX o wake implementato. Nessuna autorizzazione automatica."));
            return rows;
        }
        internal static object Dossier(UsbEvidence usb,CaptureEvidence capture){return new{version="1.0-rc1",scope="local evidence qualification; no ECU I/O",usb=usb==null?null:usb.Data(),capture=capture==null?null:capture.Data(),gates=Gates(usb,capture).Select(x=>x.Data()).ToArray(),wire_timing_measured=false,ecu_compatibility_verified=false,physical_transport_enabled=false,firmware_changed=false};}
    }
}

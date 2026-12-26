using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Sw914Logger {
    internal sealed class EvidenceRow {
        internal string Phase, Model, Observed, Verdict, Note;
        internal object Data(){return new {phase=Phase,model=Model,observed=Observed,verdict=Verdict,note=Note};}
    }
    internal sealed class EvidenceAttempt {
        internal string Title="", Origin="", Boundary="", Observation="";
        internal int? Baud, Sync, FirstRx, NextRx, HostComplement;
        internal int[] Keys;
        internal int SyncLine,KeyLine,BaudLine,FirstLine,NextLine;
        internal int SingleReads,GroupedReads,IgnoredReads,NormalizedAcks,Aggregates,Markers;
        internal bool Closed, PrefixAmbiguous;
        internal List<string> Errors=new List<string>();
        internal List<double> ReportedTurnaround=new List<double>();
        internal int GroupDelayCount;
        internal double GroupDelayMin,GroupDelayMax;
        internal bool Historical {get{return Origin=="historical_summary";}}
        internal bool HasEvidence {get{return Baud.HasValue||Sync.HasValue||Keys!=null||SingleReads>0||GroupedReads>0||NormalizedAcks>0||Aggregates>0||Errors.Count>0;}}
        internal void GroupDelay(double ms){if(GroupDelayCount==0){GroupDelayMin=GroupDelayMax=ms;}else{GroupDelayMin=Math.Min(ms,GroupDelayMin);GroupDelayMax=Math.Max(ms,GroupDelayMax);}GroupDelayCount++;}
        public override string ToString(){return Title;}
    }
    internal sealed class EvidenceImport {
        internal string Origin="";
        internal int Lines,Recognized,Unknown;
        internal List<EvidenceAttempt> Attempts=new List<EvidenceAttempt>();
        internal string Description {get{return Origin=="historical_summary"?"Storico documentato: estratti delle analisi precedenti, non trace originale riaperto.":Lines+" righe | "+Recognized+" marcatori noti | "+Unknown+" altre righe ignorate | "+Attempts.Count+" segmenti";}}
    }
    internal sealed class EvidenceComparison {
        internal string Status;
        internal List<EvidenceRow> Rows=new List<EvidenceRow>();
        internal int Matches,Differences;
        internal object Data(EvidenceAttempt a){
            return new {version="1.0-rc1",scope="offline host evidence only; not a physical trace validation",origin=a.Origin,attempt=a.Title,boundary=a.Boundary,
            status=Status,reported_baud=a.Baud,comparisons=Rows.Select(x=>x.Data()).ToArray(),notes=a.Observation,
            log_counts=new {single_rx=a.SingleReads,grouped_rx=a.GroupedReads,ignored_rx=a.IgnoredReads,normalized_ack=a.NormalizedAcks,aggregate=a.Aggregates},
            errors=a.Errors.ToArray(),historical_host_turnaround_ms=a.ReportedTurnaround.ToArray(),
            grouped_status_delay_ms=a.GroupDelayCount==0?null:(object)new {count=a.GroupDelayCount,min=a.GroupDelayMin,max=a.GroupDelayMax},
            raw_payload_exported=false,ecu_compatibility_verified=false,wire_timing_measured=false};
        }
    }

    internal static class TraceEvidence {
        internal const int MaxLines=400000,MaxAttempts=256,MaxLine=16384;
        // EdiabasLib's known LogString markers, with optional conventional timestamp prefix.
        // Payload is not copied, and arbitrary messages are not searched for embedded hex.
        private static readonly Regex Stamp=new Regex(@"^\s*(?:(?:\d{4}[-/]\d{2}[-/]\d{2}\s+)?\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,7})?\s*(?:\|\s*|[-:]\s*)?|\[\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,7})?\]\s*)",RegexOptions.CultureInvariant);
        private static readonly Regex Baud=new Regex(@"^Baud rate (\d{1,7}(?:\.\d{1,3})?)(k)? detected$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        private static readonly Regex SyncByte=new Regex(@"^Baud rate byte:\s*([0-9A-F]{2})$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        private static readonly Regex Keys=new Regex(@"^Key bytes:\s*([0-9A-F]{2})\s+([0-9A-F]{2})(?:\s+([0-9A-F]{2}))?$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        private static readonly Regex SingleRx=new Regex(@"^\(R\):\s*([0-9A-F]{2})$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        private static readonly Regex GroupRx=new Regex(@"^\(R\):\s*[0-9A-F]{2}\s+[0-9A-F]{2}(?:\s+t=(\d{1,8}(?:\.\d{1,3})?)ms)?$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        private static readonly Regex Ack=new Regex(@"^\(A\):\s*[0-9A-F]{2}$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        private static readonly Regex Aggregate=new Regex(@"^\(?(Send(?: Raw)?|Resp(?: Raw)?|Answer|Request|Echo|Rec|ID bytes)\)?\s*:",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        private static readonly Regex Error=new Regex(@"^\*\*\*\s*(No block length received|No block data received|No status data received|No data ack received|Block end invalid|Response invalid|Sending failed|Restart block)(?:\b|:)",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        private static readonly Regex Retry=new Regex(@"^Retry:\s*\d+$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        private static int Hex(string s){return Int32.Parse(s,NumberStyles.HexNumber,CultureInfo.InvariantCulture);}
        private static string ByteText(int? n){return n.HasValue?n.Value.ToString("X2",CultureInfo.InvariantCulture):"-";}
        internal static EvidenceImport ReadFile(string path){
            var info=new FileInfo(path);
            Protocol.Require(info.Exists&&info.Length<=Protocol.MaxFile,"File mancante o troppo grande (max 16 MiB).");
            string ext=info.Extension.ToLowerInvariant();
            Protocol.Require(ext==".trc"||ext==".log"||ext==".txt","Importare un file TRC, TXT o LOG estratto.");
            using(var r=new StreamReader(info.FullName,Encoding.GetEncoding(1252),true))return Parse(r);
        }
        private static EvidenceAttempt NewAttempt(EvidenceImport data,string boundary){
            Protocol.Require(data.Attempts.Count<MaxAttempts,"Troppi segmenti (max 256). Dividere la traccia.");
            var attempt=new EvidenceAttempt{Origin="imported_ifh_text",Title="Segmento "+(data.Attempts.Count+1),Boundary=boundary};
            data.Attempts.Add(attempt);return attempt;
        }
        private static void AddError(EvidenceAttempt a,string reason){
            if(!a.Errors.Contains(reason,StringComparer.OrdinalIgnoreCase))a.Errors.Add(reason);
            a.Closed=true;
        }
        internal static EvidenceImport Parse(TextReader reader){
            var data=new EvidenceImport{Origin="imported_ifh_text"};
            EvidenceAttempt a=null;string raw;long chars=0;
            while((raw=reader.ReadLine())!=null){
                data.Lines++;chars+=raw.Length+1;
                Protocol.Require(data.Lines<=MaxLines&&chars<=Protocol.MaxFile,"Traccia oltre il limite di righe/testo.");
                Protocol.Require(raw.Length<=MaxLine,"Riga oltre 16384 caratteri.");
                string s=Stamp.Replace(raw.Trim(),"",1).Trim();
                bool establish=s.Equals("Establish connection",StringComparison.OrdinalIgnoreCase);
                bool readKeys=s.Equals("Read key bytes",StringComparison.OrdinalIgnoreCase);
                Match sync=SyncByte.Match(s), baud=Baud.Match(s), keys=Keys.Match(s), single=SingleRx.Match(s), group=GroupRx.Match(s), err=Error.Match(s);
                bool ack=Ack.IsMatch(s),ag=Aggregate.IsMatch(s),retry=Retry.IsMatch(s); bool malformedRx=s.StartsWith("(R):",StringComparison.OrdinalIgnoreCase)&&!single.Success&&!group.Success;
                if(!establish&&!readKeys&&!sync.Success&&!baud.Success&&!keys.Success&&!single.Success&&!group.Success&&!ack&&!ag&&!err.Success&&!retry&&!malformedRx){data.Unknown++;continue;}
                data.Recognized++;
                if(establish||readKeys){
                    // Two adjacent banners can describe one attempt; never split or merge once evidence exists.
                    if(a==null||a.HasEvidence||a.Closed)a=NewAttempt(data,establish?"Establish connection":"Read key bytes");
                    else if(establish)a.Boundary="Establish connection";
                    a.Markers++;continue;
                }
                if(a==null)a=NewAttempt(data,"Inizio parziale (manca banner)");
                // A new explicit sync, keys or reported baud after a completed/aborted prefix cannot fill old gaps.
                if((sync.Success&&(a.Sync.HasValue||a.Keys!=null||a.SingleReads>0||a.GroupedReads>0||a.Closed))||
                   (baud.Success&&(a.Baud.HasValue||a.Keys!=null||a.SingleReads>0||a.GroupedReads>0||a.Closed))||
                   (keys.Success&&(a.Keys!=null||a.SingleReads>0||a.GroupedReads>0||a.Closed)))a=NewAttempt(data,"Nuovo marcatore di inizializzazione (confine dedotto)");
                a.Markers++;
                if(sync.Success){a.Sync=Hex(sync.Groups[1].Value);a.SyncLine=data.Lines;}
                else if(baud.Success){
                    decimal v;
                    if(Decimal.TryParse(baud.Groups[1].Value,NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out v)){
                        if(baud.Groups[2].Success)v*=1000;
                        if(v>=1&&v<=3000000&&v==Decimal.Truncate(v)){a.Baud=(int)v;a.BaudLine=data.Lines;}
                    }
                }
                else if(keys.Success){a.Keys=keys.Groups[3].Success?new[]{Hex(keys.Groups[1].Value),Hex(keys.Groups[2].Value),Hex(keys.Groups[3].Value)}:new[]{Hex(keys.Groups[1].Value),Hex(keys.Groups[2].Value)};a.KeyLine=data.Lines;}
                else if(err.Success)AddError(a,err.Groups[1].Value);
                else if(retry)AddError(a,"Retry (confine confronto)");
                else if(ack){a.NormalizedAcks++;if(a.Keys!=null&&!a.NextRx.HasValue)a.PrefixAmbiguous=true;}
                else if(ag){a.Aggregates++;if(a.Keys!=null&&!a.NextRx.HasValue)a.PrefixAmbiguous=true;} // aggregate before prefix ends can reorder/duplicate blocks
                else if(malformedRx){a.GroupedReads++;a.PrefixAmbiguous=true;}
                else if(group.Success){
                    a.GroupedReads++;
                    if(a.Keys!=null&&!a.NextRx.HasValue)a.PrefixAmbiguous=true;
                    double delay;if(group.Groups[1].Success&&Double.TryParse(group.Groups[1].Value,NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out delay))a.GroupDelay(delay);
                }
                else if(single.Success){
                    a.SingleReads++;
                    if(a.Closed||a.Keys==null||a.PrefixAmbiguous||a.NextRx.HasValue){a.IgnoredReads++;continue;}
                    // Only first two single receive markers in the post-key prefix are retained.
                    if(!a.FirstRx.HasValue){a.FirstRx=Hex(single.Groups[1].Value);a.FirstLine=data.Lines;}
                    else{a.NextRx=Hex(single.Groups[1].Value);a.NextLine=data.Lines;}
                }
            }
            return data;
        }
        internal static EvidenceImport Historical(){
            var d=new EvidenceImport{Origin="historical_summary"};
            d.Attempts.Add(new EvidenceAttempt{Origin=d.Origin,Title="ADS nativo / COM1",Boundary="Sintesi storica, file originale non riaperto",
                Baud=9600,HostComplement=0xF2,NextRx=0x01,Observation="IDENT OKAY riportato; seguito F2 -> 01. Sync, coppia chiavi e primo RX non ricopiati dal trace originale."});
            var usb=new EvidenceAttempt{Origin=d.Origin,Title="ADS USB / Prolific",Boundary="Sintesi storica, non misura K+DCAN",
                Baud=9600,Sync=0x55,Keys=new[]{0,0x81},FirstRx=0x0D,HostComplement=0xF2,NextRx=0x0D,
                Observation="IFH-0009 dopo primo blocco; 0D ripetuto invece di 01. Tempi host di tre tentativi, non tempi sul filo."};
            usb.Errors.Add("IFH-0009");usb.ReportedTurnaround.AddRange(new[]{26.4,21.5,22.5});d.Attempts.Add(usb);
            var fail=new EvidenceAttempt{Origin=d.Origin,Title="Wrapper iniziale / errore",Boundary="Sintesi storica, sessione distinta",
                Baud=43520,Keys=new[]{0x81,0x55},Observation="Rilevamento anomalo; non usare 43520 come velocita reale."};
            fail.Errors.Add("Block end invalid");fail.Errors.Add("No data ack received");d.Attempts.Add(fail);
            return d;
        }
        internal static int[] ModelPrefix(Capture capture){
            Protocol.Require(capture!=null&&capture.Source=="synthetic"&&capture.Unit=="model_tick"&&capture.EchoRemoved&&capture.Events.Count>=9,"Riferimento sintetico non valido.");
            string[] dirs={"ecu","ecu","ecu","host","ecu","host","ecu","host","ecu"};
            int[] bytes={0x55,0,0x81,0x7E,0x0D,0xF2,0x01,0xFE,0xF6};
            for(int i=0;i<bytes.Length;i++)Protocol.Require(capture.Events[i].Dir==dirs[i]&&capture.Events[i].Byte==bytes[i],"Riferimento SW914 inatteso, evento "+i);
            return capture.Events.Take(9).Select(x=>x.Byte).ToArray();
        }
        private static void Row(EvidenceComparison c,string phase,string model,string observed,bool? equal,string note){
            if(equal==true)c.Matches++;if(equal==false)c.Differences++;
            c.Rows.Add(new EvidenceRow{Phase=phase,Model=model,Observed=observed,Verdict=equal.HasValue?(equal.Value?"Coerente":"Diverge"):"Non verificato",Note=note});
        }
        private static string Origin(EvidenceAttempt a,int line){return a.Historical?"Riferimento storico, non raw":line>0?"Riga "+line+" (log host)":"Marcatore non presente";}
        private static void CompareByte(EvidenceComparison c,EvidenceAttempt a,string phase,int expected,int? observed,int line){
            Row(c,phase,ByteText(expected),ByteText(observed),observed.HasValue?(bool?)(observed.Value==expected):null,Origin(a,line));
        }
        internal static EvidenceComparison Compare(EvidenceAttempt a,int[] m){
            Protocol.Require(a!=null&&m!=null&&m.Length==9,"Confronto senza riferimento.");
            var c=new EvidenceComparison();
            Row(c,"Baud dichiarati","9600 (storico)",a.Baud.HasValue?a.Baud.Value.ToString(CultureInfo.InvariantCulture):"-",a.Baud.HasValue?(bool?)(a.Baud==9600):null,"Dato host, non misurato sul filo");
            CompareByte(c,a,"Sync ECU",m[0],a.Sync,a.SyncLine);
            bool keysOk=a.Keys!=null&&a.Keys.SequenceEqual(new[]{m[1],m[2]});
            Row(c,"Chiavi ECU",ByteText(m[1])+" "+ByteText(m[2]),a.Keys==null?"-":String.Join(" ",a.Keys.Select(x=>ByteText(x))),a.Keys==null?(bool?)null:keysOk,Origin(a,a.KeyLine));
            Row(c,"Complemento chiave (PC)",ByteText(m[3]),"-",null,"Manca marcatore TX univoco; non ricostruito");
            bool compareRx=a.Historical||keysOk;
            CompareByte(c,a,"Lunghezza primo blocco",m[4],compareRx?a.FirstRx:null,a.FirstLine);
            CompareByte(c,a,"Complemento lunghezza (PC)",m[5],a.HostComplement,0);
            CompareByte(c,a,"Byte successivo ECU",m[6],compareRx?a.NextRx:null,a.NextLine);
            Row(c,"Complemento contatore (PC)",ByteText(m[7]),"-",null,"Solo riferimento modello");
            Row(c,"Servizio IDENT",ByteText(m[8]),"-",null,"Solo riferimento modello; payload non acquisito");
            if(a.PrefixAmbiguous)c.Rows.Add(new EvidenceRow{Phase="Ambiguita",Model="-",Observed="Gruppo, ACK o riepilogo",Verdict="Non verificato",Note="Confronto prefisso sospeso; dati non trasformati in byte"});
            c.Status=c.Differences>0?"DIVERGENZA nel riferimento parziale":c.Matches>0?"COERENZA PARZIALE (non prova ECU)":"NON CONFRONTABILE";
            return c;
        }
    }
}

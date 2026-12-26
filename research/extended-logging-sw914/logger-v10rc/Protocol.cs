using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;
using Microsoft.VisualBasic.FileIO;

namespace Sw914Logger {
    internal sealed class WireEvent { internal long T; internal string Dir; internal int Byte; }
    internal sealed class Capture {
        internal string Source, Unit; internal bool EchoRemoved;
        internal List<WireEvent> Events=new List<WireEvent>();
    }
    internal sealed class Sample {
        internal long Start, End; internal int?[] Values=new int?[7];
        internal string Kind;
    }
    internal sealed class Result {
        internal string Source, Unit;
        internal int IdentificationBlocks, Events, Blocks, PairReads, CompactReads, WireBytes;
        internal long Start, End;
        internal readonly List<Sample> Samples=new List<Sample>();
        internal readonly List<long> HostDelay=new List<long>(), EcuDelay=new List<long>();
        internal string Evidence { get {return Source=="synthetic"?"SIMULAZIONE - tempi logici":"TRACCIA IMPORTATA - origine dichiarata, non misurata dall'app";} }
    }
    internal sealed class AdsRow {
        internal long Elapsed; internal string Mode, Job, Result, Value, Unit, Status, Quality, RawStatus, RawDec, RawHex, RawAddress;
    }
    internal sealed class AdsData {
        internal readonly List<AdsRow> Rows=new List<AdsRow>();
        internal int Skipped, IdentitySkipped;
    }
    internal static class Protocol {
        internal static readonly string[] Channels={"ram36","ram37","ram38","ram3B","ram3C","ram40","ram50"};
        internal const int MaxFile=16*1024*1024, MaxEvents=100000;
        internal static void Require(bool ok,string error){if(!ok)throw new InvalidDataException(error);}
        internal static JavaScriptSerializer Json(){return new JavaScriptSerializer {MaxJsonLength=MaxFile,RecursionLimit=32};}
        internal static string ReadLimited(string path){FileInfo f=new FileInfo(path);Require(f.Exists&&f.Length<=MaxFile,"File mancante o troppo grande (max 16 MiB).");return File.ReadAllText(path,Encoding.UTF8);}
        private static object Field(Dictionary<string,object> d,string key){object v;Require(d.TryGetValue(key,out v),"Campo richiesto: "+key);return v;}
        private static long Number(object v,string field){Require(v is int||v is long,"Intero richiesto: "+field);return Convert.ToInt64(v,CultureInfo.InvariantCulture);}
        internal static Capture Parse(string json){
            Require(json!=null&&json.Length<=MaxFile,"JSON troppo grande.");var d=Json().DeserializeObject(json) as Dictionary<string,object>;Require(d!=null,"Oggetto JSON richiesto.");
            var c=new Capture {Source=Field(d,"source") as string,Unit=Field(d,"unit") as string};
            object echo=Field(d,"echoRemoved");c.EchoRemoved=echo is bool&&(bool)echo;
            object[] a=Field(d,"events") as object[];Require(a!=null&&a.Length>0&&a.Length<=MaxEvents,"Numero eventi non valido.");
            foreach(object x in a){var e=x as Dictionary<string,object>;Require(e!=null,"Evento non valido.");long b=Number(Field(e,"byte"),"byte");Require(b>=0&&b<=255,"Byte fuori intervallo.");
                c.Events.Add(new WireEvent {T=Number(Field(e,"t"),"t"),Dir=Field(e,"dir") as string,Byte=(int)b});}
            return c;
        }
        private sealed class Reader {
            internal Capture C; internal Result R; internal int I, Counter;
            internal Reader(Capture c){C=c;R=new Result{Source=c.Source,Unit=c.Unit,Events=c.Events.Count,Start=c.Events[0].T,End=c.Events[c.Events.Count-1].T};}
            internal WireEvent Get(string dir,int expected=-1){
                int at=I;Require(I<C.Events.Count,"Traccia incompleta all'evento "+at);
                WireEvent e=C.Events[I++];Require(e.Dir==dir,"Direzione non valida all'evento "+at);
                Require(expected<0||e.Byte==expected,"Byte non valido all'evento "+at);return e;
            }
            internal byte[] Block(string dir,int title=-1){
                int start=I;WireEvent first=Get(dir);int len=first.Byte;Require(len>=3&&len<=(dir=="host"?16:19),"Lunghezza non valida all'evento "+start);
                byte[] b=new byte[len+1];b[0]=(byte)len;WireEvent current=first;string other=dir=="ecu"?"host":"ecu";
                for(int k=0;k<len;k++){WireEvent a=Get(other,current.Byte^255);(other=="host"?R.HostDelay:R.EcuDelay).Add(a.T-current.T);
                    current=Get(dir);if(k==0)Require(current.Byte==((Counter+1)&255),"Contatore non valido all'evento "+(I-1));b[k+1]=(byte)current.Byte;}
                Require(b[len]==3,"Terminatore non valido all'evento "+(I-1));Counter=b[1];
                Require(title<0||b[2]==title,"Servizio non valido all'evento "+start);R.Blocks++;return b;
            }
            internal void Ack(string dir){Require(Block(dir,9).Length==4,"ACK non valido.");}
            internal byte[] RamReply(int count){byte[] b=Block("ecu",0xfe);Require(b.Length==count+4,"Lunghezza RAM non valida.");Ack("host");Ack("ecu");return b;}
            internal bool Requested(byte[] q,int n,int low){return q.Length==7&&q[2]==1&&q[3]==n&&q[4]==0&&q[5]==low;}
            internal Result Run(){
                foreach(int v in new[]{0x55,0,0x81})Get("ecu",v);Get("host",0x7e);
                foreach(int size in new[]{13,13,10,6,6}){Require(Block("ecu",0xf6).Length==size+1,"IDENT lunghezza non valida.");R.IdentificationBlocks++;Ack("host");}Ack("ecu");
                while(I<C.Events.Count){
                    int from=I;long start=C.Events[I].T;byte[] q=Block("host");
                    Sample s=new Sample {Start=start};
                    if(Requested(q,2,0x36)){
                        byte[] a=RamReply(2);s.Values[0]=a[3];s.Values[1]=a[4];s.Kind="stock_pair";R.PairReads++;
                    }else if(Requested(q,11,0x36)){
                        byte[] a=RamReply(11);
                        Require(Requested(Block("host"),1,0x50),"Finestra RAM 0050 mancante o diversa.");
                        byte[] b=RamReply(1);
                        for(int i=0;i<6;i++)s.Values[i]=a[3+new[]{0,1,2,5,6,10}[i]];
                        s.Values[6]=b[3];s.Kind="two_stock_reads_non_atomic";R.CompactReads++;
                    }else throw new InvalidDataException("Richiesta non supportata dal profilo di sola lettura (evento "+from+").");
                    s.End=C.Events[I-1].T;R.Samples.Add(s);R.WireBytes+=I-from;
                }
                return R;
            }
        }
        internal static Result Analyze(Capture c){
            Require(c!=null&&(c.Source=="physical"||c.Source=="synthetic"),"Origine esplicita richiesta.");
            Require(c.Unit=="us"||c.Unit=="model_tick","Unita temporale non valida.");
            Require(c.Source!="physical"||c.Unit=="us","Traccia fisica: timestamp in microsecondi.");
            Require(c.EchoRemoved,"L'eco locale deve essere rimossa dalla traccia.");
            Require(c.Events!=null&&c.Events.Count>0&&c.Events.Count<=MaxEvents,"Numero eventi non valido.");
            long prev=-1;foreach(WireEvent e in c.Events){Require(e!=null&&(e.Dir=="ecu"||e.Dir=="host")&&e.Byte>=0&&e.Byte<=255&&e.T>=0&&e.T>=prev,"Evento, direzione o timestamp non valido.");prev=e.T;}
            return new Reader(c).Run();
        }
        internal static string CsvField(string s){
            s=s??""; // Neutralize spreadsheet formula injection from imported strings.
            string t=s.TrimStart();if(t.Length>0&&"=+-@".IndexOf(t[0])>=0){double v;if(!Double.TryParse(t,NumberStyles.Float,CultureInfo.InvariantCulture,out v))s="'"+s;}
            return "\""+s.Replace("\"","\"\"")+"\"";
        }
        internal static void WriteSamples(string path,Result r,int count){
            Require(count>0&&count<=r.Samples.Count,"Nessun campione acquisito.");
            using(var w=new StreamWriter(path,false,new UTF8Encoding(true))){
                w.WriteLine("source;time_unit;start;end;kind;atomic;ecu_crc;ecu_sequence;"+String.Join(";",Channels));
                for(int k=0;k<count;k++){Sample s=r.Samples[k];w.WriteLine(String.Join(";",new[]{r.Source,r.Unit,s.Start.ToString(CultureInfo.InvariantCulture),s.End.ToString(CultureInfo.InvariantCulture),s.Kind,"false","false","false"}.Concat(s.Values.Select(v=>v.HasValue?v.Value.ToString(CultureInfo.InvariantCulture):""))));}
            }
        }
        private static string Delay(List<long> x){
            if(x.Count==0)return "n/d";long[] a=x.OrderBy(v=>v).ToArray();
            return String.Format(CultureInfo.InvariantCulture,"min {0}, mediana {1}, max {2} (n={3})",a[0],a[a.Length/2],a[a.Length-1],a.Length);
        }
        internal static string Summary(Result r){
            return r.Evidence+Environment.NewLine+"Unita: "+r.Unit+" | Eventi: "+r.Events+" | Blocchi: "+r.Blocks+Environment.NewLine+
                "IDENT: "+r.IdentificationBlocks+"/5 (struttura verificata; payload non esportato)"+Environment.NewLine+
                "Coppie stock: "+r.PairReads+" | Campioni compatti: "+r.CompactReads+Environment.NewLine+
                "Complementi inviati dal PC: "+Delay(r.HostDelay)+Environment.NewLine+"Complementi inviati dalla ECU: "+Delay(r.EcuDelay)+Environment.NewLine+
                "Profilo byte coerente. Non dimostra wake, polarita, framing, modello ECU o compatibilita del cavo.";
        }
        // Existing Logger 1.2 semicolon/quoted ADS CSV; never treats IFH xsend/xreceive as a wire capture.
        internal static AdsData ReadAds(string path){
            Require(new FileInfo(path).Length<=MaxFile,"CSV troppo grande (max 16 MiB).");var a=new AdsData();
            using(var p=new TextFieldParser(path,Encoding.UTF8,true)){
                p.TextFieldType=FieldType.Delimited;p.SetDelimiters(";");p.HasFieldsEnclosedInQuotes=true;p.TrimWhiteSpace=false;
                string[] h=p.ReadFields();Require(h!=null,"CSV vuoto.");
                string[] cols={"elapsed_ms","mode","job","result","value_ediabas","unit","job_status","quality","raw_status","raw_value_dec","raw_value_hex","raw_address"};
                int[] ix=cols.Select(v=>Array.FindIndex(h,z=>String.Equals(z,v,StringComparison.OrdinalIgnoreCase))).ToArray();
                Require(ix.Take(8).All(v=>v>=0),"CSV non riconosciuto: atteso MappaB16 Logger ADS.");
                int required=ix.Take(8).Max();
                while(!p.EndOfData){
                    string[] row;try{row=p.ReadFields();}catch(MalformedLineException){a.Skipped++;continue;}
                    if(row==null||row.Length<=required){a.Skipped++;continue;}
                    Func<int,string> val=i=>ix[i]>=0&&ix[i]<row.Length?row[ix[i]]:"";
                    long elapsed;if(!Int64.TryParse(val(0),NumberStyles.Integer,CultureInfo.InvariantCulture,out elapsed)||elapsed<0){a.Skipped++;continue;}
                    if(String.Equals(val(2),"IDENT",StringComparison.OrdinalIgnoreCase)){a.IdentitySkipped++;continue;}
                    Require(a.Rows.Count<MaxEvents,"Troppi record ADS.");
                    a.Rows.Add(new AdsRow{Elapsed=elapsed,Mode=val(1),Job=val(2),Result=val(3),Value=val(4),Unit=val(5),Status=val(6),Quality=val(7),RawStatus=val(8),RawDec=val(9),RawHex=val(10),RawAddress=val(11)});
                }
            }
            return a;
        }
        internal static void WriteAds(string path,AdsData a){
            using(var w=new StreamWriter(path,false,new UTF8Encoding(true))){
                w.WriteLine("elapsed_ms;mode;job;result;value_ediabas;unit;job_status;quality;raw_status;raw_value_dec;raw_value_hex;raw_address");
                foreach(AdsRow r in a.Rows)w.WriteLine(r.Elapsed.ToString(CultureInfo.InvariantCulture)+";"+String.Join(";",new[]{r.Mode,r.Job,r.Result,r.Value,r.Unit,r.Status,r.Quality,r.RawStatus,r.RawDec,r.RawHex,r.RawAddress}.Select(CsvField)));
            }
        }
    }
}

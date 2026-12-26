using System;
using System.IO;
using System.Linq;

namespace Sw914Logger {
    internal static class TraceEvidenceTests {
        private static int checks;
        private static void Check(bool ok,string label){if(!ok)throw new InvalidDataException("IFH test: "+label);checks++;}
        private static EvidenceImport Read(string s){return TraceEvidence.Parse(new StringReader(s.Replace("|","\n")));}
        private static EvidenceAttempt One(string s){return Read(s).Attempts.Single();}
        internal static int Run(Capture model){
            checks=0;
            var m=TraceEvidence.ModelPrefix(model);
            Check(m.Length==9&&m[5]==0xF2,"stock reference prefix");
            var hist=TraceEvidence.Historical();
            Check(hist.Attempts.Count==3&&hist.Attempts.All(item=>item.Historical),"historical provenance");
            Check(TraceEvidence.Compare(hist.Attempts[0],m).Differences==0&&hist.Attempts[0].FirstRx==null,"native partial not invented");
            Check(TraceEvidence.Compare(hist.Attempts[1],m).Differences==1&&hist.Attempts[1].NextRx==0x0D,"historical USB divergence");
            Check(TraceEvidence.Compare(hist.Attempts[2],m).Differences==2,"failed wrapper separate");
            var a=One("Read key bytes|Establish connection|Baud rate byte: 55|Baud rate 9.6k detected|Key bytes: 00 81|(R): 0D|(R): 01|(R): F6|(R): 41|(Resp): 0D 01 F6 41 42");
            Check(a.Baud==9600&&a.Sync==0x55&&a.FirstRx==0x0D&&a.NextRx==1,"native style host RX");
            Check(a.HostComplement==null&&a.IgnoredReads==2&&a.Aggregates==1,"no invented TX or payload");
            Check(TraceEvidence.Compare(a,m).Matches==5&&TraceEvidence.Compare(a,m).Differences==0,"partial matches");
            a=One("Establish connection|Baud rate byte: 55|Baud rate 9.6k detected|Key bytes: 00 81|(R): 0D|(R): 0D|*** No block data received: 0");
            Check(TraceEvidence.Compare(a,m).Differences==1&&a.Errors.Count==1,"reported repeated byte divergence");
            a=One("Establish connection|Baud rate 43520 detected|Key bytes: 81 55|*** Block end invalid: 00");
            Check(a.Baud==43520&&TraceEvidence.Compare(a,m).Differences==2,"anomalous baud remains literal");
            a=One("Establish connection|Key bytes: 00 81|(R): 0D 00 t=21ms|(R): 01|(A): F2");
            Check(a.PrefixAmbiguous&&a.FirstRx==null&&a.GroupDelayCount==1&&a.GroupDelayMin==21&&a.NormalizedAcks==1,"group/ack not raw");
            a=One("Key bytes: 00 81|(R): ZZ|(R): 01");
            Check(a.PrefixAmbiguous&&a.FirstRx==null,"malformed marker cannot shift prefix");
            a=One("Key bytes: 00 81|(R): 0D|(Send): F2|(R): 01");
            Check(a.PrefixAmbiguous&&a.FirstRx==0x0D&&a.NextRx==null&&a.HostComplement==null,"aggregate cannot fill prefix");
            a=One("Key bytes: 00 81|(R): 0D|(A): F2|(R): 01");
            Check(a.PrefixAmbiguous&&a.NextRx==null&&a.NormalizedAcks==1,"normalized ACK cannot be TX");
            var d=Read("Establish connection|Baud rate 9600 detected|Key bytes: 00 81|(R): 0D|*** No block length received|(R): 01|Establish connection|Key bytes: 00 81|(R): 01");
            Check(d.Attempts.Count==2&&d.Attempts[0].NextRx==null&&d.Attempts[1].FirstRx==1,"boundary/failed prefix not joined");
            d=Read("Baud rate byte: 55|Key bytes: 00 81|(R): 0D|Baud rate byte: 55|Key bytes: 00 81|(R): 01");
            Check(d.Attempts.Count==2&&d.Attempts[0].NextRx==null,"retry marker boundary");
            a=One("2026-12-05 10:11:12.123 Baud rate 9.6k detected|[10:11:12.124] Key bytes: 00 81| 10:11:12.125 (R): 0D|(R): 01");
            Check(a.Baud==9600&&a.FirstRx==0x0D&&a.NextRx==1,"timestamp prefixes");
            d=Read("Date: 2026-12-05|VIN: SECRET123|arbitrary (R): 0D|JOB_STATUS=OKAY");
            Check(d.Attempts.Count==0&&d.Recognized==0,"unrelated API lines not parsed");
            a=One("Key bytes: 00 81|(R): 0D|(R): 01|(R): 41|(R): 42|(Resp): DE AD BE EF|VIN SECRET123");
            string output=Protocol.Json().Serialize(TraceEvidence.Compare(a,m).Data(a));
            Check(!output.Contains("SECRET123")&&!output.Contains("DE AD BE EF")&&!output.Contains("41 42")&&output.Contains("raw_payload_exported"),"export privacy");
            a=One("Key bytes: 00 81|*** No block length received|(R): 0D");
            Check(a.Closed&&a.FirstRx==null,"post-error RX ignored");
            a=One("Key bytes: 00 81 13|(R): 0D|(R): 01");
            Check(TraceEvidence.Compare(a,m).Differences==1&&TraceEvidence.Compare(a,m).Matches==0,"unsupported key shape not compared");
            bool rejected=false;try{Read(new string('x',TraceEvidence.MaxLine+1));}catch(InvalidDataException){rejected=true;}Check(rejected,"oversized line rejected");
            rejected=false;try{Read(String.Join("|",Enumerable.Repeat("Establish connection|Key bytes: 00 81",TraceEvidence.MaxAttempts+1)));}catch(InvalidDataException){rejected=true;}Check(rejected,"attempt count bound");
            return checks;
        }
    }
}

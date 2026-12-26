using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;

namespace Sw914Logger {
    internal static class QualificationTests {
        private static int checks;
        private static void Check(bool ok,string label){if(!ok)throw new InvalidDataException("Qualification test: "+label);checks++;}
        private static void Reject(Action a,string label){bool bad=false;try{a();}catch(InvalidDataException){bad=true;}Check(bad,label);}
        private static FtdiPort FakePort(){return new FtdiPort{Port="COM5",Type=5,Id=0x04036001,Driver="2.12.36.4",Provider="FTDI"};}
        private static ProbeReport Usb(RxWaitReport wait=null){
            var p=new ProbeReport{Port=FakePort(),IsolationConfirmed=true,RxRequested=wait!=null,Selector="visual only"};
            foreach(int baud in new[]{9600,10400})p.Steps.Add(new ProbeStep{Baud=baud,Opened=true,Closed=true,PendingRx=0,OpenMs=15,RxWait=wait});return p;
        }
        private static string CaptureJson(Capture c,string origin,string timestamp,string transport="k+dcan",bool shortInterval=false,bool corrupt=false){
            long t=0;var events=new List<object>();int i=0;
            foreach(var e in c.Events){t+=shortInterval&&i==1?10:e.Dir=="host"?5000:2000;events.Add(new{t=t,dir=e.Dir,@byte=corrupt&&i==6?e.Byte^1:e.Byte});i++;}
            return Protocol.Json().Serialize(new{source=origin,unit=origin=="synthetic"?"model_tick":"us",echoRemoved=true,timestamp_origin=timestamp,@interface=transport,baud=9600,framing="8N1",private_tag="SECRET_VIN_OR_FILENAME",events=events.ToArray()});
        }
        internal static int Test(Capture c){
            checks=0;double tick=0;int calls=0;
            var w=RxProbe.Measure(()=>0,ms=>{calls++;tick+=ms+0.125;throw new TimeoutException();},()=>tick);
            Check(w.Complete&&w.Steps.Count==9&&calls==9,"nine bounded timeout outcomes");
            Check(w.Steps[0].ElapsedMs==20.125&&w.Steps[8].ElapsedMs==100.125,"elapsed host timing");
            calls=0;var bad=RxProbe.Measure(()=>1,ms=>calls++,()=>tick);
            Check(!bad.Complete&&bad.Steps.Count==1&&calls==0&&bad.Steps[0].Outcome=="unexpected_pending_rx","pending RX stops before read");
            bad=RxProbe.Measure(()=>0,ms=>calls++,()=>tick);
            Check(!bad.Complete&&calls==1&&bad.Steps[0].Outcome=="unexpected_rx","unexpected data stops after one read");
            bad=RxProbe.Measure(()=>0,ms=>{throw new IOException();},()=>tick);
            Check(!bad.Complete&&bad.Steps[0].Outcome=="rx_error","read error stops");
            bad=RxProbe.Measure(()=>0,ms=>{tick-=1;throw new TimeoutException();},()=>tick);
            Check(!bad.Complete&&bad.Steps[0].Outcome=="clock_invalid","backward clock stops");
            Check(UsbPreflight.Run("COM5",false,"unknown",true).Steps.Count==0,"RX gate without hardware call");
            var p=Usb(w);var usb=Qualification.FromProbe(p);
            Check(usb.Origin=="current_app"&&usb.OpeningComplete&&usb.Quiet&&usb.ReadWaitComplete&&usb.Timeouts==18&&usb.TotalWaits==18,"current USB report");
            var j=Protocol.Json().Serialize(p.Data());var imported=Qualification.ReadUsb(j);
            Check(imported.Origin=="imported_report_unverified"&&imported.ReadWaitComplete,"imported not authenticated");
            var legacy=Protocol.Json().Serialize(Usb().Data()).Replace("1.0-rc1","0.7");
            var old=Qualification.ReadUsb(legacy);Check(old.OpeningComplete&&!old.ReadWaitRequested&&!old.ReadWaitComplete,"legacy reports");
            p.Steps[1].Error="test failed";p.Steps[1].Closed=false;Check(!Qualification.FromProbe(p).OpeningComplete&&!Qualification.FromProbe(p).ReadWaitComplete,"incomplete report");
            p=Usb(w);p.Steps[1].PendingRx=1;Check(!Qualification.FromProbe(p).Quiet&&!Qualification.FromProbe(p).ReadWaitComplete,"pending data not quiet");
            Reject(()=>Qualification.ReadUsb(j.Replace("\"host_tx_bytes\":0","\"host_tx_bytes\":1")),"TX report blocked");
            Reject(()=>Qualification.ReadUsb(j.Replace("\"isolation_confirmed\":true","\"isolation_confirmed\":false")),"isolation missing");
            Reject(()=>Qualification.ReadUsb(j.Replace("04036001","04036002")),"wrong adapter rejected");
            Reject(()=>Qualification.ReadUsb(j.Replace("10400","9600")),"wrong baud sequence rejected");
            Reject(()=>Qualification.ReadUsb(j.Replace("USB-only host opening test","unrelated report")),"wrong scope rejected");
            var capture=Qualification.ReadCapture(CaptureJson(c,"synthetic","wire_byte_end"));
            Check(capture.ProtocolPassed&&capture.Origin=="synthetic"&&!capture.TimestampConsistent&&!capture.PcP95Ms.HasValue,"synthetic never physical timing");
            capture=Qualification.ReadCapture(CaptureJson(c,"physical","wire_byte_end"));
            Check(capture.ProtocolPassed&&capture.TimestampConsistent&&capture.Ident==5&&capture.Pairs==1&&capture.Compact==120,"declared wire capture");
            Check(capture.PcP95Ms==5&&capture.EcuP95Ms==2&&capture.PcMaxMs==5&&capture.EcuMaxMs==2,"complement direction corrected");
            var host=Qualification.ReadCapture(CaptureJson(c,"physical","host_monotonic"));
            Check(host.ProtocolPassed&&!host.TimestampConsistent&&host.PcP95Ms==5,"host timing not wire");
            var shortCapture=Qualification.ReadCapture(CaptureJson(c,"physical","wire_byte_end","k+dcan",true));
            Check(shortCapture.ProtocolPassed&&shortCapture.ShortIntervals==1&&!shortCapture.TimestampConsistent,"nominal serialization sanity");
            var corrupt=Qualification.ReadCapture(CaptureJson(c,"physical","wire_byte_end","k+dcan",false,true));
            Check(!corrupt.ProtocolPassed&&!corrupt.TimestampConsistent&&corrupt.Error!="","corrupt counter rejected");
            var gates=Qualification.Gates(usb,capture);Check(gates.Last().Status=="BLOCCATO"&&gates.Any(x=>x.Gate=="Timing fisico"&&x.Status=="DICHIARATO"),"all evidence still locked");
            string dossier=Protocol.Json().Serialize(Qualification.Dossier(usb,capture));
            Check(!dossier.Contains("SECRET_VIN_OR_FILENAME")&&!dossier.Contains("COM5")&&dossier.Contains("\"physical_transport_enabled\":false")&&dossier.Contains("\"ecu_compatibility_verified\":false"),"sanitized disabled export");
            Check(Qualification.Gates(null,null).Count==8&&Qualification.Gates(null,null).Last().Status=="BLOCCATO","empty dossier");
            return checks;
        }
    }
}

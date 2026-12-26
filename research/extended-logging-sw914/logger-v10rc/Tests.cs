using System;
using System.Linq;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
namespace Sw914Logger {
    internal static class Tests {
        private static int rejects=0;
        private static void Check(bool yes,string message){if(!yes)throw new Exception(message);}
        private static void Bad(Action a){try{a();}catch(InvalidDataException){rejects++;return;}throw new Exception("Invalid input accepted");}
        private static Capture Slice(Capture orig,int n){return new Capture{Source=orig.Source,Unit=orig.Unit,EchoRemoved=orig.EchoRemoved,Events=orig.Events.Take(n).ToList()};}
        private static void Main(string[] args){
            var c=Protocol.Parse(Protocol.ReadLimited(args[0]));Result r=Protocol.Analyze(c);
            Check(r.PairReads==1&&r.CompactReads==120&&r.Samples.Count==121&&r.IdentificationBlocks==5,"Replay counts");
            int hostWrites=DemoSession.Verify(c,r,false);Check(hostWrites==DemoSession.Verify(c,r,true)&&hostWrites>0,"Host session echo policies");
            Capture broken=Slice(c,c.Events.Count);int firstByte=broken.Events[0].Byte;broken.Events[0].Byte^=1;
            var transport=new ReplayTransport(broken,false);var host=new StockSession(transport,false);Bad(host.InitializeAfterWake);Check(transport.Aborted&&host.State=="failed","Host abort state");int writes=transport.Writes;Bad(()=>host.Compact());Check(transport.Writes==writes,"Host fail closed");broken.Events[0].Byte=firstByte;
            Check(r.Samples[0].Values.SequenceEqual(new int?[]{18,220,null,null,null,null,null}),"Pair payload");
            for(int n=0;n<120;n++){
                int[] expected={(int)Math.Round(128+75*Math.Sin(n/12.0)),(int)Math.Round(125+65*Math.Cos(n/18.0)),(n*3+30)%256,(int)Math.Round(60+50*Math.Sin(n/14.0)),(n*11)%256,(int)Math.Round(100+40*Math.Sin(n/9.0)),(int)Math.Round(115+60*Math.Cos(n/21.0))};
                Check(r.Samples[n+1].Values.SequenceEqual(expected.Select(v=>(int?)v)),"Compact payload "+n);
            }
            Check(r.WireBytes==120*92+38,"Wire byte total"); // pair req 13 + reply 11 + two ACK 14
            // Exhaust every truncated prefix of IDENT + pair + first compact sample.
            int init=0;while(init<c.Events.Count&&c.Events[init].T<=r.Samples[0].Start)init++;
            int pairEnd=init;while(pairEnd<c.Events.Count&&c.Events[pairEnd].T<=r.Samples[0].End)pairEnd++;
            int firstEnd=pairEnd;while(firstEnd<c.Events.Count&&c.Events[firstEnd].T<=r.Samples[1].End)firstEnd++;
            // Timestamps can coincide; exact event boundaries use known lengths.
            int identEvents=c.Events.Count-r.WireBytes;
            pairEnd=identEvents+38;firstEnd=pairEnd+92;
            Check(Protocol.Analyze(Slice(c,identEvents)).Samples.Count==0,"Identification boundary");
            Check(Protocol.Analyze(Slice(c,pairEnd)).Samples.Count==1,"Pair boundary");
            Check(Protocol.Analyze(Slice(c,firstEnd)).Samples.Count==2,"Compact boundary");
            int trunc=0;for(int n=0;n<firstEnd;n++){if(n==identEvents||n==pairEnd)continue;Bad(()=>Protocol.Analyze(Slice(c,n)));trunc++;}
            Capture shortCapture=Slice(c,firstEnd);
            // Change all individual events in the short capture. Any alteration,
            // including IDENT payload, must break byte complement or structure.
            int mutations=0;for(int i=0;i<shortCapture.Events.Count;i++){WireEvent e=shortCapture.Events[i];e.Byte^=1;Bad(()=>Protocol.Analyze(shortCapture));e.Byte^=1;mutations++;}
            var bad=Slice(c,firstEnd);bad.EchoRemoved=false;Bad(()=>Protocol.Analyze(bad));bad.EchoRemoved=true;
            bad.Source="physical";Bad(()=>Protocol.Analyze(bad));bad.Unit="us";Check(Protocol.Analyze(bad).Source=="physical","Declared physical parser mode");bad.Source="synthetic";bad.Unit="model_tick";
            bad.Events[0].Dir="unknown";Bad(()=>Protocol.Analyze(bad));bad.Events[0].Dir="ecu";
            long t=bad.Events[1].T;bad.Events[1].T=-1;Bad(()=>Protocol.Analyze(bad));bad.Events[1].T=t;
            bad.Events[1].Byte=256;Bad(()=>Protocol.Analyze(bad));bad.Events[1].Byte=0;
            Bad(()=>Protocol.Parse("{\"source\":\"synthetic\",\"unit\":\"model_tick\",\"echoRemoved\":true,\"events\":[{\"t\":0.5,\"dir\":\"ecu\",\"byte\":85}]}"));
            // Reject a service/address mutation even with its matching complement.
            int req=pairEnd;WireEvent title=c.Events[req+4],complement=c.Events[req+5];int old=title.Byte,oldComp=complement.Byte;title.Byte=2;complement.Byte=253;Bad(()=>Protocol.Analyze(Slice(c,firstEnd)));title.Byte=old;complement.Byte=oldComp;
            Check(Inventory.ComName("USB Serial Port (COM12)")=="COM12"&&Inventory.ComName("COM0")=="","COM match");
            Check(Inventory.UsbId("FTDIBUS\\VID_0403+PID_6001+A123","VID")=="0403"&&Inventory.UsbId("USB\\VID_0403&PID_6001","PID")=="6001","VID/PID");
            Check(UsbPreflight.Matches("VID_0403+PID_6001+AB123","AB123")&&UsbPreflight.Matches("VID_0403+PID_6001+AB123A","AB123")&&!UsbPreflight.Matches("VID_0403+PID_6001+AB123B","AB123")&&!UsbPreflight.Matches("VID_0403+PID_6001+AB1234","AB123")&&!UsbPreflight.Matches("VID_0403+PID_6001+AB123",""),"D2XX exact correlation");
            var fakeFtdi=new FtdiPort{Type=5,Id=0x04036001,Port="COM5",Driver="2.12.36.4",Provider="FTDI"};
            Check(!UsbPreflight.Permit(false,fakeFtdi)&&UsbPreflight.Permit(true,fakeFtdi),"USB isolation consent gate");
            fakeFtdi.Flags=1;Check(!UsbPreflight.Permit(true,fakeFtdi),"Open device blocked");fakeFtdi.Flags=0;fakeFtdi.Id=0x04036002;Check(!UsbPreflight.Permit(true,fakeFtdi),"Unsupported USB IDs blocked");fakeFtdi.Id=0x04036001;fakeFtdi.Port="";Check(!UsbPreflight.Permit(true,fakeFtdi),"Uncorrelated port blocked");
            Check(UsbPreflight.Run("COM5",false,"unknown").Steps.Count==0,"Blocked run has no steps");
            string scratch=args[1];Directory.CreateDirectory(scratch);
            string csv=Path.Combine(scratch,"demo-export.csv");Protocol.WriteSamples(csv,r,121);string[] lines=File.ReadAllLines(csv);Check(lines.Length==122&&lines[1].StartsWith("synthetic;model_tick;")&&lines[1].EndsWith(";18;220;;;;;"),"CSV header, blanks and provenance");
            string adsPath=Path.Combine(scratch,"ads-fixture.csv");File.WriteAllText(adsPath,"mode;elapsed_ms;job;result;value_ediabas;unit;job_status;quality;raw_status;raw_value_dec;raw_value_hex;raw_address"+Environment.NewLine+"ADS;1;IDENT;VIN;private;;OKAY;ECU_REPORTED;;;;"+Environment.NewLine+"ADS;12;STATUS;TEST;2.5;V;OKAY;ECU_REPORTED;OK;128;80;0x36"+Environment.NewLine+"ADS;13;STATUS;TEST;=1+1;;ERROR;JOB_ERROR;;;;"+Environment.NewLine+"ADS;-1;STATUS;TEST;0;;OKAY;ECU_REPORTED;;;;");
            AdsData ad=Protocol.ReadAds(adsPath);Check(ad.Rows.Count==2&&ad.IdentitySkipped==1&&ad.Skipped==1&&ad.Rows[0].RawDec=="128","ADS CSV parsing");
            string adsExport=Path.Combine(scratch,"ads-export.csv");Protocol.WriteAds(adsExport,ad);string exp=File.ReadAllText(adsExport);Check(!exp.Contains("private")&&exp.Contains("'=1+1"),"ADS sanitization");
            int localRows=0,localRaw=0;
            if(args.Length>2&&args[2]!=""){AdsData real=Protocol.ReadAds(args[2]);localRows=real.Rows.Count;localRaw=real.Rows.Count(x=>x.RawDec!="");Check(localRows>0,"Existing owner ADS file");}
            int qualChecks=QualificationTests.Test(c); int ifhChecks=TraceEvidenceTests.Run(c); int timingChecks=TimingTests.Test(c,r); var timingScenarios=TimingProfile.Presets().Select(p=>TimingLab.Run(c,r,p).Data()).ToArray();
            bool ownerUsbAccepted=false;if(args.Length>3){var ownerUsb=Qualification.ReadUsb(Protocol.ReadLimited(args[3]));Check(ownerUsb.OpeningComplete,"owner USB legacy report");ownerUsbAccepted=true;} Console.WriteLine(Protocol.Json().Serialize(new{owner_usb_legacy_accepted=ownerUsbAccepted,qualification_checks=qualChecks,timing_checks=timingChecks,timing_scenarios=timingScenarios,ifh_evidence_checks=ifhChecks,scope="offline only; demo source synthetic; local ADS import counts only",usb_gate_tests=true,demo_samples=r.Samples.Count,compact_samples=r.CompactReads,stock_pairs=r.PairReads,wire_events=r.Events,validated_blocks=r.Blocks,host_replay_sessions=2,host_writes_each=hostWrites,host_abort_test=true,counter_wraps_exercised=true,complete_boundaries=3,truncated_prefix_rejects=trunc,byte_mutation_rejects=mutations,all_rejected=rejects,ads_fixture_rows=ad.Rows.Count,owner_ads_local_rows=localRows,owner_ads_raw_rows=localRaw}));
        }
    }
}

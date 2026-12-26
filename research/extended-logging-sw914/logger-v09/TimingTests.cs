using System;
using System.IO;
using System.Linq;

namespace Sw914Logger {
    internal static class TimingTests {
        private static int checks;
        private static void Check(bool ok,string label){if(!ok)throw new InvalidDataException("Timing test: "+label);checks++;}
        private static TimingResult Run(Capture c,Result r,TimingProfile p){return TimingLab.Run(c,r,p);}
        private static void Failed(TimingResult r,string code){Check(!r.Complete&&r.Aborted&&r.FailClosed&&r.Failure==code,"fail closed "+code+" ("+r.Failure+")");}
        internal static int Test(Capture c,Result r){
            checks=0;
            var p=new TimingProfile{Name="baseline"};
            var a=Run(c,r,p);
            Check(a.Complete&&a.Samples==121&&a.CompactSamples==120&&!a.Aborted&&a.Failure=="","full session");
            Check(a.Position==c.Events.Count&&a.Writes+a.Reads==c.Events.Count&&a.Writes==a.EchoReads,"echo not wire byte");
            Check(a.ElapsedUs>=c.Events.Count*p.CharUs&&a.InitUs>0&&a.MeanCompactMs>0,"physical lower bound in model");
            var b=Run(c,r,p);
            Check(a.ElapsedUs==b.ElapsedUs&&a.TurnaroundUs.SequenceEqual(b.TurnaroundUs),"deterministic clock");
            p.Echo=false;b=Run(c,r,p);
            Check(b.Complete&&b.EchoReads==0&&b.Writes==a.Writes&&b.Samples==a.Samples,"no echo");
            p.Baud=10400;b=Run(c,r,p);
            Check(b.Complete&&p.CharUs==962&&b.ElapsedUs<a.ElapsedUs,"alternative hypothetical baud");
            p=new TimingProfile{Name="slower host",RxMs=16,EchoMs=2};b=Run(c,r,p);
            Check(b.Complete&&b.ElapsedUs>a.ElapsedUs&&b.TurnaroundUs.Max()>a.TurnaroundUs.Max(),"RX delay impact");
            p.JitterMs=20;b=Run(c,r,p);Failed(b,"assumed_response_limit");
            Check(b.TurnaroundUs.Max()>p.ResponseLimitMs*1000L&&b.Samples<121,"deadline violation recorded");
            p.ResponseLimitMs=100;b=Run(c,r,p);Check(b.Complete&&b.CompactSamples==120,"hypothetical deadline sensitivity");
            p=new TimingProfile{Name="read timeout",TimeoutMs=1};b=Run(c,r,p);Failed(b,"rx_timeout");
            Check(b.Position==0&&b.Writes==0&&b.ElapsedUs==1000,"no byte consumed on read timeout");
            p=new TimingProfile{Name="write timeout",TimeoutMs=5,HostMs=10};b=Run(c,r,p);Failed(b,"tx_timeout");
            Check(b.Writes==0&&b.Position==3,"no virtual TX on timeout");
            p=new TimingProfile{Name="echo timeout",EchoMs=20,TimeoutMs=10,EcuGapMs=8,RxMs=0};
            // Isolate the echo timeout from ECU response ordering.

            // Direct test: make a single expected write, followed by no ECU data.
            var only=new Capture{Source="synthetic",Unit="model_tick",EchoRemoved=true};
            only.Events.Add(new WireEvent{Dir="host",Byte=0x7e});
            var v=new VirtualTimingTransport(only,p);
            v.WriteByte(0x7e,10);
            bool expired=false;try{v.ReadByte(10);}catch(VirtualTimingException e){expired=e.Code=="echo_timeout";}
            Check(expired&&v.EchoReads==0,"isolated echo timeout");
            p=new TimingProfile{Name="echo order",EchoMs=20};b=Run(c,r,p);Failed(b,"echo_order_ambiguous");
            Check(b.EchoReads==0&&b.Writes==1,"echo ambiguous no extra byte");
            p=new TimingProfile{Name="echo mutation",Fault=TimingFault.WrongEcho};b=Run(c,r,p);Failed(b,"protocol_mismatch");
            Check(b.Writes==1,"wrong echo abort");
            p=new TimingProfile{Name="counter mutation",Fault=TimingFault.WrongCounter};b=Run(c,r,p);Failed(b,"protocol_mismatch");
            Check(b.Position==7,"wrong counter abort position");
            p=new TimingProfile{Name="missing first RX",Fault=TimingFault.MissingFirstRx};b=Run(c,r,p);Failed(b,"rx_timeout");
            Check(b.Writes==0&&b.Position==0,"lost sync no writes");
            p=new TimingProfile{Name="late sample lost RX",Fault=TimingFault.MissingSampleRx};b=Run(c,r,p);Failed(b,"rx_timeout");
            Check(b.Samples==120&&b.CompactSamples==119&&b.SampleUs.Count==119,"partial sample not published");
            p=new TimingProfile{Name="exact bound",Baud=10400,HostMs=0,RxMs=0,EcuGapMs=0,Echo=false,TimeoutMs=1,ResponseLimitMs=1};
            b=Run(c,r,p);Check(b.Complete&&b.TurnaroundUs.Max()==962,"inclusive 1 ms model bound");
            p.Baud=9600;b=Run(c,r,p);Failed(b,"rx_timeout");
            p=new TimingProfile{Name="invalid",Baud=5};bool rejected=false;try{Run(c,r,p);}catch(InvalidDataException){rejected=true;}Check(rejected,"unsupported baud rejected");
            p=new TimingProfile{Name="invalid fault",Echo=false,Fault=TimingFault.WrongEcho};rejected=false;try{Run(c,r,p);}catch(InvalidDataException){rejected=true;}Check(rejected,"incompatible echo fault");
            p=new TimingProfile{Name="invalid delay",HostMs=-1};rejected=false;try{Run(c,r,p);}catch(InvalidDataException){rejected=true;}Check(rejected,"negative delay rejected");
            var wrongSource=new Capture{Source="physical",Unit="us",EchoRemoved=true,Events=c.Events};rejected=false;try{Run(wrongSource,r,new TimingProfile());}catch(InvalidDataException){rejected=true;}Check(rejected,"physical capture blocked");
            string json=Protocol.Json().Serialize(a.Data());
            Check(json.Contains("\"wire_timing_measured\":false")&&json.Contains("\"ecu_compatibility_verified\":false")&&json.Contains("model_only"),"export provenance");
            Check(TimingProfile.Presets().Length==5&&TimingProfile.Presets().All(x=>Run(c,r,x).Complete||Run(c,r,x).FailClosed),"preset completion/abort");
            return checks;
        }
    }
}

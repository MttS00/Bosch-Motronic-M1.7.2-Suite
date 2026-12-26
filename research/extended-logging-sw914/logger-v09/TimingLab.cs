using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Sw914Logger {
    // All values are hypothetical, integer microseconds; no clock, sleep,
    // COM, GPIO, USB or physical adapter dependency is used by this backend.
    internal enum TimingFault { None, MissingFirstRx, WrongEcho, WrongCounter, MissingSampleRx }
    internal sealed class TimingProfile {
        internal string Name;
        internal int Baud=9600,HostMs=1,RxMs=1,EcuGapMs=1,EchoMs=1,JitterMs=0,TimeoutMs=100,ResponseLimitMs=30;
        internal bool Echo=true;
        internal TimingFault Fault=TimingFault.None;
        internal int CharUs {get{return (10000000+Baud-1)/Baud;}}
        internal void Validate(){
            Protocol.Require(Baud==9600||Baud==10400,"Baud virtuale non supportato.");
            foreach(int n in new[]{HostMs,RxMs,EcuGapMs,EchoMs,JitterMs})Protocol.Require(n>=0&&n<=250,"Ritardo virtuale fuori intervallo.");
            Protocol.Require(TimeoutMs>=1&&TimeoutMs<=5000&&ResponseLimitMs>=1&&ResponseLimitMs<=5000,"Deadline virtuale fuori intervallo.");
            Protocol.Require(Enum.IsDefined(typeof(TimingFault),Fault)&&(Fault!=TimingFault.WrongEcho||Echo),"Fault incompatibile.");
        }
        internal TimingProfile Copy(){return (TimingProfile)MemberwiseClone();}
        internal object Data(){return new{name=Name,baud=Baud,framing="8N1 hypothetical",character_us=CharUs,host_submission_ms=HostMs,rx_delivery_ms=RxMs,ecu_gap_ms=EcuGapMs,echo_delivery_ms=EchoMs,jitter_extra_every_fourth_tx_ms=JitterMs,operation_timeout_ms=TimeoutMs,assumed_response_limit_ms=ResponseLimitMs,local_echo=Echo,fault=Fault.ToString()};}
        internal static TimingProfile[] Presets(){return new[]{
            new TimingProfile{Name="Ritardi ridotti"},
            new TimingProfile{Name="RX +16 ms",RxMs=16,EchoMs=2},
            new TimingProfile{Name="Jitter +20 ms",JitterMs=20},
            new TimingProfile{Name="RX +16 / jitter +20",RxMs=16,EchoMs=2,JitterMs=20},
            new TimingProfile{Name="Eco tardiva (ordine ambiguo)",Echo=true,EchoMs=120}
        };}
    }
    internal sealed class VirtualTimingException:IOException {
        internal readonly string Code;
        internal VirtualTimingException(string code):base(code){Code=code;}
    }
    internal sealed class VirtualTimingTransport:IByteTransport {
        private readonly Capture c;private readonly TimingProfile p;
        private int pos;private long wireEnd,echoAt;private int? pendingEcho;
        private string lastDir="";
        internal long Now {get;private set;}
        internal long LastWireEnd {get{return wireEnd;}}
        internal bool Aborted {get;private set;}
        internal int Writes {get;private set;}
        internal int Reads {get;private set;}
        internal int EchoReads {get;private set;}
        internal int Position {get{return pos;}}
        internal string LastOperation {get;private set;}
        internal readonly List<long> Turnaround=new List<long>(),Operations=new List<long>();
        internal VirtualTimingTransport(Capture capture,TimingProfile profile){
            Protocol.Require(capture!=null&&capture.Source=="synthetic"&&capture.Unit=="model_tick"&&capture.EchoRemoved,"Solo sequenza sintetica stock.");
            Protocol.Require(capture.Events.Count>0&&capture.Events.Count<=Protocol.MaxEvents,"Eventi virtuali non validi.");
            p=profile.Copy();p.Validate();c=capture;
        }
        private void Active(int timeout){
            Protocol.Require(!Aborted,"Backend virtuale chiuso.");
            Protocol.Require(timeout>=1&&timeout<=5000,"Timeout fuori intervallo.");
        }
        private WireEvent Expect(string dir){if(pos>=c.Events.Count||c.Events[pos].Dir!=dir)throw new VirtualTimingException("direction_or_end");return c.Events[pos];}
        private void WaitUntil(long at,int timeout,string reason){
            long start=Now,limit=start+timeout*1000L;
            if(at>limit){Now=limit;Operations.Add(Now-start);throw new VirtualTimingException(reason);}
            Now=Math.Max(Now,at);Operations.Add(Now-start);
        }
        private long EcuEnd(){return wireEnd+p.EcuGapMs*1000L+p.CharUs;}
        private long EcuDelivery(){return EcuEnd()+p.RxMs*1000L;}
        public int ReadByte(int boundedTimeoutMs){
            Active(boundedTimeoutMs);LastOperation=pendingEcho.HasValue?"echo":"rx";
            if(pendingEcho.HasValue){
                // Echo is a delayed local observation, not an additional byte on wire.
                // If ECU arrives first, a single-stream reader cannot label it safely.
                if(pos<c.Events.Count&&c.Events[pos].Dir=="ecu"&&EcuDelivery()<=echoAt){
                    WaitUntil(EcuDelivery(),boundedTimeoutMs,"echo_timeout");throw new VirtualTimingException("echo_order_ambiguous");
                }
                WaitUntil(echoAt,boundedTimeoutMs,"echo_timeout");int n=pendingEcho.Value;pendingEcho=null;EchoReads++;
                return p.Fault==TimingFault.WrongEcho&&EchoReads==1?n^1:n;
            }
            WireEvent e=Expect("ecu");
            if(p.Fault==TimingFault.MissingFirstRx&&pos==0||p.Fault==TimingFault.MissingSampleRx&&pos>=c.Events.Count-92){
                WaitUntil(Now+(boundedTimeoutMs+1)*1000L,boundedTimeoutMs,"rx_timeout");
            }
            long finish=EcuEnd();
            WaitUntil(finish+p.RxMs*1000L,boundedTimeoutMs,"rx_timeout");
            wireEnd=finish;lastDir="ecu";int index=pos++;Reads++;
            return p.Fault==TimingFault.WrongCounter&&index==6?e.Byte^1:e.Byte;
        }
        public void WriteByte(int value,int boundedTimeoutMs){
            Active(boundedTimeoutMs);LastOperation="tx";
            if(pendingEcho.HasValue)throw new VirtualTimingException("echo_pending");
            WireEvent e=Expect("host");if(e.Byte!=value)throw new VirtualTimingException("tx_mismatch");
            long extra=(Writes+1)%4==0?p.JitterMs*1000L:0;
            long finish=Math.Max(Now+p.HostMs*1000L+extra,wireEnd)+p.CharUs;
            // A hypothetical ECU policy: complete host response after preceding remote
            // byte; deliberately not an inferred or measured Motronic deadline.
            if(lastDir=="ecu"&&finish-wireEnd>p.ResponseLimitMs*1000L){
                Turnaround.Add(finish-wireEnd);throw new VirtualTimingException("assumed_response_limit");
            }
            WaitUntil(finish,boundedTimeoutMs,"tx_timeout");
            if(lastDir=="ecu")Turnaround.Add(finish-wireEnd);
            wireEnd=finish;lastDir="host";pos++;Writes++;
            if(p.Echo){pendingEcho=value;echoAt=wireEnd+p.EchoMs*1000L;}
        }
        public void Abort(){Aborted=true;pendingEcho=null;}
    }
    internal sealed class TimingResult {
        internal TimingProfile Profile;
        internal bool Complete,Aborted,FailClosed;
        internal int Samples,CompactSamples,Writes,Reads,EchoReads,Position,TotalEvents;
        internal long ElapsedUs,InitUs;
        internal string Stage="",Failure="",LastOperation="";
        internal readonly List<long> SampleUs=new List<long>(),TurnaroundUs=new List<long>();
        internal static double Ms(long us){return us/1000.0;}
        internal static long Percentile(List<long> a,double pct){if(a.Count==0)return 0;var sorted=a.OrderBy(x=>x).ToArray();return sorted[Math.Max(0,(int)Math.Ceiling(pct*sorted.Length)-1)];}
        internal double? MeanCompactMs {get{return SampleUs.Count==0?(double?)null:SampleUs.Average()/1000.0;}}
        internal double? ModelRate {get{return MeanCompactMs.HasValue&&MeanCompactMs.Value>0?1000.0/MeanCompactMs.Value:(double?)null;}}
        internal object Data(){return new{profile=Profile.Data(),complete=Complete,aborted=Aborted,fail_closed=FailClosed,stage=Stage,failure=Failure,last_operation=LastOperation,virtual_elapsed_us=ElapsedUs,initialization_us=InitUs,completed_samples=Samples,completed_compact_samples=CompactSamples,virtual_writes=Writes,remote_reads=Reads,local_echo_reads=EchoReads,consumed_events=Position,total_events=TotalEvents,compact_mean_ms=MeanCompactMs,compact_rate_model_only_hz=ModelRate,host_response_p95_us=TurnaroundUs.Count>0?(long?)Percentile(TurnaroundUs,0.95):null,host_response_max_us=TurnaroundUs.Count>0?(long?)TurnaroundUs.Max():null,host_response_count=TurnaroundUs.Count,includes_rejected_candidate_response=Failure=="assumed_response_limit",wire_timing_measured=false,ecu_compatibility_verified=false};}
    }
    internal static class TimingLab {
        internal static TimingResult Run(Capture capture,Result expected,TimingProfile profile){
            profile.Validate();Protocol.Require(expected.Source=="synthetic"&&capture.Source=="synthetic","Solo demo sintetica.");
            var b=new VirtualTimingTransport(capture,profile);var session=new StockSession(b,profile.Echo,profile.TimeoutMs);
            var r=new TimingResult{Profile=profile.Copy(),TotalEvents=capture.Events.Count,Stage="IDENT post-wake"};
            try{
                session.InitializeAfterWake();r.InitUs=b.Now;
                for(int i=0;i<expected.Samples.Count;i++){
                    var s=expected.Samples[i];r.Stage=s.Kind=="stock_pair"?"Pair":"Compact "+(r.CompactSamples+1);
                    long start=b.Now;int?[] actual=s.Kind=="stock_pair"?session.Pair():session.Compact();
                    Protocol.Require(actual.SequenceEqual(s.Values),"Payload simulato diverso.");
                    r.Samples++;
                    if(s.Kind!="stock_pair"){r.CompactSamples++;r.SampleUs.Add(b.Now-start);}
                }
                Protocol.Require(b.Position==capture.Events.Count&&session.State=="ready","Replay incompleto.");
                r.Complete=true;r.Stage="Completato";
            }catch(VirtualTimingException e){r.Failure=e.Code;}
            catch(InvalidDataException){r.Failure="protocol_mismatch";}
            if(!r.Complete){
                int before=b.Writes,position=b.Position;long time=b.Now;
                if(session.State=="failed"){try{session.Compact();}catch(InvalidDataException){}}
                r.FailClosed=b.Aborted&&session.State=="failed"&&b.Writes==before&&b.Position==position&&b.Now==time;
                if(!b.Aborted)b.Abort();
            }
            r.Aborted=b.Aborted;r.ElapsedUs=b.Now;r.Writes=b.Writes;r.Reads=b.Reads;r.EchoReads=b.EchoReads;r.Position=b.Position;r.LastOperation=b.LastOperation;r.TurnaroundUs.AddRange(b.Turnaround);
            return r;
        }
    }
}

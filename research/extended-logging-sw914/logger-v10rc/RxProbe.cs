using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO.Ports;
using System.Linq;

namespace Sw914Logger {
    internal sealed class RxWaitStep {
        internal int RequestedMs;
        internal double ElapsedMs;
        internal string Outcome="";
        internal object Data(){return new{requested_ms=RequestedMs,host_elapsed_ms=ElapsedMs,outcome=Outcome};}
    }
    internal sealed class RxWaitReport {
        internal readonly List<RxWaitStep> Steps=new List<RxWaitStep>();
        internal bool Complete {get{return Steps.Count==RxProbe.Plan.Length&&Steps.All(x=>x.Outcome=="timeout");}}
        internal object Data(){return new{complete=Complete,steps=Steps.Select(x=>x.Data()).ToArray(),wire_timing_measured=false};}
    }
    internal static class RxProbe {
        internal static readonly int[] Plan={20,20,20,50,50,50,100,100,100};
        // No write delegate exists. The only possible operation is a bounded RX
        // read after a pending-byte check. Unexpected RX terminates the probe.
        internal static RxWaitReport Measure(Func<int> pending,Action<int> wait,Func<double> monotonicMs) {
            var report=new RxWaitReport();
            foreach(int timeout in Plan){
                var step=new RxWaitStep{RequestedMs=timeout};report.Steps.Add(step);
                double start=monotonicMs();bool clockOk=true;
                try{
                    int count=pending();
                    if(count!=0)step.Outcome=count>0?"unexpected_pending_rx":"pending_invalid";
                    else{
                        start=monotonicMs();
                        try{wait(timeout);step.Outcome="unexpected_rx";}
                        catch(TimeoutException){step.Outcome="timeout";}
                    }
                }catch(Exception){step.Outcome="rx_error";}
                finally{
                    double elapsed=monotonicMs()-start;
                    clockOk=!Double.IsNaN(elapsed)&&!Double.IsInfinity(elapsed)&&elapsed>=0;
                    step.ElapsedMs=clockOk?Math.Round(elapsed,3):0;
                    if(!clockOk)step.Outcome="clock_invalid";
                }
                if(step.Outcome!="timeout")break;
            }
            return report;
        }
        // Only called inside the existing USB-isolation/preflight opening scope.
        // On unexpected received data, discard the returned value and abort.
        internal static RxWaitReport MeasureSerial(SerialPort port){
            var timer=Stopwatch.StartNew();
            return Measure(()=>port.BytesToRead,ms=>{port.ReadTimeout=ms;port.ReadByte();},()=>timer.Elapsed.TotalMilliseconds);
        }
    }
}

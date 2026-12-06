using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;

internal static class RawCaptureTests
{
    private static int checks;
    private static void Check(bool value, string name)
    {
        if (!value) throw new Exception("FAILED: " + name);
        checks++;
    }
    private static string Bytes(byte[] data)
    {
        List<string> parts = new List<string>();
        foreach (byte b in data) parts.Add("$" + b.ToString("X", CultureInfo.InvariantCulture) + ".B");
        return String.Join(",", parts.ToArray());
    }
    private static string Line(string job, byte[] response)
    {
        return "<00006A28: xsend S2: {" + Bytes(response) + "}, S1: {" + Bytes(RawProfile.For(job).Request) + "}\r\n";
    }
    private sealed class FakeDiagnostic : IDiagnostic
    {
        public Result Read(Channel channel, CancellationToken stop)
        {
            Result r = new Result { Received = DateTimeOffset.Now, Status = "OKAY", Duration = 10 };
            if (channel == Channel.Identity)
            {
                r.Fields["ID_BMW_NR"] = "1739134"; r.Fields["ID_HW_ZULIEFERER"] = "0261203276";
                r.Raw = new RawSample { Status = "NOT_APPLICABLE" }; return r;
            }
            r.Fields[channel.Fields[0]] = "1.963520E+001";
            r.Raw = RawDecoder.Parse(Line(channel.Job, new byte[] {4,0,0xFB,0xD0}), channel.Job, "OKAY");
            return r;
        }
        public void Dispose() { }
    }
    public static int Main(string[] args)
    {
        string dir = Path.Combine(Path.GetTempPath(), "mappa-raw-tests-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            foreach (Channel c in Channel.Live)
            {
                RawProfile p = RawProfile.For(c.Job);
                Check(p != null, "profile " + c.Job);
                byte[] response = p.Source == "DIGITAL" ? new byte[] {13,0,0xFE,0x95,2,4,0,0,0,0,0,0x30,0x20} :
                    new byte[] {5,0,0xFB,0xD0,0x03};
                RawSample sample = RawDecoder.Parse(Line(c.Job,response),c.Job,"OKAY");
                foreach (string field in c.Fields)
                {
                    RawField f = RawDecoder.Field(c.Job,field,sample);
                    Check(f.Status == "CAPTURED", "captured " + field);
                    Check(f.Value == (p.Source == "DIGITAL" ? response[3 + Int32.Parse(f.Address.Substring(2), NumberStyles.HexNumber) - 0x20] : p.Order == "HL" ? 0xD003 : 0xD0).ToString(CultureInfo.InvariantCulture), "raw " + field);
                }
            }
            // Expected results from the PRG BITS table for this fixed ten-byte fixture.
            string[] digitalNames = { "STATUS_VL_EIN", "STATUS_LL_EIN", "STATUS_DWA_EIN", "STATUS_WK_EIN", "STATUS_FS_EIN", "STATUS_KO_EIN", "STATUS_AC_EIN", "STATUS_GE_EIN", "STATUS_LAMBDAREGELUNG_1_EIN", "STATUS_SONDENHEIZUNG_EIN" };
            string[] masks = { "0x10", "0x20", "0x01", "0x04", "0x10", "0x80", "0x40", "0x02", "0x20", "0x04" };
            string[] addresses = { "0x0028", "0x0028", "0x0020", "0x0020", "0x0020", "0x0020", "0x0020", "0x0021", "0x0029", "0x0022" };
            RawSample digital = RawDecoder.Parse(Line("STATUS_DIGITAL",new byte[] {13,0,0xFE,0x95,2,4,0,0,0,0,0,0x30,0x20}),"STATUS_DIGITAL","OKAY");
            for(int i=0;i<digitalNames.Length;i++)
            {
                RawField f=RawDecoder.Field("STATUS_DIGITAL",digitalNames[i],digital);
                Check(f.Mask==masks[i] && f.Address==addresses[i] && f.Bit==(digitalNames[i]=="STATUS_AC_EIN"?"0":"1"),"BITS fixture "+digitalNames[i]);
            }
            string ubatt = Line("STATUS_UBATT",new byte[] {4,0,0xFB,208});
            RawField voltage = RawDecoder.Field("STATUS_UBATT","STATUS_UBATT_WERT",RawDecoder.Parse(ubatt,"STATUS_UBATT","OKAY"));
            Check(voltage.Value == "208" && voltage.Hex == "0xD0", "actual byte, no inverse conversion");
            Check(RawDecoder.Parse(ubatt+ubatt,"STATUS_UBATT","OKAY").Status=="AMBIGUOUS_RESPONSES", "reject ambiguity");
            Check(RawDecoder.Parse(ubatt,"STATUS_LAST","OKAY").Status=="NO_MATCHING_RESPONSE", "reject other request");
            Check(RawDecoder.Parse(ubatt.Replace("<00006A28",">00006A28"),"STATUS_UBATT","OKAY").Status=="NO_MATCHING_RESPONSE", "reject pre-xsend register contents");
            Check(RawDecoder.Parse(ubatt.Replace("S1: ","#"),"STATUS_UBATT","OKAY").Status=="CAPTURED", "immediate request syntax");
            Check(RawDecoder.Parse(ubatt,"STATUS_UBATT","ERROR_NACK").Status=="JOB_ERROR_RESPONSE", "keep failed-job response separate");
            Check(RawDecoder.Field("STATUS_UBATT","STATUS_UBATT_WERT",RawDecoder.Parse(ubatt,"STATUS_UBATT","ERROR_NACK")).Value==null, "no decoded value on job error");
            Check(RawDecoder.Parse(Line("STATUS_UBATT",new byte[] {3,0,0xFB}),"STATUS_UBATT","OKAY").Status=="SHORT_RESPONSE", "reject short analog response");
            Check(RawDecoder.Parse(Line("STATUS_UBATT",new byte[] {4,0,0xFC,208}),"STATUS_UBATT","OKAY").Status=="UNEXPECTED_RESPONSE_CODE", "reject unexpected code");
            RawSample shortAdc = RawDecoder.Parse(Line("STATUS_LMM_VOLT",new byte[] {4,0,0xFB,208}),"STATUS_LMM_VOLT","OKAY");
            Check(RawDecoder.Field("STATUS_LMM_VOLT","STATUS_LMM_VOLT_WERT",shortAdc).Status=="SHORT_RESPONSE", "reject truncated word");
            RawSample shortDigital = RawDecoder.Parse(Line("STATUS_DIGITAL",new byte[] {4,0,0xFE,208}),"STATUS_DIGITAL","OKAY");
            Check(RawDecoder.Field("STATUS_DIGITAL","STATUS_LL_EIN",shortDigital).Status=="SHORT_RESPONSE", "reject truncated digital block");
            Check(RawDecoder.Field("STATUS_UBATT","STATUS_UBATT_WERT",null).Value==null, "missing raw stays blank");
            string trace = Path.Combine(dir,"ifh.trc");
            RawTraceReader reader = new RawTraceReader(trace);
            Check(reader.Capture(0,"STATUS_UBATT","OKAY").Status=="TRACE_MISSING", "missing trace explicit");
            File.WriteAllText(trace,ubatt,Encoding.UTF8);
            long start = reader.Position();
            File.AppendAllText(trace,Line("STATUS_LAST",new byte[] {4,0,0xFB,30}),Encoding.UTF8);
            RawSample slice = reader.Capture(start,"STATUS_LAST","OKAY");
            Check(slice.Status=="CAPTURED" && slice.TraceStart==start && slice.TraceEnd==reader.Position(), "bounded job trace");
            Check(reader.Capture(start,"STATUS_UBATT","OKAY").Status=="NO_MATCHING_RESPONSE", "no reuse of stale prior-job bytes");
            File.WriteAllText(trace,"");
            Check(reader.Capture(start,"STATUS_LAST","OKAY").Status=="TRACE_TRUNCATED", "trace truncation explicit");
            using (CancellationTokenSource cancel = new CancellationTokenSource())
            using (IDiagnostic ecu = new FakeDiagnostic())
            {
                string csv = Path.Combine(dir,"sample.csv");
                try
                {
                    Acquisition.Record(csv,new[] {Channel.Live[3]},false,ecu,cancel.Token,
                        delegate(int cycle,long elapsed,Channel channel,Result r) { if(cycle==1)cancel.Cancel(); });
                }
                catch(OperationCanceledException) { }
                string[] lines=File.ReadAllLines(csv);
                Check(lines[0].Split(';').Length==27, "27 CSV columns");
                Check(lines[lines.Length-1].Split(';').Length==27, "matching CSV row width");
                Check(lines[lines.Length-1].Contains("\"1.963520E+001\"") && lines[lines.Length-1].Contains("\"208\";\"0xD0\""), "same CSV row retains original converted text and raw byte");
                Check(lines[lines.Length-1].Contains("UNVERIFIED_VOLTAGE"), "voltage quality retained");
            }
            using (IDiagnostic demo = new DemoDiagnostic())
            {
                Result r=demo.Read(Channel.Live[0],CancellationToken.None);
                Check(r.Raw.Status=="DEMO_NO_ECU_BYTES" && RawDecoder.Field(Channel.Live[0].Job,Channel.Live[0].Fields[0],r.Raw).Value==null,"demo cannot masquerade as ECU bytes");
            }
            string configDir=Path.Combine(dir,"config");Directory.CreateDirectory(configDir);
            File.WriteAllText(Path.Combine(configDir,"Porta-ADS.txt"),"COM3");
            File.WriteAllText(Path.Combine(configDir,"EdiabasLib.config"),"<configuration><appSettings><add key='AdsComPort' value='COM1'/></appSettings></configuration>");
            Check(AdsSettings.Prepare(configDir)=="COM3" && File.ReadAllText(Path.Combine(configDir,"EdiabasLib.config")).Contains("COM3"),"port selection is actually written");
            if(args.Length>0)
            {
                string real=File.ReadAllText(args[0]);
                // The old trace uses a different PRG. Verify its actual XSEND syntax parses,
                // without claiming it is a DME13_4 hardware raw-capture test.
                string fixture=System.Text.RegularExpressions.Regex.Match(real,@"(?m)^<[0-9A-Fa-f]{8}: xsend S2: \{[^}]+\}, #\{[^}]+\}").Value;
                Check(fixture.Length>0,"recorded wrapper XSEND syntax available");
                int sep=fixture.IndexOf(", #",StringComparison.Ordinal);
                string adapted=fixture.Substring(0,sep)+", #{"+Bytes(RawProfile.For("STATUS_UBATT").Request)+"}\r\n";
                Check(RawDecoder.Parse(adapted,"STATUS_UBATT","OKAY").ResponseHex!=null,"recorded syntax accepted (request adapted for parser fixture only)");
            }
            Console.WriteLine("PASS: "+checks+" checks; synthetic/offline only, no ECU access.");
            return 0;
        }
        finally { Directory.Delete(dir,true); }
    }
}

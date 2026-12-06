using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

internal sealed class Channel
{
    internal readonly string Label;
    internal readonly string Job;
    internal readonly string[] Fields;
    internal readonly string UnitField;

    private Channel(string label, string job, string[] fields, string unitField)
    {
        Label = label;
        Job = job;
        Fields = fields;
        UnitField = unitField;
    }

    private static Channel Analog(string label, string job)
    {
        return new Channel(label, job, new[] { job + "_WERT" }, job + "_EINH");
    }

    internal static readonly Channel Identity = new Channel("Identificazione", "IDENT", new[] {
        "ID_BMW_NR", "ID_HW_ZULIEFERER", "ID_SW_ZULIEFERER", "ID_MOTOR", "ID_DATUM_JAHR",
        "ID_AIF_VORHANDEN", "ID_LAMBDA_STEREO", "ID_EML", "ID_LU_MESSUNG", "ID_OBD2",
        "ID_SG_HERSTELLER", "ID_EWS_SS"
    }, null);

    internal static readonly Channel[] Live = {
        Analog("Regime motore", "STATUS_MOTORDREHZAHL"),
        Analog("Temperatura liquido", "STATUS_MOTORTEMPERATUR"),
        Analog("Temperatura aria aspirata", "STATUS_AN_LUFTTEMPERATUR"),
        Analog("Tensione batteria (da verificare)", "STATUS_UBATT"),
        Analog("Anticipo accensione", "STATUS_ZUENDWINKEL"),
        Analog("Carico motore", "STATUS_LAST"),
        Analog("Velocità veicolo", "STATUS_GESCHWINDIGKEIT"),
        Analog("Angolo farfalla", "STATUS_DKP"),
        Analog("Tensione farfalla", "STATUS_DKP_VOLT"),
        Analog("Portata aria", "STATUS_LMM"),
        Analog("Tensione misuratore aria", "STATUS_LMM_VOLT"),
        Analog("Tensione sonda lambda", "STATUS_L_SONDE"),
        Analog("Integratore lambda", "STATUS_INT"),
        Analog("Adattamento additivo", "STATUS_ADD"),
        Analog("Adattamento moltiplicativo", "STATUS_MUL"),
        Analog("Adattamento spurgo serbatoio", "STATUS_TEV"),
        Analog("Richiesta aria al minimo", "STATUS_LL_LUFTBEDARF"),
        new Channel("Ingressi e stati digitali (10)", "STATUS_DIGITAL", new[] {
            "STATUS_VL_EIN", "STATUS_LL_EIN", "STATUS_DWA_EIN", "STATUS_WK_EIN",
            "STATUS_FS_EIN", "STATUS_KO_EIN", "STATUS_AC_EIN", "STATUS_GE_EIN",
            "STATUS_LAMBDAREGELUNG_1_EIN", "STATUS_SONDENHEIZUNG_EIN"
        }, null)
    };
}

internal sealed class Result
{
    internal DateTimeOffset Received;
    internal long Duration;
    internal string Status;
    internal string Error;
    internal string Unit;
    internal RawSample Raw;
    internal readonly Dictionary<string, string> Fields = new Dictionary<string, string>();

    internal string Value(string key)
    {
        string value;
        return Fields.TryGetValue(key, out value) ? value : null;
    }
}

internal interface IDiagnostic : IDisposable
{
    Result Read(Channel channel, CancellationToken stop);
}

internal sealed class AdsDiagnostic : IDiagnostic
{
    private const string DllHash = "DB58D789C7EAC7D2F0D58CECBF4FFAB2C975C36E871C4E80393A55ED0BEDA7C6";
    private const string PrgHash = "777BF36668A8FA950E41AD5D679EC17F0CA2368EE0D0AB4343E27E17ADDD267B";
    private static readonly object InterfaceLock = new object();
    private uint handle;
    private bool initialized;
    private bool lockHeld;
    private RawTraceReader rawTrace;

    [DllImport("Api32.dll", EntryPoint="__apiInit", ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    private static extern int Init(out uint handle);
    [DllImport("Api32.dll", EntryPoint="__apiEnd", ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    private static extern void End(uint handle);
    [DllImport("Api32.dll", EntryPoint="__apiBreak", ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    private static extern void Break(uint handle);
    [DllImport("Api32.dll", EntryPoint="__apiJob", ExactSpelling=true, CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)]
    private static extern void Job(uint handle, string ecu, string job, string args, string results);
    [DllImport("Api32.dll", EntryPoint="__apiState", ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    private static extern int State(uint handle);
    [DllImport("Api32.dll", EntryPoint="__apiErrorText", ExactSpelling=true, CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)]
    private static extern void ErrorText(uint handle, StringBuilder buffer, int size);
    [DllImport("Api32.dll", EntryPoint="__apiResultText", ExactSpelling=true, CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)]
    private static extern int ResultText(uint handle, StringBuilder buffer, string name, ushort set, string format);
    [DllImport("Api32.dll", EntryPoint="__apiSetConfig", ExactSpelling=true, CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)]
    private static extern int SetConfig(uint handle, string name, string value);
    [DllImport("Api32.dll", EntryPoint="__apiGetConfig", ExactSpelling=true, CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)]
    private static extern int GetConfig(uint handle, string name, StringBuilder value);

    internal AdsDiagnostic(string folder, string adsPort, string traceFolder)
    {
        string ecuFolder = Path.Combine(folder, "ECU");
        VerifyFile(Path.Combine(folder, "Api32.dll"), DllHash);
        VerifyFile(Path.Combine(ecuFolder, "DME13_4.prg"), PrgHash);
        if (!Monitor.TryEnter(InterfaceLock)) throw new InvalidOperationException("Sessione ADS già attiva.");
        lockHeld = true;
        try
        {
            if (Init(out handle) == 0) throw new InvalidOperationException("Inizializzazione EDIABAS fallita.");
            initialized = true;
            RequireConfig("Interface", "ADS");
            RequireConfig("AdsComPort", adsPort);
            if (SetConfig(handle, "EcuPath", ecuFolder) == 0)
                throw new InvalidOperationException("Impossibile impostare la cartella ECU del logger.");
            RequireConfig("EcuPath", ecuFolder);
            if (Directory.Exists(traceFolder) || File.Exists(traceFolder))
                throw new IOException("Raw trace destination already exists. Choose a new CSV filename.");
            Directory.CreateDirectory(traceFolder);
            // Configure only this API session; leave the installed INPA/Tool32 files alone.
            SetAndRequireConfig("IfhTrace", "0");
            SetAndRequireConfig("TracePath", traceFolder);
            SetAndRequireConfig("IfhTraceName", "ifh.trc");
            SetAndRequireConfig("IfhTraceBuffering", "0");
            SetAndRequireConfig("AppendTrace", "0");
            SetAndRequireConfig("IfhTrace", "3");
            rawTrace = new RawTraceReader(Path.Combine(traceFolder, "ifh.trc"));
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    private static void VerifyFile(string path, string expected)
    {
        using (FileStream file = File.OpenRead(path))
        using (SHA256 sha = SHA256.Create())
        {
            string hash = BitConverter.ToString(sha.ComputeHash(file)).Replace("-", "");
            if (hash != expected) throw new InvalidDataException("Impronta inattesa per " + Path.GetFileName(path));
        }
    }

    private void RequireConfig(string name, string expected)
    {
        StringBuilder text = new StringBuilder(1024);
        if (GetConfig(handle, name, text) == 0 || !String.Equals(text.ToString(), expected, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Configurazione EDIABAS inattesa: " + name + " = " + text);
    }

    private void SetAndRequireConfig(string name, string value)
    {
        if (SetConfig(handle, name, value) == 0)
            throw new InvalidOperationException("Cannot configure raw capture: " + name);
        RequireConfig(name, value);
    }

    private string Text(string name)
    {
        StringBuilder text = new StringBuilder(1024);
        return ResultText(handle, text, name, 1, "") == 0 ? null : text.ToString();
    }

    public Result Read(Channel channel, CancellationToken stop)
    {
        stop.ThrowIfCancellationRequested();
        if (channel != Channel.Identity && Array.IndexOf(Channel.Live, channel) == -1)
            throw new ArgumentException("Job esterno alla lista dei job di lettura.");

        long traceStart = rawTrace.Position();
        Stopwatch timer = Stopwatch.StartNew();
        Job(handle, "DME13_4", channel.Job, "", "");
        int state;
        while ((state = State(handle)) == 0)
        {
            if (stop.IsCancellationRequested || timer.ElapsedMilliseconds >= 20000)
            {
                Break(handle);
                Stopwatch wait = Stopwatch.StartNew();
                while (State(handle) == 0 && wait.ElapsedMilliseconds < 3000) Thread.Sleep(20);
                stop.ThrowIfCancellationRequested();
                return new Result { Received = DateTimeOffset.Now, Duration = timer.ElapsedMilliseconds, Status = "TIMEOUT", Error = "Timeout ADS",
                    Raw = rawTrace.Capture(traceStart, channel.Job, "TIMEOUT") };
            }
            Thread.Sleep(10);
        }

        Result result = new Result { Received = DateTimeOffset.Now, Duration = timer.ElapsedMilliseconds };
        if (state != 1)
        {
            StringBuilder message = new StringBuilder(1024);
            ErrorText(handle, message, message.Capacity);
            result.Status = "API_ERROR";
            result.Error = message.ToString();
            result.Raw = rawTrace.Capture(traceStart, channel.Job, result.Status);
            return result;
        }

        result.Status = Text("JOB_STATUS") ?? "NO_JOB_STATUS";
        if (channel.UnitField != null) result.Unit = Text(channel.UnitField);
        foreach (string field in channel.Fields) result.Fields[field] = Text(field);
        result.Raw = rawTrace.Capture(traceStart, channel.Job, result.Status);
        return result;
    }

    public void Dispose()
    {
        try
        {
            if (initialized) End(handle);
        }
        finally
        {
            initialized = false;
            if (lockHeld) Monitor.Exit(InterfaceLock);
            lockHeld = false;
        }
    }
}

internal sealed class DemoDiagnostic : IDiagnostic
{
    private int count;

    public Result Read(Channel channel, CancellationToken stop)
    {
        if (stop.WaitHandle.WaitOne(120)) stop.ThrowIfCancellationRequested();
        Result result = new Result { Received = DateTimeOffset.Now, Duration = 120, Status = "OKAY",
            Raw = new RawSample { Status = "DEMO_NO_ECU_BYTES" } };
        if (channel == Channel.Identity)
        {
            result.Fields["ID_BMW_NR"] = "1739134";
            result.Fields["ID_HW_ZULIEFERER"] = "0261203276";
            result.Fields["ID_MOTOR"] = "M43_172";
            return result;
        }
        count++;
        foreach (string field in channel.Fields)
        {
            double value = channel.UnitField == null ? count % 2 : 1 + count % 90 / 5.0;
            if (channel.Job == "STATUS_MOTORDREHZAHL") value = 800 + count % 90;
            if (channel.Job == "STATUS_UBATT") value = 19.6352;
            result.Fields[field] = value.ToString("0.####", CultureInfo.InvariantCulture);
        }
        return result;
    }

    public void Dispose() { }
}

internal static class Acquisition
{
    private static readonly CultureInfo Invariant = CultureInfo.InvariantCulture;

    internal static string Quality(Channel channel, Result result, string value)
    {
        if (result.Status != "OKAY") return "JOB_ERROR";
        if (value == null) return "NO_RESULT";
        return channel.Job == "STATUS_UBATT" ? "UNVERIFIED_VOLTAGE" : "ECU_REPORTED";
    }

    private static string Quote(string value)
    {
        string delimiter = ((char)34).ToString();
        return delimiter + (value ?? "").Replace(delimiter, delimiter + delimiter) + delimiter;
    }

    private static void WriteRows(StreamWriter writer, string mode, int cycle, long elapsed, Channel channel, Result result)
    {
        foreach (string field in channel.Fields)
        {
            string value = result.Value(field);
            RawField raw = RawDecoder.Field(channel.Job, field, result.Raw);
            RawSample sample = result.Raw;
            writer.WriteLine(String.Join(";", new[] {
                Quote(mode), Quote(result.Received.ToString("o", Invariant)), elapsed.ToString(Invariant),
                cycle.ToString(Invariant), Quote(channel.Job), Quote(field), Quote(value), Quote(result.Unit),
                Quote(result.Status), Quote(Quality(channel, result, value)), result.Duration.ToString(Invariant), Quote(result.Error),
                Quote(raw.Status), Quote(raw.Value), Quote(raw.Hex), Quote(raw.Bytes), Quote(raw.Payload),
                Quote(raw.Source), Quote(raw.Address), Quote(raw.Order), Quote(raw.Mask), Quote(raw.Bit),
                Quote(sample == null ? null : sample.RequestHex), Quote(sample == null ? null : sample.ResponseHex),
                Quote(sample == null ? null : sample.TraceFile),
                sample == null ? "" : sample.TraceStart.ToString(Invariant),
                sample == null ? "" : sample.TraceEnd.ToString(Invariant)
            }));
        }
        writer.Flush();
    }

    internal static void Record(string path, Channel[] channels, bool demo, IDiagnostic ecu, CancellationToken stop,
        Action<int, long, Channel, Result> report)
    {
        Stopwatch session = Stopwatch.StartNew();
        string mode = demo ? "DEMO" : "ADS";
        using (FileStream file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.Read))
        using (StreamWriter csv = new StreamWriter(file, new UTF8Encoding(true)))
        {
            csv.WriteLine("mode;timestamp;elapsed_ms;cycle;job;result;value_ediabas;unit;job_status;quality;duration_ms;error;raw_status;raw_value_dec;raw_value_hex;raw_bytes_hex;raw_payload_hex;raw_source;raw_address;raw_byte_order;raw_mask_hex;raw_bit_value;raw_request_hex;raw_response_hex;raw_trace_file;raw_trace_start;raw_trace_end");
            Channel identity = Channel.Identity;
            Result ident = ecu.Read(identity, stop);
            WriteRows(csv, mode, 0, session.ElapsedMilliseconds, identity, ident);
            if (ident.Status != "OKAY")
                throw new InvalidOperationException("IDENT: " + ident.Status + " " + ident.Error);
            if (ident.Value("ID_BMW_NR") != "1739134" || ident.Value("ID_HW_ZULIEFERER") != "0261203276")
                throw new InvalidOperationException("IDENT: centralina diversa dalla 1739134 / 0261203276.");
            report(0, session.ElapsedMilliseconds, identity, ident);

            int consecutiveFailures = 0;
            for (int cycle = 1; ; cycle++)
            {
                foreach (Channel channel in channels)
                {
                    stop.ThrowIfCancellationRequested();
                    Result result = ecu.Read(channel, stop);
                    long elapsed = session.ElapsedMilliseconds;
                    WriteRows(csv, mode, cycle, elapsed, channel, result);
                    report(cycle, elapsed, channel, result);

                    consecutiveFailures = result.Status == "OKAY" ? 0 : consecutiveFailures + 1;
                    if (result.Status == "TIMEOUT" || consecutiveFailures >= 4)
                        throw new IOException("Comunicazione interrotta. Ultimo job: " + channel.Job + ". " + result.Status + " " + result.Error);
                }
            }
        }
    }
}

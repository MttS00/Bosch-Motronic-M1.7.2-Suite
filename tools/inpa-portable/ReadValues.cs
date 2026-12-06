using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class ReadValues
{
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

    private static void Log(StreamWriter report, string message)
    {
        report.WriteLine(message);
        Console.WriteLine(message);
    }

    private static string Text(uint handle, string name, ushort set)
    {
        StringBuilder text = new StringBuilder(1024);
        return ResultText(handle, text, name, set, "") != 0 ? text.ToString() : "<missing>";
    }

    private static bool Read(uint handle, StreamWriter report, string job, params string[] fields)
    {
        Stopwatch timer = Stopwatch.StartNew();
        Job(handle, "DME13_4", job, "", "");
        int state;
        while ((state = State(handle)) == 0)
        {
            if (timer.ElapsedMilliseconds > 20000)
            {
                Break(handle);
                Stopwatch stop = Stopwatch.StartNew();
                while (State(handle) == 0 && stop.ElapsedMilliseconds < 3000) Thread.Sleep(20);
                throw new TimeoutException(job + " timed out. Probe stopped.");
            }
            Thread.Sleep(10);
        }

        Log(report, job + " | " + timer.ElapsedMilliseconds + " ms | state " + state);
        if (state != 1)
        {
            StringBuilder error = new StringBuilder(1024);
            ErrorText(handle, error, error.Capacity);
            Log(report, "  " + error);
            return false;
        }
        string status = Text(handle, "JOB_STATUS", 1);
        Log(report, "  JOB_STATUS = " + status);
        foreach (string field in fields)
        {
            string value = Text(handle, field, 1);
            string escaped = value.Replace("\r", "\\r").Replace("\n", "\\n");
            Log(report, "  " + field + " = " + escaped);
            if (field == "PROD_NR_LESEN_WERT")
            {
                StringBuilder codes = new StringBuilder();
                foreach (char character in value) codes.AppendFormat("U+{0:X4} ", (int)character);
                Log(report, "  Production number character codes: " + codes);
            }
        }
        return String.Equals(status, "OKAY", StringComparison.OrdinalIgnoreCase);
    }

    public static int Main(string[] args)
    {
        if (args.Length != 3) return 2;
        using (StreamWriter report = new StreamWriter(args[1], false, Encoding.UTF8))
        {
            report.AutoFlush = true;
            uint handle = 0;
            bool initialized = false;
            try
            {
                if (Init(out handle) == 0) throw new Exception("apiInit failed.");
                initialized = true;
                StringBuilder setting = new StringBuilder(1024);
                if (GetConfig(handle, "Interface", setting) == 0 || !String.Equals(setting.ToString(), "ADS", StringComparison.OrdinalIgnoreCase))
                    throw new Exception("This probe requires ADS.");
                setting.Length = 0;
                if (GetConfig(handle, "AdsComPort", setting) == 0 || !String.Equals(setting.ToString(), args[2], StringComparison.OrdinalIgnoreCase))
                    throw new Exception("Expected ADS port: " + args[2] + ". Actual: " + setting.ToString());
                if (SetConfig(handle, "EcuPath", args[0]) == 0) throw new Exception("Cannot set ECU path.");
                Log(report, "ADS " + args[2] + " | " + DateTime.Now.ToString("o"));
                if (!Read(handle, report, "IDENT", "ID_BMW_NR", "ID_HW_ZULIEFERER", "ID_SW_ZULIEFERER", "ID_MOTOR", "ID_DATUM_JAHR") ||
                    Text(handle, "ID_BMW_NR", 1) != "1739134" ||
                    Text(handle, "ID_HW_ZULIEFERER", 1) != "0261203276")
                    throw new Exception("Identification did not match the target ECU.");
                Read(handle, report, "PROD_NR_LESEN", "PROD_NR_LESEN_WERT");
                string[] jobs = { "STATUS_UBATT", "STATUS_AN_LUFTTEMPERATUR", "STATUS_MOTORTEMPERATUR", "STATUS_ZUENDWINKEL", "STATUS_DKP_VOLT" };
                foreach (string job in jobs) Read(handle, report, job, job + "_WERT", job + "_EINH");
                return 0;
            }
            catch (Exception error)
            {
                Log(report, error.Message);
                return 1;
            }
            finally
            {
                if (initialized) End(handle);
            }
        }
    }
}
using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

public static class RomReader
{
    public static int Main(string[] args)
    {
        string output = null;
        try
        {
            Console.Title = "Mappa B16 - ADS ROM Reader v1.3";
            Console.WriteLine("ADS ROM Reader v1.3 - .NET startup, no PowerShell required");
            Console.WriteLine("Close Tool32 and INPA. Ignition on, engine stopped, original adapter connected.");
            string bin = args.Length > 0 ? args[0] : @"C:\EDIABAS\BIN";
            string ecu = args.Length > 1 ? args[1] : @"C:\EDIABAS\ECU";
            string documents = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
            if (String.IsNullOrEmpty(documents)) documents = AppDomain.CurrentDomain.BaseDirectory;
            output = Path.Combine(Path.Combine(documents, "MappaB16_ROM"), DateTime.Now.ToString("yyyyMMdd_HHmmss") + "_" + Guid.NewGuid().ToString("N").Substring(0,6));
            Directory.CreateDirectory(output);
            File.WriteAllText(Path.Combine(output, "startup.txt"),
                "Reader version: 1.3\r\nCLR: " + Environment.Version +
                "\r\nProcess: " + (IntPtr.Size * 8) + " bit\r\nEDIABAS: " + bin + "\r\n", Encoding.UTF8);
            if (!File.Exists(Path.Combine(bin, "Api32.dll")))
            {
                Console.WriteLine("Directory containing Api32.dll (do not include the filename):");
                bin = (Console.ReadLine() ?? "").Trim().Trim('"');
            }
            if (!File.Exists(Path.Combine(ecu, Ecu + ".prg")))
            {
                Console.WriteLine("Directory containing DME13_4.prg (do not include the filename):");
                ecu = (Console.ReadLine() ?? "").Trim().Trim('"');
            }
            if (String.IsNullOrEmpty(bin) || String.IsNullOrEmpty(ecu)) throw new Exception("No path provided");
            bin = Path.GetFullPath(bin);
            ecu = Path.GetFullPath(ecu);
            File.AppendAllText(Path.Combine(output, "startup.txt"), "ECU: " + ecu + "\r\n", Encoding.UTF8);
            Console.WriteLine("Results: " + output);
            Console.WriteLine("Type READ and press Enter to start both read passes:");
            if (Console.ReadLine() != "READ") { Console.WriteLine("Read not started."); return 0; }
            Run(bin, ecu, output);
            Console.WriteLine("\r\nCompleted. Results directory:\r\n" + output);
            return 0;
        }
        catch (Exception ex)
        {
            Console.WriteLine("\r\nERROR:\r\n" + ex.ToString());
            if (output != null)
            {
                try { File.AppendAllText(Path.Combine(output, "startup.txt"), ex.ToString() + "\r\n", Encoding.UTF8); }
                catch { }
                Console.WriteLine("Diagnostics: " + output);
            }
            return 1;
        }
    }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool SetDllDirectory(string path);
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
    [DllImport("Api32.dll", EntryPoint="__apiResultBinary", ExactSpelling=true, CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)]
    private static extern int ResultBinary(uint handle, [Out] byte[] buffer, out ushort length, string name, ushort set);
    [DllImport("Api32.dll", EntryPoint="__apiSetConfig", ExactSpelling=true, CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)]
    private static extern int SetConfig(uint handle, string name, string value);
    [DllImport("Api32.dll", EntryPoint="__apiGetConfig", ExactSpelling=true, CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)]
    private static extern int GetConfig(uint handle, string name, StringBuilder value);

    private const string Ecu = "DME13_4";
    private const int Size = 0x2000;
    private const int Block = 16;
    private static StreamWriter log;

    private static void Note(string message)
    {
        Console.WriteLine(message);
        if (log != null) { log.WriteLine(DateTime.Now.ToString("o") + " " + message); log.Flush(); }
    }
    private static string Text(uint h, string name)
    {
        StringBuilder s = new StringBuilder(1024);
        if (ResultText(h, s, name, 1, "") == 0) throw new Exception("Missing result: " + name);
        return s.ToString();
    }
    private static string Config(uint h, string name)
    {
        StringBuilder s = new StringBuilder(1024);
        if (GetConfig(h, name, s) == 0) throw new Exception("Cannot read configuration: " + name);
        return s.ToString();
    }
    private static void Execute(uint h, string job, string args)
    {
        // Allowlist: this program can invoke only these two read jobs.
        if (job != "IDENT" && job != "ROM_LESEN") throw new Exception("Job not allowed");
        Job(h, Ecu, job, args, "");
        Stopwatch timer = Stopwatch.StartNew();
        int state;
        while ((state = State(h)) == 0)
        {
            if (timer.ElapsedMilliseconds > 20000)
            {
                Break(h);
                Stopwatch stop = Stopwatch.StartNew();
                while (State(h) == 0 && stop.ElapsedMilliseconds < 3000) Thread.Sleep(20);
                throw new TimeoutException("Job timed out: " + job + ". Dump stopped.");
            }
            Thread.Sleep(10);
        }
        if (state != 1)
        {
            StringBuilder error = new StringBuilder(1024);
            ErrorText(h, error, error.Capacity);
            throw new Exception(job + ": " + error.ToString() + " (state " + state + ")");
        }
        string status = Text(h, "JOB_STATUS");
        if (!String.Equals(status, "OKAY", StringComparison.OrdinalIgnoreCase))
            throw new Exception(job + ": JOB_STATUS=" + status);
    }
    private static byte[] Read(uint h, int address, int count)
    {
        if (address < 0 || count < 1 || count > Block || address + count > Size)
            throw new Exception("Request outside the allowed range");
        Execute(h, "ROM_LESEN", String.Format("0x{0:X4};0x{1:X2}", address, count));
        byte[] response = new byte[1024];
        ushort length;
        if (ResultBinary(h, response, out length, "ROM_LESEN_WERT", 1) == 0)
            throw new Exception("ROM_LESEN_WERT unavailable");
        // Remove exactly one byte, only for length N+1 and a trailing 03.
        // Preserve all other occurrences of 03 in the ROM payload.
        if (length != count + 1 || response[count] != 0x03)
            throw new Exception(String.Format("Unexpected response at 0x{0:X4}: {1} bytes; expected {2} with trailing 03", address, length, count + 1));
        byte[] data = new byte[count];
        Buffer.BlockCopy(response, 0, data, 0, count);
        return data;
    }
    public static bool Equal(byte[] a, byte[] b)
    {
        if (a.Length != b.Length) return false;
        for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
        return true;
    }
    private static string Hash(byte[] bytes)
    {
        using (SHA256 h = SHA256.Create()) return BitConverter.ToString(h.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
    }
    private static byte[] Pass(uint h, string output, int pass)
    {
        string part = Path.Combine(output, "read_" + pass + ".bin.part");
        using (FileStream f = new FileStream(part, FileMode.CreateNew, FileAccess.Write, FileShare.Read))
        {
            for (int address = 0; address < Size; address += Block)
            {
                byte[] data = Read(h, address, Block);
                f.Write(data, 0, data.Length);
                f.Flush();
                if ((address + Block) % 256 == 0)
                    Note(String.Format("Read {0}/2: {1}/{2} bytes ({3}%)", pass, address + Block, Size, (address + Block) * 100 / Size));
                Thread.Sleep(20);
            }
        }
        string complete = Path.Combine(output, "read_" + pass + ".bin");
        File.Move(part, complete);
        byte[] bytes = File.ReadAllBytes(complete);
        if (bytes.Length != Size) throw new Exception("Incorrect dump size");
        Note("SHA256 read " + pass + ": " + Hash(bytes));
        return bytes;
    }
    public static void Run(string binDirectory, string ecuDirectory, string output)
    {
        if (IntPtr.Size != 4) throw new Exception("Executable is not 32-bit: rebuild using Start-ROM-Reader.cmd");
        string dll = Path.Combine(binDirectory, "Api32.dll");
        const string expected = "db58d789c7eac7d2f0d58cecbf4ffab2c975c36e871c4e80393a55ed0beda7c6";
        if (!File.Exists(dll) || Hash(File.ReadAllBytes(dll)) != expected)
            throw new Exception("Api32.dll does not match the previously successful experimental v1 DLL. No communication started.");
        if (!File.Exists(Path.Combine(ecuDirectory, Ecu + ".prg")))
            throw new Exception("DME13_4.prg not found in " + ecuDirectory);
        if (Hash(File.ReadAllBytes(Path.Combine(ecuDirectory, Ecu + ".prg"))) != "777bf36668a8fa950e41ad5d679ec17f0ca2368ee0d0ab4343e27e17addd267b")
            throw new Exception("The PRG does not match the analyzed DME13_4.prg. No job started.");
        if (!SetDllDirectory(binDirectory)) throw new Exception("SetDllDirectory failed");
        Directory.SetCurrentDirectory(binDirectory);
        Directory.CreateDirectory(output);
        uint handle = 0;
        bool initialized = false;
        using (StreamWriter writer = new StreamWriter(Path.Combine(output, "session.txt"), false, Encoding.UTF8))
        {
            log = writer;
            try
            {
                Note("Reading CODE ROM 0x0000-0x1FFF in two passes; DME13_4, ADS, COM1.");
                if (Init(out handle) == 0) throw new Exception("apiInit failed");
                initialized = true;
                if (Config(handle, "Interface") != "ADS" || Config(handle, "AdsComPort").ToUpperInvariant() != "COM1")
                    throw new Exception("Configuration differs from ADS/COM1: stopping before starting any job.");
                if (SetConfig(handle, "EcuPath", ecuDirectory) == 0) throw new Exception("Cannot set EcuPath");
                Execute(handle, "IDENT", "");
                string hardware = Text(handle, "ID_HW_ZULIEFERER");
                Note("ID_HW_ZULIEFERER=" + hardware);
                Note("ID_MOTOR=" + Text(handle, "ID_MOTOR"));
                Note("ID_SW_ZULIEFERER=" + Text(handle, "ID_SW_ZULIEFERER"));
                if (hardware.Trim() != "0261203276" || Text(handle, "ID_MOTOR").Trim() != "M43_172")
                    throw new Exception("Identification does not match the expected ECU");
                byte[] prefix = new byte[] { 0x02,0x00,0x73,0x02,0x20,0x00,0xFF,0xFF,0xFF,0xFF,0xFF,0x02,0x20,0x10,0xFF,0xFF };
                if (!Equal(Read(handle, 0, 1), new byte[] {2}) || !Equal(Read(handle, 1, 1), new byte[] {0}) || !Equal(Read(handle, 0, 16), prefix))
                    throw new Exception("Initial reads differ from the bytes verified in Tool32");
                Note("Initial checks passed. Starting both read passes.");
                byte[] first = Pass(handle, output, 1);
                byte[] second = Pass(handle, output, 2);
                if (!Equal(first, second)) throw new Exception("The dumps differ: both are retained separately; no verified BIN created.");
                string target = Path.Combine(output, "ROM_0000_1FFF_VERIFIED.bin");
                using (FileStream f = new FileStream(target, FileMode.CreateNew)) f.Write(first, 0, first.Length);
                File.WriteAllText(Path.Combine(output, "SHA256.txt"), Hash(first) + "  ROM_0000_1FFF_VERIFIED.bin\r\n", Encoding.ASCII);
                Note("SUCCESS: two identical reads, 8192 bytes. File: " + target);
                Note("VERIFIED means both read passes match; it does not prove the full physical capacity of the chip.");
            }
            catch (Exception ex) { Note("ERROR: " + ex.Message); throw; }
            finally { if (initialized) End(handle); log = null; }
        }
    }
}

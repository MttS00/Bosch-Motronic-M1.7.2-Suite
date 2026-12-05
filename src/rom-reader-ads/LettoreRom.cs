using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

public static class LettoreRom
{
    public static int Main(string[] args)
    {
        string output = null;
        try
        {
            Console.Title = "Mappa B16 - Lettore ROM ADS v1.2";
            Console.WriteLine("Lettore ROM ADS v1.2 - avvio .NET, senza PowerShell");
            Console.WriteLine("Chiudere Tool32 e INPA. Quadro acceso, motore spento, adattatore originale.");
            string bin = args.Length > 0 ? args[0] : @"C:\EDIABAS\BIN";
            string ecu = args.Length > 1 ? args[1] : @"C:\EDIABAS\ECU";
            string documents = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
            if (String.IsNullOrEmpty(documents)) documents = AppDomain.CurrentDomain.BaseDirectory;
            output = Path.Combine(Path.Combine(documents, "MappaB16_ROM"), DateTime.Now.ToString("yyyyMMdd_HHmmss") + "_" + Guid.NewGuid().ToString("N").Substring(0,6));
            Directory.CreateDirectory(output);
            File.WriteAllText(Path.Combine(output, "avvio.txt"),
                "Versione lettore: 1.2\r\nCLR: " + Environment.Version +
                "\r\nProcesso: " + (IntPtr.Size * 8) + " bit\r\nEDIABAS: " + bin + "\r\n", Encoding.UTF8);
            if (!File.Exists(Path.Combine(bin, "Api32.dll")))
            {
                Console.WriteLine("Cartella che contiene Api32.dll (senza nome file):");
                bin = (Console.ReadLine() ?? "").Trim().Trim('"');
            }
            if (!File.Exists(Path.Combine(ecu, Ecu + ".prg")))
            {
                Console.WriteLine("Cartella che contiene DME13_4.prg (senza nome file):");
                ecu = (Console.ReadLine() ?? "").Trim().Trim('"');
            }
            if (String.IsNullOrEmpty(bin) || String.IsNullOrEmpty(ecu)) throw new Exception("Percorso non indicato");
            bin = Path.GetFullPath(bin);
            ecu = Path.GetFullPath(ecu);
            File.AppendAllText(Path.Combine(output, "avvio.txt"), "ECU: " + ecu + "\r\n", Encoding.UTF8);
            Console.WriteLine("Risultati: " + output);
            Console.WriteLine("Scrivi LEGGI e premi Invio per avviare i due passaggi:");
            if (Console.ReadLine() != "LEGGI") { Console.WriteLine("Lettura non avviata."); return 0; }
            Run(bin, ecu, output);
            Console.WriteLine("\r\nCompletato. Comprimere e inviare la cartella:\r\n" + output);
            return 0;
        }
        catch (Exception ex)
        {
            Console.WriteLine("\r\nERRORE:\r\n" + ex.ToString());
            if (output != null)
            {
                try { File.AppendAllText(Path.Combine(output, "avvio.txt"), ex.ToString() + "\r\n", Encoding.UTF8); }
                catch { }
                Console.WriteLine("Diagnostica: " + output);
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
        if (ResultText(h, s, name, 1, "") == 0) throw new Exception("Risultato mancante: " + name);
        return s.ToString();
    }
    private static string Config(uint h, string name)
    {
        StringBuilder s = new StringBuilder(1024);
        if (GetConfig(h, name, s) == 0) throw new Exception("Configurazione non leggibile: " + name);
        return s.ToString();
    }
    private static void Execute(uint h, string job, string args)
    {
        // Whitelist: questo programma puo' invocare soltanto questi due job di lettura.
        if (job != "IDENT" && job != "ROM_LESEN") throw new Exception("Job non consentito");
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
                throw new TimeoutException("Timeout del job " + job + ". Dump interrotto.");
            }
            Thread.Sleep(10);
        }
        if (state != 1)
        {
            StringBuilder error = new StringBuilder(1024);
            ErrorText(h, error, error.Capacity);
            throw new Exception(job + ": " + error.ToString() + " (stato " + state + ")");
        }
        string status = Text(h, "JOB_STATUS");
        if (!String.Equals(status, "OKAY", StringComparison.OrdinalIgnoreCase))
            throw new Exception(job + ": JOB_STATUS=" + status);
    }
    private static byte[] Read(uint h, int address, int count)
    {
        if (address < 0 || count < 1 || count > Block || address + count > Size)
            throw new Exception("Richiesta fuori intervallo");
        Execute(h, "ROM_LESEN", String.Format("0x{0:X4};0x{1:X2}", address, count));
        byte[] response = new byte[1024];
        ushort length;
        if (ResultBinary(h, response, out length, "ROM_LESEN_WERT", 1) == 0)
            throw new Exception("ROM_LESEN_WERT non disponibile");
        // Rimuove un solo byte, esclusivamente con lunghezza N+1 e coda 03.
        // Non elimina altre occorrenze di 03 dai dati ROM.
        if (length != count + 1 || response[count] != 0x03)
            throw new Exception(String.Format("Risposta inattesa a 0x{0:X4}: {1} byte, attesi {2} con terminatore 03", address, length, count + 1));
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
        string part = Path.Combine(output, "lettura_" + pass + ".bin.part");
        using (FileStream f = new FileStream(part, FileMode.CreateNew, FileAccess.Write, FileShare.Read))
        {
            for (int address = 0; address < Size; address += Block)
            {
                byte[] data = Read(h, address, Block);
                f.Write(data, 0, data.Length);
                f.Flush();
                if ((address + Block) % 256 == 0)
                    Note(String.Format("Lettura {0}/2: {1}/{2} byte ({3}%)", pass, address + Block, Size, (address + Block) * 100 / Size));
                Thread.Sleep(20);
            }
        }
        string complete = Path.Combine(output, "lettura_" + pass + ".bin");
        File.Move(part, complete);
        byte[] bytes = File.ReadAllBytes(complete);
        if (bytes.Length != Size) throw new Exception("Dimensione dump errata");
        Note("SHA256 lettura " + pass + ": " + Hash(bytes));
        return bytes;
    }
    public static void Run(string binDirectory, string ecuDirectory, string output)
    {
        if (IntPtr.Size != 4) throw new Exception("Eseguibile non a 32 bit: ricompilare tramite Avvia-Dump.cmd");
        string dll = Path.Combine(binDirectory, "Api32.dll");
        const string expected = "db58d789c7eac7d2f0d58cecbf4ffab2c975c36e871c4e80393a55ed0beda7c6";
        if (!File.Exists(dll) || Hash(File.ReadAllBytes(dll)) != expected)
            throw new Exception("Api32.dll non corrisponde alla DLL sperimentale v1 gia' provata con successo. Nessuna comunicazione avviata.");
        if (!File.Exists(Path.Combine(ecuDirectory, Ecu + ".prg")))
            throw new Exception("DME13_4.prg non trovato in " + ecuDirectory);
        if (Hash(File.ReadAllBytes(Path.Combine(ecuDirectory, Ecu + ".prg"))) != "777bf36668a8fa950e41ad5d679ec17f0ca2368ee0d0ab4343e27e17addd267b")
            throw new Exception("Il PRG non corrisponde al DME13_4.prg analizzato. Nessun job avviato.");
        if (!SetDllDirectory(binDirectory)) throw new Exception("SetDllDirectory fallita");
        Directory.SetCurrentDirectory(binDirectory);
        Directory.CreateDirectory(output);
        uint handle = 0;
        bool initialized = false;
        using (StreamWriter writer = new StreamWriter(Path.Combine(output, "sessione.txt"), false, Encoding.UTF8))
        {
            log = writer;
            try
            {
                Note("Lettura ROM CODE 0x0000-0x1FFF, due passaggi; DME13_4, ADS, COM1.");
                if (Init(out handle) == 0) throw new Exception("apiInit fallita");
                initialized = true;
                if (Config(handle, "Interface") != "ADS" || Config(handle, "AdsComPort").ToUpperInvariant() != "COM1")
                    throw new Exception("Configurazione diversa da ADS/COM1: interruzione senza job.");
                if (SetConfig(handle, "EcuPath", ecuDirectory) == 0) throw new Exception("Impossibile impostare EcuPath");
                Execute(handle, "IDENT", "");
                string hardware = Text(handle, "ID_HW_ZULIEFERER");
                Note("ID_HW_ZULIEFERER=" + hardware);
                Note("ID_MOTOR=" + Text(handle, "ID_MOTOR"));
                Note("ID_SW_ZULIEFERER=" + Text(handle, "ID_SW_ZULIEFERER"));
                if (hardware.Trim() != "0261203276" || Text(handle, "ID_MOTOR").Trim() != "M43_172")
                    throw new Exception("Identificazione diversa dalla centralina attesa");
                byte[] prefix = new byte[] { 0x02,0x00,0x73,0x02,0x20,0x00,0xFF,0xFF,0xFF,0xFF,0xFF,0x02,0x20,0x10,0xFF,0xFF };
                if (!Equal(Read(handle, 0, 1), new byte[] {2}) || !Equal(Read(handle, 1, 1), new byte[] {0}) || !Equal(Read(handle, 0, 16), prefix))
                    throw new Exception("Prime letture diverse da quelle verificate in Tool32");
                Note("Controlli iniziali superati. Avvio dei due passaggi.");
                byte[] first = Pass(handle, output, 1);
                byte[] second = Pass(handle, output, 2);
                if (!Equal(first, second)) throw new Exception("I due dump differiscono: conservati separatamente, nessun BIN verificato creato.");
                string target = Path.Combine(output, "ROM_0000_1FFF_VERIFICATA.bin");
                using (FileStream f = new FileStream(target, FileMode.CreateNew)) f.Write(first, 0, first.Length);
                File.WriteAllText(Path.Combine(output, "SHA256.txt"), Hash(first) + "  ROM_0000_1FFF_VERIFICATA.bin\r\n", Encoding.ASCII);
                Note("SUCCESSO: due letture identiche, 8192 byte. File: " + target);
                Note("VERIFICATA indica identita' tra i due passaggi, non prova dell'intera capacita' del chip.");
            }
            catch (Exception ex) { Note("ERRORE: " + ex.Message); throw; }
            finally { if (initialized) End(handle); log = null; }
        }
    }
}

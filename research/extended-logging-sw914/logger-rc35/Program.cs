// Logger K-Line di sola lettura per SW914 con firmware stock: comandi loopback, log e pipe (collaudo).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;

internal sealed class ReadRange
{
    public byte Address;
    public int Count;
}

/// <summary>Canale convertito. Il suffisso _prg indica una formula della PRG DME13_4 non verificata sul veicolo.</summary>
internal sealed class Channel
{
    public string Name;
    public byte Address;
    public double Factor;
    public double Offset;

    public Channel(string name, byte address, double factor, double offset)
    {
        Name = name;
        Address = address;
        Factor = factor;
        Offset = offset;
    }
}

internal sealed class Options
{
    public string Command;
    public string PortName;
    public string OutputPath;
    public bool Echo = true;
    public bool Dtr;
    public bool Rts;
    public int Samples;
    public int Retries = 5;
    public List<ReadRange> Ranges = new List<ReadRange>();
}

internal static class Program
{
    private static readonly Channel[] Channels =
    {
        new Channel("rpm_prg", 0x3C, 10.0, 0.0),
        new Channel("load_ms_prg", 0x40, 0.05, 0.0),
        new Channel("ignition_deg_prg", 0x50, -0.75, 108.0),
        new Channel("coolant_c_prg", 0x38, 0.65, -32.5),
        new Channel("intake_c_prg", 0x37, 0.65, -33.5),
        // Calibrata col multimetro sulla vettura: 14,10 V con byte 208 al minimo (un solo punto).
        new Channel("battery_v", 0x36, 0.0678, 0.0),
        // Byte 3B = giri/40, misurato pari a un quarto di 3C: copre anche i regimi oltre 2550 giri.
        new Channel("rpm_wide", 0x3B, 40.0, 0.0)
    };

    private static volatile bool stopRequested;

    private static int Main(string[] args)
    {
        try
        {
            Options options = Parse(args);
            if (options.Command == "loopback") return Loopback(options);
            Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e)
            {
                e.Cancel = true;
                stopRequested = true;
            };
            using (IByteLink link = options.Command == "pipe"
                ? (IByteLink)new PipeLink()
                : new SerialLink(options.PortName, options.Dtr, options.Rts))
            {
                return Log(link, options);
            }
        }
        catch (ArgumentException e)
        {
            Console.Error.WriteLine("Argomenti non validi: " + e.Message);
            Console.Error.WriteLine("Uso: SW914-KLine-Logger loopback COMx [--dtr] [--rts]");
            Console.Error.WriteLine("     SW914-KLine-Logger log COMx [--out file.csv] [--samples N] [--read AA:NN] [--retries N] [--no-echo] [--dtr] [--rts]");
            return 2;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine("Errore: " + e.Message);
            return 1;
        }
    }

    private static Options Parse(string[] args)
    {
        if (args.Length < 1) throw new ArgumentException("comando mancante");
        Options options = new Options();
        options.Command = args[0];
        int next = 1;
        if (options.Command == "log" || options.Command == "loopback")
        {
            if (args.Length < 2) throw new ArgumentException("porta COM mancante");
            options.PortName = args[1];
            next = 2;
        }
        else if (options.Command != "pipe") throw new ArgumentException("comando sconosciuto");

        for (int i = next; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--no-echo": options.Echo = false; break;
                case "--dtr": options.Dtr = true; break;
                case "--rts": options.Rts = true; break;
                case "--out": options.OutputPath = Value(args, ref i); break;
                case "--samples": options.Samples = int.Parse(Value(args, ref i), CultureInfo.InvariantCulture); break;
                case "--retries": options.Retries = int.Parse(Value(args, ref i), CultureInfo.InvariantCulture); break;
                case "--read": options.Ranges.Add(ParseRange(Value(args, ref i))); break;
                default: throw new ArgumentException("opzione sconosciuta " + args[i]);
            }
        }
        if (options.Ranges.Count == 0)
        {
            options.Ranges.Add(new ReadRange { Address = 0x36, Count = 11 });
            options.Ranges.Add(new ReadRange { Address = 0x50, Count = 1 });
        }
        return options;
    }

    private static string Value(string[] args, ref int index)
    {
        if (++index >= args.Length) throw new ArgumentException("valore mancante dopo " + args[index - 1]);
        return args[index];
    }

    private static ReadRange ParseRange(string text)
    {
        string[] parts = text.Split(':');
        if (parts.Length != 2) throw new ArgumentException("formato atteso AA:NN, indirizzo esadecimale e numero di byte");
        ReadRange range = new ReadRange();
        range.Address = byte.Parse(parts[0], NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        range.Count = int.Parse(parts[1], CultureInfo.InvariantCulture);
        if (range.Count < 1 || range.Count > DiagnosticSession.MaximumReadCount || range.Address + range.Count > 0x100)
            throw new ArgumentException("intervallo RAM non valido: " + text);
        return range;
    }

    /// <summary>Prova del solo adattatore, alimentato e con la centralina scollegata.</summary>
    private static int Loopback(Options options)
    {
        Console.WriteLine("Prova dell'adattatore: NON collegare il cavo all'auto.");
        using (SerialLink link = new SerialLink(options.PortName, options.Dtr, options.Rts))
        {
            link.DiscardInput();
            int failures = 0;
            for (int value = 0; value < 256; value++)
            {
                link.WriteByte((byte)value);
                if (link.ReadByte(200) != value) failures++;
            }
            Console.WriteLine("Eco a 9600 baud: " + (256 - failures) + "/256 byte corretti.");
            Console.WriteLine("Misura ora la tensione tra il pin OBD 7 e la massa (pin 4).");
            for (int i = 1; i <= 3; i++)
            {
                Console.WriteLine("Ciclo " + i + ": linea a riposo per 5 secondi (attesa circa la tensione di alimentazione).");
                System.Threading.Thread.Sleep(5000);
                Console.WriteLine("Ciclo " + i + ": linea BASSA per 5 secondi (attesa circa 0 V).");
                link.HoldLow(5000);
            }
            Console.WriteLine("Fine prova.");
            return failures == 0 ? 0 : 1;
        }
    }

    private static int Log(IByteLink link, Options options)
    {
        bool pipe = options.Command == "pipe";
        // In modalità pipe lo stdout trasporta il protocollo: i messaggi vanno su stderr.
        TextWriter console = pipe ? Console.Error : Console.Out;
        string path = options.OutputPath ??
            ("sw914-log-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".csv");
        string tracePath = Path.ChangeExtension(path, ".trace.txt");
        TraceLink trace = new TraceLink(link, tracePath);
        using (StreamWriter csv = new StreamWriter(path, false, new UTF8Encoding(false)))
        {
            csv.WriteLine(Header(options.Ranges));
            Stopwatch clock = Stopwatch.StartNew();
            int samples = 0;
            int failures = 0;
            int session = 0;
            int echoMismatches = 0;
            while (!Finished(options, samples))
            {
                DiagnosticSession diagnostic = null;
                try
                {
                    diagnostic = new DiagnosticSession(trace, options.Echo);
                    List<byte[]> identification = diagnostic.Connect();
                    session++;
                    console.WriteLine("Sessione " + session + " attiva (" + identification.Count + " blocchi di identificazione).");
                    if (!pipe) console.WriteLine(">>> Porta ORA il selettore del cavo in posizione 1 (verso K). Ctrl+C per terminare.");
                    while (!Finished(options, samples))
                    {
                        Dictionary<int, byte> values = new Dictionary<int, byte>();
                        StringBuilder raw = new StringBuilder();
                        foreach (ReadRange range in options.Ranges)
                        {
                            byte[] data = diagnostic.ReadRam(range.Address, range.Count);
                            for (int i = 0; i < data.Length; i++)
                            {
                                values[range.Address + i] = data[i];
                                raw.Append(',').Append(data[i].ToString(CultureInfo.InvariantCulture));
                            }
                        }
                        csv.WriteLine(Row(clock.ElapsedMilliseconds, session, raw.ToString(), values));
                        csv.Flush();
                        samples++;
                        failures = 0;
                        if (!pipe && samples % 25 == 0)
                            console.WriteLine(samples + " campioni, " +
                                (samples * 1000.0 / clock.ElapsedMilliseconds).ToString("0.0", CultureInfo.CurrentCulture) + " al secondo.");
                    }
                }
                catch (DiagnosticException e)
                {
                    failures++;
                    console.WriteLine("Collegamento interrotto: " + e.Message);
                    trace.Save("Collegamento interrotto dopo " + samples + " campioni: " + e.Message);
                    console.WriteLine("Traccia salvata in " + tracePath);
                    if (failures > options.Retries)
                    {
                        console.WriteLine("Troppi tentativi falliti. Controlla quadro acceso, motore fermo e selettore in posizione 2.");
                        return 1;
                    }
                    if (!pipe) console.WriteLine(">>> Rimetti il selettore in posizione 2: nuovo tentativo tra pochi secondi.");
                    trace.WaitForBusIdle();
                }
                catch (Exception e)
                {
                    // Errore della porta (ad esempio USB scollegata): si salva la traccia prima di uscire.
                    trace.Save("Errore della porta dopo " + samples + " campioni: " + e.Message);
                    throw;
                }
                finally
                {
                    if (diagnostic != null) echoMismatches += diagnostic.EchoMismatches;
                }
            }
            console.WriteLine("Salvati " + samples + " campioni in " + path);
            console.WriteLine("Echi disturbati tollerati: " + echoMismatches + ".");
            return 0;
        }
    }

    private static bool Finished(Options options, int samples)
    {
        return stopRequested || (options.Samples > 0 && samples >= options.Samples);
    }

    private static string Header(List<ReadRange> ranges)
    {
        StringBuilder header = new StringBuilder("time_ms,session");
        HashSet<int> addresses = new HashSet<int>();
        foreach (ReadRange range in ranges)
        {
            for (int i = 0; i < range.Count; i++)
            {
                if (!addresses.Add(range.Address + i)) throw new ArgumentException("intervalli RAM sovrapposti");
                header.Append(",ram_").Append((range.Address + i).ToString("X2", CultureInfo.InvariantCulture));
            }
        }
        foreach (Channel channel in Channels) header.Append(',').Append(channel.Name);
        return header.ToString();
    }

    private static string Row(long time, int session, string raw, Dictionary<int, byte> values)
    {
        StringBuilder row = new StringBuilder();
        row.Append(time.ToString(CultureInfo.InvariantCulture)).Append(',')
            .Append(session.ToString(CultureInfo.InvariantCulture)).Append(raw);
        foreach (Channel channel in Channels)
        {
            row.Append(',');
            byte value;
            if (values.TryGetValue(channel.Address, out value))
                row.Append((value * channel.Factor + channel.Offset).ToString("0.###", CultureInfo.InvariantCulture));
        }
        return row.ToString();
    }
}

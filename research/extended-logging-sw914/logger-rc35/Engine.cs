// Ciclo di registrazione comune alla versione a riga di comando e a quella a finestre.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;

internal sealed class ReadRange
{
    /// <summary>Byte alto: 00 RAM interna, 02 RAM esterna pagina 0, 05 pagina 3.</summary>
    public int Address;
    public int Count;
    /// <summary>Intervallo che cambia lentamente: se ne legge uno per campione, a rotazione.</summary>
    public bool Slow;
}

/// <summary>Canale convertito. Il suffisso _prg indica una formula della PRG DME13_4 non verificata sul veicolo.</summary>
internal sealed class Channel
{
    public string Name;
    public int Address;
    public double Factor;
    public double Offset;
    /// <summary>Byte basso all'indirizzo successivo (valore a 16 bit).</summary>
    public bool Word;
    /// <summary>Valore memorizzato complementato dal firmware.</summary>
    public bool Inverted;

    public Channel(string name, int address, double factor, double offset)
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
    public bool MapSwitch;
    public bool Stream;
    /// <summary>Profilo unico: aggiunge la farfalla letta direttamente quando motore e vettura sono fermi.</summary>
    public bool StoppedThrottle;
    public List<ReadRange> Ranges = new List<ReadRange>();
}

internal sealed class LogEngine
{
    // Chiave esclusivamente host per mostrare il dato ADC, NON un indirizzo RAM.
    private const int DirectAdc04Key = 0x10000;
    // Durata dei bit del risveglio: la centralina li campiona una volta per giro (circa 10 ms) e accetta
    // solo 19-21 campioni per bit, quindi a ogni tentativo fallito si prova una durata diversa.
    private static readonly int[] WakeBitMilliseconds = { 200, 210, 190 };
    private static readonly int[] StreamSignals =
    {
        0x3B, 0x3C, 0x40, 0x43, 0x39, 0x3A, 0x36, 0x37, 0x38, 0x50, 0x5B, 0x5C,
        0x0211, 0x0201, 0x0207, 0x0248, 0x0262, 0xA4, 0xB3
    };
    // Controllo del battito, presenti solo nella lettura veloce del firmware RC39.
    private static readonly int[] KnockSignals = { 0x10, 0x11, 0x77, 0x87, 0x88, 0x89, 0x8A };
    private static readonly Channel[] Channels =
    {
        new Channel("rpm_prg", 0x3C, 10.0, 0.0),
        // Battito: valori grezzi ricavati dal firmware, scala e significato da verificare sulla vettura.
        new Channel("knock_retard_raw", 0x10, 1.0, 0.0),
        new Channel("knock_cylinder_raw", 0x11, 1.0, 0.0),
        new Channel("knock_sensor_raw", 0x77, 1.0, 0.0),
        new Channel("knock_noise_a", 0x87, 1.0, 0.0),
        new Channel("knock_noise_b", 0x88, 1.0, 0.0),
        new Channel("knock_noise_c", 0x89, 1.0, 0.0),
        new Channel("knock_noise_d", 0x8A, 1.0, 0.0),
        new Channel("load_ms_prg", 0x40, 0.05, 0.0),
        new Channel("ignition_deg_prg", 0x50, -0.75, 108.0),
        new Channel("coolant_c_prg", 0x38, 0.65, -32.5),
        new Channel("intake_c_prg", 0x37, 0.65, -33.5),
        // Calibrata col multimetro sulla vettura: 14,10 V con byte 208 al minimo (un solo punto).
        new Channel("battery_v", 0x36, 0.0678, 0.0),
        // Byte 3B = giri/40, misurato pari a un quarto di 3C: copre anche i regimi oltre 2550 giri.
        new Channel("rpm_wide", 0x3B, 40.0, 0.0),
        // Indirizzi ricavati dal firmware e dalla tabella della PRG DME13_4, da verificare sulla vettura.
        new Channel("throttle_v_prg", 0x39, 0.0196, 0.0),
        new Channel("lambda_v_prg", 0x3A, 0.00488, 0.0),
        new Channel("lmm_v_prg", 0x43, 0.0194, 0.0),
        // 5B:5C è il complemento del ritardo programmato sul comparatore, in passi da 2 us.
        new Channel("injection_ms_est", 0x5B, 0.002, 0.0) { Word = true, Inverted = true },
        new Channel("airflow_kgh_prg", 0x00B3, 0.2, 0.0),
        new Channel("speed_kmh_prg", 0x00A4, 1.102, 0.0),
        new Channel("lambda_int_prg", 0x0211, 1.0, 0.0),
        new Channel("adapt_add_prg", 0x0207, 1.0, 0.0),
        new Channel("adapt_mul_prg", 0x0201, 1.0, 0.0),
        new Channel("purge_adapt_prg", 0x0262, 1.0, 0.0),
        new Channel("idle_air_kgh_prg", 0x0248, 0.2, 0.0)
    };

    private volatile bool stopRequested;
    /// <summary>Numero del passo di prova corrente, scritto in ogni riga.</summary>
    public volatile int Marker = 0;

    public Action<string> Message = delegate { };
    public Action SessionStarted;
    public Action ConnectionLost;
    public Action<Dictionary<int, byte>, int, long> SampleRead;

    public void RequestStop()
    {
        stopRequested = true;
    }

    /// <summary>Valore convertito del canale indicato; falso se il suo byte non è stato letto.</summary>
    public static bool TryConvert(Dictionary<int, byte> values, string name, out double result)
    {
        if (name == "adc04_raw" || name == "adc04_v_prg")
        {
            byte raw;
            bool present = values.TryGetValue(DirectAdc04Key, out raw);
            result = name == "adc04_raw" ? raw : raw * 0.0196;
            return present;
        }
        foreach (Channel channel in Channels)
            if (channel.Name == name) return TryConvert(values, channel, out result);
        result = 0;
        return false;
    }

    private static bool TryConvert(Dictionary<int, byte> values, Channel channel, out double result)
    {
        result = 0;
        byte high, low = 0;
        if (!values.TryGetValue(channel.Address, out high)) return false;
        if (channel.Word && !values.TryGetValue(channel.Address + 1, out low)) return false;
        int raw = channel.Word ? high * 256 + low : high;
        if (channel.Inverted) raw = (channel.Word ? 0xFFFF : 0xFF) - raw;
        result = raw * channel.Factor + channel.Offset;
        return true;
    }

    public static Options Parse(string[] args)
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
                case "--read":
                    if (options.MapSwitch) throw new ArgumentException("MapSwitch non combinabile con altre letture.");
                    if (options.Stream) throw new ArgumentException("La lettura veloce non è combinabile con altre letture.");
                    options.Ranges.Add(ParseRange(Value(args, ref i))); break;
                case "--profile": ConfigureProfile(options, Value(args, ref i)); break;
                default: throw new ArgumentException("opzione sconosciuta " + args[i]);
            }
        }
        if (options.Ranges.Count == 0)
        {
            AddProfile(options.Ranges, "fast");
        }
        return options;
    }

    private static string Value(string[] args, ref int index)
    {
        if (++index >= args.Length) throw new ArgumentException("valore mancante dopo " + args[index - 1]);
        return args[index];
    }

    public static void ConfigureProfile(Options options, string profile)
    {
        if (options.MapSwitch || (profile == "mapswitch" && options.Ranges.Count != 0))
            throw new ArgumentException("MapSwitch non combinabile con altre letture.");
        if (options.Stream || ((profile == "stream" || profile == "full") && options.Ranges.Count != 0))
            throw new ArgumentException("La lettura veloce non è combinabile con altre letture.");
        options.MapSwitch = profile == "mapswitch";
        options.Stream = profile == "stream" || profile == "full";
        options.StoppedThrottle = profile == "full";
        AddProfile(options.Ranges, profile);
    }

    /// <summary>Aggiunge gli intervalli di un profilo: fast, complete oppure dump.</summary>
    public static void AddProfile(List<ReadRange> ranges, string profile)
    {
        string[] items;
        if (profile == "stream" || profile == "full")
        {
            // Stesso ordine della tabella nel firmware RC37.
            foreach (int address in StreamSignals) ranges.Add(new ReadRange { Address = address, Count = 1 });
            if (profile == "full")
                foreach (int address in KnockSignals) ranges.Add(new ReadRange { Address = address, Count = 1 });
            return;
        }
        if (profile == "fast") items = new[] { "36:12", "42:2" };
        else if (profile == "complete")
            items = new[] { "36:12", "50:1", "5B:2", "A4:1", "B3:1", "0201:7", "0211:1", "0248:1", "0262:1", "42:2" };
        else if (profile == "mapswitch")
            items = new[] { "39:4", "A4:1" };
        else if (profile == "dump")
        {
            // Tutta la RAM interna più le pagine 0 e 3 di quella esterna, per riconoscere nuovi segnali.
            foreach (int page in new[] { 0x0000, 0x0200, 0x0500 })
                for (int start = 0; start < 0x100; start += DiagnosticSession.MaximumReadCount)
                    ranges.Add(new ReadRange { Address = page + start, Count = Math.Min(DiagnosticSession.MaximumReadCount, 0x100 - start) });
            return;
        }
        else throw new ArgumentException("profilo sconosciuto " + profile);
        for (int i = 0; i < items.Length; i++)
        {
            ReadRange range = ParseRange(items[i]);
            // Il primo blocco (giri, farfalla, lambda, carico) si legge a ogni campione.
            range.Slow = profile == "complete" && i > 0;
            ranges.Add(range);
        }
    }

    private static ReadRange ParseRange(string text)
    {
        string[] parts = text.Split(':');
        if (parts.Length != 2) throw new ArgumentException("formato atteso AAAA:NN, indirizzo esadecimale e numero di byte");
        ReadRange range = new ReadRange();
        range.Address = int.Parse(parts[0], NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        range.Count = int.Parse(parts[1], CultureInfo.InvariantCulture);
        if (!DiagnosticSession.IsReadable(range.Address, range.Count))
            throw new ArgumentException("intervallo RAM non valido: " + text);
        return range;
    }

    public int Run(IByteLink link, Options options)
    {
        if (options.MapSwitch && (options.Ranges.Count != 2 ||
            options.Ranges[0].Address != 0x39 || options.Ranges[0].Count != 4 || options.Ranges[0].Slow ||
            options.Ranges[1].Address != 0xA4 || options.Ranges[1].Count != 1 || options.Ranges[1].Slow))
            throw new ArgumentException("Profilo MapSwitch non valido.");
        string path = options.OutputPath ??
            ("sw914-log-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".csv");
        string tracePath = Path.ChangeExtension(path, ".trace.txt");
        TraceLink trace = new TraceLink(link, tracePath);
        using (StreamWriter csv = new StreamWriter(path, false, new UTF8Encoding(false)))
        {
            csv.WriteLine(Header(options.Ranges, options.MapSwitch, options.StoppedThrottle));
            csv.Flush();
            Stopwatch clock = Stopwatch.StartNew();
            int samples = 0;
            int failures = 0;
            int missedWakes = 0;
            int session = 0;
            int echoMismatches = 0;
            bool readThrottle = options.StoppedThrottle;
            while (!Finished(options, samples))
            {
                DiagnosticSession diagnostic = null;
                try
                {
                    diagnostic = new DiagnosticSession(trace, options.Echo);
                    int bitMilliseconds = WakeBitMilliseconds[missedWakes % WakeBitMilliseconds.Length];
                    missedWakes++;
                    List<byte[]> identification = diagnostic.Connect(bitMilliseconds);
                    missedWakes = 0;
                    session++;
                    Message("Sessione " + session + " attiva (" + identification.Count + " blocchi di identificazione, bit di risveglio " + bitMilliseconds + " ms).");
                    if (SessionStarted != null) SessionStarted();
                    List<ReadRange> slow = options.Ranges.FindAll(delegate(ReadRange r) { return r.Slow; });
                    // I valori lenti restano quelli dell'ultima lettura della stessa sessione.
                    Dictionary<int, byte> values = new Dictionary<int, byte>();
                    int cycle = 0;
                    while (!Finished(options, samples))
                    {
                        int markStart = Marker;
                        long rpmTime = -1, speedTime = -1, adcTime = -1;
                        if (options.Stream)
                        {
                            byte[] stream = diagnostic.ReadStream(options.Ranges.Count);
                            for (int i = 0; i < stream.Length; i++) values[options.Ranges[i].Address] = stream[i];
                        }
                        else foreach (ReadRange range in options.Ranges)
                        {
                            // Il primo campione legge tutto, i successivi un solo intervallo lento.
                            if (range.Slow && cycle > 0 && range != slow[(cycle - 1) % slow.Count]) continue;
                            byte[] data = diagnostic.ReadRam(range.Address, range.Count);
                            if (options.MapSwitch)
                            {
                                if (range.Address == 0x39) rpmTime = clock.ElapsedMilliseconds;
                                else if (range.Address == 0xA4) speedTime = clock.ElapsedMilliseconds;
                            }
                            for (int i = 0; i < data.Length; i++) values[range.Address + i] = data[i];
                        }
                        if (options.MapSwitch)
                        {
                            if (stopRequested) break;
                            // Uno zero diagnostico non dimostra l'arresto fisico; l'operatore deve
                            // immobilizzare il veicolo e non avviare il motore durante la prova.
                            if (values[0x3B] != 0 || values[0x3C] != 0 || values[0xA4] != 0)
                                throw new DiagnosticException("MapSwitch: giri o velocità non a zero. Prova interrotta prima della lettura ADC04.");
                            values[DirectAdc04Key] = diagnostic.ReadThrottleAdc04();
                            adcTime = clock.ElapsedMilliseconds;
                        }
                        if (options.StoppedThrottle)
                        {
                            // La centralina non aggiorna la farfalla a motore spento: lettura diretta solo da fermi.
                            values.Remove(DirectAdc04Key);
                            if (readThrottle && !stopRequested && values[0x3B] == 0 && values[0x3C] == 0 && values[0xA4] == 0)
                            {
                                try { values[DirectAdc04Key] = diagnostic.ReadThrottleAdc04(); }
                                catch (DiagnosticException)
                                {
                                    readThrottle = false;
                                    Message("Lettura diretta della farfalla non riuscita: disattivata fino al prossimo avvio.");
                                    throw;
                                }
                            }
                        }
                        cycle++;
                        StringBuilder raw = new StringBuilder();
                        foreach (ReadRange range in options.Ranges)
                            for (int i = 0; i < range.Count; i++)
                                raw.Append(',').Append(values[range.Address + i].ToString(CultureInfo.InvariantCulture));
                        string line = Row(clock.ElapsedMilliseconds, session, raw.ToString(), values);
                        int markEnd = Marker;
                        if (options.StoppedThrottle)
                        {
                            byte direct;
                            line += values.TryGetValue(DirectAdc04Key, out direct)
                                ? "," + direct.ToString(CultureInfo.InvariantCulture) + "," + (direct * 0.0196).ToString("0.###", CultureInfo.InvariantCulture)
                                : ",,";
                        }
                        if (options.MapSwitch)
                            line += "," + values[DirectAdc04Key].ToString(CultureInfo.InvariantCulture) + "," +
                                (values[DirectAdc04Key] * 0.0196).ToString("0.###", CultureInfo.InvariantCulture) + "," +
                                rpmTime.ToString(CultureInfo.InvariantCulture) + "," + speedTime.ToString(CultureInfo.InvariantCulture) + "," +
                                adcTime.ToString(CultureInfo.InvariantCulture) + "," + markEnd.ToString(CultureInfo.InvariantCulture);
                        csv.WriteLine(line + "," + (options.MapSwitch ? markStart : markEnd).ToString(CultureInfo.InvariantCulture));
                        csv.Flush();
                        samples++;
                        failures = 0;
                        if (SampleRead != null) SampleRead(values, samples, clock.ElapsedMilliseconds);
                    }
                }
                catch (DiagnosticException e)
                {
                    failures++;
                    Message("Collegamento interrotto: " + e.Message);
                    trace.Save("Collegamento interrotto dopo " + samples + " campioni: " + e.Message);
                    Message("Traccia salvata in " + tracePath);
                    if (options.MapSwitch)
                    {
                        Message("MapSwitch: prova interrotta, nessuna riconnessione automatica.");
                        return 1;
                    }
                    if (e is StreamUnsupportedException) return 1;
                    if (failures > options.Retries)
                    {
                        Message("Troppi tentativi falliti. Controlla quadro acceso, motore fermo e selettore in posizione 2.");
                        return 1;
                    }
                    if (ConnectionLost != null) ConnectionLost();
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
            Message("Salvati " + samples + " campioni in " + path);
            Message("Echi disturbati tollerati: " + echoMismatches + ".");
            return 0;
        }
    }

    private bool Finished(Options options, int samples)
    {
        return stopRequested || (options.Samples > 0 && samples >= options.Samples);
    }

    private static string Header(List<ReadRange> ranges, bool mapSwitch, bool stoppedThrottle)
    {
        StringBuilder header = new StringBuilder("time_ms,session");
        HashSet<int> addresses = new HashSet<int>();
        foreach (ReadRange range in ranges)
        {
            for (int i = 0; i < range.Count; i++)
            {
                if (!addresses.Add(range.Address + i)) throw new ArgumentException("intervalli RAM sovrapposti");
                int address = range.Address + i;
                header.Append(",ram_").Append(address.ToString(address < 0x100 ? "X2" : "X4", CultureInfo.InvariantCulture));
            }
        }
        foreach (Channel channel in Channels) header.Append(',').Append(channel.Name);
        if (mapSwitch) header.Append(",adc04_raw,adc04_v_prg,rpm_time_ms,speed_time_ms,adc04_time_ms,mark_end");
        if (stoppedThrottle) header.Append(",adc04_raw,adc04_v_prg");
        header.Append(",mark");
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
            double value;
            if (TryConvert(values, channel, out value))
                row.Append(value.ToString("0.###", CultureInfo.InvariantCulture));
        }
        return row.ToString();
    }
}

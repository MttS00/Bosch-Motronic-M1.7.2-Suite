// Trasporto stock SW914: solo ACK (09), RAM (01) e lettura diretta ADC04 (08, 04).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Ports;
using System.Text;
using System.Threading;

internal class DiagnosticException : Exception
{
    public DiagnosticException(string message) : base(message) { }
}

internal interface IByteLink : IDisposable
{
    void WriteByte(byte value);
    /// <summary>Restituisce il byte ricevuto oppure -1 allo scadere del tempo.</summary>
    int ReadByte(int timeoutMilliseconds);
    /// <summary>Invia l'indirizzo a 5 baud e scarta i disturbi ricevuti durante l'invio.</summary>
    void SendSlowAddress(byte address, int bitMilliseconds);
    void WaitForBusIdle();
}

internal sealed class SerialLink : IByteLink
{
    private const int BusIdleMilliseconds = 2600;
    private readonly SerialPort port;

    public SerialLink(string portName, bool dtr, bool rts)
    {
        port = new SerialPort(portName, 9600, Parity.None, 8, StopBits.One);
        port.Handshake = Handshake.None;
        port.DtrEnable = dtr;
        port.RtsEnable = rts;
        port.ErrorReceived += delegate(object sender, SerialErrorReceivedEventArgs e)
        {
            // Errori di linea segnalati dal driver (frame, overrun): utili a riconoscere i disturbi.
            lock (lineErrors) lineErrors.Add(e.EventType.ToString());
        };
        port.Open();
    }

    private readonly List<string> lineErrors = new List<string>();

    /// <summary>Restituisce e azzera gli errori di linea raccolti.</summary>
    public string TakeLineErrors()
    {
        lock (lineErrors)
        {
            string text = lineErrors.Count == 0 ? "nessuno" : string.Join(" ", lineErrors.ToArray());
            lineErrors.Clear();
            return text;
        }
    }

    public void WriteByte(byte value)
    {
        port.Write(new byte[] { value }, 0, 1);
    }

    public int ReadByte(int timeoutMilliseconds)
    {
        port.ReadTimeout = timeoutMilliseconds;
        try { return port.ReadByte(); }
        catch (TimeoutException) { return -1; }
    }

    public void SendSlowAddress(byte address, int bitMilliseconds)
    {
        // Bit di start basso, otto bit dal meno significativo, stop alto; BreakState = linea bassa.
        int[] bits = new int[10];
        for (int i = 0; i < 8; i++) bits[i + 1] = (address >> i) & 1;
        bits[9] = 1;
        ThreadPriority previous = Thread.CurrentThread.Priority;
        Thread.CurrentThread.Priority = ThreadPriority.Highest;
        try
        {
            Stopwatch clock = Stopwatch.StartNew();
            for (int i = 0; i < bits.Length; i++)
            {
                port.BreakState = bits[i] == 0;
                // Il bit di stop non viene atteso: la risposta della centralina non va scartata.
                if (i == bits.Length - 1) break;
                WaitUntil(clock, (i + 1) * bitMilliseconds);
            }
            port.DiscardInBuffer();
        }
        finally
        {
            port.BreakState = false;
            Thread.CurrentThread.Priority = previous;
        }
    }

    private static void WaitUntil(Stopwatch clock, long milliseconds)
    {
        while (clock.ElapsedMilliseconds < milliseconds - 2) Thread.Sleep(1);
        while (clock.ElapsedMilliseconds < milliseconds) Thread.SpinWait(50);
    }

    public void WaitForBusIdle()
    {
        Thread.Sleep(BusIdleMilliseconds);
        port.DiscardInBuffer();
    }

    /// <summary>Tiene la linea K bassa per il tempo indicato, per la misura con il multimetro.</summary>
    public void HoldLow(int milliseconds)
    {
        port.BreakState = true;
        try { Thread.Sleep(milliseconds); }
        finally { port.BreakState = false; }
    }

    public void DiscardInput()
    {
        port.DiscardInBuffer();
    }

    public void Dispose()
    {
        port.Dispose();
    }
}

/// <summary>
/// Conserva in memoria gli ultimi byte scambiati e li salva solo dopo un errore,
/// per non scrivere su disco mentre la comunicazione è in corso.
/// </summary>
internal sealed class TraceLink : IByteLink
{
    private const int Capacity = 300;
    private readonly IByteLink inner;
    private readonly string path;
    private readonly Queue<string> events = new Queue<string>();
    private readonly Stopwatch clock = Stopwatch.StartNew();

    public TraceLink(IByteLink inner, string path)
    {
        this.inner = inner;
        this.path = path;
    }

    public void WriteByte(byte value)
    {
        inner.WriteByte(value);
        Add("TX " + value.ToString("X2", CultureInfo.InvariantCulture));
    }

    public int ReadByte(int timeoutMilliseconds)
    {
        int value = inner.ReadByte(timeoutMilliseconds);
        Add(value < 0 ? "RX scaduto" : "RX " + value.ToString("X2", CultureInfo.InvariantCulture));
        return value;
    }

    public void SendSlowAddress(byte address, int bitMilliseconds)
    {
        Add("indirizzo a 5 baud " + address.ToString("X2", CultureInfo.InvariantCulture) + " bit " + bitMilliseconds + " ms");
        inner.SendSlowAddress(address, bitMilliseconds);
        Add("indirizzo inviato");
    }

    public void WaitForBusIdle()
    {
        inner.WaitForBusIdle();
    }

    public void Dispose()
    {
        inner.Dispose();
    }

    /// <summary>Aggiunge al file di traccia il motivo e gli eventi accumulati.</summary>
    public void Save(string reason)
    {
        SerialLink serial = inner as SerialLink;
        StringBuilder text = new StringBuilder();
        text.AppendLine("=== " + DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture) + " " + reason);
        if (serial != null) text.AppendLine("errori di linea: " + serial.TakeLineErrors());
        foreach (string line in events) text.AppendLine(line);
        events.Clear();
        File.AppendAllText(path, text.ToString());
    }

    private void Add(string what)
    {
        if (events.Count >= Capacity) events.Dequeue();
        events.Enqueue(clock.Elapsed.TotalMilliseconds.ToString("0.0", CultureInfo.InvariantCulture) + " " + what);
    }
}

/// <summary>Collegamento testuale su stdin/stdout, usato solo dal collaudo contro il firmware emulato.</summary>
internal sealed class PipeLink : IByteLink
{
    public void WriteByte(byte value)
    {
        Send("W " + value.ToString("X2", CultureInfo.InvariantCulture));
    }

    public int ReadByte(int timeoutMilliseconds)
    {
        Send("R");
        string reply = Receive();
        return reply == "T" ? -1 : int.Parse(reply.Substring(2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
    }

    public void SendSlowAddress(byte address, int bitMilliseconds)
    {
        Send("S " + address.ToString("X2", CultureInfo.InvariantCulture) + " " + bitMilliseconds);
        Receive();
    }

    public void WaitForBusIdle() { }

    public void Dispose() { }

    private static void Send(string line)
    {
        Console.Out.Write(line + "\n");
        Console.Out.Flush();
    }

    private static string Receive()
    {
        string line = Console.In.ReadLine();
        if (line == null) throw new IOException("Collegamento di prova chiuso.");
        return line;
    }
}

internal sealed class StreamUnsupportedException : DiagnosticException
{
    public StreamUnsupportedException() : base("La centralina non risponde a questo profilo veloce: Rapido richiede RC37 o RC38, Battito richiede RC39.") { }
}

internal sealed class DiagnosticSession
{
    public const byte DmeAddress = 0x10;
    // La risposta parte da XDATA B1 e il firmware a motore acceso scrive da C2 in poi:
    // oltre 13 byte il terminatore del blocco viene sovrascritto (visto in auto il 29/12/2026).
    public const int MaximumReadCount = 12;
    private const byte AckTitle = 0x09;
    // Lettura veloce, solo con firmware RC37: una richiesta, poi i valori di seguito senza conferme.
    private const byte StreamTitle = 0x42;
    private const byte ReadRamTitle = 0x01;
    private const byte RamReplyTitle = 0xFE;
    private const byte ReadAdcTitle = 0x08;
    private const byte AdcReplyTitle = 0xFB;
    private const byte IdentificationTitle = 0xF6;
    private const byte BlockEnd = 0x03;
    private const int ByteTimeoutMilliseconds = 500;
    private const int SyncTimeoutMilliseconds = 3000;

    private readonly IByteLink link;
    private readonly bool echo;
    private int counter;

    public DiagnosticSession(IByteLink link, bool echo)
    {
        this.link = link;
        this.echo = echo;
    }

    /// <summary>Wake a 5 baud, sincronizzazione e blocchi di identificazione.</summary>
    public List<byte[]> Connect(int bitMilliseconds)
    {
        counter = 0;
        link.SendSlowAddress(DmeAddress, bitMilliseconds);
        int value = 0;
        // Gli zeri residui del BREAK precedono il byte di sincronizzazione.
        for (int i = 0; i < 4; i++)
        {
            value = link.ReadByte(SyncTimeoutMilliseconds);
            if (value != 0x00) break;
        }
        if (value != 0x55) throw new DiagnosticException("Nessuna sincronizzazione dalla centralina (atteso 55).");
        Expect(0x00, "primo byte chiave");
        Expect(0x81, "secondo byte chiave");
        Write(0x7E);

        List<byte[]> identification = new List<byte[]>();
        while (true)
        {
            byte[] block = ReceiveBlock();
            if (block[2] == AckTitle) return identification;
            if (block[2] != IdentificationTitle || identification.Count >= 8)
                throw new DiagnosticException("Identificazione inattesa dalla centralina.");
            identification.Add(Payload(block));
            SendBlock(AckTitle, new byte[0]);
        }
    }

    /// <summary>
    /// Sola RAM: byte alto 00 (interna), 02 e 05 (esterna, pagine 0 e 3).
    /// Gli altri valori raggiungono porte o periferiche e sono esclusi.
    /// </summary>
    public static bool IsReadable(int address, int count)
    {
        int page = address >> 8;
        return (page == 0x00 || page == 0x02 || page == 0x05) &&
            count >= 1 && count <= MaximumReadCount && (address & 0xFF) + count <= 0x100;
    }

    public byte[] ReadRam(int address, int count)
    {
        if (!IsReadable(address, count))
            throw new ArgumentOutOfRangeException("count", "Intervallo RAM non valido.");
        SendBlock(ReadRamTitle, new byte[] { (byte)count, (byte)(address >> 8), (byte)address });
        byte[] reply = ReceiveBlock();
        if (reply[2] != RamReplyTitle || reply.Length != count + 4)
            throw new DiagnosticException("Risposta di lettura RAM non valida.");
        SendBlock(AckTitle, new byte[0]);
        if (ReceiveBlock()[2] != AckTitle) throw new DiagnosticException("Conferma della centralina mancante.");
        return Payload(reply);
    }

    // Servizio originale, esclusivamente il canale TPS 04: nessun accesso ADC generico.
    public byte ReadThrottleAdc04()
    {
        SendBlock(ReadAdcTitle, new byte[] { 0x04 });
        byte[] reply = ReceiveBlock();
        if (reply.Length != 6 || reply[2] != AdcReplyTitle || reply[3] != 0)
            throw new DiagnosticException("Risposta ADC04 non valida (attesi FB, 00 e un byte).");
        SendBlock(AckTitle, new byte[0]);
        byte[] ack = ReceiveBlock();
        if (ack.Length != 4 || ack[2] != AckTitle)
            throw new DiagnosticException("Conferma ADC04 non valida.");
        return reply[4];
    }

    /// <summary>Valori nell'ordine della tabella RC37: lunghezza, dati, complemento della somma.</summary>
    public byte[] ReadStream(int count)
    {
        SendBlock(StreamTitle, new byte[0]);
        // La centralina originale risponde con un blocco di rifiuto, riconoscibile dalla lunghezza.
        if (Read("risposta veloce") != count) throw new StreamUnsupportedException();
        byte[] data = new byte[count];
        int sum = 0;
        for (int i = 0; i < count; i++)
        {
            data[i] = (byte)Read("valore della lettura veloce");
            sum += data[i];
        }
        if (Read("somma di controllo") != (~sum & 0xFF)) throw new DiagnosticException("Somma di controllo della lettura veloce errata.");
        return data;
    }

    private static byte[] Payload(byte[] block)
    {
        byte[] data = new byte[block.Length - 4];
        Array.Copy(block, 3, data, 0, data.Length);
        return data;
    }

    private void SendBlock(byte title, byte[] data)
    {
        // Vincolo di sola lettura: nessun altro servizio può uscire da questo programma.
        bool allowed = (title == AckTitle && data.Length == 0) ||
            (title == ReadRamTitle && data.Length == 3 && IsReadable((data[1] << 8) | data[2], data[0])) ||
            (title == StreamTitle && data.Length == 0) ||
            (title == ReadAdcTitle && data.Length == 1 && data[0] == 0x04);
        if (!allowed) throw new InvalidOperationException("Servizio non consentito.");
        counter = (counter + 1) & 0xFF;
        byte[] block = new byte[data.Length + 4];
        block[0] = (byte)(data.Length + 3);
        block[1] = (byte)counter;
        block[2] = title;
        Array.Copy(data, 0, block, 3, data.Length);
        block[block.Length - 1] = BlockEnd;
        for (int i = 0; i < block.Length; i++)
        {
            Write(block[i]);
            if (i < block.Length - 1) Expect((byte)(block[i] ^ 0xFF), "complemento");
        }
    }

    private byte[] ReceiveBlock()
    {
        int length = Read("lunghezza del blocco");
        if (length < 3 || length > 19) throw new DiagnosticException("Lunghezza del blocco non valida.");
        byte[] block = new byte[length + 1];
        block[0] = (byte)length;
        for (int i = 1; i <= length; i++)
        {
            Write((byte)(block[i - 1] ^ 0xFF));
            block[i] = (byte)Read("byte del blocco");
        }
        counter = (counter + 1) & 0xFF;
        if (block[1] != counter) throw new DiagnosticException("Contatore dei blocchi non allineato.");
        if (block[length] != BlockEnd) throw new DiagnosticException("Terminatore del blocco mancante.");
        return block;
    }

    /// <summary>Numero di echi arrivati diversi dal byte inviato e tollerati.</summary>
    public int EchoMismatches { get; private set; }

    private void Write(byte value)
    {
        link.WriteByte(value);
        // Un disturbo può alterare solo ciò che rilegge il cavo: decide la risposta della centralina,
        // che conferma ogni byte con il complemento e ogni blocco con il contatore.
        if (echo && Read("eco locale") != value) EchoMismatches++;
    }

    private int Read(string what)
    {
        int value = link.ReadByte(ByteTimeoutMilliseconds);
        if (value < 0) throw new DiagnosticException("Tempo scaduto in attesa di: " + what + ".");
        return value;
    }

    private void Expect(byte expected, string what)
    {
        if (Read(what) != expected) throw new DiagnosticException("Valore inatteso per: " + what + ".");
    }
}

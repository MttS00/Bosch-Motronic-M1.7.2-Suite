// Trasporto e protocollo diagnostico stock SW914 su K-Line. Invia solo ACK (09) e lettura RAM (01).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Ports;
using System.Threading;

internal sealed class DiagnosticException : Exception
{
    public DiagnosticException(string message) : base(message) { }
}

internal interface IByteLink : IDisposable
{
    void WriteByte(byte value);
    /// <summary>Restituisce il byte ricevuto oppure -1 allo scadere del tempo.</summary>
    int ReadByte(int timeoutMilliseconds);
    /// <summary>Invia l'indirizzo a 5 baud e scarta i disturbi ricevuti durante l'invio.</summary>
    void SendSlowAddress(byte address);
    void WaitForBusIdle();
}

internal sealed class SerialLink : IByteLink
{
    private const int SlowBitMilliseconds = 200;
    private const int BusIdleMilliseconds = 2600;
    private readonly SerialPort port;

    public SerialLink(string portName, bool dtr, bool rts)
    {
        port = new SerialPort(portName, 9600, Parity.None, 8, StopBits.One);
        port.Handshake = Handshake.None;
        port.DtrEnable = dtr;
        port.RtsEnable = rts;
        port.Open();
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

    public void SendSlowAddress(byte address)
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
                WaitUntil(clock, (i + 1) * SlowBitMilliseconds);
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

    public void SendSlowAddress(byte address)
    {
        Send("S " + address.ToString("X2", CultureInfo.InvariantCulture));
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

internal sealed class DiagnosticSession
{
    public const byte DmeAddress = 0x10;
    public const int MaximumReadCount = 16;
    private const byte AckTitle = 0x09;
    private const byte ReadRamTitle = 0x01;
    private const byte RamReplyTitle = 0xFE;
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
    public List<byte[]> Connect()
    {
        counter = 0;
        link.SendSlowAddress(DmeAddress);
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

    public byte[] ReadRam(byte address, int count)
    {
        if (count < 1 || count > MaximumReadCount || address + count > 0x100)
            throw new ArgumentOutOfRangeException("count", "Intervallo RAM non valido.");
        SendBlock(ReadRamTitle, new byte[] { (byte)count, 0x00, address });
        byte[] reply = ReceiveBlock();
        if (reply[2] != RamReplyTitle || reply.Length != count + 4)
            throw new DiagnosticException("Risposta di lettura RAM non valida.");
        SendBlock(AckTitle, new byte[0]);
        if (ReceiveBlock()[2] != AckTitle) throw new DiagnosticException("Conferma della centralina mancante.");
        return Payload(reply);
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
        if (title != AckTitle && title != ReadRamTitle) throw new InvalidOperationException("Servizio non consentito.");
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

    private void Write(byte value)
    {
        link.WriteByte(value);
        if (echo && Read("eco locale") != value) throw new DiagnosticException("Eco locale diverso dal byte inviato.");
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

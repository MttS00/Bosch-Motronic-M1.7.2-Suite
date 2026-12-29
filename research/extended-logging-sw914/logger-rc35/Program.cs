// Logger K-Line di sola lettura per SW914, riga di comando: loopback, log e pipe (collaudo).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;

internal static class Program
{
    private static int Main(string[] args)
    {
        try
        {
            Options options = LogEngine.Parse(args);
            if (options.Command == "loopback") return Loopback(options);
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
            Console.Error.WriteLine("     SW914-KLine-Logger log COMx [--out file.csv] [--samples N] [--profile fast|complete|dump|mapswitch|stream|knock] [--read AA:NN] [--retries N] [--no-echo] [--dtr] [--rts]");
            return 2;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine("Errore: " + e.Message);
            return 1;
        }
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
        LogEngine engine = new LogEngine();
        engine.Message = console.WriteLine;
        if (!pipe)
        {
            engine.SessionStarted = delegate { console.WriteLine(">>> Porta ORA il selettore del cavo in posizione 1 (verso K). Ctrl+C per terminare."); };
            engine.ConnectionLost = delegate { console.WriteLine(">>> Rimetti il selettore in posizione 2: nuovo tentativo tra pochi secondi."); };
            engine.SampleRead = delegate(Dictionary<int, byte> values, int samples, long milliseconds)
            {
                if (samples % 25 == 0)
                    console.WriteLine(samples + " campioni, " +
                        (samples * 1000.0 / milliseconds).ToString("0.0", CultureInfo.CurrentCulture) + " al secondo.");
            };
        }
        Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e)
        {
            e.Cancel = true;
            engine.RequestStop();
        };
        return engine.Run(link, options);
    }
}

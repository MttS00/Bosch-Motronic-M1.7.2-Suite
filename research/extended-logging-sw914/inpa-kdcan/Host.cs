// Sonda: EdiabasLib con funzioni di interfaccia proprie; il cavo è simulato su stdin/stdout.
using System;
using System.IO;
using System.Linq;
using System.Reflection;
using EdiabasLib;
static class Host
{
    static EdInterfaceObd obd;
    static string Ask(string line) { Console.Out.WriteLine(line); Console.Out.Flush(); return Console.In.ReadLine() ?? "NONE"; }
    static string Hex(byte[] data, int length) { return BitConverter.ToString(data, 0, length).Replace("-", ""); }
    static bool Receive(byte[] buffer, int offset, int length, int timeout)
    {
        string reply = Ask("RX " + length + " " + timeout);
        if (reply.Length != length * 2) return false;
        for (int i = 0; i < length; i++) buffer[offset + i] = Convert.ToByte(reply.Substring(i * 2, 2), 16);
        return true;
    }
    static int Main(string[] args)
    {
        obd = new EdInterfaceObd();
        obd.ComPort = "COM99";
        obd.InterfaceConnectFunc = (port, p) => true;
        obd.InterfaceDisconnectFunc = () => true;
        obd.InterfaceSetConfigFunc = (protocol, baud, bits, parity, bitBang) => { Ask("CFG " + baud + " " + bits + " " + parity); return EdInterfaceObd.InterfaceErrorResult.NoError; };
        obd.InterfaceSetDtrFunc = v => { Ask("DTR " + (v ? 1 : 0)); return true; };
        obd.InterfaceSetRtsFunc = v => { Ask("RTS " + (v ? 1 : 0)); return true; };
        obd.InterfaceGetDsrFunc = (out bool v) => { v = true; return true; };
        obd.InterfaceSetBreakFunc = v => { Ask("BRK " + (v ? 1 : 0)); return true; };
        obd.InterfaceSetInterByteTimeFunc = t => true;
        obd.InterfaceSetCanIdsFunc = (a, b, c) => true;
        obd.InterfacePurgeInBufferFunc = () => { Ask("PURGE"); return true; };
        // Il cavo restituisce l'eco: la si legge e scarta qui, e alla libreria si dichiara "senza eco".
        obd.InterfaceAdapterEchoFunc = () => Environment.GetEnvironmentVariable("ECHO") == "1";
        obd.InterfaceHasPreciseTimeoutFunc = () => false;
        obd.InterfaceHasAutoBaudRateFunc = () => false;
        obd.InterfaceHasAutoKwp1281Func = () => false;
        obd.InterfaceHasIgnitionStatusFunc = () => false;
        obd.InterfaceSendDataFunc = (data, length, setDtr, correction) =>
        {
            Ask("TX " + Hex(data, length));
            if (Environment.GetEnvironmentVariable("ECHO") == "1") return true;
            byte[] echo = new byte[length];
            if (!Receive(echo, 0, length, 100)) return false;
            return echo.SequenceEqual(data.Take(length));
        };
        obd.InterfaceReceiveDataFunc = (buffer, offset, length, timeout, telEnd, log) => Receive(buffer, offset, length, timeout);
        obd.InterfaceSendPulseFunc = (bits, length, width, setDtr, bothLines, keyDelay) => { Ask("PULSE " + bits + " " + length + " " + width + " " + (bothLines ? 1 : 0)); return true; };

        using (EdiabasNet ediabas = new EdiabasNet())
        {
            ediabas.EdInterfaceClass = obd;
            ediabas.SetConfigProperty("EcuPath", args[0]);
            ediabas.SetConfigProperty("IfhTrace", "0");
            foreach (string job in args.Skip(2))
            {
                try
                {
                    if (job == args[2]) ediabas.ResolveSgbdFile(args[1]);
                    string[] parts = job.Split(':');
                    ediabas.ArgString = parts.Length > 1 ? parts[1] : "";
                    ediabas.ExecuteJob(parts[0]);
                    foreach (var set in ediabas.ResultSets)
                        foreach (var item in set.Values)
                        {
                            var bytes = item.OpData as byte[];
                            Console.Error.WriteLine(parts[0] + " " + item.Name + " = " + (bytes != null ? Hex(bytes, bytes.Length) : Convert.ToString(item.OpData)));
                        }
                }
                catch (Exception error) { Console.Error.WriteLine(job + " ERRORE " + error.Message); }
                var field = typeof(EdInterfaceObd).GetField("CommParameterProtected", BindingFlags.NonPublic | BindingFlags.Instance);
                var values = field == null ? null : field.GetValue(obd) as uint[];
                if (values != null) Console.Error.WriteLine("parametri: " + string.Join(" ", values.Select(v => v.ToString("X")).ToArray()));
            }
        }
        return 0;
    }
}

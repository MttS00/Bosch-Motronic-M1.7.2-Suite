using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using Microsoft.VisualBasic.FileIO;

internal struct Sample
{
    internal double Seconds;
    internal double? Value;
    internal string Quality;
}

internal sealed class Signal
{
    internal readonly List<Sample> Samples = new List<Sample>();
    internal string Key;
    internal string Label;
    internal string Unit;
    internal bool Unverified;
    internal int Good;

    internal int LowerBound(double seconds)
    {
        int left = 0, right = Samples.Count;
        while (left < right)
        {
            int middle = left + (right - left) / 2;
            if (Samples[middle].Seconds < seconds) left = middle + 1;
            else right = middle;
        }
        return left;
    }
}

internal sealed class LogData
{
    private static readonly CultureInfo Invariant = CultureInfo.InvariantCulture;
    internal readonly List<Signal> Signals = new List<Signal>();
    internal readonly Dictionary<string, string> Identity = new Dictionary<string, string>();
    internal double Duration;
    internal int Valid;
    internal int IgnoredRows;
    internal bool Demo;
    internal string Path;

    internal static LogData Read(string path)
    {
        LogData log = new LogData { Path = path };
        Dictionary<string, Signal> byKey = new Dictionary<string, Signal>(StringComparer.OrdinalIgnoreCase);
        using (FileStream stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        using (TextFieldParser csv = new TextFieldParser(stream))
        {
            csv.TextFieldType = FieldType.Delimited;
            csv.SetDelimiters(";");
            csv.HasFieldsEnclosedInQuotes = true;
            csv.TrimWhiteSpace = false;
            string[] header = csv.ReadFields();
            if (header == null) throw new InvalidDataException("Il CSV è vuoto.");
            int mode = Find(header, "mode"), elapsed = Find(header, "elapsed_ms"), job = Find(header, "job");
            int key = Find(header, "result"), value = Find(header, "value_ediabas"), unit = Find(header, "unit");
            int status = Find(header, "job_status"), quality = Find(header, "quality");
            int required = Math.Max(Math.Max(mode, elapsed), Math.Max(job, Math.Max(key, value)));
            required = Math.Max(required, Math.Max(unit, Math.Max(status, quality)));

            while (!csv.EndOfData)
            {
                string[] row;
                try { row = csv.ReadFields(); }
                catch (MalformedLineException) { log.IgnoredRows++; continue; }

                long milliseconds;
                if (row == null || row.Length <= required ||
                    !Int64.TryParse(row[elapsed], NumberStyles.Integer, Invariant, out milliseconds) || milliseconds < 0 ||
                    String.IsNullOrEmpty(row[key]))
                {
                    log.IgnoredRows++;
                    continue;
                }
                if (row[mode] == "DEMO") log.Demo = true;
                if (row[job] == "IDENT")
                {
                    if (row[status] == "OKAY") log.Identity[row[key]] = row[value];
                    continue;
                }

                Signal signal;
                if (!byKey.TryGetValue(row[key], out signal))
                {
                    signal = new Signal { Key = row[key], Label = SignalNames.Get(row[key]) };
                    byKey.Add(row[key], signal);
                    log.Signals.Add(signal);
                }
                if (!String.IsNullOrWhiteSpace(row[unit])) signal.Unit = row[unit];
                double number;
                double? sample = null;
                if (row[status] == "OKAY" && row[quality] != "NO_RESULT" && row[quality] != "JOB_ERROR" &&
                    Double.TryParse(row[value], NumberStyles.Float, Invariant, out number) &&
                    !Double.IsNaN(number) && !Double.IsInfinity(number))
                {
                    sample = number;
                    signal.Good++;
                    log.Valid++;
                }

                if (row[quality] == "UNVERIFIED_VOLTAGE") signal.Unverified = true;
                signal.Samples.Add(new Sample { Seconds = milliseconds / 1000.0, Value = sample, Quality = row[quality] });
                log.Duration = Math.Max(log.Duration, milliseconds / 1000.0);
            }
        }

        if (log.Signals.Count == 0) throw new InvalidDataException("Il CSV non contiene letture da visualizzare.");
        foreach (Signal signal in log.Signals)
            signal.Samples.Sort(delegate(Sample a, Sample b) { return a.Seconds.CompareTo(b.Seconds); });
        return log;
    }

    private static int Find(string[] header, string name)
    {
        int index = Array.IndexOf(header, name);
        if (index < 0) throw new InvalidDataException("CSV incompatibile. Colonna mancante: " + name);
        return index;
    }
}

internal static class SignalNames
{
    private static readonly Dictionary<string, string> Names = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
        {"STATUS_MOTORDREHZAHL_WERT", "Regime motore"},
        {"STATUS_MOTORTEMPERATUR_WERT", "Temperatura liquido"},
        {"STATUS_AN_LUFTTEMPERATUR_WERT", "Temperatura aria aspirata"},
        {"STATUS_UBATT_WERT", "Tensione batteria"},
        {"STATUS_ZUENDWINKEL_WERT", "Anticipo accensione"},
        {"STATUS_LAST_WERT", "Carico motore"},
        {"STATUS_GESCHWINDIGKEIT_WERT", "Velocità veicolo"},
        {"STATUS_DKP_WERT", "Angolo farfalla"},
        {"STATUS_DKP_VOLT_WERT", "Tensione farfalla"},
        {"STATUS_LMM_WERT", "Portata aria"},
        {"STATUS_LMM_VOLT_WERT", "Tensione misuratore aria"},
        {"STATUS_L_SONDE_WERT", "Tensione sonda lambda"},
        {"STATUS_INT_WERT", "Integratore lambda"},
        {"STATUS_ADD_WERT", "Adattamento additivo"},
        {"STATUS_MUL_WERT", "Adattamento moltiplicativo"},
        {"STATUS_TEV_WERT", "Adattamento spurgo serbatoio"},
        {"STATUS_LL_LUFTBEDARF_WERT", "Richiesta aria al minimo"},
        {"STATUS_VL_EIN", "Pieno carico"},
        {"STATUS_LL_EIN", "Minimo"},
        {"STATUS_DWA_EIN", "Antifurto"},
        {"STATUS_WK_EIN", "Convertitore WK"},
        {"STATUS_FS_EIN", "Posizione cambio"},
        {"STATUS_KO_EIN", "Compressore A/C"},
        {"STATUS_AC_EIN", "Richiesta A/C"},
        {"STATUS_GE_EIN", "Intervento cambio"},
        {"STATUS_LAMBDAREGELUNG_1_EIN", "Regolazione lambda"},
        {"STATUS_SONDENHEIZUNG_EIN", "Riscaldatore lambda"}
    };

    internal static string Get(string key)
    {
        string label;
        return Names.TryGetValue(key, out label) ? label : key;
    }
}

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
        // I file del logger K-Line usano la virgola e hanno una colonna per canale.
        if (IsKLine(path)) return ReadKLine(path);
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
            if (header == null) throw new InvalidDataException("The CSV is empty.");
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

        if (log.Signals.Count == 0) throw new InvalidDataException("The CSV contains no readings to display.");
        foreach (Signal signal in log.Signals)
            signal.Samples.Sort(delegate(Sample a, Sample b) { return a.Seconds.CompareTo(b.Seconds); });
        return log;
    }

    // Etichetta e unità dei canali convertiti dal logger K-Line.
    private static readonly Dictionary<string, string[]> KLineChannels = new Dictionary<string, string[]> {
        {"rpm_wide", new[] { "Giri motore", "rpm" }},
        {"rpm_prg", new[] { "Giri motore (fino a 2550)", "rpm" }},
        {"battery_v", new[] { "Batteria", "V" }},
        {"battery_v_prg", new[] { "Batteria (scala errata)", "V" }},
        {"coolant_c_prg", new[] { "Temperatura acqua", "°C" }},
        {"intake_c_prg", new[] { "Temperatura aria aspirata", "°C" }},
        {"load_ms_prg", new[] { "Carico", "ms" }},
        {"ignition_deg_prg", new[] { "Anticipo", "°" }},
        {"throttle_v_prg", new[] { "Farfalla", "V" }},
        {"lambda_v_prg", new[] { "Sonda lambda", "V" }},
        {"injection_ms_est", new[] { "Iniezione (stima)", "ms" }},
        {"fuel_trim_pct_est", new[] { "Correzione lambda (stima)", "%" }},
        {"lmm_v_prg", new[] { "Debimetro", "V" }},
        {"airflow_kgh_prg", new[] { "Portata d'aria", "kg/h" }},
        {"speed_kmh_prg", new[] { "Velocità", "km/h" }},
        {"lambda_int_prg", new[] { "Correzione lambda", "" }},
        {"adapt_add_prg", new[] { "Adattamento additivo", "" }},
        {"adapt_mul_prg", new[] { "Adattamento moltiplicativo", "" }},
        {"purge_adapt_prg", new[] { "Adattamento sfiato serbatoio", "" }},
        {"idle_air_kgh_prg", new[] { "Aria richiesta al minimo", "kg/h" }},
        {"mark", new[] { "Passo di prova", "" }}
    };

    private static bool IsKLine(string path)
    {
        using (FileStream stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        using (StreamReader reader = new StreamReader(stream))
        {
            string first = reader.ReadLine();
            return first != null && first.StartsWith("time_ms,session", StringComparison.Ordinal);
        }
    }

    private static LogData ReadKLine(string path)
    {
        LogData log = new LogData { Path = path };
        using (FileStream stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        using (StreamReader reader = new StreamReader(stream))
        {
            string[] header = reader.ReadLine().Split(',');
            Signal[] columns = new Signal[header.Length];
            for (int i = 2; i < header.Length; i++)
            {
                string[] known;
                Signal signal = new Signal { Key = header[i], Label = header[i] };
                if (KLineChannels.TryGetValue(header[i], out known))
                {
                    signal.Label = known[0];
                    signal.Unit = known[1];
                    signal.Unverified = header[i].EndsWith("_prg", StringComparison.Ordinal) ||
                        header[i].EndsWith("_est", StringComparison.Ordinal);
                }
                else if (header[i].StartsWith("ram_", StringComparison.Ordinal))
                    signal.Label = "RAM " + header[i].Substring(4) + " (grezzo)";
                columns[i] = signal;
            }

            string line, session = null;
            double previous = 0;
            while ((line = reader.ReadLine()) != null)
            {
                string[] row = line.Split(',');
                long milliseconds;
                // Una riga incompleta capita se il file è ancora in scrittura.
                if (row.Length != header.Length ||
                    !Int64.TryParse(row[0], NumberStyles.Integer, Invariant, out milliseconds) || milliseconds < 0)
                {
                    log.IgnoredRows++;
                    continue;
                }
                double seconds = milliseconds / 1000.0;
                // Tra due sessioni non ci sono dati: il grafico deve mostrare un'interruzione.
                bool gap = session != null && session != row[1];
                session = row[1];
                for (int i = 2; i < row.Length; i++)
                {
                    if (gap)
                        columns[i].Samples.Add(new Sample { Seconds = (previous + seconds) / 2, Value = null, Quality = "INTERRUZIONE" });
                    double number;
                    double? sample = null;
                    if (Double.TryParse(row[i], NumberStyles.Float, Invariant, out number))
                    {
                        sample = number;
                        columns[i].Good++;
                        log.Valid++;
                    }
                    columns[i].Samples.Add(new Sample { Seconds = seconds, Value = sample, Quality = "OK" });
                }
                previous = seconds;
                log.Duration = Math.Max(log.Duration, seconds);
            }

            // Prima i canali convertiti, poi i byte grezzi.
            for (int i = 2; i < header.Length; i++)
                if (!header[i].StartsWith("ram_", StringComparison.Ordinal)) log.Signals.Add(columns[i]);
            for (int i = 2; i < header.Length; i++)
                if (header[i].StartsWith("ram_", StringComparison.Ordinal)) log.Signals.Add(columns[i]);
        }
        if (log.Valid == 0) throw new InvalidDataException("Il file non contiene letture da mostrare.");
        return log;
    }

    private static int Find(string[] header, string name)
    {
        int index = Array.IndexOf(header, name);
        if (index < 0) throw new InvalidDataException("Incompatible CSV. Missing column: " + name);
        return index;
    }
}

internal static class SignalNames
{
    private static readonly Dictionary<string, string> Names = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
        {"STATUS_MOTORDREHZAHL_WERT", "Engine speed"},
        {"STATUS_MOTORTEMPERATUR_WERT", "Coolant temperature"},
        {"STATUS_AN_LUFTTEMPERATUR_WERT", "Intake air temperature"},
        {"STATUS_UBATT_WERT", "Battery voltage"},
        {"STATUS_ZUENDWINKEL_WERT", "Ignition advance"},
        {"STATUS_LAST_WERT", "Engine load"},
        {"STATUS_GESCHWINDIGKEIT_WERT", "Vehicle speed"},
        {"STATUS_DKP_WERT", "Throttle angle"},
        {"STATUS_DKP_VOLT_WERT", "Throttle voltage"},
        {"STATUS_LMM_WERT", "Airflow"},
        {"STATUS_LMM_VOLT_WERT", "Airflow meter voltage"},
        {"STATUS_L_SONDE_WERT", "Oxygen sensor voltage"},
        {"STATUS_INT_WERT", "Oxygen sensor integrator"},
        {"STATUS_ADD_WERT", "Additive adaptation"},
        {"STATUS_MUL_WERT", "Multiplicative adaptation"},
        {"STATUS_TEV_WERT", "Purge adaptation"},
        {"STATUS_LL_LUFTBEDARF_WERT", "Idle air demand"},
        {"STATUS_VL_EIN", "Full load"},
        {"STATUS_LL_EIN", "Idle"},
        {"STATUS_DWA_EIN", "Immobilizer"},
        {"STATUS_WK_EIN", "Torque converter lockup"},
        {"STATUS_FS_EIN", "Gear position"},
        {"STATUS_KO_EIN", "A/C compressor"},
        {"STATUS_AC_EIN", "A/C request"},
        {"STATUS_GE_EIN", "Transmission intervention"},
        {"STATUS_LAMBDAREGELUNG_1_EIN", "Closed-loop oxygen control"},
        {"STATUS_SONDENHEIZUNG_EIN", "Oxygen sensor heater"}
    };

    internal static string Get(string key)
    {
        string label;
        return Names.TryGetValue(key, out label) ? label : key;
    }
}

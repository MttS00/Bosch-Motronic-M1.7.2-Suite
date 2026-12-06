using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

// Captures the exact buffers logged around XSEND by the hash-locked wrapper.
// These are diagnostic VM buffers, not a logic-analyzer recording of the wire.
internal sealed class RawSample
{
    internal string Status = "NOT_AVAILABLE";
    internal string RequestHex;
    internal string ResponseHex;
    internal byte[] Response;
    internal string TraceFile;
    internal long TraceStart;
    internal long TraceEnd;
}

internal sealed class RawField
{
    internal string Value;
    internal string Hex;
    internal string Bytes;
    internal string Payload;
    internal string Source;
    internal string Address;
    internal string Order;
    internal string Mask;
    internal string Bit;
    internal string Status;
}

internal sealed class RawProfile
{
    internal readonly string Source;
    internal readonly int Address;
    internal readonly string Order;
    internal readonly byte[] Request;

    private RawProfile(string source, int address, string order)
    {
        Source = source; Address = address; Order = order;
        Request = source == "ADC" ? new byte[] {4, 0, 8, (byte)address} :
            new byte[] {6, 0, 1, (byte)(source == "DIGITAL" ? 10 : 2), (byte)(address >> 8), (byte)address};
    }

    internal static RawProfile For(string job)
    {
        switch (job)
        {
            case "STATUS_MOTORDREHZAHL": return new RawProfile("RAM", 0x003C, "--");
            case "STATUS_MOTORTEMPERATUR": return new RawProfile("RAM", 0x0038, "--");
            case "STATUS_AN_LUFTTEMPERATUR": return new RawProfile("RAM", 0x0037, "--");
            case "STATUS_UBATT": return new RawProfile("RAM", 0x0036, "--");
            case "STATUS_ZUENDWINKEL": return new RawProfile("RAM", 0x0050, "--");
            case "STATUS_LAST": return new RawProfile("RAM", 0x0040, "--");
            case "STATUS_GESCHWINDIGKEIT": return new RawProfile("RAM", 0x00A4, "--");
            case "STATUS_DKP": return new RawProfile("RAM", 0x0036, "--");
            case "STATUS_DKP_VOLT": return new RawProfile("ADC", 0x0004, "HL");
            case "STATUS_LMM": return new RawProfile("RAM", 0x00B3, "--");
            case "STATUS_LMM_VOLT": return new RawProfile("ADC", 0x0000, "HL");
            case "STATUS_L_SONDE": return new RawProfile("ADC", 0x0005, "HL");
            case "STATUS_INT": return new RawProfile("RAM", 0x0211, "--");
            case "STATUS_ADD": return new RawProfile("RAM", 0x0207, "--");
            case "STATUS_MUL": return new RawProfile("RAM", 0x0201, "--");
            case "STATUS_TEV": return new RawProfile("RAM", 0x0262, "--");
            case "STATUS_LL_LUFTBEDARF": return new RawProfile("RAM", 0x0248, "--");
            case "STATUS_DIGITAL": return new RawProfile("DIGITAL", 0x0020, "BITS");
            default: return null;
        }
    }
}

internal static class RawDecoder
{
    private static readonly Regex Exchange = new Regex(
        @"^<[0-9A-Fa-f]{8}:\s+xsend\s+S[0-9A-Fa-f]+:\s*\{(?<rx>[^}]*)\},\s*(?:S[0-9A-Fa-f]+:\s*|#)\{(?<tx>[^}]*)\}\s*$",
        RegexOptions.Multiline);
    private static readonly Regex ByteToken = new Regex(@"\A\$([0-9A-Fa-f]{1,2})\.B\z");

    internal static string Hex(byte[] data)
    {
        return data == null ? null : BitConverter.ToString(data).Replace('-', ' ');
    }

    private static byte[] ParseBytes(string text)
    {
        List<byte> bytes = new List<byte>();
        if (String.IsNullOrEmpty(text.Trim())) return bytes.ToArray();
        foreach (string token in text.Split(','))
        {
            Match m = ByteToken.Match(token.Trim());
            if (!m.Success) return null;
            bytes.Add(Byte.Parse(m.Groups[1].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture));
        }
        return bytes.ToArray();
    }

    private static bool Equal(byte[] a, byte[] b)
    {
        if (a == null || b == null || a.Length != b.Length) return false;
        for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
        return true;
    }

    internal static RawSample Parse(string text, string job, string jobStatus)
    {
        RawSample sample = new RawSample();
        RawProfile profile = RawProfile.For(job);
        if (profile == null) { sample.Status = "NOT_APPLICABLE"; return sample; }
        int count = 0;
        foreach (Match match in Exchange.Matches(text))
        {
            byte[] request = ParseBytes(match.Groups["tx"].Value);
            if (!Equal(request, profile.Request)) continue;
            count++;
            sample.RequestHex = Hex(request);
            sample.Response = ParseBytes(match.Groups["rx"].Value);
            sample.ResponseHex = Hex(sample.Response);
        }
        if (count != 1)
        {
            sample.Response = null; sample.ResponseHex = null; sample.RequestHex = null;
            sample.Status = count == 0 ? "NO_MATCHING_RESPONSE" : "AMBIGUOUS_RESPONSES";
            return sample;
        }
        if (sample.Response == null) sample.Status = "UNSUPPORTED_TRACE_FORMAT";
        else if (jobStatus != "OKAY") sample.Status = "JOB_ERROR_RESPONSE";
        else if (sample.Response.Length < 4) sample.Status = "SHORT_RESPONSE";
        else if (profile.Source == "DIGITAL" ? sample.Response[2] != 0xFE :
            sample.Response[2] != 0xFB && sample.Response[2] != 0xFD && sample.Response[2] != 0xFE)
            sample.Status = "UNEXPECTED_RESPONSE_CODE";
        else sample.Status = "CAPTURED";
        return sample;
    }

    internal static RawField Field(string job, string name, RawSample sample)
    {
        RawField field = new RawField { Status = sample == null ? "NOT_AVAILABLE" : sample.Status };
        RawProfile profile = RawProfile.For(job);
        if (profile == null) return field;
        field.Source = profile.Source;
        field.Address = "0x" + profile.Address.ToString("X4", CultureInfo.InvariantCulture);
        field.Order = profile.Order;
        if (sample == null || sample.Status != "CAPTURED" || sample.Response == null) return field;
        byte[] response = sample.Response;
        if (response.Length > 3)
        {
            byte[] payload = new byte[response.Length - 3];
            Buffer.BlockCopy(response, 3, payload, 0, payload.Length);
            field.Payload = Hex(payload);
        }
        int value;
        if (profile.Source == "DIGITAL")
        {
            int index, mask;
            switch (name)
            {
                case "STATUS_VL_EIN": index = 8; mask = 0x10; break;
                case "STATUS_LL_EIN": index = 8; mask = 0x20; break;
                case "STATUS_DWA_EIN": index = 0; mask = 0x01; break;
                case "STATUS_WK_EIN": index = 0; mask = 0x04; break;
                case "STATUS_FS_EIN": index = 0; mask = 0x10; break;
                case "STATUS_KO_EIN": index = 0; mask = 0x80; break;
                case "STATUS_AC_EIN": index = 0; mask = 0x40; break;
                case "STATUS_GE_EIN": index = 1; mask = 0x02; break;
                case "STATUS_LAMBDAREGELUNG_1_EIN": index = 9; mask = 0x20; break;
                case "STATUS_SONDENHEIZUNG_EIN": index = 2; mask = 0x04; break;
                default: field.Status = "UNKNOWN_FIELD"; return field;
            }
            field.Address = "0x" + (profile.Address + index).ToString("X4", CultureInfo.InvariantCulture);
            field.Mask = "0x" + mask.ToString("X2", CultureInfo.InvariantCulture);
            if (response.Length < 13) { field.Status = "SHORT_RESPONSE"; return field; }
            value = response[3 + index];
            field.Bit = (value & mask) == mask ? "1" : "0";
            field.Bytes = value.ToString("X2", CultureInfo.InvariantCulture);
        }
        else if (profile.Order == "HL")
        {
            if (response.Length < 5) { field.Status = "SHORT_RESPONSE"; return field; }
            value = response[3] * 256 + response[4];
            field.Bytes = Hex(new[] { response[3], response[4] });
        }
        else
        {
            value = response[3];
            field.Bytes = value.ToString("X2", CultureInfo.InvariantCulture);
        }
        field.Value = value.ToString(CultureInfo.InvariantCulture);
        field.Hex = "0x" + value.ToString(profile.Order == "HL" ? "X4" : "X2", CultureInfo.InvariantCulture);
        return field;
    }
}

internal sealed class RawTraceReader
{
    internal readonly string PathName;
    internal RawTraceReader(string path) { PathName = path; }
    internal long Position()
    {
        return File.Exists(PathName) ? new FileInfo(PathName).Length : 0;
    }
    internal RawSample Capture(long start, string job, string status)
    {
        try
        {
            if (!File.Exists(PathName)) return new RawSample { Status = "TRACE_MISSING", TraceFile = PathName, TraceStart = start };
            using (FileStream f = new FileStream(PathName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                long end = f.Length;
                if (start > end) return new RawSample { Status = "TRACE_TRUNCATED", TraceFile = PathName, TraceStart = start, TraceEnd = end };
                if (end - start > 8 * 1024 * 1024) return new RawSample { Status = "TRACE_WINDOW_TOO_LARGE", TraceFile = PathName, TraceStart = start, TraceEnd = end };
                byte[] bytes = new byte[(int)(end - start)];
                f.Position = start;
                int done = 0;
                while (done < bytes.Length)
                {
                    int n = f.Read(bytes, done, bytes.Length - done);
                    if (n == 0) throw new EndOfStreamException();
                    done += n;
                }
                RawSample sample = RawDecoder.Parse(Encoding.UTF8.GetString(bytes), job, status);
                sample.TraceFile = PathName; sample.TraceStart = start; sample.TraceEnd = end;
                return sample;
            }
        }
        catch (IOException) { return new RawSample { Status = "TRACE_IO_ERROR", TraceFile = PathName, TraceStart = start }; }
        catch (UnauthorizedAccessException) { return new RawSample { Status = "TRACE_ACCESS_ERROR", TraceFile = PathName, TraceStart = start }; }
    }
}

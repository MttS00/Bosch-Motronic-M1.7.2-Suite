using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Xml;

internal static class AdsSettings
{
    internal static string Prepare(string folder)
    {
        string settingPath = Path.Combine(folder, "Porta-ADS.txt");
        string port = File.Exists(settingPath) ? File.ReadAllText(settingPath).Trim().ToUpperInvariant() : "COM1";
        if (!Regex.IsMatch(port, @"\ACOM[1-9][0-9]*\z"))
            throw new InvalidDataException("Porta-ADS.txt deve contenere una sola porta, per esempio COM1 o COM3.");

        string xmlPath = Path.Combine(folder, "EdiabasLib.config");
        XmlDocument config = new XmlDocument { PreserveWhitespace = true, XmlResolver = null };
        config.Load(xmlPath);
        XmlElement entry = config.SelectSingleNode("/configuration/appSettings/add[@key='AdsComPort']") as XmlElement;
        if (entry == null)
            throw new InvalidDataException("Manca AdsComPort nel file EdiabasLib.config del logger.");
        if (entry.GetAttribute("value") == port) return port;

        entry.SetAttribute("value", port);
        string pending = xmlPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            config.Save(pending);
            File.Replace(pending, xmlPath, null);
        }
        finally
        {
            if (File.Exists(pending)) File.Delete(pending);
        }
        return port;
    }
}

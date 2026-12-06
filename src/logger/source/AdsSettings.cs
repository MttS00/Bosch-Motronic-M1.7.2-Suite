using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Xml;

internal static class AdsSettings
{
    internal static string Prepare(string folder)
    {
        string settingPath = Path.Combine(folder, "ADS-Port.txt");
        string port = File.Exists(settingPath) ? File.ReadAllText(settingPath).Trim().ToUpperInvariant() : "COM1";
        if (!Regex.IsMatch(port, @"\ACOM[1-9][0-9]*\z"))
            throw new InvalidDataException("ADS-Port.txt must contain one port, for example COM1 or COM3.");

        string xmlPath = Path.Combine(folder, "EdiabasLib.config");
        XmlDocument config = new XmlDocument { PreserveWhitespace = true, XmlResolver = null };
        config.Load(xmlPath);
        XmlElement entry = config.SelectSingleNode("/configuration/appSettings/add[@key='AdsComPort']") as XmlElement;
        if (entry == null)
            throw new InvalidDataException("AdsComPort is missing from the logger EdiabasLib.config.");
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

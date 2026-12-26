using System;
using System.Collections.Generic;
using System.IO.Ports;
using System.Management;
using System.Text.RegularExpressions;
using System.Linq;
using Microsoft.Win32;

namespace Sw914Logger {
    internal sealed class PortRecord {
        internal string Port, Vid="", Pid="", Status="", Driver="", Method="";
        internal string Hint {
            get {
                if(Vid=="0403")return "VID FTDI (non prova K-Line)";
                if(Vid=="067B")return "VID Prolific (non prova K-Line)";
                if(Vid=="1A86")return "VID USB-seriale WCH (non prova K-Line)";
                if(Vid=="10C4")return "VID USB-seriale SiLabs (non prova K-Line)";
                return "Interfaccia da identificare";
            }
        }
    }
    internal sealed class PortInventory {
        internal string Method="";
        internal List<PortRecord> Ports=new List<PortRecord>();
    }
    internal static class Inventory {
        private static string Value(ManagementBaseObject o,string key){try{return Convert.ToString(o[key])??"";}catch{return "";}}
        internal static string UsbId(string s,string field){
            var m=Regex.Match(s??"",Regex.Escape(field)+@"[_=]([0-9A-F]{4})(?![0-9A-F])",RegexOptions.IgnoreCase);
            return m.Success?m.Groups[1].Value.ToUpperInvariant():"";
        }
        internal static string ComName(string s){var m=Regex.Match(s??"", @"\bCOM[1-9][0-9]*\b",RegexOptions.IgnoreCase);return m.Success?m.Value.ToUpperInvariant():"";}
        private static void RegistryFeatures(Dictionary<string,PortRecord> found,string bus){
            // Only keep details for current COM names already enumerated. The
            // instance key may contain a serial number: never retain/export it.
            string root="SYSTEM\\CurrentControlSet\\Enum\\"+bus;
            using(var baseKey=Registry.LocalMachine.OpenSubKey(root,false)){
                if(baseKey==null)return;
                foreach(string device in baseKey.GetSubKeyNames()){
                    string vid=UsbId(device,"VID"),pid=UsbId(device,"PID");if(vid==""||pid=="")continue;
                    using(var deviceKey=baseKey.OpenSubKey(device,false)){
                        if(deviceKey==null)continue;
                        foreach(string instance in deviceKey.GetSubKeyNames()){
                            using(var k=deviceKey.OpenSubKey(instance,false)){
                                if(k==null)continue;
                                using(var p=k.OpenSubKey("Device Parameters",false)){
                                    if(p==null)continue;string port=ComName(Convert.ToString(p.GetValue("PortName")));
                                    PortRecord rec;if(port==""||!found.TryGetValue(port,out rec))continue;
                                    // Registry entries can be historical. Never override
                                    // a live PnP result or silently choose conflicting IDs.
                                    if(rec.Method=="COM + PnP")continue;
                                    if(rec.Method=="COM + Registry (ambiguous)")continue;
                                    if(rec.Vid!=""&&(rec.Vid!=vid||rec.Pid!=pid)){
                                        rec.Vid="";rec.Pid="";rec.Driver="";rec.Method="COM + Registry (ambiguous)";continue;
                                    }
                                    rec.Vid=vid;rec.Pid=pid;rec.Method="COM + Registry (candidate)";
                                    string driver=Convert.ToString(k.GetValue("Driver"));
                                    if(Regex.IsMatch(driver??"",@"^\{[0-9A-Fa-f-]{36}\}\\[0-9]{4}$")){
                                        using(var dr=Registry.LocalMachine.OpenSubKey("SYSTEM\\CurrentControlSet\\Control\\Class\\"+driver,false)){
                                            if(dr!=null)rec.Driver=Convert.ToString(dr.GetValue("DriverVersion"))??"";
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        internal static PortInventory Scan(){
            // Enumeration only. Never instantiate or open a SerialPort.
            var found=new Dictionary<string,PortRecord>(StringComparer.OrdinalIgnoreCase);
            var r=new PortInventory();
            try{
                foreach(string s in SerialPort.GetPortNames()){string n=ComName(s);if(n!="")found[n]=new PortRecord{Port=n,Method="COM registry"};}
                r.Method="COM registry";
            }catch{r.Method="COM registry unavailable";}
            try{
                var opt=new EnumerationOptions{Timeout=TimeSpan.FromSeconds(4),ReturnImmediately=true};
                using(var search=new ManagementObjectSearcher("root\\cimv2","SELECT Name,DeviceID,Status FROM Win32_PnPEntity WHERE PNPClass='Ports'",opt)){
                    using(var result=search.Get())foreach(ManagementObject o in result)using(o){
                        string name=ComName(Value(o,"Name")),id=Value(o,"DeviceID");if(name=="")continue;
                        if(!found.ContainsKey(name))continue; // Present COM registry entries only.
                        PortRecord p=found[name];p.Vid=UsbId(id,"VID");p.Pid=UsbId(id,"PID");p.Status=Value(o,"Status");p.Method="COM + PnP";
                        // The unique USB instance string is intentionally never retained.
                    }
                }
                r.Method+=" + PnP";
            }catch{r.Method+="; PnP unavailable";}
            try{
                var opt=new EnumerationOptions{Timeout=TimeSpan.FromSeconds(4),ReturnImmediately=true};
                using(var search=new ManagementObjectSearcher("root\\cimv2","SELECT DeviceName,DeviceID,DriverVersion FROM Win32_PnPSignedDriver WHERE DeviceClass='PORTS'",opt))
                using(var result=search.Get())foreach(ManagementObject o in result)using(o){
                    string name=ComName(Value(o,"DeviceName"));if(name==""||!found.ContainsKey(name))continue;
                    string id=Value(o,"DeviceID");var p=found[name];
                    if(p.Vid!=""&&(p.Vid!=UsbId(id,"VID")||p.Pid!=UsbId(id,"PID")))continue;
                    p.Driver=Value(o,"DriverVersion");
                }
            }catch{r.Method+="; driver details unavailable";}
            try{
                RegistryFeatures(found,"USB");RegistryFeatures(found,"FTDIBUS");
                r.Method+=" + registry IDs (candidate)";
            }catch{r.Method+="; registry IDs unavailable";}
            r.Ports=found.Values.OrderBy(p=>{int n;return Int32.TryParse(p.Port.Substring(3),out n)?n:Int32.MaxValue;}).ToList();
            return r;
        }
    }
}

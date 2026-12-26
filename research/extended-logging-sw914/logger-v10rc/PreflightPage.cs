using System;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Sw914Logger {
    internal sealed partial class MainForm {
        private readonly ComboBox usbPort=Combo(),selector=Combo();
        private readonly CheckBox disconnected=new CheckBox();
        private readonly DataGridView ftdiGrid=Grid(),probeGrid=Grid();
        private readonly Label usbStatus=LabelText("Rileva la USB FTDI. Non viene aperta alcuna porta.",true),probeStatus=LabelText("Test USB non eseguito.",true);
        private Button usbScan,usbTest,usbRxTest,usbSave,usbInventorySave;
        private FtdiScan ftdi=new FtdiScan();
        private ProbeReport lastProbe;
        private bool usbBusy;
        private void MakeUsbPreflight(){
            var page=Page("Test USB FTDI");tabs.TabPages.Add(page);
            var t=Table(7);t.RowStyles.Add(new RowStyle(SizeType.Absolute,45));t.RowStyles.Add(new RowStyle(SizeType.Absolute,38));t.RowStyles.Add(new RowStyle(SizeType.Percent,42));t.RowStyles.Add(new RowStyle(SizeType.Absolute,93));t.RowStyles.Add(new RowStyle(SizeType.Absolute,35));t.RowStyles.Add(new RowStyle(SizeType.Percent,58));t.RowStyles.Add(new RowStyle(SizeType.Absolute,36));page.Controls.Add(t);
            var top=Flow();usbScan=ButtonText("Rileva FTDI",()=>ScanUsb(),true);top.Controls.Add(usbScan);usbInventorySave=ButtonText("Esporta inventario FTDI",()=>SaveJson("SW914-FTDI-inventario.json",new{version="1.0-rc1",scope="D2XX enumeration only; no port opened",status=ftdi.Status,devices=ftdi.Devices.Select(x=>x.Data()).ToArray()}));top.Controls.Add(usbInventorySave);t.Controls.Add(top,0,0);
            t.Controls.Add(usbStatus,0,1);Columns(ftdiGrid,"COM","Tipo D2XX","VID:PID","Driver","Latency","Esito");ftdiGrid.Columns[5].FillWeight=260;ftdiGrid.Columns[0].FillWeight=65;t.Controls.Add(ftdiGrid,0,2);
            var middle=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=2,Margin=new Padding(0)};middle.RowStyles.Add(new RowStyle(SizeType.Absolute,45));middle.RowStyles.Add(new RowStyle(SizeType.Percent,100));
            var line=Flow();var label=LabelText("Porta FT232R:",true);label.Dock=DockStyle.None;label.Width=110;label.Height=34;line.Controls.Add(label);usbPort.Width=220;line.Controls.Add(usbPort);
            label=LabelText("Selettore:",true);label.Dock=DockStyle.None;label.Width=85;label.Height=34;line.Controls.Add(label);
            selector.Width=280;AddChoices(selector,"Non identificato","Presente - posizione non identificata","Posizione 1 (solo riferimento visivo)","Posizione 2 (solo riferimento visivo)","Assente");line.Controls.Add(selector);middle.Controls.Add(line,0,0);
            var confirm=Flow();disconnected.Text="Confermo: cavo collegato soltanto via USB, con connettore OBD scollegato dal veicolo.";disconnected.AutoSize=true;disconnected.ForeColor=Theme.Amber;disconnected.Margin=new Padding(0,8,9,0);confirm.Controls.Add(disconnected);
            usbTest=ButtonText("Test apertura USB",()=>TestUsb(false),true);confirm.Controls.Add(usbTest);usbRxTest=ButtonText("Test attese RX",()=>TestUsb(true));confirm.Controls.Add(usbRxTest);middle.Controls.Add(confirm,0,1);t.Controls.Add(middle,0,3);
            t.Controls.Add(probeStatus,0,4);Columns(probeGrid,"Baud","Aperta","Apertura ms","RX in attesa","Attese RX","Max ms","Chiusa","Errore");t.Controls.Add(probeGrid,0,5);
            var bottom=Flow();usbSave=ButtonText("Esporta test USB",()=>{if(lastProbe!=null)SaveJson("SW914-FTDI-test-USB.json",lastProbe.Data());});bottom.Controls.Add(usbSave);var warn=LabelText("Nessuna trasmissione; livelli elettrici e temporizzazione K-Line non misurati.",true);warn.Dock=DockStyle.None;warn.Width=700;warn.Height=34;bottom.Controls.Add(warn);t.Controls.Add(bottom,0,6);
            usbPort.SelectedIndexChanged+=(s,e)=>{disconnected.Checked=false;UsbButtons();};disconnected.CheckedChanged+=(s,e)=>UsbButtons();selector.SelectedIndexChanged+=(s,e)=>{disconnected.Checked=false;UsbButtons();};UsbButtons();
        }
        private void UsbButtons(){
            if(usbTest==null)return;
            usbScan.Enabled=!usbBusy;usbInventorySave.Enabled=!usbBusy&&ftdi.Devices.Count>0;usbPort.Enabled=!usbBusy;selector.Enabled=!usbBusy;disconnected.Enabled=!usbBusy;
            usbTest.Enabled=!usbBusy&&UsbPreflight.Permit(disconnected.Checked,usbPort.SelectedItem as FtdiPort);
            usbRxTest.Enabled=usbTest.Enabled; usbSave.Enabled=!usbBusy&&lastProbe!=null;
        }
        private async void ScanUsb(){
            if(usbBusy)return;usbBusy=true;disconnected.Checked=false;lastProbe=null;InvalidateCurrentUsb();probeGrid.Rows.Clear();probeStatus.Text="Test USB non eseguito.";usbStatus.Text="Inventario D2XX in corso...";UsbButtons();
            try{ftdi=await Task.Run(()=>UsbPreflight.Scan());ftdiGrid.Rows.Clear();usbPort.Items.Clear();foreach(var p in ftdi.Devices){ftdiGrid.Rows.Add(p.Port,p.TypeName,p.Id.ToString("X8"),p.Driver,p.Latency,p.Note);if(p.CanProbe)usbPort.Items.Add(p);}if(usbPort.Items.Count==1)usbPort.SelectedIndex=0;usbStatus.Text=ftdi.Status;}
            finally{usbBusy=false;UsbButtons();}
        }
        private async void TestUsb(bool readTimeouts){
            FtdiPort p=usbPort.SelectedItem as FtdiPort;if(usbBusy||!UsbPreflight.Permit(disconnected.Checked,p))return;
            if(MessageBox.Show(this,"Il connettore OBD deve essere fisicamente scollegato dall'auto. Il test apre la COM senza scrivere byte; le linee DTR/RTS possono comunque cambiare stato. Continuare?","Solo USB",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){disconnected.Checked=false;return;}
            string port=p.Port,position=selector.Text;usbBusy=true;disconnected.Checked=false;lastProbe=null;InvalidateCurrentUsb();probeGrid.Rows.Clear();probeStatus.Text="Test host in corso...";UsbButtons();
            try{lastProbe=await Task.Run(()=>UsbPreflight.Run(port,true,position,readTimeouts));foreach(var s in lastProbe.Steps)probeGrid.Rows.Add(s.Baud,s.Opened?"OK":"NO",s.Opened?s.OpenMs.ToString("0.0"):"-",s.PendingRx<0?"-":s.PendingRx.ToString(),s.RxWait==null?"-":s.RxWait.Steps.Count(x=>x.Outcome=="timeout")+"/"+RxProbe.Plan.Length,s.RxWait==null||s.RxWait.Steps.Count==0?"-":s.RxWait.Steps.Max(x=>x.ElapsedMs).ToString("0.0"),s.Closed?"OK":"NO",s.Error);probeStatus.Text=lastProbe.Status;RefreshQualification();}
            catch(Exception e){probeStatus.Text="Test interrotto: "+e.GetType().Name;}
            finally{usbBusy=false;UsbButtons();}
        }
    }
}

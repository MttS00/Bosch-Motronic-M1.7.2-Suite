using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Sw914Logger {
    internal sealed partial class MainForm {
        private UsbEvidence qualificationUsb;
        private CaptureEvidence qualificationCapture;
        private ProbeReport qualificationLastProbe;
        private readonly DataGridView qualificationGrid=Grid();
        private readonly Label qualificationStatus=LabelText("Trasporto ECU bloccato; dossier informativo, non abilitazione.",true);
        private readonly TextBox qualificationDetails=new TextBox();
        private Button qualificationImportUsb,qualificationImportCapture,qualificationDemo,qualificationClear,qualificationSave;
        private bool qualificationBusy;
        private void MakeQualification(){
            var page=Page("Qualifica 1.0");tabs.TabPages.Add(page);
            var t=Table(4);t.RowStyles.Add(new RowStyle(SizeType.Absolute,45));t.RowStyles.Add(new RowStyle(SizeType.Absolute,40));t.RowStyles.Add(new RowStyle(SizeType.Percent,100));t.RowStyles.Add(new RowStyle(SizeType.Absolute,145));page.Controls.Add(t);
            var f=Flow();qualificationImportUsb=ButtonText("Importa test USB",()=>ImportQualification(true),true);qualificationImportCapture=ButtonText("Importa cattura JSON",()=>ImportQualification(false));qualificationDemo=ButtonText("Carica demo",LoadQualificationDemo);qualificationClear=ButtonText("Azzera dossier",()=>{qualificationUsb=null;qualificationCapture=null;qualificationLastProbe=lastProbe;RefreshQualification();});qualificationSave=ButtonText("Esporta dossier",()=>SaveJson("SW914-Qualifica-1.0-rc1.json",Qualification.Dossier(qualificationUsb,qualificationCapture)));foreach(var b in new[]{qualificationImportUsb,qualificationImportCapture,qualificationDemo,qualificationClear,qualificationSave})f.Controls.Add(b);t.Controls.Add(f,0,0);
            qualificationStatus.ForeColor=Theme.Amber;t.Controls.Add(qualificationStatus,0,1);
            Columns(qualificationGrid,"Verifica","Stato","Evidenza / limite");qualificationGrid.Columns[0].FillWeight=115;qualificationGrid.Columns[1].FillWeight=100;qualificationGrid.Columns[2].FillWeight=380;t.Controls.Add(qualificationGrid,0,2);
            qualificationDetails.Multiline=true;qualificationDetails.ReadOnly=true;qualificationDetails.ScrollBars=ScrollBars.Vertical;qualificationDetails.Dock=DockStyle.Fill;qualificationDetails.BackColor=Theme.Panel;qualificationDetails.ForeColor=Theme.Text;qualificationDetails.BorderStyle=BorderStyle.FixedSingle;t.Controls.Add(qualificationDetails,0,3);
            RefreshQualification();
        }
        private void InvalidateCurrentUsb(){if(qualificationUsb!=null&&qualificationUsb.Origin=="current_app")qualificationUsb=null;qualificationLastProbe=lastProbe;RefreshQualification();}
        private void QualificationButtons(){if(qualificationSave==null)return;qualificationImportUsb.Enabled=qualificationImportCapture.Enabled=qualificationDemo.Enabled=qualificationClear.Enabled=qualificationSave.Enabled=!qualificationBusy;}
        private void RefreshQualification(){
            if(qualificationSave==null)return;
            if(lastProbe!=null&&lastProbe!=qualificationLastProbe){
                qualificationLastProbe=lastProbe;
                // Recent current-app result should replace old imported evidence;
                // an unsuccessful probe cannot leave a previous pass visible.
                try{qualificationUsb=Qualification.FromProbe(lastProbe);}catch(Exception){qualificationUsb=null;}
            }
            qualificationGrid.Rows.Clear();
            foreach(var r in Qualification.Gates(qualificationUsb,qualificationCapture)){
                int i=qualificationGrid.Rows.Add(r.Gate,r.Status,r.Note);
                qualificationGrid.Rows[i].Cells[1].Style.ForeColor=r.Status=="HOST OK"||r.Status=="REPORT OK"||r.Status=="MODELLO OK"?Theme.Accent:r.Status=="BLOCCATO"||r.Status=="RIFIUTATO"?Color.FromArgb(245,128,128):Theme.Amber;
            }
            var detail=new List<string>();
            if(qualificationUsb!=null){
                var u=qualificationUsb;detail.Add("USB: "+u.Origin+" | report "+u.Version+" | aperture "+u.Opened+"/2 | chiusure "+u.Closed+"/2 | timeout "+u.Timeouts+"/"+u.TotalWaits+" | RX in attesa zero: "+(u.Quiet?"SI":"NO"));
                if(u.MaxWaitMs.HasValue)detail.Add("Max attesa RX host: "+u.MaxWaitMs.Value.ToString("0.00")+" ms (non timing sul filo).");
            }else detail.Add("USB: nessun risultato utilizzabile. Esegui Test attese RX nella scheda Test USB FTDI, SOLO con OBD scollegato.");
            if(qualificationCapture!=null){
                var c=qualificationCapture;detail.Add("Cattura: "+c.Origin+" | "+c.Events+" eventi | timestamp "+c.TimestampOrigin+" | interfaccia "+c.Interface+" | "+(c.ProtocolPassed?"coerente":"rifiutata"));
                if(c.ProtocolPassed&&c.Unit=="us")detail.Add("P95 complementi PC/ECU: "+TimingFormat(c.PcP95Ms)+" / "+TimingFormat(c.EcuP95Ms)+" ms | intervalli nulli/brevi: "+c.ZeroIntervals+"/"+c.ShortIntervals+" (origine dichiarata).");
                if(!c.ProtocolPassed)detail.Add("Motivo: "+c.Error);
            }else detail.Add("Cattura: nessun JSON importato. I trace IFH testuali restano separati nella scheda ADS / IFH.");
            detail.Add("Il dossier non include payload, VIN, seriale dispositivo o percorso dei file; nessun risultato sblocca TX, wake o firmware.");
            qualificationDetails.Text=String.Join(Environment.NewLine,detail);
            qualificationStatus.Text="TRASPORTO ECU BLOCCATO | verifica solo documentale e USB isolata";
            QualificationButtons();
        }
        private void LoadQualificationDemo(){
            if(qualificationBusy)return;try{qualificationCapture=Qualification.ReadCapture(DemoJson());RefreshQualification();}catch(Exception){qualificationCapture=null;RefreshQualification();qualificationStatus.Text="Demo non disponibile.";}
        }
        private async void ImportQualification(bool usb){
            if(qualificationBusy)return;
            using(var d=new OpenFileDialog{Title=usb?"Apri report USB del logger":"Apri cattura normalizzata SW914",Filter="JSON|*.json"}){
                if(d.ShowDialog()!=DialogResult.OK)return;qualificationBusy=true;QualificationButtons();
                if(usb){qualificationUsb=null;qualificationLastProbe=lastProbe;}else qualificationCapture=null;
                RefreshQualification();qualificationStatus.Text="Analisi locale in corso...";
                try{
                    string path=d.FileName;
                    if(usb)qualificationUsb=await Task.Run(()=>Qualification.ReadUsb(Protocol.ReadLimited(path)));
                    else qualificationCapture=await Task.Run(()=>Qualification.ReadCapture(Protocol.ReadLimited(path)));
                    RefreshQualification();
                }catch(Exception e){RefreshQualification();qualificationStatus.Text="Import rifiutato: "+e.GetType().Name;}
                finally{qualificationBusy=false;QualificationButtons();}
            }
        }
    }
}

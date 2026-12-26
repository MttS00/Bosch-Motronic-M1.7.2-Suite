using System;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Sw914Logger {
    internal sealed partial class MainForm {
        private readonly ComboBox evidenceSelect=Combo();
        private readonly DataGridView evidenceGrid=Grid();
        private readonly Label evidenceStatus=LabelText("Carica lo storico o importa una traccia IFH testuale.",true),comparisonStatus=LabelText("Nessun confronto attivo.",true);
        private readonly TextBox evidenceDetails=new TextBox();
        private Button evidenceImportButton,evidenceHistoryButton,evidenceSaveButton;
        private EvidenceImport evidence;
        private int[] evidenceModel;
        private bool evidenceBusy;
        private void MakeTraceEvidence(){
            var page=Page("Confronto ADS / IFH");tabs.TabPages.Add(page);
            var t=Table(6);t.RowStyles.Add(new RowStyle(SizeType.Absolute,45));t.RowStyles.Add(new RowStyle(SizeType.Absolute,42));t.RowStyles.Add(new RowStyle(SizeType.Absolute,42));t.RowStyles.Add(new RowStyle(SizeType.Absolute,35));t.RowStyles.Add(new RowStyle(SizeType.Percent,100));t.RowStyles.Add(new RowStyle(SizeType.Absolute,115));page.Controls.Add(t);
            var f=Flow();evidenceHistoryButton=ButtonText("Storico dicembre",LoadHistoricalEvidence,true);f.Controls.Add(evidenceHistoryButton);
            evidenceImportButton=ButtonText("Importa TRC / LOG",()=>ImportEvidence());f.Controls.Add(evidenceImportButton);
            evidenceSaveButton=ButtonText("Esporta confronto",ExportEvidence);f.Controls.Add(evidenceSaveButton);t.Controls.Add(f,0,0);
            t.Controls.Add(evidenceStatus,0,1);
            var segment=Flow();var label=LabelText("Tentativo:",true);label.Dock=DockStyle.None;label.Width=95;label.Height=34;segment.Controls.Add(label);
            evidenceSelect.Width=330;segment.Controls.Add(evidenceSelect);evidenceSelect.SelectedIndexChanged+=(s,e)=>RefreshEvidence();t.Controls.Add(segment,0,2);
            comparisonStatus.ForeColor=Theme.Amber;t.Controls.Add(comparisonStatus,0,3);
            Columns(evidenceGrid,"Fase","Riferimento","Osservato","Esito","Provenienza / limite");evidenceGrid.Columns[0].FillWeight=115;evidenceGrid.Columns[1].FillWeight=75;evidenceGrid.Columns[2].FillWeight=80;evidenceGrid.Columns[3].FillWeight=105;evidenceGrid.Columns[4].FillWeight=220;t.Controls.Add(evidenceGrid,0,4);
            evidenceDetails.Multiline=true;evidenceDetails.ReadOnly=true;evidenceDetails.ScrollBars=ScrollBars.Vertical;evidenceDetails.Dock=DockStyle.Fill;evidenceDetails.BackColor=Theme.Panel;evidenceDetails.ForeColor=Theme.Text;evidenceDetails.BorderStyle=BorderStyle.FixedSingle;evidenceDetails.Text="Nessuna porta aperta. Questo confronto usa dati software, non misura tensioni o temporizzazioni elettriche.";t.Controls.Add(evidenceDetails,0,5);
            try{evidenceModel=TraceEvidence.ModelPrefix(Protocol.Parse(DemoJson()));}
            catch(Exception e){evidenceStatus.Text="Riferimento SW914 non valido: "+e.GetType().Name;}
            EvidenceButtons();
        }
        private void EvidenceButtons(){
            if(evidenceHistoryButton==null)return;
            evidenceHistoryButton.Enabled=!evidenceBusy&&evidenceModel!=null;evidenceImportButton.Enabled=!evidenceBusy&&evidenceModel!=null;
            evidenceSelect.Enabled=!evidenceBusy;evidenceSaveButton.Enabled=!evidenceBusy&&evidenceModel!=null&&evidence!=null&&evidence.Attempts.Count>0;
        }
        private void SetEvidence(EvidenceImport data){
            evidence=data;evidenceSelect.Items.Clear();if(data!=null)foreach(var a in data.Attempts)evidenceSelect.Items.Add(a);
            if(evidenceSelect.Items.Count>0)evidenceSelect.SelectedIndex=0;
            evidenceStatus.Text=data==null?"Nessuna traccia caricata.":data.Description;
            RefreshEvidence();EvidenceButtons();
        }
        private void LoadHistoricalEvidence(){if(evidenceBusy||evidenceModel==null)return;SetEvidence(TraceEvidence.Historical());}
        private async void ImportEvidence(){
            if(evidenceBusy||evidenceModel==null)return;
            using(var d=new OpenFileDialog{Title="Apri una traccia IFH gia acquisita",Filter="Tracce testuali (*.trc;*.log;*.txt)|*.trc;*.log;*.txt"}){
                if(d.ShowDialog()!=DialogResult.OK)return;
                evidenceBusy=true;SetEvidence(null);evidenceStatus.Text="Lettura locale e confronto offline...";EvidenceButtons();
                try{string path=d.FileName;var data=await Task.Run(()=>TraceEvidence.ReadFile(path));SetEvidence(data);}
                catch(Exception e){SetEvidence(null);evidenceStatus.Text="Traccia rifiutata: "+e.GetType().Name;}
                finally{evidenceBusy=false;EvidenceButtons();}
            }
        }
        private void RefreshEvidence(){
            evidenceGrid.Rows.Clear();EvidenceAttempt a=evidenceSelect.SelectedItem as EvidenceAttempt;
            if(a==null||evidenceModel==null){comparisonStatus.Text=evidence==null?"Nessun confronto attivo.":"Nessun segmento riconosciuto; nessuna prova ECU.";evidenceDetails.Text="Sono accettati marcatori IFH documentati; righe e formati sconosciuti non sono ricostruiti.";return;}
            var c=TraceEvidence.Compare(a,evidenceModel);
            foreach(var r in c.Rows){
                int idx=evidenceGrid.Rows.Add(r.Phase,r.Model,r.Observed,r.Verdict,r.Note);
                evidenceGrid.Rows[idx].Cells[3].Style.ForeColor=r.Verdict=="Diverge"?Color.FromArgb(245,128,128):r.Verdict=="Coerente"?Theme.Accent:Theme.Muted;
            }
            comparisonStatus.Text=c.Status+" | Coerenze "+c.Matches+" | Divergenze "+c.Differences+" | Errori riportati "+a.Errors.Count;
            string detail=a.Boundary+" | "+(a.Origin=="historical_summary"?"Storico, non raw":"Traccia host importata")+". "+a.Observation;
            if(a.Errors.Count>0)detail+=Environment.NewLine+"Errori riportati: "+String.Join("; ",a.Errors);
            if(a.ReportedTurnaround.Count>0)detail+=Environment.NewLine+"Tempi host storici (ms): "+String.Join(" / ",a.ReportedTurnaround.Select(x=>x.ToString("0.0",CultureInfo.InvariantCulture)))+"; non sono tempi sul filo.";
            if(!a.Historical)detail+=Environment.NewLine+"RX singoli: "+a.SingleReads+"; gruppi: "+a.GroupedReads+"; ACK normalizzati: "+a.NormalizedAcks+"; riepiloghi: "+a.Aggregates+"; RX non confrontati: "+a.IgnoredReads+".";
            if(a.GroupDelayCount>0)detail+=Environment.NewLine+"Intervalli t= riportati nei gruppi: "+a.GroupDelayCount+"; "+a.GroupDelayMin.ToString("0.###",CultureInfo.InvariantCulture)+" - "+a.GroupDelayMax.ToString("0.###",CultureInfo.InvariantCulture)+" ms (non timing fisico).";
            detail+=Environment.NewLine+"Nessuna comunicazione ECU. L'export non include il contenuto raw, l'identificazione o il percorso del file.";
            evidenceDetails.Text=detail;
        }
        private void ExportEvidence(){
            if(evidenceBusy||evidence==null||evidenceModel==null||evidence.Attempts.Count==0)return;
            SaveJson("SW914-confronto-IFH-1.0-rc1.json",new{version="1.0-rc1",scope="offline host comparison only; no ECU connection",origin=evidence.Origin,lines=evidence.Lines,recognized=evidence.Recognized,ignored=evidence.Unknown,
                attempts=evidence.Attempts.Select(a=>TraceEvidence.Compare(a,evidenceModel).Data(a)).ToArray(),wire_timing_measured=false,ecu_compatibility_verified=false});
        }
    }
}

using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Windows.Forms;

namespace Sw914Logger {
    internal sealed partial class MainForm {
        private readonly ComboBox timingPreset=Combo(),timingBaud=Combo(),timingEcho=Combo(),timingFault=Combo();
        private readonly NumericUpDown timingHost=TimingNumber(250),timingRx=TimingNumber(250),timingGap=TimingNumber(250),timingEchoDelay=TimingNumber(250),timingJitter=TimingNumber(250),timingTimeout=TimingNumber(5000,1),timingLimit=TimingNumber(5000,1);
        private readonly DataGridView timingGrid=Grid();
        private readonly Label timingStatus=LabelText("Simulazione esclusivamente offline. Nessun parametro applicato al cavo.",true);
        private readonly TextBox timingDetails=new TextBox();
        private Button timingRun,timingSweep,timingSave;
        private Capture timingCapture;
        private Result timingExpected;
        private List<TimingResult> timingResults=new List<TimingResult>();
        private bool timingSync;
        private static NumericUpDown TimingNumber(int max,int min=0){return new NumericUpDown{Minimum=min,Maximum=max,Width=68,BackColor=Theme.Panel,ForeColor=Theme.Text,Margin=new Padding(0,5,10,0)};}
        private static void TimingField(FlowLayoutPanel row,string title,Control control,int width){
            var lab=LabelText(title,true);lab.Dock=DockStyle.None;lab.Width=width;lab.Height=33;lab.Margin=new Padding(0,0,3,0);row.Controls.Add(lab);row.Controls.Add(control);
        }
        private void MakeTimingLab(){
            var page=Page("Timing K-Line");tabs.TabPages.Add(page);
            var t=Table(8);foreach(int h in new[]{45,35,43,43,43,35})t.RowStyles.Add(new RowStyle(SizeType.Absolute,h));t.RowStyles.Add(new RowStyle(SizeType.Percent,100));t.RowStyles.Add(new RowStyle(SizeType.Absolute,128));page.Controls.Add(t);
            var actions=Flow();timingRun=ButtonText("Simula profilo",()=>RunTiming(false),true);timingSweep=ButtonText("Confronta 5 scenari",()=>RunTiming(true));timingSave=ButtonText("Esporta risultati",ExportTiming);actions.Controls.Add(timingRun);actions.Controls.Add(timingSweep);actions.Controls.Add(timingSave);t.Controls.Add(actions,0,0);
            var disclaimer=LabelText("Modello post-wake | 8N1 ipotetico | ritardi in ms | nessuna misura sul filo",true);disclaimer.ForeColor=Theme.Amber;t.Controls.Add(disclaimer,0,1);
            var a=Flow();timingPreset.Width=245;AddChoices(timingPreset,TimingProfile.Presets().Select(x=>x.Name).ToArray());TimingField(a,"Scenario",timingPreset,76);
            timingBaud.Width=100;AddChoices(timingBaud,"9600","10400");TimingField(a,"Baud",timingBaud,62);
            timingEcho.Width=135;AddChoices(timingEcho,"Presente","Assente");TimingField(a,"Eco locale",timingEcho,88);t.Controls.Add(a,0,2);
            var b=Flow();TimingField(b,"TX host",timingHost,75);TimingField(b,"RX host",timingRx,75);TimingField(b,"Gap ECU",timingGap,75);TimingField(b,"Eco RX",timingEchoDelay,70);TimingField(b,"Jitter /4 TX",timingJitter,100);t.Controls.Add(b,0,3);
            var c=Flow();TimingField(c,"Timeout op.",timingTimeout,105);TimingField(c,"Limite risposta*",timingLimit,132);timingFault.Width=260;AddChoices(timingFault,"Nessuno","Perdita primo RX","Eco corrotta","Contatore errato","Perdita RX ultimo campione");TimingField(c,"Fault",timingFault,62);t.Controls.Add(c,0,4);
            timingStatus.ForeColor=Theme.Amber;t.Controls.Add(timingStatus,0,5);
            Columns(timingGrid,"Scenario","Esito virtuale","Campioni","Max risp. ms","P95 ms","Media comp. ms","Hz modello","Fase / errore");
            timingGrid.Columns[0].FillWeight=145;timingGrid.Columns[1].FillWeight=85;timingGrid.Columns[2].FillWeight=65;timingGrid.Columns[3].FillWeight=85;timingGrid.Columns[4].FillWeight=65;timingGrid.Columns[5].FillWeight=95;timingGrid.Columns[6].FillWeight=75;timingGrid.Columns[7].FillWeight=155;t.Controls.Add(timingGrid,0,6);
            timingDetails.Multiline=true;timingDetails.ReadOnly=true;timingDetails.ScrollBars=ScrollBars.Vertical;timingDetails.Dock=DockStyle.Fill;timingDetails.BackColor=Theme.Panel;timingDetails.ForeColor=Theme.Text;timingDetails.BorderStyle=BorderStyle.FixedSingle;t.Controls.Add(timingDetails,0,7);
            timingGrid.SelectionChanged+=(s,e)=>TimingDetail();
            timingPreset.SelectedIndexChanged+=(s,e)=>{if(!timingSync)SetTimingPreset();};
            timingEcho.SelectedIndexChanged+=(s,e)=>{if(timingEcho.SelectedIndex==1&&timingFault.SelectedIndex==2)timingFault.SelectedIndex=0;};
            timingFault.SelectedIndexChanged+=(s,e)=>{if(timingFault.SelectedIndex==2&&timingEcho.SelectedIndex==1)timingEcho.SelectedIndex=0;};
            try{timingCapture=Protocol.Parse(DemoJson());timingExpected=Protocol.Analyze(timingCapture);}catch(Exception){timingStatus.Text="Demo non disponibile.";}
            SetTimingPreset();timingRun.Enabled=timingSweep.Enabled=timingCapture!=null;timingSave.Enabled=false;TimingDetail();
        }
        private void SetTimingPreset(){
            if(timingPreset.SelectedIndex<0)return;timingSync=true;
            var p=TimingProfile.Presets()[timingPreset.SelectedIndex];
            timingBaud.SelectedIndex=p.Baud==9600?0:1;timingEcho.SelectedIndex=p.Echo?0:1;timingHost.Value=p.HostMs;timingRx.Value=p.RxMs;timingGap.Value=p.EcuGapMs;timingEchoDelay.Value=p.EchoMs;timingJitter.Value=p.JitterMs;timingTimeout.Value=p.TimeoutMs;timingLimit.Value=p.ResponseLimitMs;timingFault.SelectedIndex=(int)p.Fault;timingSync=false;
        }
        private TimingProfile SelectedTiming(){return new TimingProfile{Name="Profilo corrente",Baud=timingBaud.SelectedIndex==1?10400:9600,Echo=timingEcho.SelectedIndex==0,HostMs=(int)timingHost.Value,RxMs=(int)timingRx.Value,EcuGapMs=(int)timingGap.Value,EchoMs=(int)timingEchoDelay.Value,JitterMs=(int)timingJitter.Value,TimeoutMs=(int)timingTimeout.Value,ResponseLimitMs=(int)timingLimit.Value,Fault=(TimingFault)timingFault.SelectedIndex};}
        private static string TimingFormat(double? n){return n.HasValue?n.Value.ToString("0.00",CultureInfo.CurrentCulture):"-";}
        private void RunTiming(bool sweep){
            if(timingCapture==null)return;
            timingResults.Clear();timingGrid.Rows.Clear();timingSave.Enabled=false;
            try{
                var profiles=sweep?TimingProfile.Presets():new[]{SelectedTiming()};
                // A fixed comparison; custom controls affect only the single-profile run.
                foreach(var p in profiles)timingResults.Add(TimingLab.Run(timingCapture,timingExpected,p));
                foreach(var r in timingResults){
                    int i=timingGrid.Rows.Add(r.Profile.Name,r.Complete?"COMPLETO":"ABORT",r.Samples+"/"+timingExpected.Samples.Count,
                        TimingFormat(r.TurnaroundUs.Count>0?(double?)TimingResult.Ms(r.TurnaroundUs.Max()):null),
                        TimingFormat(r.TurnaroundUs.Count>0?(double?)TimingResult.Ms(TimingResult.Percentile(r.TurnaroundUs,0.95)):null),
                        TimingFormat(r.MeanCompactMs),TimingFormat(r.ModelRate),r.Complete?r.Stage:r.Stage+" / "+TimingError(r.Failure));
                    timingGrid.Rows[i].Cells[7].ToolTipText=r.Stage+" / "+r.Failure; timingGrid.Rows[i].Cells[1].Style.ForeColor=r.Complete?Theme.Accent:Color.FromArgb(245,128,128);
                }
                timingStatus.Text=timingResults.Count(x=>x.Complete)+" di "+timingResults.Count+" scenari completati nel modello. "+(sweep?"Confronto predefinito indipendente dai controlli.":"Parametri correnti.");
                timingSave.Enabled=true;if(timingGrid.Rows.Count>0){timingGrid.CurrentCell=timingGrid.Rows[0].Cells[0];TimingDetail();}
            }catch(Exception e){timingStatus.Text="Simulazione non disponibile: "+e.Message;timingResults.Clear();timingGrid.Rows.Clear();TimingDetail();}
        }
        private static string TimingError(string code){switch(code){case "assumed_response_limit":return "Limite risposta";case "echo_order_ambiguous":return "Eco ambigua";case "rx_timeout":return "Timeout RX";case "tx_timeout":return "Timeout TX";case "echo_timeout":return "Timeout eco";case "protocol_mismatch":return "Protocollo";default:return code;}}
        private void TimingDetail(){
            int i=timingGrid.CurrentRow==null?-1:timingGrid.CurrentRow.Index;
            string caution="* Limite risposta ipotetico: fine byte ECU -> fine risposta host. Non e un limite verificato Motronic. Hz = stima virtuale sui soli campioni compact completi; non frequenza misurata.";
            if(i<0||i>=timingResults.Count){timingDetails.Text=caution+"\r\nSimula profilo usa i controlli; Confronta 5 scenari usa gli scenari predefiniti. Jitter applicato a ogni quarto TX. Nessun wake o COM.";return;}
            var r=timingResults[i];var p=r.Profile;
            timingDetails.Text=p.Baud+" baud | TX "+p.HostMs+" ms, RX "+p.RxMs+" ms, gap ECU "+p.EcuGapMs+" ms, eco "+(p.Echo?p.EchoMs+" ms":"assente")+", jitter "+p.JitterMs+" ms | timeout "+p.TimeoutMs+" ms, limite "+p.ResponseLimitMs+" ms.\r\n"+
                "Tempo virtuale totale: "+TimingFormat(TimingResult.Ms(r.ElapsedUs))+" ms | Eventi "+r.Position+"/"+r.TotalEvents+" | TX "+r.Writes+" | RX "+r.Reads+" | eco "+r.EchoReads+" | Fault "+p.Fault+"\r\n"+
                (r.Complete?"Sessione virtuale conclusa; nessuna prova ECU.":"Errore "+r.Failure+" ("+r.LastOperation+"); fail-closed: "+(r.FailClosed?"SI":"NON CONFERMATO")+". Nessun retry automatico.")+"\r\n"+caution;
        }
        private void ExportTiming(){
            if(timingResults.Count<1)return;
            SaveJson("SW914-Timing-KLine-1.0-rc1.json",new{version="1.0-rc1",scope="virtual post-wake synthetic stock sequence only; no physical I/O",physical_transport_enabled=false,wire_timing_measured=false,ecu_compatibility_verified=false,results=timingResults.Select(r=>r.Data()).ToArray()});
        }
    }
}

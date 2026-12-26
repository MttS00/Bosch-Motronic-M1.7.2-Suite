using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Sw914Logger {
    internal static class Theme {
        internal static readonly Color Bg=Color.FromArgb(21,25,32),Panel=Color.FromArgb(30,36,45),Line=Color.FromArgb(55,65,78),Text=Color.FromArgb(233,238,244),Muted=Color.FromArgb(165,177,191),Accent=Color.FromArgb(70,208,183),Amber=Color.FromArgb(245,188,85);
    }
    internal sealed class RawPlot:Panel {
        internal Result Data; internal int SampleCount,Channel;
        internal RawPlot(){DoubleBuffered=true;BackColor=Theme.Panel;Dock=DockStyle.Fill;MinimumSize=new Size(300,130);}
        protected override void OnPaint(PaintEventArgs e){
            base.OnPaint(e);Graphics g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;Rectangle r=new Rectangle(50,22,Math.Max(1,Width-68),Math.Max(1,Height-52));
            using(var muted=new SolidBrush(Theme.Muted))using(var grid=new Pen(Theme.Line))using(var accent=new Pen(Theme.Accent,2.1f))using(var point=new SolidBrush(Theme.Accent)){
                foreach(int v in new[]{0,64,128,192,255}){float y=r.Bottom-v*r.Height/255f;g.DrawLine(grid,r.Left,y,r.Right,y);g.DrawString(v.ToString(),Font,muted,6,y-8);}
                g.DrawString(Protocol.Channels[Channel]+" - byte grezzo",Font,muted,r.Left,2);
                if(Data==null||SampleCount<1){g.DrawString("Carica una traccia o avvia la demo.",Font,muted,r.Left,r.Top+15);return;}
                int first=Math.Max(0,SampleCount-160),count=SampleCount-first;PointF? prev=null;
                for(int i=first;i<SampleCount;i++){
                    int? v=Data.Samples[i].Values[Channel];if(!v.HasValue){prev=null;continue;}
                    float x=r.Left+(count==1?0:(float)(i-first)/(count-1)*r.Width),y=r.Bottom-v.Value*r.Height/255f;PointF p=new PointF(x,y);
                    if(prev.HasValue)g.DrawLine(accent,prev.Value,p);else g.FillEllipse(point,x-2,y-2,4,4);prev=p;
                }
                g.DrawString("Campioni "+(first+1)+" - "+SampleCount+"  (asse per indice, non frequenza misurata)",Font,muted,r.Left,r.Bottom+7);
            }
        }
    }
    internal sealed partial class MainForm:Form {
        private readonly TabControl tabs=new TabControl();
        private readonly DataGridView ports=Grid(),samples=Grid(),adsGrid=Grid();
        private readonly Label inventoryStatus=LabelText("Collega il cavo soltanto alla USB del PC e avvia il rilevamento.",true), serialStatus=LabelText("Profilo non applicato. Nessuna porta aperta.",true), provenance=LabelText("Nessuna traccia caricata.",true), countLabel=LabelText("Campioni: 0",false), adsStatus=LabelText("Importa un CSV del Logger ADS 1.2.",true);
        private readonly ComboBox portSelect=Combo(),bits=Combo(),parity=Combo(),stop=Combo(),echo=Combo(),channel=Combo(),rate=Combo(),adsFilter=Combo();
        private readonly TextBox baud=new TextBox(),summary=new TextBox();
        private readonly RawPlot plot=new RawPlot();
        private readonly Label[] rawLabels=new Label[7];
        private readonly Timer timer=new Timer();
        private PortInventory inventory=new PortInventory();
        private Result current;
        private AdsData ads;
        private List<AdsRow> adsRows=new List<AdsRow>();
        private int visible;private bool playing,traceLoading,adsLoading;
        private Button play,pause,reset,export,scan,profile,copyReport,adsExport,inventoryExport;

        internal MainForm(){
            Text="SW914 Extended Logging 1.0 RC1 - K+DCAN";StartPosition=FormStartPosition.CenterScreen;
            Size=new Size(1230,790);MinimumSize=new Size(1200,740);BackColor=Theme.Bg;ForeColor=Theme.Text;Font=new Font("Segoe UI",10f);
            AutoScaleMode=AutoScaleMode.Dpi;
            var root=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=3,Padding=new Padding(16),BackColor=Theme.Bg};
            root.RowStyles.Add(new RowStyle(SizeType.Absolute,64));root.RowStyles.Add(new RowStyle(SizeType.Percent,100));root.RowStyles.Add(new RowStyle(SizeType.Absolute,32));Controls.Add(root);
            var header=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=2,Margin=new Padding(0,0,0,8)};
            header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,70));header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,30));header.RowStyles.Add(new RowStyle(SizeType.Percent,65));header.RowStyles.Add(new RowStyle(SizeType.Percent,35));
            var title=LabelText("SW914 Extended Logging",false);title.Font=new Font("Segoe UI Semibold",21);header.Controls.Add(title,0,0);
            var version=LabelText("1.0 RC1  |  Bosch M1.7.2 - M43B16",true);header.Controls.Add(version,0,1);
            var safe=LabelText("USB ISOLATA / OFFLINE",false);safe.ForeColor=Theme.Amber;safe.TextAlign=ContentAlignment.MiddleRight;header.Controls.Add(safe,1,0);header.SetRowSpan(safe,2);
            root.Controls.Add(header,0,0);
            tabs.Dock=DockStyle.Fill;tabs.DrawMode=TabDrawMode.OwnerDrawFixed;tabs.ItemSize=new Size(157,32);tabs.SizeMode=TabSizeMode.Fixed;
            tabs.DrawItem+=(s,e)=>{bool selected=e.Index==tabs.SelectedIndex;using(var b=new SolidBrush(selected?Theme.Panel:Theme.Bg))using(var f=new SolidBrush(selected?Theme.Accent:Theme.Muted)){e.Graphics.FillRectangle(b,e.Bounds);e.Graphics.DrawString(tabs.TabPages[e.Index].Text,Font,f,e.Bounds.X+12,e.Bounds.Y+6);}};
            root.Controls.Add(tabs,0,1);MakeAdapter();MakeLogger();MakeAds();MakeUsbPreflight();MakeTraceEvidence();MakeTimingLab();MakeQualification();
            var footer=LabelText("Nessun comando ECU  |  Test COM solo USB scollegata dal veicolo  |  Firmware invariato",true);footer.ForeColor=Theme.Amber;root.Controls.Add(footer,0,2);
            timer.Interval=100;timer.Tick+=(s,e)=>{if(current==null||!playing)return;int n=rate.SelectedIndex==0?1:rate.SelectedIndex==1?2:4;visible=Math.Min(visible+n,current.Samples.Count);RefreshSamples();if(visible==current.Samples.Count)SetPlaying(false);};
            FormClosing+=(s,e)=>{if(usbBusy){e.Cancel=true;return;}timer.Stop();};UpdateButtons();
        }
        private static Label LabelText(string text,bool muted){return new Label{Text=text,AutoSize=false,Dock=DockStyle.Fill,ForeColor=muted?Theme.Muted:Theme.Text,TextAlign=ContentAlignment.MiddleLeft,Padding=new Padding(1),Margin=new Padding(0)};}
        private static Button ButtonText(string text,Action action,bool main=false){
            var b=new Button{Text=text,AutoSize=true,MinimumSize=new Size(96,34),FlatStyle=FlatStyle.Flat,BackColor=main?Theme.Accent:Theme.Panel,ForeColor=main?Theme.Bg:Theme.Text,Padding=new Padding(9,2,9,2),Margin=new Padding(0,0,7,5)};
            b.FlatAppearance.BorderColor=main?Theme.Accent:Theme.Line;b.Click+=(s,e)=>action();return b;
        }
        private static ComboBox Combo(){return new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,FlatStyle=FlatStyle.Flat,BackColor=Theme.Panel,ForeColor=Theme.Text,Width=135,Margin=new Padding(3)};}
        private static DataGridView Grid(){
            var g=new DataGridView{Dock=DockStyle.Fill,BackgroundColor=Theme.Panel,GridColor=Theme.Line,BorderStyle=BorderStyle.None,ReadOnly=true,AllowUserToAddRows=false,AllowUserToDeleteRows=false,AllowUserToResizeRows=false,RowHeadersVisible=false,AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill,SelectionMode=DataGridViewSelectionMode.FullRowSelect,MultiSelect=false,EnableHeadersVisualStyles=false};
            g.ColumnHeadersDefaultCellStyle.BackColor=Theme.Line;g.ColumnHeadersDefaultCellStyle.ForeColor=Theme.Text;g.ColumnHeadersDefaultCellStyle.Font=new Font("Segoe UI Semibold",9.5f);
            g.DefaultCellStyle.BackColor=Theme.Panel;g.DefaultCellStyle.ForeColor=Theme.Text;g.DefaultCellStyle.SelectionBackColor=Color.FromArgb(57,85,95);g.DefaultCellStyle.SelectionForeColor=Theme.Text;g.AlternatingRowsDefaultCellStyle.BackColor=Color.FromArgb(34,41,50);g.RowTemplate.Height=27;
            return g;
        }
        private static TabPage Page(string title){return new TabPage(title){BackColor=Theme.Bg,ForeColor=Theme.Text,Padding=new Padding(12)};}
        private static FlowLayoutPanel Flow(){return new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.LeftToRight,WrapContents=true,AutoScroll=false,BackColor=Theme.Bg,Margin=new Padding(0)};}
        private static TableLayoutPanel Table(int rows){return new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=rows,Margin=new Padding(0),BackColor=Theme.Bg};}
        private static void Columns(DataGridView g,params string[] names){foreach(string n in names)g.Columns.Add(n,n);}
        private static void AddChoices(ComboBox c,params string[] options){c.Items.AddRange(options);c.SelectedIndex=0;}
        private void MakeAdapter(){
            var page=Page("Interfaccia K+DCAN");tabs.TabPages.Add(page);
            var t=Table(5);t.RowStyles.Add(new RowStyle(SizeType.Absolute,45));t.RowStyles.Add(new RowStyle(SizeType.Absolute,34));t.RowStyles.Add(new RowStyle(SizeType.Percent,100));t.RowStyles.Add(new RowStyle(SizeType.Absolute,135));t.RowStyles.Add(new RowStyle(SizeType.Absolute,44));page.Controls.Add(t);
            var f=Flow();scan=ButtonText("Rileva porte COM",()=>Scan(),true);f.Controls.Add(scan);inventoryExport=ButtonText("Esporta inventario",ExportInventory);inventoryExport.Enabled=false;f.Controls.Add(inventoryExport);t.Controls.Add(f,0,0);
            t.Controls.Add(inventoryStatus,0,1);Columns(ports,"Porta","VID","PID","Indicazione","Stato","Driver");ports.Columns[3].FillWeight=220;ports.Columns[0].FillWeight=65;ports.Columns[1].FillWeight=65;ports.Columns[2].FillWeight=65;t.Controls.Add(ports,0,2);
            var config=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=6,RowCount=3,Padding=new Padding(0,9,0,0)};
            for(int i=0;i<6;i++)config.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100f/6));
            config.RowStyles.Add(new RowStyle(SizeType.Absolute,30));config.RowStyles.Add(new RowStyle(SizeType.Absolute,30));config.RowStyles.Add(new RowStyle(SizeType.Percent,100));
            var h=LabelText("Profilo seriale candidato (solo salvataggio, nessuna applicazione)",false);h.Font=new Font("Segoe UI Semibold",11);config.Controls.Add(h,0,0);config.SetColumnSpan(h,6);
            var labels=new[]{"Porta","Baud (se misurato)","Bit dati","Parita","Stop bit","Eco locale"};for(int i=0;i<6;i++)config.Controls.Add(LabelText(labels[i],true),i,1);
            AddChoices(portSelect,"Nessuna");baud.BackColor=Theme.Panel;baud.ForeColor=Theme.Text;baud.BorderStyle=BorderStyle.FixedSingle;baud.Width=145;baud.MaxLength=7;
            AddChoices(bits,"Non definito","7","8","9 (da verificare)");AddChoices(parity,"Non definita","None","Even","Odd","Mark","Space");AddChoices(stop,"Non definiti","1","1.5","2");AddChoices(echo,"Non nota","Presente","Assente");
            Control[] cs={portSelect,baud,bits,parity,stop,echo};for(int i=0;i<6;i++){cs[i].Dock=DockStyle.Top;config.Controls.Add(cs[i],i,2);}t.Controls.Add(config,0,3);
            ports.SelectionChanged+=(s,e)=>{if(ports.CurrentRow!=null&&ports.CurrentRow.Index>=0&&ports.CurrentRow.Index<inventory.Ports.Count)portSelect.SelectedItem=inventory.Ports[ports.CurrentRow.Index].Port;};
            var bottom=Flow();profile=ButtonText("Esporta profilo",ExportProfile);bottom.Controls.Add(profile);serialStatus.Width=730;serialStatus.Height=34;serialStatus.Dock=DockStyle.None;bottom.Controls.Add(serialStatus);t.Controls.Add(bottom,0,4);
        }
        private void MakeLogger(){
            var page=Page("Acquisizione e replay");tabs.TabPages.Add(page);
            var t=Table(6);t.RowStyles.Add(new RowStyle(SizeType.Absolute,43));t.RowStyles.Add(new RowStyle(SizeType.Absolute,37));t.RowStyles.Add(new RowStyle(SizeType.Absolute,64));t.RowStyles.Add(new RowStyle(SizeType.Percent,59));t.RowStyles.Add(new RowStyle(SizeType.Percent,41));t.RowStyles.Add(new RowStyle(SizeType.Absolute,37));page.Controls.Add(t);
            var f=Flow();f.Controls.Add(ButtonText("Demo stock",LoadDemo,true));f.Controls.Add(ButtonText("Importa traccia",ImportTrace));play=ButtonText("Avvia replay",()=>{if(current==null)return;if(visible==current.Samples.Count)visible=0;SetPlaying(true);RefreshSamples();});pause=ButtonText("Pausa",()=>SetPlaying(false));reset=ButtonText("Azzera replay",()=>{SetPlaying(false);visible=0;RefreshSamples();});export=ButtonText("Esporta CSV",ExportSamples);foreach(Button b in new[]{play,pause,reset,export})f.Controls.Add(b);t.Controls.Add(f,0,0);
            var f2=Flow();provenance.Dock=DockStyle.None;provenance.Width=630;provenance.Height=32;f2.Controls.Add(provenance);countLabel.Dock=DockStyle.None;countLabel.Width=200;countLabel.Height=32;f2.Controls.Add(countLabel);t.Controls.Add(f2,0,1);
            var values=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=7,RowCount=2,Margin=new Padding(0,0,0,6),BackColor=Theme.Panel};values.RowStyles.Add(new RowStyle(SizeType.Percent,40));values.RowStyles.Add(new RowStyle(SizeType.Percent,60));
            for(int i=0;i<7;i++){values.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100f/7));var l=LabelText(Protocol.Channels[i],true);l.TextAlign=ContentAlignment.MiddleCenter;values.Controls.Add(l,i,0);rawLabels[i]=LabelText("-",false);rawLabels[i].Font=new Font("Segoe UI Semibold",19f);rawLabels[i].TextAlign=ContentAlignment.MiddleCenter;rawLabels[i].ForeColor=Theme.Accent;values.Controls.Add(rawLabels[i],i,1);}t.Controls.Add(values,0,2);
            var center=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=1,Margin=new Padding(0,0,0,6)};center.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,66));center.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,34));center.Controls.Add(plot,0,0);
            summary.Multiline=true;summary.ReadOnly=true;summary.ScrollBars=ScrollBars.Vertical;summary.Dock=DockStyle.Fill;summary.BackColor=Theme.Panel;summary.ForeColor=Theme.Text;summary.BorderStyle=BorderStyle.FixedSingle;summary.Text="In attesa di una traccia."+Environment.NewLine+"Sono supportati ACK, IDENT e le finestre RAM fisse; nessun servizio sperimentale E1.";
            center.Controls.Add(summary,1,0);t.Controls.Add(center,0,3);
            Columns(samples,new[]{"#","Inizio","Fine","Tipo"}.Concat(Protocol.Channels).ToArray());samples.Columns[3].FillWeight=160;samples.Columns[0].FillWeight=50;t.Controls.Add(samples,0,4);
            var footer=Flow();var l1=LabelText("Grafico:",true);l1.Width=65;l1.Height=32;l1.Dock=DockStyle.None;footer.Controls.Add(l1);AddChoices(channel,Protocol.Channels);channel.SelectedIndexChanged+=(s,e)=>{plot.Channel=Math.Max(0,channel.SelectedIndex);plot.Invalidate();};footer.Controls.Add(channel);
            var l2=LabelText("Velocita replay:",true);l2.Width=125;l2.Height=32;l2.Dock=DockStyle.None;footer.Controls.Add(l2);AddChoices(rate,"10 campioni/s","20 campioni/s","40 campioni/s");footer.Controls.Add(rate);
            copyReport=ButtonText("Copia report",()=>{if(current!=null)Clipboard.SetText(Protocol.Summary(current));});footer.Controls.Add(copyReport);footer.Controls.Add(ButtonText("Salva demo JSON",SaveDemo));t.Controls.Add(footer,0,5);
        }
        private void MakeAds(){
            var page=Page("Log ADS esistenti");tabs.TabPages.Add(page);var t=Table(3);t.RowStyles.Add(new RowStyle(SizeType.Absolute,45));t.RowStyles.Add(new RowStyle(SizeType.Absolute,36));t.RowStyles.Add(new RowStyle(SizeType.Percent,100));page.Controls.Add(t);
            var f=Flow();f.Controls.Add(ButtonText("Importa CSV ADS",ImportAds,true));adsExport=ButtonText("Esporta dati filtrati",ExportAds);adsExport.Enabled=false;f.Controls.Add(adsExport);var l=LabelText("Risultato:",true);l.Dock=DockStyle.None;l.Width=82;l.Height=34;f.Controls.Add(l);adsFilter.Width=250;f.Controls.Add(adsFilter);adsFilter.SelectedIndexChanged+=(s,e)=>RefreshAds();t.Controls.Add(f,0,0);
            t.Controls.Add(adsStatus,0,1);Columns(adsGrid,"ms","Modalita","Job","Risultato","Valore EDIABAS","Unita","Stato","Qualita","Raw stato","Raw dec","Raw hex","Indirizzo");adsGrid.Columns[3].FillWeight=180;adsGrid.Columns[8].FillWeight=130;
            adsGrid.VirtualMode=true;adsGrid.CellValueNeeded+=(s,e)=>{if(e.RowIndex<0||e.RowIndex>=adsRows.Count)return;AdsRow r=adsRows[e.RowIndex];object[] v={r.Elapsed,r.Mode,r.Job,r.Result,r.Value,r.Unit,r.Status,r.Quality,r.RawStatus,r.RawDec,r.RawHex,r.RawAddress};e.Value=v[e.ColumnIndex];};t.Controls.Add(adsGrid,0,2);
        }
        private async void Scan(){
            scan.Enabled=false;inventoryExport.Enabled=false;inventoryStatus.Text="Ricerca dispositivi Windows in corso...";
            try{inventory=await Task.Run(()=>Inventory.Scan());ports.Rows.Clear();portSelect.Items.Clear();portSelect.Items.Add("Nessuna");portSelect.SelectedIndex=0;
                foreach(PortRecord p in inventory.Ports){ports.Rows.Add(p.Port,p.Vid,p.Pid,p.Hint,p.Status,p.Driver);portSelect.Items.Add(p.Port);}
                if(inventory.Ports.Count==1)portSelect.SelectedIndex=1;
                inventoryStatus.Text=inventory.Ports.Count+" porta/e rilevata/e | "+inventory.Method+" | Nessuna porta aperta.";inventoryExport.Enabled=true;
            }catch(Exception e){inventoryStatus.Text="Inventario non disponibile: "+e.Message;}finally{scan.Enabled=true;}
        }
        private object PortData(PortRecord p){return new {port=p.Port,vid=p.Vid,pid=p.Pid,status=p.Status,driver_version=p.Driver,method=p.Method,hint=p.Hint};}
        private void ExportInventory(){SaveJson("SW914-KDcan-inventario.json",new{version="1.0-rc1",scope="read-only Windows inventory, no port opened",source=inventory.Method,ports=inventory.Ports.Select(PortData).ToArray()});}
        private void ExportProfile(){
            int number;string b=baud.Text.Trim();if(b!=""&&(!Int32.TryParse(b,NumberStyles.None,CultureInfo.InvariantCulture,out number)||number<1||number>3000000)){Fail("Baud non valido; lasciarlo vuoto se non misurato.");return;}
            PortRecord p=inventory.Ports.FirstOrDefault(x=>x.Port==Convert.ToString(portSelect.SelectedItem));
            SaveJson("SW914-KDcan-profilo-non-validato.json",new{version="1.0-rc1",validated=false,port_opened=false,adapter=p==null?null:PortData(p),baud=b,data_bits=bits.Text,parity=parity.Text,stop_bits=stop.Text,local_echo=echo.Text,scope="candidate settings only; not applied"});
        }
        private string DemoJson(){using(Stream s=Assembly.GetExecutingAssembly().GetManifestResourceStream("demo_capture.json")){if(s==null)throw new IOException("Demo non inclusa.");using(var reader=new StreamReader(s,Encoding.UTF8))return reader.ReadToEnd();}}
        private void LoadDemo(){if(traceLoading)return;try{Capture c=Protocol.Parse(DemoJson());Result r=Protocol.Analyze(c);DemoSession.Verify(c,r,false);SetData(r,false);tabs.SelectedIndex=1;}catch(Exception e){Fail(e.Message);}}
        private void SaveDemo(){try{SaveText("SW914-demo-synthetic.json","JSON|*.json",DemoJson());}catch(Exception e){Fail(e.Message);}}
        private async void ImportTrace(){
            if(traceLoading)return;
            using(var d=new OpenFileDialog{Filter="Traccia JSON|*.json",Title="Importa traccia direzionale (eco rimossa)"}){
                if(d.ShowDialog()!=DialogResult.OK)return;traceLoading=true;SetData(null,false);provenance.Text="Validazione traccia in corso...";
                try{string path=d.FileName;Result r=await Task.Run(()=>Protocol.Analyze(Protocol.Parse(Protocol.ReadLimited(path))));SetData(r,true);}catch(Exception e){SetData(null,false);Fail("Traccia rifiutata: "+e.Message);}finally{traceLoading=false;}
            }
        }
        private void SetData(Result r,bool all){SetPlaying(false);current=r;visible=all&&r!=null?r.Samples.Count:0;plot.Data=r;summary.Text=r==null?"Traccia rifiutata o nessuna traccia.":Protocol.Summary(r);RefreshSamples();}
        private void SetPlaying(bool p){playing=p;if(p)timer.Start();else timer.Stop();UpdateButtons();}
        private void UpdateButtons(){if(play==null)return;play.Enabled=current!=null&&current.Samples.Count>0&&!playing;pause.Enabled=playing;reset.Enabled=current!=null;export.Enabled=current!=null&&visible>0;copyReport.Enabled=current!=null;}
        private void RefreshSamples(){
            countLabel.Text="Campioni: "+visible+(current==null?"":" / "+current.Samples.Count);
            provenance.Text=current==null?"Nessuna traccia caricata.":current.Evidence;provenance.ForeColor=current!=null&&current.Source=="synthetic"?Theme.Amber:Theme.Muted;
            samples.Rows.Clear();for(int i=Math.Max(0,visible-80);i<visible;i++){Sample s=current.Samples[i];samples.Rows.Add(new object[]{i+1,s.Start,s.End,s.Kind=="stock_pair"?"Coppia":"2 letture"}.Concat(s.Values.Select(v=>(object)(v.HasValue?v.Value.ToString():""))).ToArray());}
            for(int j=0;j<7;j++)rawLabels[j].Text=visible>0?(current.Samples[visible-1].Values[j].HasValue?current.Samples[visible-1].Values[j].Value.ToString():"-"):"-";
            if(samples.Rows.Count>0&&samples.IsHandleCreated&&samples.DisplayedRowCount(false)>0)samples.FirstDisplayedScrollingRowIndex=Math.Max(0,samples.Rows.Count-samples.DisplayedRowCount(false));
            plot.SampleCount=visible;plot.Invalidate();UpdateButtons();
        }
        private void ExportSamples(){if(current==null||visible==0)return;using(var d=new SaveFileDialog{Filter="CSV|*.csv",FileName="SW914-"+current.Source+"-raw.csv",OverwritePrompt=true}){if(d.ShowDialog()==DialogResult.OK)try{Protocol.WriteSamples(d.FileName,current,visible);}catch(Exception e){Fail(e.Message);}}}
        private async void ImportAds(){if(adsLoading)return;using(var d=new OpenFileDialog{Filter="CSV ADS|*.csv",Title="Importa un log ADS esistente"}){
            if(d.ShowDialog()!=DialogResult.OK)return;adsLoading=true;ads=null;RefreshAds();adsStatus.Text="Lettura CSV...";
            try{string p=d.FileName;ads=await Task.Run(()=>Protocol.ReadAds(p));adsFilter.Items.Clear();adsFilter.Items.Add("Tutti");foreach(string name in ads.Rows.Select(r=>r.Result).Distinct().OrderBy(x=>x))adsFilter.Items.Add(name);adsFilter.SelectedIndex=0;RefreshAds();}catch(Exception e){ads=null;RefreshAds();Fail(e.Message);}finally{adsLoading=false;}
        }}
        private void RefreshAds(){adsRows=ads==null?new List<AdsRow>():ads.Rows.Where(r=>adsFilter.SelectedIndex<=0||r.Result==adsFilter.Text).ToList();adsGrid.RowCount=adsRows.Count;adsGrid.Invalidate();adsExport.Enabled=adsRows.Count>0;adsStatus.Text=ads==null?"Nessun CSV ADS.":adsRows.Count+" righe mostrate / "+ads.Rows.Count+" | IDENT esclusi: "+ads.IdentitySkipped+" | Righe non valide: "+ads.Skipped+" | Dati importati, non K-Line fisica.";}
        private void ExportAds(){if(adsRows.Count==0)return;using(var d=new SaveFileDialog{Filter="CSV|*.csv",FileName="SW914-ADS-import-filtrato.csv"}){if(d.ShowDialog()==DialogResult.OK)try{AdsData a=new AdsData();a.Rows.AddRange(adsRows);Protocol.WriteAds(d.FileName,a);}catch(Exception e){Fail(e.Message);}}}
        private void SaveJson(string name,object value){try{SaveText(name,"JSON|*.json",Protocol.Json().Serialize(value)+Environment.NewLine);}catch(Exception e){Fail(e.Message);}}
        private void SaveText(string name,string filter,string text){using(var d=new SaveFileDialog{FileName=name,Filter=filter,OverwritePrompt=true}){if(d.ShowDialog()==DialogResult.OK)try{File.WriteAllText(d.FileName,text,new UTF8Encoding(false));}catch(Exception e){Fail(e.Message);}}}
        private void Fail(string message){MessageBox.Show(this,message,"SW914 Extended Logging",MessageBoxButtons.OK,MessageBoxIcon.Warning);}
        internal void RenderTest(string path){
            ShowInTaskbar=false;Opacity=0;Show();Application.DoEvents();
            LoadDemo();tabs.SelectedIndex=1;PerformLayout();Application.DoEvents();play.PerformClick();
            for(int i=0;i<15;i++){System.Threading.Thread.Sleep(35);Application.DoEvents();}
            if(visible<1)throw new InvalidOperationException("Replay timer did not advance");
            pause.PerformClick();int paused=visible;System.Threading.Thread.Sleep(180);Application.DoEvents();if(visible!=paused||playing)throw new InvalidOperationException("Pause did not stop replay");
            reset.PerformClick();if(visible!=0)throw new InvalidOperationException("Reset failed");
            visible=current.Samples.Count;RefreshSamples();Snapshot(path);
            tabs.SelectedIndex=0;Application.DoEvents();Snapshot(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path)),"adapter-preview.png"));
            tabs.SelectedIndex=2;Application.DoEvents();Snapshot(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path)),"ads-preview.png"));
            tabs.SelectedIndex=3;Application.DoEvents();Snapshot(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path)),"usb-preview.png"));
            tabs.SelectedIndex=4;Application.DoEvents();LoadHistoricalEvidence();Application.DoEvents();Snapshot(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path)),"ifh-preview.png"));
            tabs.SelectedIndex=5;Application.DoEvents();RunTiming(true);Application.DoEvents();if(timingResults.Count!=5||timingResults.Count(x=>x.Complete)<1||timingResults.Count(x=>x.FailClosed)<1)throw new InvalidOperationException("Timing lab smoke test failed");Snapshot(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path)),"timing-preview.png"));
            tabs.SelectedIndex=6;Application.DoEvents();LoadQualificationDemo();Application.DoEvents();if(qualificationCapture==null||!qualificationCapture.ProtocolPassed||qualificationCapture.Origin!="synthetic")throw new InvalidOperationException("Qualification smoke test failed");Snapshot(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path)),"qualification-preview.png"));
            Hide();
        }
        private void Snapshot(string path){using(var bmp=new Bitmap(Width,Height)){DrawToBitmap(bmp,new Rectangle(0,0,Width,Height));bmp.Save(path);}}
    }
    internal static class Program {
        [STAThread]internal static void Main(string[] args){
            Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
            if(args.Length==2&&args[0]=="--render-test"){using(var f=new MainForm()){f.CreateControl();f.RenderTest(args[1]);}return;}
            Application.Run(new MainForm());
        }
    }
}

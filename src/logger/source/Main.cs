using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        Directory.SetCurrentDirectory(AppDomain.CurrentDomain.BaseDirectory);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool demo = Array.IndexOf(args, "--demo") >= 0;
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        string adsPort;
        try
        {
            adsPort = demo ? "COM1" : AdsSettings.Prepare(folder);
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Configurazione ADS", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        Application.Run(new LoggerForm(demo, adsPort));
    }
}

internal sealed class LoggerForm : Form
{
    private readonly bool demo;
    private readonly string adsPort;
    private readonly CheckedListBox channels = new CheckedListBox();
    private readonly DataGridView table = new DataGridView();
    private readonly Label status = new Label();
    private readonly Label destination = new Label();
    private readonly Button start = new Button();
    private readonly Button stop = new Button();
    private readonly Button all = new Button();
    private readonly Button fast = new Button();
    private readonly Button folder = new Button();
    private readonly Dictionary<string, int> rows = new Dictionary<string, int>();
    private CancellationTokenSource cancellation;
    private string lastPath;
    private bool exitAfterStop;

    private static readonly string[] DigitalLabels = {
        "Pieno carico", "Minimo", "Antifurto", "Convertitore WK", "Posizione cambio",
        "Compressore A/C", "Richiesta A/C", "Intervento cambio", "Regolazione lambda", "Riscaldatore lambda"
    };

    internal LoggerForm(bool demo, string adsPort)
    {
        this.demo = demo;
        this.adsPort = adsPort;
        Text = "Mappa B16 Logger v1.2" + (demo ? " — DEMO" : "");
        Font = new Font("Segoe UI", 9);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1000, 620);
        MinimumSize = new Size(785, 470);
        InitializeLayout();
        SetRunning(false);
        status.Text = demo ? "Dati simulati. Nessun uso della porta seriale." : "ADS " + adsPort + " · DME13_4 · In attesa";
    }

    private void InitializeLayout()
    {
        TableLayoutPanel layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(12), ColumnCount = 1, RowCount = 4 };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 44));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 27));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 35));
        Controls.Add(layout);

        FlowLayoutPanel controls = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false };
        ConfigureButton(start, "Avvia log", StartLog);
        ConfigureButton(stop, "Ferma", StopLog);
        ConfigureButton(all, "Tutti i canali", delegate { SelectChannels(false); });
        ConfigureButton(fast, "4 canali rapidi", delegate { SelectChannels(true); });
        ConfigureButton(folder, "Cartella log", OpenFolder);
        controls.Controls.AddRange(new Control[] { start, stop, all, fast, folder });
        layout.Controls.Add(controls, 0, 0);

        status.Dock = DockStyle.Fill;
        status.AutoEllipsis = true;
        layout.Controls.Add(status, 0, 1);

        SplitContainer split = new SplitContainer { Dock = DockStyle.Fill, FixedPanel = FixedPanel.Panel1, Width = 950, SplitterDistance = 250 };
        layout.Controls.Add(split, 0, 2);
        channels.Dock = DockStyle.Fill;
        channels.CheckOnClick = true;
        foreach (Channel channel in Channel.Live) channels.Items.Add(channel.Label, true);
        split.Panel1.Controls.Add(channels);

        table.Dock = DockStyle.Fill;
        table.ReadOnly = true;
        table.AllowUserToAddRows = false;
        table.AllowUserToDeleteRows = false;
        table.RowHeadersVisible = false;
        table.AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill;
        table.SelectionMode = DataGridViewSelectionMode.FullRowSelect;
        string[] columns = { "Parametro", "Valore", "Unità", "Aggiornato", "Esito" };
        int[] widths = { 34, 15, 11, 17, 23 };
        for (int i = 0; i < columns.Length; i++)
        {
            DataGridViewTextBoxColumn column = new DataGridViewTextBoxColumn();
            column.HeaderText = columns[i];
            column.FillWeight = widths[i];
            column.SortMode = DataGridViewColumnSortMode.NotSortable;
            table.Columns.Add(column);
        }
        split.Panel2.Controls.Add(table);

        destination.Dock = DockStyle.Fill;
        destination.AutoEllipsis = true;
        destination.TextAlign = ContentAlignment.MiddleLeft;
        layout.Controls.Add(destination, 0, 3);
    }

    private static void ConfigureButton(Button button, string text, EventHandler click)
    {
        button.Text = text;
        button.AutoSize = true;
        button.MinimumSize = new Size(92, 29);
        button.Click += click;
    }

    private void SelectChannels(bool limited)
    {
        string[] quick = { "STATUS_MOTORDREHZAHL", "STATUS_MOTORTEMPERATUR", "STATUS_DKP", "STATUS_L_SONDE" };
        for (int i = 0; i < Channel.Live.Length; i++)
            channels.SetItemChecked(i, !limited || Array.IndexOf(quick, Channel.Live[i].Job) >= 0);
    }

    private void StartLog(object sender, EventArgs e)
    {
        List<Channel> selected = new List<Channel>();
        foreach (int i in channels.CheckedIndices) selected.Add(Channel.Live[i]);
        if (selected.Count == 0)
        {
            status.Text = "Seleziona almeno un canale.";
            return;
        }

        using (SaveFileDialog dialog = new SaveFileDialog())
        {
            dialog.Filter = "CSV (*.csv)|*.csv";
            dialog.DefaultExt = "csv";
            dialog.AddExtension = true;
            dialog.RestoreDirectory = true;
            dialog.OverwritePrompt = false;
            dialog.FileName = (demo ? "demo-" : "m43-") + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".csv";
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            if (File.Exists(dialog.FileName) || Directory.Exists(dialog.FileName + ".raw") || File.Exists(dialog.FileName + ".raw"))
            {
                status.Text = "Il file esiste già. Scegli un nome nuovo.";
                return;
            }
            lastPath = dialog.FileName;
        }

        Channel[] selection = selected.ToArray();
        table.Rows.Clear();
        rows.Clear();
        foreach (Channel channel in selection)
        {
            for (int i = 0; i < channel.Fields.Length; i++)
            {
                string label = channel == Channel.Live[Channel.Live.Length - 1] ? DigitalLabels[i] : channel.Label;
                rows[channel.Fields[i]] = table.Rows.Add(label, "—", "—", "—", "In attesa");
            }
        }
        cancellation = new CancellationTokenSource();
        CancellationToken token = cancellation.Token;
        SetRunning(true);
        destination.Text = lastPath;
        status.Text = "Identificazione centralina in corso…";
        string path = lastPath;
        Thread worker = new Thread(delegate() { Run(path, selection, token); });
        worker.IsBackground = true;
        worker.Start();
    }

    private void Run(string path, Channel[] selected, CancellationToken token)
    {
        string message = "Registrazione terminata.";
        try
        {
            using (IDiagnostic ecu = demo ? (IDiagnostic)new DemoDiagnostic() : new AdsDiagnostic(AppDomain.CurrentDomain.BaseDirectory, adsPort, path + ".raw"))
            {
                Acquisition.Record(path, selected, demo, ecu, token, delegate(int cycle, long elapsed, Channel channel, Result result)
                {
                    BeginInvoke(new Action(delegate { ShowResult(cycle, elapsed, channel, result); }));
                });
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception error) { message = error.Message; }

        BeginInvoke(new Action(delegate
        {
            cancellation.Dispose();
            cancellation = null;
            SetRunning(false);
            status.Text = message;
            if (exitAfterStop) Close();
        }));
    }

    private void ShowResult(int cycle, long elapsed, Channel channel, Result result)
    {
        if (cancellation.IsCancellationRequested) return;
        if (cycle == 0)
        {
            status.Text = "M43_172 · Identificazione riuscita";
            return;
        }

        foreach (string field in channel.Fields)
        {
            string value = result.Value(field);
            string quality = Acquisition.Quality(channel, result, value);
            DataGridViewRow row = table.Rows[rows[field]];
            row.Cells[1].Value = value ?? "—";
            row.Cells[2].Value = result.Unit ?? "—";
            row.Cells[3].Value = result.Received.ToString("HH:mm:ss.fff", CultureInfo.InvariantCulture);
            row.Cells[4].Value = quality == "UNVERIFIED_VOLTAGE" ? "Da verificare" :
                quality == "NO_RESULT" ? "Dato assente" : result.Status;
        }
        status.Text = String.Format(CultureInfo.CurrentCulture, "{0} · Ciclo {1} · {2:0.0} s · Ultimo job {3} ms",
            demo ? "DEMO" : "ADS " + adsPort, cycle, elapsed / 1000.0, result.Duration);
    }

    private void StopLog(object sender, EventArgs e)
    {
        if (cancellation == null) return;
        cancellation.Cancel();
        stop.Enabled = false;
        status.Text = "Chiusura della sessione ADS…";
    }

    private void OpenFolder(object sender, EventArgs e)
    {
        if (lastPath != null) Process.Start(Path.GetDirectoryName(lastPath));
    }

    private void SetRunning(bool running)
    {
        start.Enabled = !running;
        stop.Enabled = running;
        channels.Enabled = all.Enabled = fast.Enabled = !running;
        folder.Enabled = lastPath != null;
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (cancellation != null)
        {
            exitAfterStop = true;
            StopLog(this, EventArgs.Empty);
            e.Cancel = true;
        }
        base.OnFormClosing(e);
    }
}

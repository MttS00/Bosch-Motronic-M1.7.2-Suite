using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new LogViewer(args.Length == 1 ? args[0] : null));
    }
}

internal sealed class LogViewer : Form
{
    private readonly CheckedListBox channels = new CheckedListBox();
    private readonly Panel canvas = new Panel();
    private readonly Timeline timeline = new Timeline();
    private readonly Label summary = new Label();
    private readonly Label selection = new Label();
    private readonly Button open = new Button();
    private readonly Button reload = new Button();
    private readonly Button reset = new Button();
    private readonly Button example = new Button();
    private readonly Button clear = new Button();
    private LogData log;
    private bool loading;
    private bool filling;

    internal LogViewer(string startupPath)
    {
        Text = "Mappa B16 · Lettore log";
        Font = new Font("Segoe UI", 9);
        ClientSize = new Size(1060, 675);
        MinimumSize = new Size(760, 470);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(245, 249, 250);
        BuildLayout();
        SetBusy(false);
        summary.Text = "Apri un CSV di Mappa B16 Logger.";
        if (!String.IsNullOrEmpty(startupPath)) Shown += delegate { LoadLog(startupPath, false); };
    }

    private void BuildLayout()
    {
        TableLayoutPanel layout = new TableLayoutPanel {
            Dock = DockStyle.Fill, Padding = new Padding(12), ColumnCount = 1, RowCount = 4
        };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 41));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 40));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 27));
        Controls.Add(layout);

        FlowLayoutPanel toolbar = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false };
        SetButton(open, "Apri CSV", ChooseFile);
        SetButton(reload, "Ricarica", delegate { if (log != null) LoadLog(log.Path, true); });
        SetButton(reset, "Vista completa", delegate { timeline.ResetView(); });
        SetButton(example, "Apri esempio", delegate { LoadLog(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "esempio.csv"), false); });
        SetButton(clear, "Deseleziona tutti", delegate { ClearSelection(); });
        toolbar.Controls.AddRange(new Control[] { open, reload, reset, example, clear });
        layout.Controls.Add(toolbar, 0, 0);

        summary.Dock = DockStyle.Fill;
        summary.AutoEllipsis = true;
        layout.Controls.Add(summary, 0, 1);

        SplitContainer split = new SplitContainer {
            Dock = DockStyle.Fill, FixedPanel = FixedPanel.Panel1, Width = 990,
            SplitterDistance = 238, Panel1MinSize = 160, Panel2MinSize = 375
        };
        layout.Controls.Add(split, 0, 2);

        channels.Dock = DockStyle.Fill;
        channels.CheckOnClick = true;
        channels.ItemCheck += delegate
        {
            if (!filling) BeginInvoke(new Action(delegate { UpdatePlot(false); }));
        };
        split.Panel1.Controls.Add(channels);

        canvas.Dock = DockStyle.Fill;
        canvas.BackColor = Color.White;
        canvas.AutoScroll = true;
        canvas.Resize += delegate { ResizePlot(); };
        timeline.Location = Point.Empty;
        canvas.Controls.Add(timeline);
        split.Panel2.Controls.Add(canvas);

        selection.Dock = DockStyle.Fill;
        selection.TextAlign = ContentAlignment.MiddleLeft;
        selection.Text = "Rotellina sul grafico per zoom · trascina per spostarti · puntatore per leggere i campioni";
        layout.Controls.Add(selection, 0, 3);

        AllowDrop = true;
        DragEnter += delegate(object sender, DragEventArgs e)
        {
            if (!loading && e.Data.GetDataPresent(DataFormats.FileDrop)) e.Effect = DragDropEffects.Copy;
        };
        DragDrop += delegate(object sender, DragEventArgs e)
        {
            string[] paths = e.Data.GetData(DataFormats.FileDrop) as string[];
            if (paths != null && paths.Length != 0) LoadLog(paths[0], false);
        };
    }

    private static void SetButton(Button button, string text, EventHandler handler)
    {
        button.Text = text;
        button.AutoSize = true;
        button.MinimumSize = new Size(92, 29);
        button.Click += handler;
    }

    private void ChooseFile(object sender, EventArgs e)
    {
        using (OpenFileDialog dialog = new OpenFileDialog())
        {
            dialog.Filter = "Log CSV (*.csv)|*.csv";
            dialog.RestoreDirectory = true;
            if (dialog.ShowDialog(this) == DialogResult.OK) LoadLog(dialog.FileName, false);
        }
    }

    private void LoadLog(string path, bool keepSelection)
    {
        if (loading) return;
        HashSet<string> previous = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (keepSelection && log != null)
            foreach (int i in channels.CheckedIndices) previous.Add(log.Signals[i].Key);

        SetBusy(true);
        summary.Text = "Lettura di " + Path.GetFileName(path) + "…";
        BackgroundWorker worker = new BackgroundWorker();
        worker.DoWork += delegate(object sender, DoWorkEventArgs e) { e.Result = LogData.Read(path); };
        worker.RunWorkerCompleted += delegate(object sender, RunWorkerCompletedEventArgs e)
        {
            worker.Dispose();
            if (IsDisposed) return;
            if (e.Error != null)
            {
                SetBusy(false);
                summary.Text = e.Error.Message;
                return;
            }
            log = (LogData)e.Result;
            PopulateChannels(keepSelection, previous);
            UpdatePlot(true);
            SetBusy(false);
            string engine;
            string description = log.Identity.TryGetValue("ID_MOTOR", out engine) && !String.IsNullOrEmpty(engine) ? " · " + engine : "";
            summary.Text = (log.Demo ? "DEMO · " : "") + Path.GetFileName(path) + description + "   |   " +
                log.Signals.Count + " canali · " + log.Valid + " campioni validi · " + log.Duration.ToString("0.0") + " s" +
                (log.IgnoredRows == 0 ? "" : " · righe ignorate: " + log.IgnoredRows);
            Text = "Mappa B16 · Lettore log" + (log.Demo ? " · DEMO" : "");
        };
        worker.RunWorkerAsync();
    }

    private void PopulateChannels(bool keepSelection, HashSet<string> previous)
    {
        filling = true;
        channels.BeginUpdate();
        channels.Items.Clear();
        int picked = 0, firstValid = -1;
        string[] initial = { "STATUS_MOTORDREHZAHL_WERT", "STATUS_MOTORTEMPERATUR_WERT", "STATUS_DKP_WERT" };
        foreach (Signal signal in log.Signals)
        {
            string label = signal.Label;
            if (signal.Unverified) label += " *";
            if (signal.Good == 0) label += " (nessun dato)";
            bool selected = keepSelection ? previous.Contains(signal.Key) : Array.IndexOf(initial, signal.Key) >= 0 && signal.Good > 0;
            if (signal.Good > 0 && firstValid < 0) firstValid = channels.Items.Count;
            channels.Items.Add(label, selected);
            if (selected) picked++;
        }
        if (!keepSelection && picked == 0 && firstValid >= 0) channels.SetItemChecked(firstValid, true);
        channels.EndUpdate();
        filling = false;
    }

    private void ClearSelection()
    {
        filling = true;
        while (channels.CheckedIndices.Count > 0) channels.SetItemChecked(channels.CheckedIndices[0], false);
        filling = false;
        UpdatePlot(false);
    }

    private void UpdatePlot(bool resetView)
    {
        if (log == null) return;
        List<Signal> selected = new List<Signal>();
        foreach (int i in channels.CheckedIndices) selected.Add(log.Signals[i]);
        timeline.UpdateSignals(selected, log.Duration, resetView);
        ResizePlot();
    }

    private void ResizePlot()
    {
        int required = timeline.MinimumPlotHeight;
        canvas.AutoScrollMinSize = new Size(0, required);
        timeline.Size = new Size(Math.Max(1, canvas.ClientSize.Width), Math.Max(required, canvas.ClientSize.Height));
    }

    private void SetBusy(bool busy)
    {
        loading = busy;
        open.Enabled = example.Enabled = !busy;
        reload.Enabled = reset.Enabled = clear.Enabled = channels.Enabled = !busy && log != null;
        UseWaitCursor = busy;
    }
}

// Logger K-Line di sola lettura per SW914, versione a finestre: si avvia con un doppio clic.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Ports;
using System.Threading;
using System.Windows.Forms;

internal sealed class MainForm : Form
{
    private static readonly string[][] Gauges =
    {
        new[] { "rpm_wide", "Giri motore", "0", "" },
        new[] { "battery_v", "Batteria", "0.0", "V" },
        new[] { "coolant_c_prg", "Acqua *", "0", "°C" },
        new[] { "intake_c_prg", "Aria aspirata *", "0", "°C" },
        new[] { "throttle_v_prg", "Farfalla RAM *", "0.00", "V" },
        new[] { "lmm_v_prg", "Debimetro *", "0.00", "V" },
        new[] { "load_ms_prg", "Carico *", "0.00", "ms" },
        new[] { "injection_ms_est", "Iniezione (stima) *", "0.00", "ms" },
        new[] { "ignition_deg_prg", "Anticipo *", "0.0", "°" },
        new[] { "lambda_v_prg", "Sonda lambda *", "0.00", "V" },
        new[] { "lambda_int_prg", "Correzione lambda *", "0", "" },
        new[] { "speed_kmh_prg", "Velocità *", "0", "km/h" },
        new[] { "knock_retard_raw", "Ritiro battito *", "0", "" },
        new[] { "knock_sensor_raw", "Sensore battito *", "0", "" },
        new[] { "adc04_raw", "ADC04 diretto", "0", "" },
        new[] { "adc04_v_prg", "ADC04 V *", "0.00", "V" }
    };

    private readonly ComboBox cableList = new ComboBox();
    private readonly ComboBox portList = new ComboBox();
    private readonly ComboBox profileList = new ComboBox();
    private readonly Button markButton = new Button();
    private readonly Button startButton = new Button();
    private readonly Button stopButton = new Button();
    private readonly Button folderButton = new Button();
    private readonly Label status = new Label();
    private readonly Label counters = new Label();
    private readonly TextBox messages = new TextBox();
    private readonly Dictionary<string, Label> gaugeValues = new Dictionary<string, Label>();
    private readonly Options automaticOptions;
    private LogEngine engine;
    private Thread worker;
    private bool closeWhenDone;

    public MainForm(Options automaticOptions)
    {
        this.automaticOptions = automaticOptions;
        Text = "SW914 K-Line Logger (sola lettura)";
        Font = new Font("Segoe UI", 9f);
        ClientSize = new Size(620, 662);
        MinimumSize = Size;

        AddControl(new Label { Text = "Cavo:", AutoSize = true }, 12, 17, 0, 0);
        cableList.DropDownStyle = ComboBoxStyle.DropDownList;
        cableList.Items.AddRange(new object[] { "K+DCAN", "ADS" });
        cableList.SelectedIndex = 0;
        AddControl(cableList, 52, 13, 80, 24);
        cableList.SelectedIndexChanged += delegate { ShowCableHint(); };
        AddControl(new Label { Text = "Porta:", AutoSize = true }, 142, 17, 0, 0);
        portList.DropDownStyle = ComboBoxStyle.DropDownList;
        AddControl(portList, 188, 13, 80, 24);
        portList.DropDown += delegate { RefreshPorts(); };
        profileList.DropDownStyle = ComboBoxStyle.DropDownList;
        profileList.Items.AddRange(new object[] { "Veloce", "Completo", "Tutta la RAM", "MapSwitch ADC04", "Rapido RC37/38", "Battito RC39" });
        profileList.SelectedIndex = 1;
        AddControl(profileList, 278, 13, 110, 24);
        startButton.Text = "Avvia";
        AddControl(startButton, 400, 11, 100, 30);
        startButton.Click += delegate { StartLogging(); };
        stopButton.Text = "Ferma";
        stopButton.Enabled = false;
        AddControl(stopButton, 508, 11, 100, 30);
        stopButton.Click += delegate { StopLogging(); };

        status.Font = new Font("Segoe UI", 11f, FontStyle.Bold);
        status.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
        AddControl(status, 12, 50, 596, 44);
        ShowCableHint();

        for (int i = 0; i < Gauges.Length; i++)
        {
            int x = 12 + (i % 4) * 150;
            int y = 100 + (i / 4) * 84;
            Panel panel = new Panel { BorderStyle = BorderStyle.FixedSingle };
            AddControl(panel, x, y, 146, 78);
            panel.Controls.Add(new Label { Text = Gauges[i][1], Location = new Point(6, 6), AutoSize = true });
            Label value = new Label { Text = "–", Location = new Point(2, 26), Size = new Size(140, 46),
                Font = new Font("Segoe UI", 18f), TextAlign = ContentAlignment.MiddleCenter };
            panel.Controls.Add(value);
            gaugeValues[Gauges[i][0]] = value;
        }

        AddControl(new Label { Text = "* non ancora verificato sulla vettura", AutoSize = true, ForeColor = Color.DimGray }, 12, 438, 0, 0);
        markButton.Text = "Segna passo";
        markButton.Enabled = false;
        markButton.Anchor = AnchorStyles.Bottom | AnchorStyles.Right;
        AddControl(markButton, 448, 624, 160, 28);
        markButton.Click += delegate
        {
            engine.Marker++;
            AddMessage(DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture) + " passo " + engine.Marker);
        };
        counters.Anchor = AnchorStyles.Top | AnchorStyles.Right;
        counters.TextAlign = ContentAlignment.TopRight;
        AddControl(counters, 308, 438, 300, 20);
        messages.Multiline = true;
        messages.ReadOnly = true;
        messages.ScrollBars = ScrollBars.Vertical;
        messages.Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right;
        AddControl(messages, 12, 462, 596, 154);
        folderButton.Text = "Apri cartella dei log";
        folderButton.Anchor = AnchorStyles.Bottom | AnchorStyles.Left;
        AddControl(folderButton, 12, 624, 160, 28);
        folderButton.Click += delegate
        {
            Directory.CreateDirectory(LogDirectory());
            Process.Start("explorer.exe", "\"" + LogDirectory() + "\"");
        };

        RefreshPorts();
        if (automaticOptions != null) Shown += delegate { StartLogging(); };
        FormClosing += delegate(object sender, FormClosingEventArgs e)
        {
            // Si chiude solo dopo che il file dei dati è stato completato.
            if (worker == null) return;
            e.Cancel = true;
            closeWhenDone = true;
            StopLogging();
        };
    }

    private void AddControl(Control control, int x, int y, int width, int height)
    {
        control.Location = new Point(x, y);
        if (width > 0) control.Size = new Size(width, height);
        Controls.Add(control);
    }

    private static string LogDirectory()
    {
        return Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "Log SW914");
    }

    private void RefreshPorts()
    {
        string selected = portList.SelectedItem as string;
        portList.Items.Clear();
        portList.Items.AddRange(SerialPort.GetPortNames());
        if (selected != null && portList.Items.Contains(selected)) portList.SelectedItem = selected;
        else if (portList.Items.Count > 0) portList.SelectedIndex = 0;
    }

    private bool AdsSelected
    {
        get { return cableList.SelectedIndex == 1; }
    }

    private void ShowCableHint()
    {
        profileList.Enabled = !AdsSelected;
        SetStatus(AdsSelected
            ? "ADS: premendo Avvia si apre il logger EDIABAS. Scegli la porta seriale dell'interfaccia."
            : "Collega l'adattatore, accendi il quadro (motore spento) e premi Avvia.", Color.Black);
    }

    /// <summary>Con l'interfaccia ADS si usa il logger EDIABAS già esistente, sulla porta scelta qui.</summary>
    private void StartAdsLogger()
    {
        string port = portList.SelectedItem as string;
        if (port == null)
        {
            SetStatus("Nessuna porta COM trovata.", Color.Firebrick);
            RefreshPorts();
            return;
        }
        string settings = Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "logger-ads.txt");
        try
        {
            string launcher = File.Exists(settings) ? File.ReadAllText(settings).Trim() : "";
            if (!File.Exists(launcher))
            {
                using (OpenFileDialog dialog = new OpenFileDialog())
                {
                    dialog.Title = "Indica il file Start-Logger.cmd del logger ADS";
                    dialog.Filter = "Avvio del logger ADS|Start-Logger.cmd";
                    if (dialog.ShowDialog(this) != DialogResult.OK) return;
                    launcher = dialog.FileName;
                }
                File.WriteAllText(settings, launcher);
            }
            string folder = Path.GetDirectoryName(launcher);
            File.WriteAllText(Path.Combine(folder, "ADS-Port.txt"), port);
            Process.Start(new ProcessStartInfo(launcher) { WorkingDirectory = folder });
            SetStatus("Logger ADS avviato su " + port + ": la registrazione prosegue nella sua finestra.", Color.DarkGreen);
        }
        catch (Exception e)
        {
            SetStatus("Impossibile avviare il logger ADS: " + e.Message, Color.Firebrick);
        }
    }

    private void StartLogging()
    {
        if (automaticOptions == null && AdsSelected)
        {
            StartAdsLogger();
            return;
        }
        Options options = automaticOptions;
        if (options == null)
        {
            string port = portList.SelectedItem as string;
            if (port == null)
            {
                SetStatus("Nessuna porta COM trovata: collega l'adattatore USB e riprova.", Color.Firebrick);
                RefreshPorts();
                return;
            }
            options = new Options { Command = "log", PortName = port, Retries = 1000 };
            string[] profiles = { "fast", "complete", "dump", "mapswitch", "stream", "knock" };
            LogEngine.ConfigureProfile(options, profiles[profileList.SelectedIndex]);
            if (options.MapSwitch && MessageBox.Show(this,
                "Prova ADC04 sperimentale: veicolo immobilizzato, quadro acceso, motore spento. Non avviare il motore. Continuare?",
                "MapSwitch ADC04", MessageBoxButtons.OKCancel, MessageBoxIcon.Warning) != DialogResult.OK) return;
            try
            {
                Directory.CreateDirectory(LogDirectory());
            }
            catch (Exception e)
            {
                SetStatus("Impossibile creare la cartella dei log: sposta il programma in Download. " + e.Message, Color.Firebrick);
                return;
            }
            options.OutputPath = Path.Combine(LogDirectory(),
                "sw914-log-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".csv");
        }

        engine = new LogEngine();
        engine.Message = delegate(string text) { Post(delegate { AddMessage(text); }); };
        engine.SessionStarted = delegate
        {
            Post(delegate
            {
                SetStatus("Collegato. Firmware originale: porta ORA il selettore in posizione 1. Firmware RC36: lascialo dov'è.", Color.DarkGreen);
            });
        };
        engine.ConnectionLost = delegate
        {
            Post(delegate { SetStatus("Collegamento perso: rimetti il selettore in posizione 2, riprovo da solo.", Color.DarkOrange); });
        };
        engine.SampleRead = delegate(Dictionary<int, byte> values, int samples, long milliseconds)
        {
            Dictionary<int, byte> copy = new Dictionary<int, byte>(values);
            Post(delegate { ShowSample(copy, samples, milliseconds); });
        };

        startButton.Enabled = false;
        stopButton.Enabled = true;
        cableList.Enabled = false;
        portList.Enabled = false;
        profileList.Enabled = false;
        markButton.Enabled = true;
        SetStatus("Collegamento in corso: motore spento e selettore in posizione 2…", Color.Black);
        LogEngine current = engine;
        worker = new Thread(delegate() { Work(current, options); });
        worker.IsBackground = true;
        worker.Start();
    }

    private void Work(LogEngine current, Options options)
    {
        int result = 1;
        string error = null;
        try
        {
            using (IByteLink link = options.Command == "pipe"
                ? (IByteLink)new PipeLink()
                : new SerialLink(options.PortName, options.Dtr, options.Rts))
            {
                result = current.Run(link, options);
            }
        }
        catch (Exception e)
        {
            error = e.Message;
        }
        Post(delegate { Finish(result, error); });
    }

    private void StopLogging()
    {
        if (engine == null) return;
        engine.RequestStop();
        stopButton.Enabled = false;
        SetStatus("Arresto in corso…", Color.Black);
    }

    private void Finish(int result, string error)
    {
        worker = null;
        Environment.ExitCode = result;
        startButton.Enabled = true;
        stopButton.Enabled = false;
        cableList.Enabled = true;
        portList.Enabled = true;
        profileList.Enabled = true;
        markButton.Enabled = false;
        if (error != null) SetStatus("Errore sulla porta: " + error, Color.Firebrick);
        else if (result != 0) SetStatus("Collegamento non riuscito: controlla quadro, motore spento e selettore.", Color.Firebrick);
        else SetStatus("Registrazione terminata. I file sono nella cartella dei log.", Color.Black);
        if (closeWhenDone || automaticOptions != null) Close();
    }

    private void ShowSample(Dictionary<int, byte> values, int samples, long milliseconds)
    {
        foreach (string[] gauge in Gauges)
        {
            double value;
            gaugeValues[gauge[0]].Text = LogEngine.TryConvert(values, gauge[0], out value)
                ? (value.ToString(gauge[2], CultureInfo.CurrentCulture) + " " + gauge[3]).TrimEnd()
                : "–";
        }
        counters.Text = samples + " campioni, " +
            (samples * 1000.0 / Math.Max(1, milliseconds)).ToString("0.0", CultureInfo.CurrentCulture) + " al secondo";
    }

    private void SetStatus(string text, Color color)
    {
        status.Text = text;
        status.ForeColor = color;
    }

    private void AddMessage(string text)
    {
        messages.AppendText(text + Environment.NewLine);
        // Nel collaudo i messaggi vanno anche su stderr: lo stdout trasporta il protocollo.
        if (automaticOptions != null) Console.Error.WriteLine(text);
    }

    private void Post(MethodInvoker action)
    {
        if (IsHandleCreated && !IsDisposed) BeginInvoke(action);
    }

    [STAThread]
    private static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        // Con l'argomento "pipe" la finestra parte da sola: serve al collaudo contro il firmware emulato.
        Options automatic = args.Length > 0 && args[0] == "pipe" ? LogEngine.Parse(args) : null;
        Application.Run(new MainForm(automatic));
        return Environment.ExitCode;
    }
}

package it.mappab16.logger;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.Intent;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.GridLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;

import java.util.Locale;

/** Schermata unica: profilo, avvio, valori principali, segna passo e messaggi. */
public final class MainActivity extends Activity {
    private static final String[] PROFILES = { "fast", "complete", "dump", "mapswitch", "stream", "knock" };
    private static final String[][] GAUGES = {
        { "rpm_wide", "Giri motore", "%.0f" }, { "battery_v", "Batteria V", "%.1f" },
        { "coolant_c_prg", "Acqua °C *", "%.0f" }, { "intake_c_prg", "Aria °C *", "%.0f" },
        { "throttle_v_prg", "Farfalla RAM V *", "%.2f" }, { "lmm_v_prg", "Debimetro V *", "%.2f" },
        { "load_ms_prg", "Carico ms *", "%.2f" }, { "injection_ms_est", "Iniezione ms *", "%.2f" },
        { "ignition_deg_prg", "Anticipo ° *", "%.1f" }, { "lambda_v_prg", "Sonda lambda V *", "%.2f" },
        { "lambda_int_prg", "Correzione lambda *", "%.0f" }, { "speed_kmh_prg", "Velocità km/h *", "%.0f" },
        { "knock_retard_raw", "Ritiro battito *", "%.0f" }, { "knock_sensor_raw", "Sensore battito *", "%.0f" },
        { "adc04_raw", "ADC04 diretto", "%.0f" }, { "adc04_v_prg", "ADC04 V *", "%.2f" }
    };

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final TextView[] gaugeValues = new TextView[GAUGES.length];
    private Spinner profile;
    private Button start, mark;
    private TextView status, counters, log;
    /** Cavo per il quale si sta aspettando il permesso USB. */
    private UsbDevice waiting;
    private String waitingProfile;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 0);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int margin = (int) (12 * getResources().getDisplayMetrics().density);
        root.setPadding(margin, margin, margin, margin);

        profile = new Spinner(this);
        profile.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item,
                new String[] { "Veloce", "Completo", "Tutta la RAM", "MapSwitch ADC04", "Rapido RC37/38", "Battito RC39" }));
        profile.setSelection(1);
        root.addView(profile);
        start = new Button(this);
        start.setOnClickListener(view -> toggle());
        root.addView(start);
        status = new TextView(this);
        status.setTextSize(18);
        root.addView(status);
        counters = new TextView(this);
        root.addView(counters);

        GridLayout grid = new GridLayout(this);
        grid.setColumnCount(2);
        int width = (getResources().getDisplayMetrics().widthPixels - 2 * margin) / 2;
        for (int i = 0; i < GAUGES.length; i++) {
            LinearLayout cell = new LinearLayout(this);
            cell.setOrientation(LinearLayout.VERTICAL);
            TextView title = new TextView(this);
            title.setText(GAUGES[i][1]);
            gaugeValues[i] = new TextView(this);
            gaugeValues[i].setTextSize(28);
            gaugeValues[i].setGravity(Gravity.CENTER_HORIZONTAL);
            cell.addView(title);
            cell.addView(gaugeValues[i]);
            grid.addView(cell, width, LinearLayout.LayoutParams.WRAP_CONTENT);
        }
        root.addView(grid);
        TextView note = new TextView(this);
        note.setText("* non ancora verificato sulla vettura");
        root.addView(note);

        mark = new Button(this);
        mark.setText("Segna passo");
        mark.setOnClickListener(view -> {
            LogEngine engine = LoggerService.engine;
            if (engine != null) LoggerService.addMessage("passo " + (++engine.marker));
        });
        root.addView(mark);
        log = new TextView(this);
        root.addView(log);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(root);
        scroll.setFitsSystemWindows(true);
        setContentView(scroll);
    }

    @Override protected void onResume() {
        super.onResume();
        refresh.run();
    }

    @Override protected void onPause() {
        super.onPause();
        handler.removeCallbacks(refresh);
    }

    private void toggle() {
        if (LoggerService.running) {
            if (LoggerService.engine != null) LoggerService.engine.requestStop();
            return;
        }
        if (waiting != null) {
            waiting = null;
            waitingProfile = null;
            LoggerService.status = "Attesa permesso USB annullata.";
            return;
        }
        if ("mapswitch".equals(PROFILES[profile.getSelectedItemPosition()])) {
            new AlertDialog.Builder(this).setTitle("MapSwitch ADC04")
                .setMessage("Prova sperimentale: veicolo immobilizzato, quadro acceso, motore spento. Non avviare il motore.")
                .setPositiveButton("Continua", (dialog, which) -> connect())
                .setNegativeButton("Annulla", null).show();
        } else connect();
    }

    private void connect() {
        String selectedProfile = PROFILES[profile.getSelectedItemPosition()];
        UsbManager manager = getSystemService(UsbManager.class);
        for (UsbDevice device : manager.getDeviceList().values()) {
            if (device.getVendorId() != FtdiLink.VENDOR_ID || device.getProductId() != FtdiLink.PRODUCT_ID) continue;
            if (manager.hasPermission(device)) {
                begin(device, selectedProfile);
            } else {
                waiting = device;
                waitingProfile = selectedProfile;
                LoggerService.status = "In attesa del permesso USB.";
                int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
                Intent reply = new Intent("it.mappab16.logger.USB").setPackage(getPackageName());
                manager.requestPermission(device, PendingIntent.getBroadcast(this, 0, reply, flags));
            }
            return;
        }
        LoggerService.status = "Cavo non trovato. Serve un K+DCAN con chip FTDI FT232R (0403:6001) e adattatore OTG.";
    }

    private void begin(UsbDevice device, String selectedProfile) {
        waiting = null;
        waitingProfile = null;
        startForegroundService(new Intent(this, LoggerService.class)
                .putExtra(LoggerService.EXTRA_DEVICE, device)
                .putExtra(LoggerService.EXTRA_PROFILE, selectedProfile));
    }

    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            boolean running = LoggerService.running;
            if (waiting != null && getSystemService(UsbManager.class).hasPermission(waiting)) begin(waiting, waitingProfile);
            start.setText(running ? "Ferma" : waiting != null ? "Annulla attesa" : "Avvia");
            profile.setEnabled(!running && waiting == null);
            mark.setVisibility(running ? View.VISIBLE : View.GONE);
            status.setText(LoggerService.status);
            counters.setText(String.format(Locale.ITALY, "Campioni: %d   Al secondo: %.1f",
                    LoggerService.samples, LoggerService.rate));
            for (int i = 0; i < GAUGES.length; i++) {
                Double value = Signals.converted(GAUGES[i][0], LoggerService.values);
                gaugeValues[i].setText(value == null ? "–" : String.format(Locale.ITALY, GAUGES[i][2], value));
            }
            log.setText(LoggerService.messageText());
            handler.postDelayed(this, 300);
        }
    };
}

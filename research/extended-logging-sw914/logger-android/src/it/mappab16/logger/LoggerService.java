package it.mappab16.logger;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.net.Uri;
import android.os.Environment;
import android.os.IBinder;
import android.os.PowerManager;
import android.provider.MediaStore;

import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Registrazione in primo piano: continua anche a schermo spento. I file finiscono in Download/Log SW914. */
public final class LoggerService extends Service {
    static final String EXTRA_DEVICE = "device";
    static final String EXTRA_PROFILE = "profile";

    // Stato letto dalla schermata; un solo servizio per volta.
    static volatile boolean running;
    static volatile String status = "Collega il cavo, accendi il quadro (motore spento) e premi Avvia.";
    static volatile Map<Integer, Integer> values = new HashMap<>();
    static volatile int samples;
    static volatile double rate;
    static volatile LogEngine engine;
    private static final LinkedList<String> messages = new LinkedList<>();

    static synchronized String messageText() {
        StringBuilder text = new StringBuilder();
        for (String line : messages) text.append(line).append('\n');
        return text.toString();
    }

    static synchronized void addMessage(String line) {
        messages.addFirst(new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date()) + " " + line);
        while (messages.size() > 30) messages.removeLast();
    }

    @Override public IBinder onBind(Intent intent) {
        return null;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || running) return START_NOT_STICKY;
        NotificationManager notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(
                new NotificationChannel("log", "Registrazione", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(this, "log")
                .setContentTitle("SW914 Logger").setContentText("Registrazione in corso")
                .setSmallIcon(android.R.drawable.ic_menu_save).setContentIntent(open).build();
        startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);

        running = true;
        samples = 0;
        rate = 0;
        values = new HashMap<>();
        final UsbDevice device = intent.getParcelableExtra(EXTRA_DEVICE);
        final String profile = intent.getStringExtra(EXTRA_PROFILE);
        final LogEngine current = new LogEngine(new LogEngine.Listener() {
            private long first = -1;

            @Override public void message(String text) {
                addMessage(text);
            }

            @Override public void sessionStarted() {
                status = "Collegato. Porta ORA il selettore in posizione 1.";
            }

            @Override public void connectionLost() {
                status = "Rimetti il selettore in posizione 2: nuovo tentativo tra poco.";
            }

            @Override public void sample(Map<Integer, Integer> read, int count, long millis) {
                values = new HashMap<>(read);
                samples = count;
                if (first < 0) first = millis;
                else rate = (count - 1) * 1000.0 / (millis - first);
            }
        });
        engine = current;
        new Thread(() -> record(current, device, profile), "sw914-log").start();
        return START_NOT_STICKY;
    }

    private void record(LogEngine current, UsbDevice device, String profile) {
        PowerManager.WakeLock lock = getSystemService(PowerManager.class)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sw914:log");
        lock.acquire(4 * 60 * 60 * 1000L);
        String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
        List<Signals.ReadRange> ranges = Signals.profile(profile);
        status = "Collegamento in corso: selettore in posizione 2.";
        try (FtdiLink link = new FtdiLink(getSystemService(UsbManager.class), device);
             Writer csv = open("sw914-log-" + stamp + ".csv", "text/csv");
             Writer trace = new LazyWriter("sw914-log-" + stamp + ".trace.txt")) {
            current.stream = "stream".equals(profile) || "full".equals(profile);
            current.stoppedThrottle = "full".equals(profile);
            boolean completed = current.run(link, ranges, "mapswitch".equals(profile), 0, 1000, csv, trace);
            status = completed ? "Registrazione salvata in Download/Log SW914." : "Collegamento non riuscito.";
        } catch (Exception e) {
            status = "Errore: " + e.getMessage();
            addMessage(status);
        } finally {
            running = false;
            if (lock.isHeld()) lock.release();
            stopForeground(true);
            stopSelf();
        }
    }

    private Writer open(String name, String type) throws IOException {
        ContentValues entry = new ContentValues();
        entry.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        entry.put(MediaStore.MediaColumns.MIME_TYPE, type);
        entry.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Log SW914");
        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, entry);
        if (uri == null) throw new IOException("Impossibile creare il file " + name);
        return new OutputStreamWriter(getContentResolver().openOutputStream(uri), StandardCharsets.UTF_8);
    }

    /** La traccia dei byte viene creata solo se c'è qualcosa da scrivere. */
    private final class LazyWriter extends Writer {
        private final String name;
        private Writer target;

        LazyWriter(String name) {
            this.name = name;
        }

        @Override public void write(char[] buffer, int offset, int length) throws IOException {
            if (target == null) target = open(name, "text/plain");
            target.write(buffer, offset, length);
        }

        @Override public void flush() throws IOException {
            if (target != null) target.flush();
        }

        @Override public void close() throws IOException {
            if (target != null) target.close();
        }
    }
}

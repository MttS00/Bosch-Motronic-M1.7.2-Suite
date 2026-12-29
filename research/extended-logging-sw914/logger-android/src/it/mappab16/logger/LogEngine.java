package it.mappab16.logger;

import java.io.IOException;
import java.io.Writer;
import java.math.RoundingMode;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Ciclo di registrazione; scrive lo stesso formato CSV del logger per PC. */
final class LogEngine {
    interface Listener {
        void message(String text);
        void sessionStarted();
        void connectionLost();
        void sample(Map<Integer, Integer> values, int samples, long millis);
    }

    private static final int TRACE_CAPACITY = 300;

    private final DecimalFormat format = new DecimalFormat("0.###", DecimalFormatSymbols.getInstance(Locale.US));
    private final Listener listener;
    private volatile boolean stopRequested;
    /** Numero del passo di prova corrente, scritto in ogni riga. */
    volatile int marker;

    LogEngine(Listener listener) {
        this.listener = listener;
        format.setRoundingMode(RoundingMode.HALF_UP);
    }

    void requestStop() {
        stopRequested = true;
    }

    /** Restituisce vero se la registrazione termina regolarmente. maximumSamples 0 = senza limite. */
    boolean run(ByteLink link, List<Signals.ReadRange> ranges, int maximumSamples, int retries,
            Writer csv, Writer trace) throws IOException {
        TracingLink traced = new TracingLink(link);
        csv.write(header(ranges) + "\n");
        long start = System.nanoTime();
        int samples = 0, failures = 0, session = 0, echoMismatches = 0;
        List<Signals.ReadRange> slow = new ArrayList<>();
        for (Signals.ReadRange range : ranges) if (range.slow) slow.add(range);

        while (!finished(maximumSamples, samples)) {
            DiagnosticSession diagnostic = new DiagnosticSession(traced, true);
            try {
                int blocks = diagnostic.connect();
                session++;
                listener.message("Sessione " + session + " attiva (" + blocks + " blocchi di identificazione).");
                listener.sessionStarted();
                // I valori lenti restano quelli dell'ultima lettura della stessa sessione.
                Map<Integer, Integer> values = new HashMap<>();
                int cycle = 0;
                while (!finished(maximumSamples, samples)) {
                    for (Signals.ReadRange range : ranges) {
                        // Il primo campione legge tutto, i successivi un solo intervallo lento.
                        if (range.slow && cycle > 0 && range != slow.get((cycle - 1) % slow.size())) continue;
                        int[] data = diagnostic.readRam(range.address, range.count);
                        for (int i = 0; i < data.length; i++) values.put(range.address + i, data[i]);
                    }
                    cycle++;
                    long millis = (System.nanoTime() - start) / 1000000L;
                    csv.write(row(millis, session, ranges, values) + "\n");
                    csv.flush();
                    samples++;
                    failures = 0;
                    listener.sample(values, samples, millis);
                }
            } catch (DiagnosticException e) {
                failures++;
                listener.message("Collegamento interrotto: " + e.getMessage());
                traced.save(trace, "Collegamento interrotto dopo " + samples + " campioni: " + e.getMessage());
                if (failures > retries) {
                    listener.message("Troppi tentativi falliti. Controlla quadro acceso, motore fermo e selettore in posizione 2.");
                    return false;
                }
                listener.connectionLost();
                traced.waitForBusIdle();
            } catch (IOException e) {
                // Errore della porta (ad esempio cavo scollegato): si salva la traccia prima di uscire.
                traced.save(trace, "Errore della porta dopo " + samples + " campioni: " + e.getMessage());
                throw e;
            } finally {
                echoMismatches += diagnostic.echoMismatches();
            }
        }
        listener.message("Salvati " + samples + " campioni. Echi disturbati tollerati: " + echoMismatches + ".");
        return true;
    }

    private boolean finished(int maximumSamples, int samples) {
        return stopRequested || (maximumSamples > 0 && samples >= maximumSamples);
    }

    private static String header(List<Signals.ReadRange> ranges) {
        StringBuilder header = new StringBuilder("time_ms,session");
        for (Signals.ReadRange range : ranges)
            for (int i = 0; i < range.count; i++) {
                int address = range.address + i;
                header.append(",ram_").append(String.format(Locale.US, address < 0x100 ? "%02X" : "%04X", address));
            }
        for (Signals.Channel channel : Signals.CHANNELS) header.append(',').append(channel.name);
        return header.append(",mark").toString();
    }

    private String row(long millis, int session, List<Signals.ReadRange> ranges, Map<Integer, Integer> values) {
        StringBuilder row = new StringBuilder();
        row.append(millis).append(',').append(session);
        for (Signals.ReadRange range : ranges)
            for (int i = 0; i < range.count; i++) row.append(',').append(values.get(range.address + i));
        for (Signals.Channel channel : Signals.CHANNELS) {
            Double value = channel.convert(values);
            row.append(',');
            if (value != null) row.append(format.format(value.doubleValue()));
        }
        return row.append(',').append(marker).toString();
    }

    /** Conserva in memoria gli ultimi byte scambiati e li salva solo dopo un errore. */
    private static final class TracingLink implements ByteLink {
        private final ByteLink inner;
        private final ArrayDeque<String> events = new ArrayDeque<>();
        private final long start = System.nanoTime();

        TracingLink(ByteLink inner) {
            this.inner = inner;
        }

        @Override public void writeByte(int value) throws IOException {
            inner.writeByte(value);
            add("TX " + String.format(Locale.US, "%02X", value));
        }

        @Override public int readByte(int timeoutMillis) throws IOException {
            int value = inner.readByte(timeoutMillis);
            add(value < 0 ? "RX scaduto" : "RX " + String.format(Locale.US, "%02X", value));
            return value;
        }

        @Override public void sendSlowAddress(int address) throws IOException {
            add("indirizzo a 5 baud " + String.format(Locale.US, "%02X", address));
            inner.sendSlowAddress(address);
            add("indirizzo inviato");
        }

        @Override public void waitForBusIdle() throws IOException {
            inner.waitForBusIdle();
        }

        void save(Writer trace, String reason) throws IOException {
            trace.write("=== " + reason + "\n");
            for (String line : events) trace.write(line + "\n");
            events.clear();
            trace.flush();
        }

        private void add(String what) {
            if (events.size() >= TRACE_CAPACITY) events.removeFirst();
            events.addLast(String.format(Locale.US, "%.1f ", (System.nanoTime() - start) / 1e6) + what);
        }
    }
}

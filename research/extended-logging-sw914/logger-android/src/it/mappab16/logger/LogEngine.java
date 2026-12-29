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
    // Durata dei bit del risveglio: la centralina li campiona una volta per giro (circa 10 ms) e accetta
    // solo 19-21 campioni per bit, quindi a ogni tentativo fallito si prova una durata diversa.
    private static final int[] WAKE_BIT_MILLIS = { 200, 210, 190 };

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
    /** Vero per il profilo che usa la lettura veloce del firmware RC37. */
    boolean stream;
    /** Profilo unico: aggiunge la farfalla letta direttamente quando motore e vettura sono fermi. */
    boolean stoppedThrottle;

    boolean run(ByteLink link, List<Signals.ReadRange> ranges, boolean mapSwitch, int maximumSamples, int retries,
            Writer csv, Writer trace) throws IOException {
        if (mapSwitch && (ranges.size() != 2 || ranges.get(0).address != 0x39 || ranges.get(0).count != 4 ||
                ranges.get(0).slow || ranges.get(1).address != 0xA4 || ranges.get(1).count != 1 || ranges.get(1).slow))
            throw new IllegalArgumentException("Profilo MapSwitch non valido.");
        TracingLink traced = new TracingLink(link);
        csv.write(header(ranges, mapSwitch, stoppedThrottle) + "\n");
        csv.flush();
        long start = System.nanoTime();
        int samples = 0, failures = 0, session = 0, echoMismatches = 0, missedWakes = 0;
        List<Signals.ReadRange> slow = new ArrayList<>();
        boolean readThrottle = stoppedThrottle;
        for (Signals.ReadRange range : ranges) if (range.slow) slow.add(range);

        while (!finished(maximumSamples, samples)) {
            DiagnosticSession diagnostic = new DiagnosticSession(traced, true);
            try {
                int bitMillis = WAKE_BIT_MILLIS[missedWakes % WAKE_BIT_MILLIS.length];
                missedWakes++;
                int blocks = diagnostic.connect(bitMillis);
                missedWakes = 0;
                session++;
                listener.message("Sessione " + session + " attiva (" + blocks + " blocchi di identificazione, bit di risveglio " + bitMillis + " ms).");
                listener.sessionStarted();
                // I valori lenti restano quelli dell'ultima lettura della stessa sessione.
                Map<Integer, Integer> values = new HashMap<>();
                int cycle = 0;
                while (!finished(maximumSamples, samples)) {
                    int markStart = marker;
                    long rpmTime = -1, speedTime = -1, adcTime = -1;
                    if (stream) {
                        int[] frame = diagnostic.readStream(ranges.size());
                        for (int i = 0; i < frame.length; i++) values.put(ranges.get(i).address, frame[i]);
                    } else for (Signals.ReadRange range : ranges) {
                        // Il primo campione legge tutto, i successivi un solo intervallo lento.
                        if (range.slow && cycle > 0 && range != slow.get((cycle - 1) % slow.size())) continue;
                        int[] data = diagnostic.readRam(range.address, range.count);
                        if (mapSwitch) {
                            if (range.address == 0x39) rpmTime = (System.nanoTime() - start) / 1000000L;
                            else if (range.address == 0xA4) speedTime = (System.nanoTime() - start) / 1000000L;
                        }
                        for (int i = 0; i < data.length; i++) values.put(range.address + i, data[i]);
                    }
                    if (mapSwitch) {
                        if (stopRequested) break;
                        // Zero diagnostico non dimostra l'arresto fisico.
                        if (values.get(0x3B) != 0 || values.get(0x3C) != 0 || values.get(0xA4) != 0)
                            throw new DiagnosticException("MapSwitch: giri o velocità non a zero. Prova interrotta prima della lettura ADC04.");
                        values.put(Signals.DIRECT_ADC04_KEY, diagnostic.readThrottleAdc04());
                        adcTime = (System.nanoTime() - start) / 1000000L;
                    }
                    if (stoppedThrottle) {
                        // La centralina non aggiorna la farfalla a motore spento: lettura diretta solo da fermi.
                        values.remove(Signals.DIRECT_ADC04_KEY);
                        if (readThrottle && !stopRequested && values.get(0x3B) == 0 && values.get(0x3C) == 0 && values.get(0xA4) == 0) {
                            try {
                                values.put(Signals.DIRECT_ADC04_KEY, diagnostic.readThrottleAdc04());
                            } catch (DiagnosticException e) {
                                readThrottle = false;
                                listener.message("Lettura diretta della farfalla non riuscita: disattivata fino al prossimo avvio.");
                                throw e;
                            }
                        }
                    }
                    cycle++;
                    long millis = (System.nanoTime() - start) / 1000000L;
                    csv.write(row(millis, session, ranges, values, mapSwitch, rpmTime, speedTime, adcTime, markStart) + "\n");
                    csv.flush();
                    samples++;
                    failures = 0;
                    listener.sample(values, samples, millis);
                }
            } catch (DiagnosticException e) {
                failures++;
                listener.message("Collegamento interrotto: " + e.getMessage());
                traced.save(trace, "Collegamento interrotto dopo " + samples + " campioni: " + e.getMessage());
                if (mapSwitch) {
                    listener.message("MapSwitch: prova interrotta, nessuna riconnessione automatica.");
                    return false;
                }
                if (DiagnosticSession.STREAM_UNSUPPORTED.equals(e.getMessage())) return false;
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

    private static String header(List<Signals.ReadRange> ranges, boolean mapSwitch, boolean stoppedThrottle) {
        StringBuilder header = new StringBuilder("time_ms,session");
        for (Signals.ReadRange range : ranges)
            for (int i = 0; i < range.count; i++) {
                int address = range.address + i;
                header.append(",ram_").append(String.format(Locale.US, address < 0x100 ? "%02X" : "%04X", address));
            }
        for (Signals.Channel channel : Signals.CHANNELS) header.append(',').append(channel.name);
        if (mapSwitch) header.append(",adc04_raw,adc04_v_prg,rpm_time_ms,speed_time_ms,adc04_time_ms,mark_end");
        if (stoppedThrottle) header.append(",adc04_raw,adc04_v_prg");
        return header.append(",mark").toString();
    }

    private String row(long millis, int session, List<Signals.ReadRange> ranges, Map<Integer, Integer> values,
            boolean mapSwitch, long rpmTime, long speedTime, long adcTime, int markStart) {
        StringBuilder row = new StringBuilder();
        row.append(millis).append(',').append(session);
        for (Signals.ReadRange range : ranges)
            for (int i = 0; i < range.count; i++) row.append(',').append(values.get(range.address + i));
        for (Signals.Channel channel : Signals.CHANNELS) {
            Double value = channel.convert(values);
            row.append(',');
            if (value != null) row.append(format.format(value.doubleValue()));
        }
        int markEnd = marker;
        if (stoppedThrottle) {
            Integer direct = values.get(Signals.DIRECT_ADC04_KEY);
            if (direct == null) row.append(",,");
            else row.append(',').append(direct.intValue()).append(',').append(format.format(direct * 0.0196));
        }
        if (mapSwitch) {
            int raw = values.get(Signals.DIRECT_ADC04_KEY);
            row.append(',').append(raw).append(',').append(format.format(raw * 0.0196))
                .append(',').append(rpmTime).append(',').append(speedTime).append(',').append(adcTime).append(',').append(markEnd);
        }
        return row.append(',').append(mapSwitch ? markStart : markEnd).toString();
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

        @Override public void sendSlowAddress(int address, int bitMillis) throws IOException {
            add("indirizzo a 5 baud " + String.format(Locale.US, "%02X", address) + " bit " + bitMillis + " ms");
            inner.sendSlowAddress(address, bitMillis);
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

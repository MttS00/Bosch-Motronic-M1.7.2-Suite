package it.mappab16.logger;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Canali convertiti e profili di lettura: stessi nomi e formule del logger per PC. */
final class Signals {
    // Chiave esclusivamente host per mostrare il dato ADC, NON un indirizzo RAM.
    static final int DIRECT_ADC04_KEY = 0x10000;
    static final class Channel {
        final String name;
        final int address;
        final double factor;
        final double offset;
        /** Byte basso all'indirizzo successivo (valore a 16 bit). */
        final boolean word;
        /** Valore memorizzato complementato dal firmware. */
        final boolean inverted;

        Channel(String name, int address, double factor, double offset) {
            this(name, address, factor, offset, false, false);
        }

        Channel(String name, int address, double factor, double offset, boolean word, boolean inverted) {
            this.name = name;
            this.address = address;
            this.factor = factor;
            this.offset = offset;
            this.word = word;
            this.inverted = inverted;
        }

        /** Restituisce null se il byte del canale non è stato letto. */
        Double convert(Map<Integer, Integer> values) {
            Integer high = values.get(address);
            Integer low = word ? values.get(address + 1) : Integer.valueOf(0);
            if (high == null || low == null) return null;
            int raw = word ? high * 256 + low : high;
            if (inverted) raw = (word ? 0xFFFF : 0xFF) - raw;
            return raw * factor + offset;
        }
    }

    static final class ReadRange {
        final int address;
        final int count;
        /** Intervallo che cambia lentamente: se ne legge uno per campione, a rotazione. */
        final boolean slow;

        ReadRange(int address, int count, boolean slow) {
            if (!DiagnosticSession.isReadable(address, count))
                throw new IllegalArgumentException("Intervallo RAM non valido: " + Integer.toHexString(address));
            this.address = address;
            this.count = count;
            this.slow = slow;
        }
    }

    // Il suffisso _prg indica una formula della PRG DME13_4 non verificata sul veicolo.
    static final Channel[] CHANNELS = {
        // Battito: valori grezzi ricavati dal firmware, scala e significato da verificare sulla vettura.
        new Channel("knock_retard_raw", 0x10, 1.0, 0.0),
        new Channel("knock_cylinder_raw", 0x11, 1.0, 0.0),
        new Channel("knock_sensor_raw", 0x77, 1.0, 0.0),
        new Channel("knock_noise_a", 0x87, 1.0, 0.0),
        new Channel("knock_noise_b", 0x88, 1.0, 0.0),
        new Channel("knock_noise_c", 0x89, 1.0, 0.0),
        new Channel("knock_noise_d", 0x8A, 1.0, 0.0),
        new Channel("rpm_prg", 0x3C, 10.0, 0.0),
        new Channel("load_ms_prg", 0x40, 0.05, 0.0),
        new Channel("ignition_deg_prg", 0x50, -0.75, 108.0),
        new Channel("coolant_c_prg", 0x38, 0.65, -32.5),
        new Channel("intake_c_prg", 0x37, 0.65, -33.5),
        // Calibrata col multimetro sulla vettura con un solo punto.
        new Channel("battery_v", 0x36, 0.0678, 0.0),
        new Channel("rpm_wide", 0x3B, 40.0, 0.0),
        new Channel("throttle_v_prg", 0x39, 0.0196, 0.0),
        new Channel("lambda_v_prg", 0x3A, 0.00488, 0.0),
        new Channel("lmm_v_prg", 0x43, 0.0194, 0.0),
        new Channel("injection_ms_est", 0x5B, 0.002, 0.0, true, true),
        new Channel("airflow_kgh_prg", 0x00B3, 0.2, 0.0),
        new Channel("speed_kmh_prg", 0x00A4, 1.102, 0.0),
        new Channel("lambda_int_prg", 0x0211, 1.0, 0.0),
        new Channel("adapt_add_prg", 0x0207, 1.0, 0.0),
        new Channel("adapt_mul_prg", 0x0201, 1.0, 0.0),
        new Channel("purge_adapt_prg", 0x0262, 1.0, 0.0),
        new Channel("idle_air_kgh_prg", 0x0248, 0.2, 0.0)
    };

    static Double converted(String name, Map<Integer, Integer> values) {
        if (name.equals("adc04_raw") || name.equals("adc04_v_prg")) {
            Integer raw = values.get(DIRECT_ADC04_KEY);
            return raw == null ? null : name.equals("adc04_raw") ? raw.doubleValue() : raw * 0.0196;
        }
        for (Channel channel : CHANNELS) if (channel.name.equals(name)) return channel.convert(values);
        return null;
    }

    /** Profili fast, complete, dump e mapswitch. */
    static List<ReadRange> profile(String name) {
        List<ReadRange> ranges = new ArrayList<>();
        if (name.equals("fast")) {
            ranges.add(new ReadRange(0x36, 12, false));
            ranges.add(new ReadRange(0x42, 2, false));
        } else if (name.equals("complete")) {
            int[][] items = { { 0x36, 12 }, { 0x50, 1 }, { 0x5B, 2 }, { 0xA4, 1 }, { 0xB3, 1 },
                { 0x0201, 7 }, { 0x0211, 1 }, { 0x0248, 1 }, { 0x0262, 1 }, { 0x42, 2 } };
            // Il primo blocco (giri, farfalla, lambda, carico) si legge a ogni campione.
            for (int i = 0; i < items.length; i++) ranges.add(new ReadRange(items[i][0], items[i][1], i > 0));
        } else if (name.equals("stream") || name.equals("knock")) {
            // Stesso ordine della tabella nel firmware RC37.
            for (int address : new int[] { 0x3B, 0x3C, 0x40, 0x43, 0x39, 0x3A, 0x36, 0x37, 0x38, 0x50, 0x5B, 0x5C,
                    0x0211, 0x0201, 0x0207, 0x0248, 0x0262, 0xA4, 0xB3 })
                ranges.add(new ReadRange(address, 1, false));
            // Controllo del battito, presenti solo nella lettura veloce del firmware RC39.
            if (name.equals("knock"))
                for (int address : new int[] { 0x10, 0x11, 0x77, 0x87, 0x88, 0x89, 0x8A })
                    ranges.add(new ReadRange(address, 1, false));
        } else if (name.equals("mapswitch")) {
            ranges.add(new ReadRange(0x39, 4, false));
            ranges.add(new ReadRange(0xA4, 1, false));
        } else if (name.equals("dump")) {
            for (int page : new int[] { 0x0000, 0x0200, 0x0500 })
                for (int start = 0; start < 0x100; start += DiagnosticSession.MAXIMUM_READ_COUNT)
                    ranges.add(new ReadRange(page + start, Math.min(DiagnosticSession.MAXIMUM_READ_COUNT, 0x100 - start), false));
        } else {
            throw new IllegalArgumentException("Profilo sconosciuto: " + name);
        }
        return ranges;
    }
}

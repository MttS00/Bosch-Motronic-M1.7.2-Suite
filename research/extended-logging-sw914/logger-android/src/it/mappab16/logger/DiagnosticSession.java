package it.mappab16.logger;

import java.io.IOException;
import java.util.Arrays;

/** Protocollo originale SW914: solo ACK (09), RAM (01) e lettura diretta ADC04 (08, 04). */
final class DiagnosticSession {
    // La risposta parte da XDATA B1 e il firmware a motore acceso scrive da C2 in poi:
    // oltre 13 byte il terminatore del blocco viene sovrascritto (visto in auto il 29/12/2026).
    static final int MAXIMUM_READ_COUNT = 12;
    private static final int DME_ADDRESS = 0x10;
    private static final int ACK_TITLE = 0x09;
    // Lettura veloce, solo con firmware RC37: una richiesta, poi i valori di seguito senza conferme.
    private static final int STREAM_TITLE = 0x42;
    private static final int READ_RAM_TITLE = 0x01;
    private static final int RAM_REPLY_TITLE = 0xFE;
    private static final int READ_ADC_TITLE = 0x08;
    private static final int ADC_REPLY_TITLE = 0xFB;
    private static final int IDENTIFICATION_TITLE = 0xF6;
    private static final int BLOCK_END = 0x03;
    private static final int BYTE_TIMEOUT_MILLIS = 500;
    private static final int SYNC_TIMEOUT_MILLIS = 3000;

    private final ByteLink link;
    private final boolean echo;
    private int counter;
    private int echoMismatches;

    DiagnosticSession(ByteLink link, boolean echo) {
        this.link = link;
        this.echo = echo;
    }

    /** Numero di echi arrivati diversi dal byte inviato e tollerati. */
    int echoMismatches() {
        return echoMismatches;
    }

    /** Wake a 5 baud, sincronizzazione e blocchi di identificazione; restituisce il loro numero. */
    int connect(int bitMillis) throws IOException, DiagnosticException {
        counter = 0;
        link.sendSlowAddress(DME_ADDRESS, bitMillis);
        int value = 0;
        // Gli zeri residui del BREAK precedono il byte di sincronizzazione.
        for (int i = 0; i < 4; i++) {
            value = link.readByte(SYNC_TIMEOUT_MILLIS);
            if (value != 0x00) break;
        }
        if (value != 0x55) throw new DiagnosticException("Nessuna sincronizzazione dalla centralina (atteso 55).");
        expect(0x00, "primo byte chiave");
        expect(0x81, "secondo byte chiave");
        write(0x7E);

        int blocks = 0;
        while (true) {
            int[] block = receiveBlock();
            if (block[2] == ACK_TITLE) return blocks;
            if (block[2] != IDENTIFICATION_TITLE || blocks >= 8)
                throw new DiagnosticException("Identificazione inattesa dalla centralina.");
            blocks++;
            sendBlock(ACK_TITLE, new int[0]);
        }
    }

    /**
     * Sola RAM: byte alto 00 (interna), 02 e 05 (esterna, pagine 0 e 3).
     * Gli altri valori raggiungono porte o periferiche e sono esclusi.
     */
    static boolean isReadable(int address, int count) {
        int page = address >> 8;
        return (page == 0x00 || page == 0x02 || page == 0x05)
                && count >= 1 && count <= MAXIMUM_READ_COUNT && (address & 0xFF) + count <= 0x100;
    }

    int[] readRam(int address, int count) throws IOException, DiagnosticException {
        if (!isReadable(address, count)) throw new IllegalArgumentException("Intervallo RAM non valido.");
        sendBlock(READ_RAM_TITLE, new int[] { count, address >> 8, address & 0xFF });
        int[] reply = receiveBlock();
        if (reply[2] != RAM_REPLY_TITLE || reply.length != count + 4)
            throw new DiagnosticException("Risposta di lettura RAM non valida.");
        sendBlock(ACK_TITLE, new int[0]);
        if (receiveBlock()[2] != ACK_TITLE) throw new DiagnosticException("Conferma della centralina mancante.");
        return Arrays.copyOfRange(reply, 3, reply.length - 1);
    }

    int readThrottleAdc04() throws IOException, DiagnosticException {
        sendBlock(READ_ADC_TITLE, new int[] { 0x04 });
        int[] reply = receiveBlock();
        if (reply.length != 6 || reply[2] != ADC_REPLY_TITLE || reply[3] != 0)
            throw new DiagnosticException("Risposta ADC04 non valida (attesi FB, 00 e un byte).");
        sendBlock(ACK_TITLE, new int[0]);
        int[] ack = receiveBlock();
        if (ack.length != 4 || ack[2] != ACK_TITLE)
            throw new DiagnosticException("Conferma ADC04 non valida.");
        return reply[4];
    }

    /** Valori nell'ordine della tabella RC37: lunghezza, dati, complemento della somma. */
    int[] readStream(int count) throws IOException, DiagnosticException {
        sendBlock(STREAM_TITLE, new int[0]);
        // La centralina originale risponde con un blocco di rifiuto, riconoscibile dalla lunghezza.
        if (read("risposta veloce") != count) throw new DiagnosticException(STREAM_UNSUPPORTED);
        int[] data = new int[count];
        int sum = 0;
        for (int i = 0; i < count; i++) {
            data[i] = read("valore della lettura veloce");
            sum += data[i];
        }
        if (read("somma di controllo") != (~sum & 0xFF))
            throw new DiagnosticException("Somma di controllo della lettura veloce errata.");
        return data;
    }

    static final String STREAM_UNSUPPORTED =
        "La centralina non risponde a questo profilo veloce: Rapido richiede RC37 o RC38, Battito richiede RC39.";

    private void sendBlock(int title, int[] data) throws IOException, DiagnosticException {
        // Vincolo di sola lettura: nessun altro servizio può uscire da questo programma.
        boolean allowed = (title == ACK_TITLE && data.length == 0) ||
            (title == READ_RAM_TITLE && data.length == 3 && isReadable((data[1] << 8) | data[2], data[0])) ||
            (title == STREAM_TITLE && data.length == 0) ||
            (title == READ_ADC_TITLE && data.length == 1 && data[0] == 0x04);
        if (!allowed) throw new IllegalStateException("Servizio non consentito.");
        counter = (counter + 1) & 0xFF;
        int[] block = new int[data.length + 4];
        block[0] = data.length + 3;
        block[1] = counter;
        block[2] = title;
        System.arraycopy(data, 0, block, 3, data.length);
        block[block.length - 1] = BLOCK_END;
        for (int i = 0; i < block.length; i++) {
            write(block[i]);
            if (i < block.length - 1) expect(block[i] ^ 0xFF, "complemento");
        }
    }

    private int[] receiveBlock() throws IOException, DiagnosticException {
        int length = read("lunghezza del blocco");
        if (length < 3 || length > 19) throw new DiagnosticException("Lunghezza del blocco non valida.");
        int[] block = new int[length + 1];
        block[0] = length;
        for (int i = 1; i <= length; i++) {
            write(block[i - 1] ^ 0xFF);
            block[i] = read("byte del blocco");
        }
        counter = (counter + 1) & 0xFF;
        if (block[1] != counter) throw new DiagnosticException("Contatore dei blocchi non allineato.");
        if (block[length] != BLOCK_END) throw new DiagnosticException("Terminatore del blocco mancante.");
        return block;
    }

    private void write(int value) throws IOException, DiagnosticException {
        link.writeByte(value);
        // Un disturbo può alterare solo ciò che rilegge il cavo: decide la risposta della centralina.
        if (echo && read("eco locale") != value) echoMismatches++;
    }

    private int read(String what) throws IOException, DiagnosticException {
        int value = link.readByte(BYTE_TIMEOUT_MILLIS);
        if (value < 0) throw new DiagnosticException("Tempo scaduto in attesa di: " + what + ".");
        return value;
    }

    private void expect(int expected, String what) throws IOException, DiagnosticException {
        if (read(what) != expected) throw new DiagnosticException("Valore inatteso per: " + what + ".");
    }
}

package it.mappab16.logger;

import java.io.IOException;

/** Collegamento a byte con la centralina, indipendente da Android per poterlo collaudare sul PC. */
interface ByteLink {
    void writeByte(int value) throws IOException;

    /** Restituisce il byte ricevuto oppure -1 allo scadere del tempo. */
    int readByte(int timeoutMillis) throws IOException;

    /** Invia l'indirizzo a 5 baud e scarta i disturbi ricevuti durante l'invio. */
    void sendSlowAddress(int address, int bitMillis) throws IOException;

    void waitForBusIdle() throws IOException;
}

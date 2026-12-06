# Mappa B16 — Log ADS e riferimento temporale

Analisi del 6 dicembre 2026. Dati hardware forniti dal proprietario: marcatura Siemens B58024 e quarzo 12 MHz. Equivalenza precisa con il derivato Siemens e attribuzione della licenza AMD non verificate da questa analisi.

## Log
- File: m43-20261205-150331.csv
- SHA-256: 775d9518c720b7c242951dd2fdb0c640387cd36b6b324a1412224340cb763612
- 668 righe; 5 dicembre 2026, 15:03:43–15:06:52 (+01:00).
- Valori già convertiti da EDIABAS; nessuna colonna contenente i telegrammi grezzi o gli indirizzi RAM.
- 667 risultati OKAY e un API_ERROR: IFH-0009 alle 15:06:12, STATUS_ZUENDWINKEL. OKAY indica l’esito del job, non convalida la formula di conversione.
- Regime non nullo nei 13 campioni da 15:04:36 a 15:05:59: 870–1610 giri/min. Prima e dopo risultano zero e diversi segnali ritornano a valori fissi. Le condizioni del veicolo devono essere confermate dal proprietario.
- I job sono sequenziali: i segnali di un ciclo non sono campionati contemporaneamente. Intervallo regime tipico circa 7 secondi; inadatto a ricostruire transitori rapidi.

| Segnale | Minimo log | Massimo log | Unità dichiarata |
|---|---:|---:|---|
| STATUS_MOTORDREHZAHL_WERT | 0 | 1610 | 1/min |
| STATUS_MOTORTEMPERATUR_WERT | -32.5 | 26 | Grad C |
| STATUS_AN_LUFTTEMPERATUR_WERT | -33.5 | 4.85 | Grad C |
| STATUS_UBATT_WERT | 0 | 19.824 | V |
| STATUS_ZUENDWINKEL_WERT | 14.25 | 108 | [Grad KW] |
| STATUS_LAST_WERT | 0 | 4.45 | ms |
| STATUS_LMM_WERT | 0 | 40.4 | kg/h |

La tensione nei campioni attivi è 19,5408–19,824 V ed è già marcata UNVERIFIED_VOLTAGE. Non usarla per calibrare: serve confronto con un multimetro o uno strumento diagnostico verificato. Le temperature fisse iniziali/finali e i 108 gradi non dimostrano guasti né condizioni fisiche reali. LAST è etichettato ms dal logger: non è ancora dimostrato che rappresenti la durata effettiva del comando iniettore.

## Timer: ipotesi verificabile
Ricerca delle sequenze nel CODE combinato già disponibile:
- 0x60DF: 75 C8 85, interpretabile come MOV T2CON,#85h.
- 0x63CD: 53 C8 C5 e 0x63D0: 43 C8 85, interpretabili come AND/OR su T2CON.
- 0x7C4C: 75 C8 01, interpretabile come MOV T2CON,#01h.
Questi riscontri sono ricerche di byte: non costituiscono una nuova validazione completa dei confini delle istruzioni, della raggiungibilità o di tutte le scritture possibili. Occorre tracciare il flusso di inizializzazione e il contesto della configurazione alternativa.

Secondo il manuale Siemens SAB80515/80C515, T2CON è a C8h; il bit 7 T2PS seleziona fosc/24 quando impostato e fosc/12 quando azzerato. Con selezione timer (bit 1:0=01) e quarzo 12 MHz:
- configurazione 85h: 500 kHz, passo 2 microsecondi;
- configurazione 01h: 1 MHz, passo 1 microsecondo.
Conclusione condizionata alla compatibilità effettiva del B58024 con questi registri e all’esecuzione del ramo considerato. Il valore 2 microsecondi è un candidato per il contatore, non una scala universale per mappe, assi o valori RAM. Per un intervallo effettivamente espresso in N tick a 2 microsecondi, t_ms=N*0,002; la relazione tra N e ciascuna cella XDF deve ancora essere dimostrata.

Fonte primaria: Siemens, User’s Manual 08.95, sez. 7.5.1, pagine stampate 86–88 (PDF pagine 85–87): https://www.keil.com/dd/docs/datashts/infineon/80x515_um.pdf

## Prossimo riscontro necessario
Acquisire le risposte diagnostiche grezze insieme ai valori convertiti, conservando nome/versione del PRG e formule del logger; oppure fornire il sorgente del tool. Abbinare poi i campi ai produttori RAM nella ROM. Confermare avviamento e arresto durante il log. Il CSV aiuta a selezionare condizioni e segnali, ma da solo non identifica gli indirizzi delle mappe.

Nessuna modifica alla ROM o alle scale dell’XDF effettuata in questa analisi.

# Mappa B16 — Conversioni diagnostiche DME13_4

Analisi statica del 6 dicembre 2026 del PRG incluso nel logger v1.1.
SHA-256 PRG: 777bf36668a8fa950e41ad5d679ec17f0ca2368ee0d0ab4343e27e17addd267b.
Disassemblato con BimmerDis già disponibile nel progetto. Nessuna esecuzione su ECU.

## Risultato

Il C# copia i risultati EDIABAS senza conversioni. BETRIEBSWMATRIX nel PRG definisce:

| Campo | Sorgente dichiarata | Formula, x byte grezzo | Unità |
|---|---|---|---|
| Regime | RAM 003C | 10*x | giri/min |
| Anticipo ZW | RAM 0050 | 108-0,75*x | gradi albero motore |
| Carico LAST | RAM 0040 | 0,05*x | ms |
| Temperatura motore | RAM 0038 | 0,65*x-32,5 | °C |
| Temperatura aspirata | RAM 0037 | 0,65*x-33,5 | °C |
| Batteria | RAM 0036 | 0,0944*x | V |
| Farfalla DKP_% | RAM 0036 | 0,00488*x | % dichiarata |

I job selezionano la riga per nome e, per TYP=1, eseguono moltiplicazione per FAKT_A e somma di FAKT_B. ORD=-- prende il byte S2[3] e azzera il byte alto. Per RAM, la richiesta costruita è 06 00 01 02 AH AL; il PRG accetta i codici risposta FB, FD o FE a S2[2]. Si tratta del buffer passato a xsend, non necessariamente del telegramma completo sul filo.

## Limiti e incongruenze

Batteria e farfalla percentuale usano lo stesso indirizzo 0036. Esempio: x=208 produce 19,6352 V e 1,01504 %: entrambi presenti nel CSV. Questo dimostra la coerenza numerica con il PRG, non la correttezza fisica delle due etichette. Il PRG è descritto come DME 1.3 per M43 e reca una nota per uso di test; la compatibilità va verificata per ciascun segnale.

La scala regime è su un byte: rappresenta al massimo 2550 giri/min senza ulteriori meccanismi. Non va estesa al campo completo del motore senza riscontro. Il log disponibile resta sotto questo limite.

## Controllo sul CSV

- STATUS_MOTORDREHZAHL_WERT: 25 campioni, compatibilità con byte intero 0–255: True.
- STATUS_LAST_WERT: 25 campioni, compatibilità con byte intero 0–255: True.
- STATUS_ZUENDWINKEL_WERT: 24 campioni, compatibilità con byte intero 0–255: True.
- STATUS_UBATT_WERT: 25 campioni, compatibilità con byte intero 0–255: True.
- STATUS_DKP_WERT: 25 campioni, compatibilità con byte intero 0–255: True.

L'inversione delle formule non recupera telegrammi realmente acquisiti: produce byte compatibili con i valori già convertiti. La verifica non è indipendente dalla conversione del PRG.

## Collegamento alla ricerca ROM

La ricerca precedente identifica RAM40 come ingresso di selezione e interpolazione e ne ricostruisce il produttore a 654E–6568. Il PRG offre ora la candidata scala diagnostica 0,05 ms per unità. Occorre ancora dimostrare che l'indirizzo diagnostico 0040 corrisponda esattamente a quella RAM e che la conversione sia corretta per SW914. Il regime diagnostico usa 003C, mentre diversi assi delle mappe usano RAM3B: non trasferire automaticamente il fattore 10 a quegli assi. La formula dell'anticipo restituito da RAM50 non è automaticamente la formula delle celle delle mappe di accensione.

L'utente ha confermato avviamento/arresto compatibili con la fase attiva del CSV (circa 15:04:36–15:06). Nessuna scala XDF aggiornata in questa fase.

Prossimo passo: tracciare il servizio di lettura RAM del firmware e le relazioni RAM3B/3C e RAM50; acquisire poi telegrammi grezzi e valori convertiti insieme. Il riferimento del Timer 2 a 2 microsecondi resta condizionato al ramo e alla compatibilità hardware.

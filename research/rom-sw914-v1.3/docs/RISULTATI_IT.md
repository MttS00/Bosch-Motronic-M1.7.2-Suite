# Mappa B16 — avanzamento sulla ROM interna

5 dicembre 2026. Documentazione tecnica e sorgenti in inglese per il futuro
repository; questo riepilogo raccoglie i risultati principali in italiano.

## Nuovi risultati della versione 1.1

- Individuato ed eseguito il lettore diretto a 12F4, nel blocco 12EF: il
  pacchetto XDATA0020–0022 contribuisce al calcolo di RAM57–59.
- Verificate la moltiplicazione 0562 e la gestione degli scorrimenti con segno
  05A7, comprese troncature e casi limite.
- Verificato un utilizzo di RAM57–59 a 3140 e singoli frammenti successivi
  di saturazione/complemento e somma sulle coppie di SFR C4:C5 e C6:C7.
- Corretto il percorso iniziale di indagine: il prefisso 104C legge invece
  XDATA0043–004A; la vicinanza delle chiamate non dimostrava il consumo diretto.

Totale: **712.833 casi su frammenti di firmware** e **16 test dell’interprete**.
I test precedenti sono stati rieseguiti con l’interprete esteso. Non è una
verifica dell’intera ECU: interrupt, contatori in esecuzione e periferiche
restano esclusi dal modello.

## Risultati già inclusi dalla versione 1.0

1. Confermata la decodifica dei 226 assi con le istruzioni della ROM catturata:
   57.856 casi, uno per ciascun possibile ingresso di ogni asse.
2. Verificata l'interpolazione intera con arrotondamento della correzione:
   96.512 casi. In discesa, il mezzo passo arrotonda verso il valore più basso.
3. Eseguita la routine completa 0400 su 174 mappe con assi codificati:
   35.444 chiamate. Per le mappe bidimensionali il risultato è ottenuto con
   interpolazioni successive e arrotondamenti intermedi.
4. Confermate le 16 associazioni dei selettori alle otto coppie di mappe usando
   insieme codice esterno e ROM interna, con 1.024 chiamate complete. Le soglie
   grezze restano 104 e 80 per le due famiglie candidate.
5. Ricostruita 0B92: con banco registri 0 legge tre byte, sceglie il valore
   ripetuto se almeno due coincidono, altrimenti usa R5 come riserva. Questo
   chiarisce un passaggio della scrittura di RAM BA, non il significato dei bit.
6. Ricostruite 054E e 05C8 e verificata la loro composizione nel codice esterno
   3B19. La prima moltiplica un byte per una parola; la seconda sposta a sinistra
   il risultato a 24 bit entro un budget, fermandosi quando raggiunge il bit alto.
   05C8 è un ingresso nel ciclo: non va confusa con la routine che inizia a 05CB.
7. Confermato il checksum C6A2 del BIN originale con la ROM catturata.

## Cosa non possiamo ancora affermare

Le unità fisiche non sono state determinate: giri/min, carico percentuale,
gradi d'anticipo e millisecondi di iniezione richiedono ancora la ricostruzione
dei segnali e della temporizzazione. I nomi delle famiglie iniezione/anticipo
restano attribuzioni candidate. I test eseguono frammenti di codice in un
interprete limitato, senza interrupt o periferiche, non su una centralina.

L'XDF esistente non è stato modificato. Questo pacchetto è un supplemento di
ricerca ripetibile, con sorgenti, risultati JSON, formule e limiti. Può essere
aggiunto come sottocartella al repository della Suite, senza sostituire i file
precedenti. Non contiene dump firmware né librerie diagnostiche proprietarie.

Le priorità ora sono i rami e le correzioni fra 314C e 323B, la scelta fra
valori pubblicati e registri correnti, e la configurazione hardware dei
contatori. Questi elementi servono prima di attribuire una scala temporale.

## Versione 1.2 — percorso continuo

Verificato l'intero tratto 314C–3252: correzione opzionale con la tabella 4770,
due aggiustamenti con saturazione, minimo di calibrazione, possibile raddoppio
e pubblicazione di RAM5B:5C. Il coefficiente letto a DPTR+35 moltiplicato per25
impone un minimo, non un massimo.

16.864 nuovi casi; totale 729.697 casi firmware e 18 test dell'interprete.
Documentati anche modo memorizzato e aggiornamenti del contatore RAM5A.
Restano aperti i collegamenti con scheduling/interrupt e la scala temporale
hardware. Nessuna modifica all'XDF o ai dump.

## Versione 1.3 e XDF di test

Collegato in esecuzione continua il tratto 3140–3252, con 12.216 nuovi casi.
Totale rappresentato 741.913 casi firmware. Creato XDF TEST v10 con 185 tabelle
e 47 costanti: numeri e indirizzi ereditati conservati, aggiunti due array grezzi
a 4770/4780. La guida XDF_TEST_GUIDE_IT.md contiene la procedura di prova e i
valori originali. Restano da verificare apertura TunerPro e comportamento ECU.

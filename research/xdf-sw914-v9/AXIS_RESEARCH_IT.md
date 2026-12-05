# SW914 v6 — verifica degli assi

## Risultato e limite della verifica

Le 226 definizioni di asse codificato presenti in 174 tabelle della v5 coincidono
con il comportamento della routine 046A della ROM di riferimento disponibile.
Non sono emersi punti da correggere. Sei delle 180 tabelle sono array indicizzati:
questa verifica non attribuisce loro assi fisici.

La ROM interna della centralina dell'utente non è disponibile. Queste prove
validano la ricostruzione sotto la convenzione della ROM di riferimento; non
dimostrano che il processore installato esegua esattamente quella routine.
RPM, carico percentuale, gradi e millisecondi non sono stati introdotti.

## Codifica

Ogni asse contiene: byte selettore del dato RAM, numero N di punti, N byte D.
Con indici da zero, la coordinata i è:

    P[i] = 256 - somma(D[i], ..., D[N-1])

Equivalentemente: il primo punto è 256 meno la somma di tutti i byte; i primi
N-1 byte sono le distanze tra punti consecutivi. L'ultimo byte fissa l'ancora
superiore, P[N-1] = 256 - D[N-1]. Non è un'ulteriore distanza tra due punti.

Esempio: asse RAM40 della struttura 56E0, header 56EE, sette byte:
12, 14, 10, 12, 28, 20, 56 (decimali).
Coordinate: 104, 116, 130, 140, 152, 180, 200.

La routine di riferimento legge il segnale RAM indicato dal selettore e somma
gli incrementi partendo dall'ultimo. Il riporto identifica l'intervallo.
046A restituisce indice, residuo e ampiezza; 0493 usa il punto estremo se
l'ampiezza è zero. Sotto il primo punto e da quello finale in poi viene
selezionato il bordo. Nessun avvolgimento dell'asse è necessario.

## Righe, colonne e ordine

Nelle 52 strutture con due assi, il primo header fornisce le righe Y; il secondo
le colonne X. La disposizione dei dati nella convenzione di riferimento è
per righe: indirizzo cella = base + riga * numero_colonne + colonna.
Questo ordine è coerente con gli indirizzi e le dimensioni dell'XDF.
Per le coppie candidate di iniezione e anticipo: Y seleziona RAM3B e X RAM40.
Coordinate grezze crescenti non dimostrano che anche la grandezza fisica cresca:
potrebbe esistere una trasformazione prima del valore RAM.

## Continuità tra le coppie

| Famiglia candidata | Asse RAM40 del ramo basso | Asse RAM40 del ramo alto | Soglia esterna |
|---|---|---|---|
| Iniezione, cinque coppie | 26,44,56,70,92,104 | 104,116,130,140,152,180,200 | 104 |
| Anticipo, tre coppie | 35,45,55,65,73,80 | 80,90,100,110,120,130,140,145,155 | 80 |

All'interno di ciascuna coppia l'asse RAM3B coincide. Gli estremi RAM40 si
incontrano esattamente alle soglie dei selettori esterni documentati nella v3:
valori uguali o inferiori usano il ramo basso, quelli superiori il ramo alto,
sotto il contratto di risoluzione puntatori della ROM di riferimento.

Questo è coerente con due porzioni dello stesso dominio RAM40. Non dimostra
che RAM40 sia una percentuale di carico, né che le celle lungo il confine
abbiano valori coincidenti o che i due percorsi siano fisicamente continui.

## Prove ripetibili

- SHA256 BIN originale: defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a.
- SHA256 file di riferimento: e262e6aa26ddf6c7c8aa02f636d422709309e0a08945739b84886204d1693e33.
- 57.856 esecuzioni delle istruzioni reali 046A-0492: 256 ingressi per 226 assi.
- Confronto con una ricerca indipendente dell'intervallo nei punti ricostruiti;
  controllati anche indice, residuo, ampiezza e puntatore al termine dell'asse.
- 2.699 verifiche dell'indicizzazione per righe, più controllo delle istruzioni
  di preparazione degli indici nella routine bidimensionale di riferimento.
- Etichette XDF confrontate con i punti ricalcolati; soglie verificate sulle
  otto coppie; indirizzi delle celle e dimensioni coerenti con gli header.
- Confronto XML v5/v6: cambiano soltanto titolo, descrizioni e testo delle unità.
  Coordinate, formule, indirizzi, dimensioni e checksum sono identici.
- DLL identica byte per byte alla v5; non è necessario reinstallarla.

AXIS_AUDIT.json e CSV riportano per ciascun asse indirizzo header, selettore,
numero di punti, intervallo degli incrementi, byte codificati e coordinate.
AXIS_TEST_RESULTS.json contiene i risultati specifici della v6. I precedenti
rapporti restano allegati come storico delle revisioni.

Per rieseguire da una cartella con il pacchetto v5 estratto e i due BIN:

    python3 research/analyze_axes_v6.py --source /percorso/v5 --bin /percorso/originale.BIN --reference /percorso/TotalCombinedROM.bin --output /percorso/nuovo_audit

Lo script richiede Python standard, non legge la centralina e non modifica i BIN.
Non verifica l'intera interpolazione numerica né le conversioni fisiche.

## Uso in TunerPro

Aprire M43B16_276_SW914_Raw_Research_v6.xdf con il BIN originale.
Gli assi sono ancora etichette statiche: cambiarne il testo non modifica i byte
dell'asse nel BIN. La v6 non aggiunge un editor degli incrementi, perché una
modifica richiederebbe gestire congiuntamente punti, codifica e soglie dei rami.
L'apertura della v6 nell'interfaccia di TunerPro resta da confermare sul PC.

Il prossimo passo per le scale è seguire come vengono prodotti RAM3B e RAM40,
oppure confrontare i valori grezzi con misure diagnostiche indipendenti.

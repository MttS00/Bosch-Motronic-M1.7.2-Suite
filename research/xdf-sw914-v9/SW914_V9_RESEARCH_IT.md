# SW914 – Ricerca v9

La v9 aggiunge tre curve a lettura diretta, una verifica eseguibile delle istruzioni esterne e uno strumento di confronto dei BIN. Contiene 183 tabelle e 47 parametri. Le 227 definizioni della v8 conservano indirizzi, formule, assi e descrizioni. La DLL checksum resta la v1.1.0. Il BIN originale non viene modificato né incluso nel pacchetto.

## Curve dirette

| Base | Ultima cella | Celle | Condizione di selezione su RAMBA |
|---|---|---|---|
| 4974 | 4A11 | 158 | bit4 = 1 |
| 4A12 | 4AAF | 158 | bit4 = 0 e (bit3 = 1 oppure bit2 = 0) |
| 4AB0 | 4B4D | 158 | bit4 = 0, bit3 = 0, bit2 = 1 |

Il selettore esterno a 7A12 carica DPTR con un indirizzo letterale. Nel BIN originale le tre curve coincidono byte per byte. L'uguaglianza non implica che il firmware mantenga sincronizzate eventuali modifiche. Le tre aree restano indipendenti.

Da 224A il codice chiama 7A12 e salta a 3B3E. Fino alla lettura MOVC a 3B50, l'indice vale `max(0, min(157, 175 − RAM3B))`. Il tratto usa direttamente una cella senza chiamare il decoder degli assi 0400. La verifica di questo indice non richiede la ROM interna.

| RAM3B | Indice selezionato |
|---|---|
| 0–18 | 157 |
| 19–174 | 175 − RAM3B |
| 175–255 | 0 |

L'XDF mostra l'indice di memoria crescente da 0 a 157. Il rapporto con RAM3B è decrescente. Agli estremi più valori RAM3B selezionano la stessa cella. Per evitare di rappresentare tali intervalli come singoli punti fisici, l'asse XDF è denominato `Direct index`, con unità grezze. `DIRECT_CURVE_INPUTS.csv` elenca tutti i 256 ingressi, gli indirizzi letti e i valori originali. Non sono attribuiti giri/min o millisecondi.

## Condizioni del ramo e uscita

Il tratto a 3B32 arriva al ramo diretto se bit45 = 0, bit44 = 1 e bit4D = 0. Sono indirizzi di bit 8051. Corrispondono rispettivamente a RAM28.bit5, RAM28.bit4 e RAM29.bit5. Queste condizioni descrivono il ramo locale e non stabiliscono da sole quando il ciclo principale lo esegua sul motore.

La cella letta passa a 3B19, che chiama 054E e 05C8. Il risultato di tali routine non viene simulato. A 3B6B il codice imposta P2 a zero e scrive R7, R6 e R4 in XDATA 0020, 0021 e 0022. I test del writer usano registri controllati e verificano la scrittura dei tre byte, senza attribuirne il significato fisico.

Il chiamante a 65DF richiama 3B23, poi 6C3F. A 6C3F si trova il salto a 104C, nella ROM interna. Questo collegamento è verificato nei byte esterni. Per dimostrare il consumo di XDATA0020–0022 e il comando dell'uscita serve il contenuto effettivo di 104C e dei suoi eventuali richiami.

## Confronto SW591

L'esecuzione del selettore SW591 a 76B7 sui 256 valori RAMBA restituisce 47F4 in 224 casi e 4892 in 32. Nel SW914 i casi sono 128 per 4974, 96 per 4A12 e 32 per 4AB0. Per ciascun ingresso le curve selezionate delle due revisioni coincidono nei 158 byte. La comparazione riguarda i due BIN esaminati e non prova equivalenza del firmware completo.

## Strumento di confronto

`inspect_sw914.py` legge un BIN e lo confronta con l'originale SW914 identificato da SHA-256. Controlla dimensione, profilo codice/identificazione e checksum, elenca le definizioni modificate con indirizzo, valore originale e valore modificato, e i byte cambiati fuori dalle definizioni, segnala divergenze fra le tre curve e fra le copie delle due famiglie candidate, e confronta le celle di confine delle otto coppie documentate nella v8.

Se sono cambiati gli assi codificati, segnala che le coordinate originali del confine non possono essere presupposte. Se cambia il profilo codice, il checksum non viene dichiarato valido o invalido con il modello SW914. Le differenze fra copie possono essere intenzionali e sono segnalazioni da esaminare. Lo strumento non scrive nel BIN e non corregge automaticamente le copie.

```sh
python3 inspect_sw914.py modificato.BIN --original originale_SW914.BIN
```

L'uscita è JSON. Codice di uscita 0 per profilo supportato con checksum valido, 1 per checksum errato, 2 per profilo non supportato o errore di input. Le segnalazioni sulle mappe restano nel JSON anche quando il codice di uscita è zero. Un esito positivo riguarda questi controlli strutturali e non certifica il comportamento del motore.

## Ripetere i test

Servono Python 3 e i BIN originali SW914 e SW591. I nuovi strumenti usano solo la libreria standard.

```sh
python3 research/audit_v9.py --bin originale_SW914.BIN --sw591 originale_SW591.BIN
python3 research/test_inspect_v9.py --bin originale_SW914.BIN --package .
```

I risultati sono in `V9_RESEARCH_AUDIT.json`, `V9_INSPECT_TEST_RESULTS.json` e `V9_PACKAGE_CHECKS.json`. La prova comprende 131.072 combinazioni del percorso selettore/lettura, 768 letture su celle sintetiche tutte distinguibili, le otto combinazioni dei bit di ramo e 768 prove di scrittura. I dati sintetici esistono solo nella memoria del test. Il test di confronto introduce deliberatamente errori nel checksum, nel codice, nelle celle e negli assi per verificare che siano rilevati.

I file di ricerca delle versioni precedenti rimangono per tracciabilità, con i loro risultati storici. L'audit v8 si ripete con il pacchetto v8 perché si riferisce alle sue 180 tabelle. Le verifiche della v9 non costituiscono una prova completa della CPU, degli interrupt o della temporizzazione reale. L'apertura in TunerPro e il comportamento sulla ECU restano da verificare.

## Lavoro ancora dipendente dalla ROM interna

Le priorità restano 0400/046A/0493 per il decoder effettivo degli assi codificati, 054E/05C8 per la trasformazione numerica, 104C per il percorso successivo e 0AF2/0B92 per la provenienza dei bit RAMBA. L'associazione fisica dei segnali, i tempi e la risposta dell'attuatore richiedono ulteriori riscontri. Le tre curve aggiunte espongono esclusivamente quanto dimostrato nel codice esterno.

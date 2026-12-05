# Bosch 0261203276 SW914 · Ricerca v8

La v8 documenta le varianti delle mappe, il percorso verso il Timer 0 e le due curve confrontate con RAM98. L'analisi usa il BIN esterno originale da 32.768 byte e il BIN SW591 impiegato nelle revisioni precedenti.

## Varianti e confine tra mappe

| Famiglia candidata | Coppie sopra e sotto soglia | RAM40 al confine | Righe con la stessa cella al confine |
|---|---|---:|---:|
| Iniezione | 56E0 / 574B, 57A9 / 5814, 5872 / 58DD, 593B / 59A6, 5A04 / 5A6F | 104 | 60 su 60 |
| Anticipo | 5ACD / 5B7A, 5BF4 / 5CA1, 5D1B / 5DC8 | 80 | 48 su 48 |

Per ciascuna famiglia, tutte le copie del ramo alto sono identiche fra loro, dagli header degli assi alle celle. Lo stesso vale per le copie del ramo basso. Le dieci strutture aggiunte nel SW914 appartengono quindi alle otto coppie già associate ai selettori nella v3. Ognuna occupa un indirizzo distinto. L'uguaglianza riguarda il BIN originale.

Il primo punto RAM40 del ramo alto coincide con l'ultimo del ramo basso. A quel punto le colonne sono identiche per ogni punto RAM3B. Questo riscontro riguarda il confine della tabella originale. La risposta del motore dipende anche da selezione, interpolazione e correzioni applicate dal firmware.

I byte dei selettori a 4133–4142 e i puntatori a 46AE–46CD sono verificati nel BIN. L'associazione al richiamo effettivo presuppone la convenzione della routine 0400 già verificata sulla ROM di riferimento. L'audit contiene entrambe le colonne e tutti gli indirizzi.

## Confronto SW591 e SW914

Fra le 170 strutture omologhe dell'audit, 159 coincidono, sette differiscono nelle sole celle e quattro negli assi codificati e nelle celle. Il confronto usa gli abbinamenti già stabiliti nell'audit degli indirizzi. Le dieci strutture aggiuntive sono trattate nel confronto fra varianti qui sopra.

| Header SW914 | Header SW591 | Byte dell'asse diversi | Celle diverse |
|---|---|---:|---:|
| 4EDD | 4CBF | 0 | 2 |
| 4EFF | 4CE1 | 0 | 2 |
| 5054 | 4E36 | 0 | 5 |
| 5081 | 4E63 | 0 | 3 |
| 5205 | 4FE7 | 0 | 1 |
| 5409 | 51EB | 0 | 2 |
| 556F | 5351 | 2 | 6 |
| 557D | 535F | 8 | 25 |
| 55E5 | 53C7 | 0 | 18 |
| 5FAD | 58E6 | 3 | 2 |
| 5FBF | 58F8 | 5 | 6 |

I conteggi degli assi riguardano i byte codificati. Un singolo byte può cambiare più punti ricostruiti. L'elenco comprende le strutture presenti nell'XDF e i due BIN di riferimento.

## Dal risultato candidato all'anticipo al timer

Il ramo che passa da 379B e 3815 può scrivere il risultato combinato in RAM56 a 37FA o 3803. A 2B9B–2BBB, quando il flusso raggiunge l'aggiornamento, RAM51 si avvicina a RAM56 di un massimo pari al passo letto dal blocco di calibrazione. Se la distanza è inferiore o uguale al passo, RAM51 assume il valore di RAM56. Il ramo precedente governa la cadenza con RAM52.

A 2C4D e 2C5F, uno dei percorsi aggiunge RAM10 e RAM7B come correzioni con segno. Ciascuna somma satura separatamente tra 0 e 255. Il percorso successivo include altri confronti e rami. RAM56 è quindi un obiettivo intermedio che può concorrere al valore programmato, con passaggi distinti tra l'obiettivo e il timer.

A 2D26 e 2D2F la routine esterna 34AC costruisce le parole RAM4C:4B e RAM4E:4D. Per i casi provati con R3 da 0 a 3 la parola restituita in B:A vale

```text
65535 - min(65535, (A_ingresso × R2) × 2^R3)
```

A 2DAC–2DB1 o 2DBB–2DC0, le istruzioni copiano la parola selezionata nei registri del Timer 0 a 8A e 8C. I rami dipendono dallo stato di esecuzione. Per ottenere i gradi servono la relazione con il riferimento dell'albero motore, la temporizzazione effettiva e la ricostruzione delle condizioni di esecuzione.

Sul ramo candidato all'iniezione, 3B19 passa per 054E e 05C8. Il percorso esterno scrive R7, R6 e R4 in XDATA 0020–0022. Il significato numerico dei tre byte e la conversione in durata restano aperti.

## Curve RAM98 e parametri aggiunti

Il contesto 79AB imposta DPTR a 44FC, la base dei puntatori a 46D6 e la lista dei selettori a 4149. Gli indici 15 e 16 risolvono gli header 5FAD e 5FBF secondo la convenzione 0400. L'uso del secondo indice al richiamo consecutivo presuppone l'avanzamento di R2 previsto dal riferimento.

A 9540–9547, con DPTR a 44FC, il confronto entra nel ramo delle curve quando RAM38 supera il byte a 4508, pari a 144 nel BIN originale. A 954F e 9557, SUBB confronta RAM98 indiretta con le soglie restituite. La finestra che richiede il flag a zero è `T2 − C2 < RAM98 ≤ T1 − C1`, con C1 e C2 riporti restituiti dalle rispettive chiamate. Fuori dalla finestra il ramo richiede il flag a uno. L'interpretazione dipende dal contesto dei registri atteso al ritorno da 0400.

Se il flag desiderato differisce da XDATA0407.bit0, il ramo decrementa il contatore XDATA0402. Il flag cambia quando il decremento raggiunge zero. Quando coincide con il valore desiderato, o dopo un cambio del flag, il contatore viene ricaricato dal byte a 4509, pari a 20. Il frammento è stato provato anche con contatore a zero, che al decremento passa a 255. Il firmware contiene altri percorsi di gestione del contatore.

| Indirizzo aggiunto all'XDF | Valore originale | Ruolo nel ramo verificato |
|---|---:|---|
| 4508 | 144 | Soglia grezza RAM38 per il confronto RAM98 |
| 4509 | 20 | Valore di ricarica del contatore XDATA0402 |

L'XDF mostra 4509 come conteggio grezzo. La cadenza delle chiamate e la funzione fisica del flag richiedono ulteriore verifica.

## Priorità per la ROM interna

| Routine o area | Riscontro da ottenere |
|---|---|
| 0400, 046A, 0493 | Verificare dispatch, avanzamento di R2, interpretazione degli assi e riporto sul firmware effettivo |
| 044E + RAM3D, 054E, 05CB, 05A7 | Ricostruire l'origine della rappresentazione del periodo e il calcolo che arriva a RAM3B |
| 054E, 05C8 | Ricostruire il risultato usato dal percorso candidato all'iniezione e i calcoli in cui interviene 054E |
| 0AF2, 0B92 | Verificare l'origine dei bit di RAMBA e il puntatore R0 al ritorno |
| 1F1C | Verificare la conservazione del contesto lungo il percorso da 65CB |

## Verifiche e uso

L'audit JSON riporta gli indirizzi, le 108 coppie di celle al confine, le 170 strutture confrontate e i risultati delle prove. I test eseguono frammenti di istruzioni del BIN con ingressi controllati. Per il ramo RAM98 i risultati di 0400 sono forniti al test come dati, compresi entrambi i valori possibili del riporto. L'apertura dell'XDF in TunerPro e il comportamento sulla ECU richiedono ancora una verifica sul PC e sull'hardware.

In TunerPro aprire `M43B16_276_SW914_Raw_Research_v8.xdf` con il BIN SW914 originale. L'XDF contiene 180 tabelle e 47 parametri, con le unità grezze. La DLL inclusa è la v1.1.0.

Per ripetere l'audit, eseguire con Python standard

```text
python3 research/audit_v8.py --bin /percorso/SW914.BIN --sw591 /percorso/SW591.BIN --package .
```

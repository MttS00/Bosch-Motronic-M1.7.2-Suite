# SW914 v7 — origine dei segnali degli assi

## Risultato

Il codice esterno dimostra una relazione numerica fra RAM40 e la parola
W = 256 * RAM41 + RAM42. Questo è un collegamento tra rappresentazioni interne,
non una conversione in carico percentuale, massa aria, tensione o tempo.

Per RAM3B è verificabile la preparazione esterna e il trattamento del risultato,
ma la sua conversione dipende ancora da una lettura e da funzioni della ROM
interna non acquisita dalla centralina dell'utente.

## RAM40: formula dimostrata

A 654D-6553 il codice acquisisce R7=RAM41 e R6=RAM42 con la sequenza di
sincronizzazione tramite il bit indirizzato 2A. A 6556-6569 calcola il risultato
con MUL AB, ADD, ANL, ADDC e SWAP; scrive RAM40 a 6568.

Con P = 164 * W, la relazione esatta per tutti i valori a 16 bit è:

    V = (((P >> 8) & 0xF0) + (P >> 16)) & 255
    RAM40 = ((V << 4) | (V >> 4)) & 255

Nel dominio W da 0 a 6393 incluso si semplifica a:

    RAM40 = floor(164 * W / 4096)

Il passo medio è quindi circa 24,976 unità di W per un'unità di RAM40. Non
esiste una corrispondenza uno-a-uno: diversi valori W danno lo stesso byte.

La formula semplificata non si può estendere arbitrariamente: a W=6394 il
codice restituisce 1. Non applica una saturazione a 255 in questo frammento.
Non abbiamo dimostrato quali valori W siano raggiungibili nell'esercizio reale
né che questo frammento imponga da solo il limite 6393.

Il fattore 164 (A4 esadecimale) è un immediato del codice, non una calibrazione
aggiunta all'XDF. Modificarlo richiederebbe modificare istruzioni del programma.

## Collegamento con i confini delle mappe

Nel solo dominio lineare:

| RAM40 grezzo | Intervallo W corrispondente |
|---:|---:|
| 40 | 1000-1023 |
| 80 | 1999-2023 |
| 104 | 2598-2622 |

Quindi la selezione esterna RAM40 <= 104 equivale a W <= 2622 in questo
dominio, e RAM40 <= 80 equivale a W <= 2023. Le uguaglianze dei selettori
restano quelle verificate nella v3. Il CSV allegato contiene tutti i 256
intervalli; non sono intervalli di RPM, percentuale di carico o millisecondi.

La sequenza 6308-6314 inizializza RAM40 a 40 e W a 40*25=1000. Il risultato
è coerente con la formula: floor(164*1000/4096)=40. Questa coerenza non
stabilisce che la grandezza fisica valga 40 o 1000 in una specifica unità.

## Da dove arriva W

Nel percorso esterno osservato, 2F01-2F69 aggiorna RAM41:42:

- In un ramo copia direttamente R7:R6.
- Negli altri rami confronta il nuovo valore con RAM41:42 e applica
  aggiornamenti positivi o negativi, con accumulo frazionario in RAM61.
- Il calcolo dell'aggiornamento chiama la routine interna 054E. Non ne è
  stata assunta o dimostrata qui la formula sulla centralina dell'utente.

Prima di questo aggiornamento, 2E59-2E8D parte da RAM43, applica un minimo
grezzo di 12, usa letture MOVC e passa RAM3D/3E a elaborazioni interne.
RAM43 riceve a 2E47 il valore precedentemente acquisito dal registro diretto
D9 a 2DE3. L'associazione elettrica di quell'ingresso non è stabilita da questo
audit. Esiste anche un ramo alternativo a 2E49-2E56 che usa block+2E*25.

Questa catena impedisce di equiparare RAM40 alla lettura istantanea di un
sensore. Non basta conoscere il rapporto tra RAM40 e W per attribuire a
entrambi una scala fisica. Le letture MOVC dipendono dal contesto DPTR e i
percorsi alternativi non sono stati sostituiti con un modello fisico ipotetico.

## RAM3B: confine preciso di ciò che sappiamo

Due percorsi esterni scrivono RAM3B:

- 62C7-62FA: usa RAM3D/3E dopo le chiamate 054E e 05CB a 62B9 e 62BE.
- 64B1-64E9: acquisisce RAM3D/3E con controllo di sincronizzazione.

Entrambi leggono CODE[044E + RAM3D], un indirizzo della ROM interna,
combinano il dato letto con l'immediato B7 (183 decimale) e chiamano 05A7.
Non è corretto considerare RAM3D/3E semplicemente un periodo espresso in
una unità nota: questa rappresentazione richiede di comprendere le routine.

Il frammento successivo a 05A7 è dimostrato:

    se A restituito == 0: RAM3B = R7 restituito
    altrimenti:          RAM3B = 255

Il test esercita tutte le combinazioni astratte di A e R7 per entrambi i
frammenti. Non afferma che tutte siano raggiungibili dal vero helper, né che
A rappresenti sicuramente un overflow: il suo significato resta da verificare.

La ruota 60-2 confermata fornisce la geometria degli impulsi, ma non determina
da sola la formula di questa rappresentazione interna o la scala di RAM3B.

## Attenzione alla notazione 8051

Un indirizzo di bit non è un indirizzo di byte. Per esempio il bit 41h usato
da JNB/JB/SETB appartiene a RAM28.bit1; non è il byte RAM41 della parola W.
Analogamente bit40h è RAM28.bit0, non il segnale diretto RAM40. Il rapporto
numerico descritto qui usa gli indirizzi diretti dei byte 40h, 41h e 42h.

## Verifiche e modifiche della v7

- 65.536 esecuzioni delle istruzioni esterne 6556-6569, una per ogni W.
- Formula semplificata verificata nei 6.394 valori del dominio 0-6393.
- 131.072 prove dei due frammenti esterni dopo 05A7.
- Inizializzazione 6308-6314 eseguita e confrontata con la proiezione RAM40.
- Nessuna routine interna emulata o sostituita in queste prove.
- SHA256 BIN: defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a.

Nell'XDF v7 cambia il testo delle unità degli assi RAM40 per indicare l'origine
RAM41:42; titolo e descrizione generale rimandano al rapporto. Celle, etichette
numeriche, formule, indirizzi, dimensioni, parametri e checksum restano quelli
della v6: 180 tabelle, 45 parametri. Non vengono introdotte conversioni fisiche.
Le prove sono su frammenti isolati, non una simulazione dell'intera ECU.
L'apertura del nuovo XDF va confermata in TunerPro. La DLL è identica alla v6.

Per ripetere le prove con Python standard:

    python3 research/test_signal_origins_v7.py --bin /percorso/originale.BIN --output /percorso/risultati

I rapporti delle revisioni precedenti rimangono allegati come storico. Il
passo successivo utile è risolvere la ROM interna oppure ottenere coppie di
misure diagnostiche che colleghino questi valori grezzi a grandezze fisiche.

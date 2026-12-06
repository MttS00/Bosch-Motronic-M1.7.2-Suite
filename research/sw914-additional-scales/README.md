# Scale aggiuntive per Bosch 0261203276 SW914

L'analisi usa la ROM interna acquisita, l'EPROM SW914 e la disassemblatura del PRG DME13_4 incluso nel logger. Gli indirizzi sono CODE salvo indicazione diversa.

## Coefficienti verificati nel firmware

| Byte o tabella | Scala nominale | Riferimento |
|---|---|---|
| 4770–477F, modalità 0 | raw / 64 | 64 = ×1 |
| 4780–478F, modalità 1 | raw / 64 | 64 = ×1 |
| 9F45–9F47, offset EPROM 1F45–1F47 | raw / 128 | 128 = ×1 |

Nel percorso 31A5–31B2, il prodotto P = W × raw a 24 bit viene spostato a sinistra fino a due volte da 05C8. Il risultato è letto come parola alta. Per tutti i coefficienti originali e una parola W a 16 bit, si ottiene floor(P / 64) per P < 2²² e floor(P / 128) per P ≥ 2²². Nel secondo caso la seconda iterazione si ferma perché il bit 23 è già impostato. Il caso può apparire con le celle originali maggiori di 64 e W elevato. La raggiungibilità sul motore resta da verificare. I fattori nominali originali sono 0,703125–1,0625 per 4770 e 0,921875–1,109375 per 4780. Le correzioni successive cambiano ancora il risultato.

Il percorso 7692–76A9 legge il coefficiente da tre copie con il voto di 0B92 e scrive RAM36 = min(255, floor(RAM36_precedente × coefficiente / 128)). Le tre copie originali valgono 0x80. Il calcolo stabilisce la scala del coefficiente, mentre la conversione fisica di RAM36 rimane ambigua perché il PRG adopera quell'indirizzo per due canali diversi.

## Scala candidata per le celle delle mappe di accensione

Nelle sei mappe candidate 5ACD, 5B7A, 5BF4, 5CA1, 5D1B e 5DC8, la routine 0400 restituisce a 379B il valore interpolato C. Il chiamante 3815 lo combina con il valore base B presente in R5:

    RAM50 = clamp(B + 60 − C, 0, 255)

Questo è il risultato nel percorso verificato con la correzione addizionale esclusa o neutra e con l'aggiornamento RAM50 abilitato. In altri rami il valore attraversa altre correzioni prima della pubblicazione.

Il PRG usa anticipo = 108 − 0,75 × RAM50 in gradi albero motore. Con quella convenzione, a contesto invariato e lontano dai limiti, la mappa contribuisce **+0,75 × (C − 60) gradi** rispetto alla base. Il valore neutro è 60. Un aumento della cella fa aumentare l'anticipo nel percorso descritto. Per esempio, con C = 80 il contributo è +15°. Questa scala deriva dalla formula diagnostica e dalla catena del firmware. L'anticipo assoluto dipende anche dalla base e dai rami attivi e richiede conferma sul motore.

## Altre conversioni nel PRG

La tabella delle condizioni memorizzate ai guasti FUMWELTTEXTE fornisce un secondo riscontro per i fattori di regime e carico, rispettivamente ×40 giri/min e ×0,05 ms. Il codice del PRG usa queste formule sui campi dei record guasto. Il collegamento tra quei campi e gli indirizzi usati dagli assi SW914 resta da tracciare.

| Grandezza | Stato live BETRIEBSWMATRIX | Record guasto FUMWELTTEXTE |
|---|---:|---:|
| Regime | 10 × raw giri/min | 40 × raw giri/min |
| Carico LAST | 0,05 × raw ms | 0,05 × raw ms |
| Liquido | 0,65 × raw − 32,5 °C | 0,75 × raw − 48 °C |
| Aria aspirata | 0,65 × raw − 33,5 °C | 0,75 × raw − 48 °C |
| Batteria | 0,0944 × raw V | 0,068 × raw V |
| Farfalla | 0,00488 × raw % | 0,391 × raw % |

Le formule dei guasti appartengono al formato dei record e possono usare byte preparati diversamente dai valori live. Le differenze di temperatura, batteria e farfalla impediscono di scegliere la conversione dell'asse sulla sola base del nome del segnale.

## Riproduzione

Eseguire `python verifica_scale.py CODE_0000_9FFF_ANALYSIS_ONLY.bin`. Il programma controlla l'hash del CODE fornito dall'utente. Verifica gli originali 4770/4780 presso valori scelti e confini dello shift, tutte le combinazioni di byte e coefficiente con triplette concordi in una copia sintetica in memoria per 9F45, e il percorso di interpolazione e pubblicazione RAM50 in 630 casi controllati. Il pacchetto contiene il simulatore MCS-51 e richiede il CODE originale a parte.

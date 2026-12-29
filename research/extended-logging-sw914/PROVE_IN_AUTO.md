# Prove in auto: riconoscimento dei segnali

Da fare con la **EPROM che è montata ora** (non con il candidato RC36). Il programma legge soltanto. Servono circa 20 minuti, più il riscaldamento del motore.

## Preparazione

- Copia in `Download`: `SW914-Logger.exe`, `MappaB16-LogViewer.exe` e il file `.config`.
- Auto in folle, freno a mano inserito, all'aperto.
- Cavo `K+DCAN`, porta `COM1`.
- Per collegarti: selettore in posizione 2; quando lo chiede il programma, spostalo in posizione 1.
- Prima di ogni passo premi **Segna passo**: il numero finisce nel file. Non serve annotare altro.

**Aggiornamento del 29/12:** a motore spento la centralina non aggiorna i sensori (tutto resta a zero). Le prove A e B non servono più.

## A. Quadro acceso, motore spento - profilo "Completo"

| Passo | Cosa fare | Durata |
|---|---|---|
| 1 | Pedale rilasciato | 20 s |
| 2 | Pedale a circa metà, fermo | 20 s |
| 3 | Pedale a fondo, fermo | 20 s |
| 4 | Pedale rilasciato | 10 s |

Premi **Ferma**.

Nel profilo "Completo" giri, farfalla, lambda, carico e debimetro si aggiornano a ogni campione; gli altri valori ogni pochi secondi. Per questo ogni passo va tenuto per tutta la durata indicata.

## B. Quadro acceso, motore spento - profilo "Tutta la RAM"

Un campione richiede diversi secondi: tieni ogni posizione a lungo.

| Passo | Cosa fare | Durata |
|---|---|---|
| 1 | Pedale rilasciato | 40 s |
| 2 | Pedale a fondo, fermo | 40 s |

Premi **Ferma**.

## C. Motore acceso - profilo "Completo"

Avvia il motore, poi collegati. Se il motore è freddo, lascia registrare anche il riscaldamento.

| Passo | Cosa fare | Durata |
|---|---|---|
| 1 | Minimo, senza toccare nulla | 2 min |
| 2 | Quando il motore è ben caldo: minimo | 2 min |
| 3 | Tre colpi di gas, con pausa di 5 s | 30 s |
| 4 | Circa 2500 giri costanti | 30 s |
| 5 | Minimo con fari e lunotto termico accesi | 30 s |
| 6 | Spegni i carichi, minimo | 20 s |

Premi **Ferma**.

## D. Motore caldo al minimo - profilo "Tutta la RAM"

Un solo passo: minimo per 1 minuto. Poi **Ferma**.

## E. Velocità (facoltativa)

Solo se guida un'altra persona, o il portatile è gestito da un passeggero: profilo "Completo", un tratto a circa 30 km/h e uno a circa 50 km/h. Non usare il computer mentre guidi.

## Cosa mandare

Tutta la cartella `Log SW914` che il programma crea accanto a sé, compresi eventuali file `.trace.txt`.

Se il collegamento cade, rimetti il selettore in posizione 2: il programma riprova da solo. Se noti qualcosa di anomalo nel motore, ferma la prova e stacca l'adattatore.

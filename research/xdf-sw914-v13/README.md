# Mappa B16 · Scale SW914 · XDF di test v13

Analisi offline del 6 dicembre 2026 per Bosch 0261203276. La base è l’XDF v12 fornito dal proprietario, SHA-256 `8f50fb0944990ce4f18ecfb381fd84917be226c74b12919c583c24a486bc7c5b`. Il simulatore esegue frammenti della ROM interna acquisita e dell’EPROM originale SW914. Il log delle 15:40 contiene la prova al minimo e a circa 1500/2000 giri/min. Il log delle 15:21 contiene il campione a regime diagnostico saturo. I job sono acquisiti in sequenza all’interno di ogni ciclo.

## Modifiche all’XDF

14 assi X con nuove etichette statiche, tre conversioni per le celle Z e una nota sulla curva delle sonde temperatura. Le equazioni Z agiscono sulla visualizzazione e sulla successiva immissione in TunerPro. Le etichette X corrispondono ai punti dell’EPROM originale. Una modifica dei passi degli assi nel BIN richiede di rigenerarle. L’XDF contiene 185 tabelle e 47 costanti. Il generatore confronta tutti gli elementi EMBEDDEDDATA, tutte le costanti e la definizione checksum con la v12. La verifica è avvenuta sul file XML e sui byte del firmware. La prova in TunerPro e la misura fisica sul veicolo restano da eseguire.

| Tabelle o curva | Grandezza e formula proposta | Evidenza e condizioni |
|---|---|---|
| 5413, 5459 | Scarto in giri/min, 10 × raw. Punti 10, 20, 100, 200 | Il riferimento interno RAM2F è maggiore o uguale a RAM3C. |
| 541D, 5463 | Scarto in giri/min, 10 × raw. Punti 10, 20, 120, 400 | RAM3C supera il riferimento interno. |
| 5427, 546D | Scarto in giri/min, 10 × raw. Punti 40, 60, 80, 160 | Seconda correzione sul ramo con RAM3C minore o uguale al riferimento. |
| 4ED3, 4EF5 | Calo di regime in dieci aggiornamenti, 10 × raw. Punti 30, 90, 300, 450 giri/min | In 64FE–6519 la RAM indiretta 9F riceve max(0, RAM3C storico − RAM3C attuale). Il tempo fra aggiornamenti resta da misurare. |
| 5E58 | Scostamento della farfalla sopra il riferimento RAM34, 0,0196 × raw V | 0C5F–0C68 acquisisce ADC4. 0D08–0D10 calcola max(0, RAM2F − RAM34). Il dispatch a 0D1A usa quell’ingresso. La diagnostica può sostituire la lettura prima della sottrazione. Punti in V: 0 / 0,1960 / 0,3136 / 0,6272 / 0,9408 / 1,5680 / 2,1952. |
| 4BAA, 5097, 5477 | Tensione batteria candidata, 0,0681 × RAM36 V | Il profilo BMW DM172K20 per M1.72 M42/M43 con EWS applica questo fattore. Anche DM17_2L1 e DM17_2R1 lo riportano. DME13_4 usa 0,0944. La misura ai morsetti è assente. |
| 4B82, 4E14 | Tensione sonda candidata, 0,00488 × RAM3A V | Sul ramo normale 9CD7–9CDF acquisisce ADC5. Il PRG assegna ADC5 alla sonda. I punti 79 / 142 / 205 corrispondono a 0,38552 / 0,69296 / 1,00040 V. A 878C–878F il ramo di sostituzione carica il codice 142, proprio il centro delle due curve. La stessa coordinata può quindi apparire con una lettura sostituita. |
| 4BAA, celle Z | 5 tick di compare per conteggio. Candidato 0,010 ms × raw | La cella interpolata alimenta RAM6C. 323B–3251 aggiunge 5 × RAM6C alla parola di base con saturazione. Con timer a 2 µs nel ramo considerato, i quattro contributi originali sono 2,50 / 0,85 / 0,53 / 0,45 ms. La durata dell’impulso fisico richiede il riscontro sui fronti del driver. |
| 53E7, celle Z | Soglia di regime diagnostico, 10 × raw giri/min | La chiamata a 1110, indice 1, seleziona 53E7. Il confronto a 1113 usa RAM3C. Le sei celle equivalgono a 1120 / 1080 / 940 / 900 / 800 / 800 giri/min. |
| 5431, celle Z | Soglia LAST, 0,05 × raw ms equivalenti | La chiamata a 11DB, indice 8, seleziona 5431. A 11DE il codice confronta l’uscita con RAM40. Le quattro celle originali valgono 1,00 ms LAST. |

Per le sei curve di scarto, 111E–112F sottrae RAM3C da RAM2F e scrive il modulo della differenza in R3 (RAM03 nel banco 0). I selettori 40DE/40E9, directory 465C, portano alle sei tabelle. Il test copre ogni differenza con segno da −255 a +255 per entrambe le selezioni, con flag controllati. Questo risultato è specifico dei chiamanti. La saturazione di RAM3C a 255 limita anche gli scarti. Il calo su dieci aggiornamenti riguarda campioni interni alla ECU, distinti dai cicli ADS del CSV.

## Cosa aggiunge il secondo byte delle risposte ADS

La richiesta RAM di esempio è `06 00 01 02 00 3C`. Al ciclo 14 del log delle 15:40 la risposta è `05 B7 FE BE F6 03`. Il PRG usa BE (190), che dà 1900 giri/min. Il byte F6 è disponibile per analizzare la possibile cella adiacente RAM3D. Su letture avviate a 0036 e 0037 il secondo byte coincide con la lettura separata della cella successiva rispettivamente in 19/19 e 19/19 cicli attivi della stessa prova. Nel log precedente i confronti danno 10/12 e 12/12. I due job di un ciclo hanno timestamp diversi.

**Regime.** Per ciascun D intero da 1 a 65535 il controllo costruisce il codice del produttore ×15 e simula la conversione in RAM3C. Nel log delle 15:40, 16 coppie su 19 a regime diverso da zero ammettono una soluzione esatta per RAM3C e mantissa insieme. Al plateau da circa 2000, tutte e quattro ammettono D=261–263, cioè circa 1901–1916 giri/min se D misura un passo regolare a 2 µs/tick. Al plateau da circa 1500, tre su quattro ammettono D=341–348, circa 1437–1466 giri/min. Nei cicli 4, 13 e 22 la coppia è incompatibile con quel modello. La temporizzazione di pubblicazione e gli altri rami restano possibili spiegazioni. Nel log precedente la coppia satura FF/F1 non si genera nel modello intero ×15. Lasciando libero l’esponente nell’intervallo 0–15, quattro valori producono FF con quella mantissa. Il picco osservato al contagiri resta un riferimento qualitativo. Una lettura congiunta di 003B–003E distinguerebbe byte grossolano, byte fine, mantissa ed esponente.

**Portata aria.** In 65A7–65B7 il firmware pubblica il byte grossolano in RAM indiretta B4 e una versione più fine in B3. Se C è B4 e F è il byte frazionario in R6 al momento della pubblicazione, B3 = min(255, 8 × C + floor(F/32)). Lo script verifica tutti i 65.536 ingressi. I 28 campioni attivi non saturi dei due log soddisfano B4 = floor(B3/8). Nel log delle 15:21, ciclo 6, la risposta LMM contiene FF/27h, ossia B3=255 e B4=39. Sulla scala diagnostica di B3, 0,2 kg/h per conteggio, B4 ha passo equivalente **1,6 kg/h**. Il campione ricade fra **62,4 e meno di 64,0 kg/h**, mentre B3 da solo mostra 51,0 kg/h. È un intervallo diagnostico ricostruito, con accuratezza assoluta del debimetro da verificare. La lettura LMM e la lettura del picco di regime appartengono a job distinti.

**Carico.** La seconda posizione del payload di 0040 è compatibile con il byte alto RAM41 della parola W=256×RAM41+RAM42. Tutti i 30 campioni attivi dei due log ammettono un intervallo W compatibile con entrambe le posizioni nel dominio lineare 0–6393, con RAM40=floor(164×W/4096). Per esempio il ciclo 14 del log delle 15:40 restituisce 2E/04h: LAST=2,30 ms equivalenti e W compreso fra 1149 e 1173. Il byte basso di W resta sconosciuto.

**Temperatura.** I due selettori 4000/4001 conducono entrambi a 4B54. A 9CEF–9D03 il firmware usa X=255−ingresso e la stessa curva per produrre RAM37 e RAM38. La simulazione di 512 conversioni restituisce 188 codici di uscita distinti e concorda con un’interpolazione indipendente. Tutti i byte attivi del log hanno una preimmagine. Per RAM37=71 l’ingresso prima del complemento può essere 197 o 198 (12,65 °C secondo il PRG). Per RAM38=127 può essere 119 o 120 (50,05 °C secondo il PRG). La curva produce un byte condiviso, poi il PRG applica offset distinti. Nel file XDF la descrizione di 4B54 documenta i due usi. La temperatura reale richiede un riferimento indipendente.

**Tensione e farfalla.** Nella prova delle 15:40 RAM36 vale 206–208 nei 19 campioni attivi, equivalenti a 14,03–14,16 V secondo DM172K20 oppure 19,45–19,64 V con DME13_4. ADC4 segue la manovra: 37 al minimo, 42 sul primo gradino, 45–46 sul secondo, poi 37 al rilascio, equivalenti rispettivamente a circa 0,725 / 0,823 / 0,882–0,902 / 0,725 V secondo il PRG. Il riferimento RAM34 effettivo non compare nel log. Una misura simultanea di tensione ai morsetti distinguerebbe le due scale RAM36.

## Riproduzione

Usare Python 3 e il CODE da 40 KiB con SHA-256 `16b883d6cc014420add220d676bba7a75768ecb20b91ec20ff22642983efe51a`. Gli script si trovano accanto al modulo mcs51_subset.py. Il modello esegue le istruzioni dei frammenti con ingressi controllati. Le periferiche e gli interrupt richiedono riscontro sul veicolo.

```text
python verifica_errore_regime.py CODE.bin
python verifica_calo.py CODE.bin
python verifica_farfalla.py CODE.bin
python verifica_tempo.py CODE.bin
python verifica.py CODE.bin log_154019.csv
python verifica_aria.py CODE.bin log_152152.csv log_154019.csv
python verifica_telegrammi.py CODE.bin log_152152.csv log_154019.csv
python genera_xdf.py BASE_v12.xdf TEST_v13.xdf
```

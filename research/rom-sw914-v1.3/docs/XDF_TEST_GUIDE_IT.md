# XDF di test SW914 v10

File: `M43B16_276_SW914_TEST_v10.xdf`.
Destinazione: **EPROM esterna originale SW1267357914 da 32.768 byte**, centralina
Bosch 0261203276. Non usare il dump interno da 8 KiB, l'immagine combinata da
40 KiB o il vecchio SW591 come BIN associato a questo XDF.

SHA-256 del BIN originale di riferimento:
`defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a`.

## Contenuto

- 185 tabelle: le 183 precedenti più due array di correzione verificati.
- 47 costanti, con definizioni numeriche identiche alla v9.
- Stessi indirizzi, dimensioni, formule e coordinate delle definizioni ereditate.
- Descrizioni aggiornate per distinguere la verifica con ROM catturata dalle
  vecchie ipotesi basate sulla ROM di riferimento.
- Stessa definizione checksum e stessa DLL v1.1.0 del pacchetto precedente.

I nomi iniezione/anticipo restano attribuzioni candidate. Le celle sono grezze:
non sono gradi, millisecondi o percentuali. Gli assi delle mappe già presenti
sono etichette statiche; modificare un'etichetta non modifica la codifica nel BIN.

## Le due nuove curve

Categoria: **09 - TEST - captured ROM output correction**.

| Indirizzo | Modo | Valori originali in ordine, indice 0–15 |
|---|---:|---|
| 4770 | 0 | 45, 46, 47, 48, 49, 50, 54, 59, 64, 66, 67, 68, 67, 66, 65, 64 |
| 4780 | 1 | 71, 71, 69, 68, 68, 67, 64, 61, 59, 62, 63, 63, 64, 64, 64, 64 |

L'indice è RAM5A da 0 a 15. Il ramo è attivo solo con bit3A impostato e
RAM5A<16. Il modo dipende da RAMBD.bit0 e dai confronti documentati a 3157.
Il fattore entra in una moltiplicazione e in uno scorrimento limitato, seguito
da ulteriori correzioni: non è una percentuale direttamente applicata all'uscita.

Non è stata aggiunta una costante per il minimo `25*CODE[DPTR+35]`: la formula
è verificata, ma l'associazione a un indirizzo fisso di calibrazione nel
contesto reale richiede ancora un riscontro. Il test usa un descrittore sintetico.

## Prova iniziale in TunerPro

1. Aprire una copia del BIN esterno SW914 da 32.768 byte e selezionare questo XDF.
2. Controllare le due nuove curve: devono mostrare esattamente i valori sopra.
   Verificare anche la presenza delle precedenti mappe e delle 47 costanti.
3. Per la sola consultazione non serve modificare il BIN. Per una prova del
   salvataggio/checksum, usare una copia destinata esclusivamente al test.
4. La DLL checksum richiesta è `BMW_M172_276_914_Checksum.dll` v1.1.0, inclusa
   nel sottopacchetto TunerPro-Test e identica a quella della v9. Se è già
   installata la stessa versione, non è necessario sostituirla.
5. Il verificatore incluso consente un controllo indipendente del file salvato:

```powershell
py -3 verify_checksum_914.py "C:\percorso\copia_SW914.bin"
```

Il checksum dell'originale è C6A2. Un salvataggio senza modifiche e con checksum
uguale non dimostra da solo che la DLL sia stata chiamata. Il verificatore
conferma il modello di checksum supportato, non il comportamento del motore.

## Verifiche svolte e limiti

XML riletto correttamente; ID principali univoci; indirizzi e dimensioni nei
limiti; confronto delle definizioni numeriche ereditate; controllo che i nuovi
array non si sovrappongano alle vecchie celle definite; 32 modifiche sintetiche
in memoria, una per ciascuna cella nuova, con verifica del profilo e checksum.
Nessun BIN modificato viene distribuito.

Il nuovo XDF non è stato aperto nella GUI di TunerPro in questa sessione e non
è stato provato sulla ECU. La DLL è riutilizzata senza ricompilazione e senza
nuova esecuzione Windows: nel test corrente il checksum è controllato in Python.
Questo è un XDF di ricerca per verifica e confronto, non una mappa motore pronta.

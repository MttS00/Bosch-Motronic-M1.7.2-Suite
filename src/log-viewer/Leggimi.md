# Mappa B16 · Lettore log

Lettore offline per i file CSV di MappaB16-Logger. Funziona su Windows a 32 e 64 bit con .NET Framework 4.0 o successivo. Non richiede INPA, EDIABAS o una connessione alla centralina.

## Compatibilità con Logger v1.2 Raw

Il Viewer v1.0 apre i CSV del [Logger v1.2 Raw](../logger/README.md) e traccia i valori convertiti della colonna `value_ediabas`. I campi `raw_*` sono salvati dal Logger nel CSV. Puoi consultarli nel file con un editor CSV o un foglio di calcolo.

## Utilizzo

1. Copia questa cartella in una posizione scrivibile e avvia Avvia-LogViewer.cmd. Il launcher compila e apre il programma.
2. Usa Apri CSV o trascina un CSV nella finestra. Apri esempio carica un log dimostrativo con dati simulati.
3. Seleziona i canali a sinistra. Ogni grafico ha la propria scala verticale e condivide l'asse temporale con gli altri.
4. Muovi il puntatore per leggere il valore e il tempo del campione più vicino alla linea verticale. Usa la rotellina per ingrandire e trascina il grafico per spostarti. Vista completa ripristina l'intero intervallo.
5. Se apri un log ancora in registrazione, Ricarica legge la parte aggiunta al CSV.

Le ascisse provengono dal tempo effettivo di completamento dei singoli job. Il grafico lascia un'interruzione in corrispondenza delle letture mancanti o fallite. I valori marcati come tensione non verificata mantengono il valore originale e sono indicati con un asterisco. I sorgenti C# sono nella cartella source.

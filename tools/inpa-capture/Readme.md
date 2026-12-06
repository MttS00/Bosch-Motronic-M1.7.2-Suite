# Seconda cattura INPA — BMW E36 M43B16

Questa versione usa l'API Windows Toolhelp per elencare i moduli a 32 bit anche da PowerShell a 64 bit. L'esecuzione scrive solo nella nuova cartella di cattura.

1. Sul portatile, lascia collegata l'interfaccia ADS originale su COM1. Quadro acceso, motore fermo. Chiudi Tool32, INPA e il lettore ROM.
2. Avvia Start-Capture.cmd. In Tool32 apri la stessa copia di DME13_4.prg usata nella prima cattura e lancia IDENT. Chiudi Tool32 e premi Invio nella console. Inserisci il nome del job e l'esito.
3. Nella fase INPA apri lo stesso collegamento di INPA OLD e scegli Shift+F9 > E36 > Engine > DME 1.7 for M42 / M43. Lascia aperta la finestra dell'errore per almeno tre secondi. Poi chiudi INPA, premi Invio nella console e inserisci l'esito.
4. Conserva la cartella capture-* in locale. Per condividere una diagnosi, estrai solo i passaggi necessari dopo aver rimosso identificativi e percorsi privati. Se hai gia un Process Monitor compatibile, puoi includere gli eventi di INPALOAD.exe relativi alle aperture di Api32.dll, EdiabasLib.config, EDIABAS.INI, DME17.IPO e D_0010.GRP. L'elenco dei moduli indica la DLL caricata. Gli eventi di apertura servono a verificare i percorsi effettivi dei file di configurazione e degli script.

Nella prima cattura, Tool32 carica la PRG dalla cartella Documenti BMW\E36 e IDENT restituisce M43_172. INPA arriva a D_0010.GRP e si ferma sul riconoscimento automatico della variante. L'hash della DLL letta su disco era diverso da quello della patch verificata. La cattura dei moduli serve a stabilire quale DLL vede ogni processo prima di intervenire sul runtime o sulla selezione della variante.
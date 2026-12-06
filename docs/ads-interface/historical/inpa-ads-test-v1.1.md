# Prova INPA OLD con la DLL ADS verificata

Con il cavo ADS originale su COM1, accendi il quadro e lascia il motore fermo. Chiudi Tool32, INPA e il lettore ROM. Estrai tutti i file in una cartella scrivibile sul portatile e avvia Prova-INPA.cmd. Il programma avvia una copia separata di INPA OLD e imposta EcuPath=C:\EDIABAS\ECU nella configurazione della copia. Le cartelle di installazione restano intatte.

Nel menu della copia seleziona Shift+F9 > E36 > Engine > DME 1.7 for M42 / M43. Se si apre la schermata della DME, prova F2 (identificazione). Se compare un errore, fotografa il messaggio intero. In entrambi i casi lascia la finestra aperta per qualche secondo. Chiudi la copia, torna alla console e indica l'esito. Invia solo la sottocartella tracce con la schermata.

La console deve mostrare il percorso della DLL effettivamente caricata e l'hash DB58D789C7EAC7D2F0D58CECBF4FFAB2C975C36E871C4E80393A55ED0BEDA7C6. Se la copia apre un menu diverso o non parte, conserva il messaggio e prova.txt. I file temporanei restano nella cartella prova-* e si possono eliminare a INPA chiuso.

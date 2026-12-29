'use strict';
// RC39: come RC38, con 7 segnali in più del controllo del battito in coda alla lettura veloce:
// ritiro (10), cilindro (11), sensore (77) e i quattro livelli di rumore di fondo (87-8A).
// RC38: come RC37, con la scadenza originale anche durante l'invio veloce (in RC37 un interrupt di
// trasmissione perso lasciava la sessione aperta, quindi il risveglio ignorato, fino allo spegnimento).
// Base: risveglio ignorato a sessione aperta (RC36) più lettura veloce dei segnali (titolo 0x42),
// spedita dalla routine seriale originale, un byte per giro del programma e senza conferme.
// Non aggiunge interrupt, stack o RAM esterna. Modello in memoria: nessuna immagine viene scritta qui.
const assert = require('node:assert/strict');
const { Asm } = require('./wake_v04');

const TITLE = 0x42;
// Tratto FF 415A-423F; a 4240 iniziano dati di configurazione letti dal firmware.
const REGION_START = 0x4170, REGION_END = 0x4240;
const WAKE_HOOK = 0x80a0, DISPATCH_HOOK = 0x8381, STATE_HOOK = 0x818e;
const STREAM_STATE = 7;
// Indirizzi sotto 0x100 = RAM interna, altrimenti pagina XDATA + 2 (come il servizio di lettura originale).
const SIGNALS = [0x3b, 0x3c, 0x40, 0x43, 0x39, 0x3a, 0x36, 0x37, 0x38, 0x50, 0x5b, 0x5c,
  0x0211, 0x0201, 0x0207, 0x0248, 0x0262, 0xa4, 0xb3,
  0x10, 0x11, 0x77, 0x87, 0x88, 0x89, 0x8a];
const COUNT = SIGNALS.length;

function assemble() {
  const a = new Asm(REGION_START);
  const table = SIGNALS.flatMap(s => [s >> 8, s & 255]);

  // RC36: a sessione aperta (bit 4A) il decoder di risveglio non viene eseguito.
  a.label('wake'); a.e(0x30, 0x4a, 0x03, 0x02, 0x1d, 0x6e, 0x02, 0x1c, 0xc9);

  // Titolo ricevuto in B. Accettato solo dopo l'identificazione (33 diverso da 2).
  a.label('dispatch'); a.e(0xe5, 0xf0);
  a.br(0xb4, [TITLE], 'originalTitle');
  a.e(0xe5, 0x33);
  a.br(0xb4, [0x02], 'start');
  a.label('originalTitle'); a.e(0xe5, 0x33);        // istruzioni sostituite dall'aggancio
  a.br(0xb4, [0x02], 0x8389);
  a.jump(0x8386);
  a.label('start');
  a.e(0x75, 0x31, 0x00, 0x75, 0x30, 0x00);          // indice e somma
  a.e(0x75, 0x34, STREAM_STATE, 0x75, 0x35, COUNT); // stato e primo byte: numero di valori
  a.jump('send');

  // Ripartizione per stato della macchina seriale.
  a.label('state'); a.e(0xe5, 0x34);
  a.br(0xb4, [STREAM_STATE], 'originalState');
  a.br(0x30, [0xac], 'ready');
  // Byte precedente ancora in uscita: si conta la scadenza, come fanno gli stati originali.
  a.e(0x78, 0x9e); a.call(0x1626);
  a.br(0x40, [], 'expired');
  a.jump(0x0b42);
  a.label('expired'); a.call(0x0b4b);               // chiude la sessione
  a.e(0xc2, 0xd5); a.jump(0x0b21);
  a.label('ready'); a.e(0xe5, 0x31);
  a.br(0xb4, [COUNT], 'value');
  a.e(0xe5, 0x30, 0xf4, 0xf5, 0x35);                // ultimo byte: complemento della somma
  a.e(0x75, 0x34, 0x04);                           // poi attesa del blocco successivo
  a.jump('send');
  a.label('value');
  a.dptr(0);                                        // indirizzo della tabella, completato sotto
  const tablePatch = a.bytes.length - 2;
  a.e(0xe5, 0x31, 0x25, 0x31, 0xf8, 0x93, 0xf9);    // R1 = byte alto
  a.e(0xe8, 0x04, 0x93, 0xf8);                      // R0 = byte basso
  a.e(0xe9);
  a.br(0x60, [], 'internal');
  a.e(0x14, 0x14, 0xf5, 0x83, 0x88, 0x82, 0xe0);    // XDATA
  a.jump('store');
  a.label('internal'); a.e(0xe6);
  a.label('store'); a.e(0xf5, 0x35, 0x25, 0x30, 0xf5, 0x30, 0x05, 0x31);
  // A ogni byte riparte la scadenza di una risposta originale (tabella 4431, indici 1E e 1F).
  a.label('send'); a.dptr(0x4431);
  a.e(0x79, 0x9e, 0x74, 0x1e, 0x93, 0xf3, 0x09, 0x74, 0x1f, 0x93, 0xf3, 0x09, 0xf3);
  a.e(0xc2, 0x98, 0xd2, 0xd5);                      // CLR RI, richiesta di trasmissione
  a.jump(0x0b21);
  a.label('originalState');
  a.br(0xb4, [0x01], 0x8196);                       // istruzioni sostituite dall'aggancio
  a.jump(0x81c9);
  a.label('table');

  // La posizione della tabella è nota solo dopo il primo assemblaggio.
  const marker = a.bytes.length;
  const probe = Object.assign(new Asm(REGION_START), { bytes: [...a.bytes], labels: { ...a.labels }, branches: [...a.branches] });
  probe.finish();
  a.bytes[tablePatch] = probe.resolved.table >> 8;
  a.bytes[tablePatch + 1] = probe.resolved.table & 255;
  assert.equal(a.bytes.length, marker);
  const code = Buffer.concat([a.finish(), Buffer.from(table)]);
  return { code, labels: a.resolved };
}

// Copia in memoria dell'immagine di analisi con gli agganci; l'originale non viene toccato.
function patch(stock) {
  const { code, labels } = assemble();
  assert(REGION_START + code.length <= REGION_END, 'spazio insufficiente');
  assert(stock.subarray(REGION_START, REGION_END).every(b => b === 0xff), 'area non vuota');
  const image = Buffer.from(stock);
  code.copy(image, REGION_START);
  const hooks = [[WAKE_HOOK, '021cc9', labels.wake], [DISPATCH_HOOK, 'e533b40203', labels.dispatch],
    [STATE_HOOK, 'e534b40103', labels.state]];
  for (const [at, original, target] of hooks) {
    const length = original.length / 2;
    assert.equal(stock.subarray(at, at + length).toString('hex'), original);
    Buffer.from([0x02, target >> 8, target & 255, 0, 0].slice(0, length)).copy(image, at);
  }
  return image;
}

module.exports = { patch, assemble, TITLE, SIGNALS, COUNT, REGION_START, REGION_END, WAKE_HOOK, DISPATCH_HOOK, STATE_HOOK, STREAM_STATE };

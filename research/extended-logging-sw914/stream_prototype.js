'use strict';
// Prototipo, solo per emulazione: risposta continua ai segnali, spedita dall'interrupt seriale.
// Non produce file BIN. Lo spazio EPROM usato NON è ancora dimostrato libero.
const assert = require('node:assert/strict');
const { Asm } = require('./wake_v04');

const TITLE = 0x42;
const DISPATCH = 0x3f00, ISR = 0x3f50, HIGH_TABLE = 0x3fc0, LOW_TABLE = 0x3fe0;
const DISPATCH_HOOK = 0x8381, VECTOR_HOOK = 0x2060;
// XDATA B1-B3: inizio del buffer di trasmissione originale, inattivo durante la risposta continua.
const MARKER = 0xa5;
// Byte alto 0 = RAM interna, altrimenti pagina XDATA + 2 (come il servizio di lettura originale).
const SIGNALS = [0x3b, 0x3c, 0x40, 0x43, 0x39, 0x3a, 0x36, 0x37, 0x38, 0x50, 0x5b, 0x5c,
  0x0211, 0x0201, 0x0207, 0x0248, 0x0262, 0xa4, 0xb3];
const COUNT = SIGNALS.length;

function buildDispatch() {
  const a = new Asm(DISPATCH);
  a.e(0xe5, 0xf0);                       // MOV A,B: titolo ricevuto
  a.br(0xb4, [TITLE], 'original');
  a.e(0x78, 0xb1, 0x74, MARKER, 0xf2);   // stato della risposta continua: marcatore,
  a.e(0x08, 0xe4, 0xf2, 0x08, 0xf2);     // indice e somma a zero
  a.e(0x79, 0x9e, 0x74, 0x1e, 0x93, 0xf3, 0x09, 0x74, 0x1f, 0x93, 0xf3, 0x09, 0xf3); // attesa come dopo un blocco originale
  a.e(0x75, 0x34, 0x04, 0xc2, 0xd5, 0xc2, 0x98); // prossimo stato: primo byte del blocco successivo
  a.e(0x74, 0x3c, 0x14, 0x70, 0xfd);     // stessa pausa di inversione della linea
  a.br(0x30, [0x4a], 'noSession');
  a.e(0x75, 0x98, 0x68);
  a.jump('send');
  a.label('noSession'); a.e(0x75, 0x98, 0x90);
  a.label('send'); a.e(0x75, 0x99, COUNT, 0xd2, 0xac);
  a.jump(0x0b21);
  a.label('original'); a.e(0xe5, 0x33);  // istruzioni sostituite dall'aggancio
  a.br(0xb4, [0x02], 0x8389);
  a.jump(0x8386);
  return a.finish();
}

function buildIsr() {
  const a = new Asm(ISR);
  const restore = () => a.e(0xd0, 0xe0, 0xf8, 0xd0, 0x83, 0xd0, 0x82, 0xd0, 0xd0, 0xd0, 0xe0);
  a.e(0xc0, 0xe0, 0xc0, 0xd0, 0xc0, 0x82, 0xc0, 0x83, 0xe8, 0xc0, 0xe0); // A, PSW, DPTR, R0
  a.dptr(0x00b1); a.e(0xe0);
  a.br(0xb4, [MARKER], 'pass');
  a.e(0xc2, 0x99, 0xa3, 0xe0);           // CLR TI, A = indice
  a.br(0xb4, [COUNT], 'notChecksum');
  a.e(0x04, 0xf0, 0xa3, 0xe0, 0xf4, 0xf5, 0x99);
  a.jump('out');
  a.label('notChecksum');
  a.br(0xb4, [COUNT + 1], 'data');
  a.dptr(0x00b1); a.e(0xe4, 0xf0);       // fine: toglie il marcatore e torna al gestore originale
  a.label('pass'); restore(); a.jump(0x0b68);
  a.label('data');
  a.e(0x04, 0xf0, 0x14, 0xf8);           // indice+1 salvato, R0 = indice
  a.dptr(HIGH_TABLE); a.e(0x93, 0xc0, 0xe0, 0xe8);
  a.dptr(LOW_TABLE); a.e(0x93, 0xf8, 0xd0, 0xe0);
  a.br(0x60, [], 'internal');
  a.e(0x14, 0x14, 0xf5, 0x83, 0xe8, 0xf5, 0x82, 0xe0);
  a.jump('transmit');
  a.label('internal'); a.e(0xe6);
  a.label('transmit'); a.e(0xf5, 0x99, 0xf8);
  a.dptr(0x00b3); a.e(0xe0, 0x28, 0xf0);
  a.label('out'); restore(); a.e(0x32);
  return a.finish();
}

// Copia in memoria dell'immagine di analisi con gli agganci; l'originale non viene toccato.
function patchedImage(stock) {
  const image = Buffer.from(stock);
  assert.equal(image.subarray(DISPATCH_HOOK, DISPATCH_HOOK + 5).toString('hex'), 'e533b40203');
  assert.equal(image.subarray(VECTOR_HOOK, VECTOR_HOOK + 3).toString('hex'), '020b68');
  const dispatch = buildDispatch(), isr = buildIsr();
  const bytes = x => Buffer.from(x.bytes || x);
  const parts = [[DISPATCH, bytes(dispatch), ISR], [ISR, bytes(isr), HIGH_TABLE],
    [HIGH_TABLE, Buffer.from(SIGNALS.map(s => s >> 8)), LOW_TABLE],
    [LOW_TABLE, Buffer.from(SIGNALS.map(s => s & 255)), 0x4000]];
  for (const [start, data, limit] of parts) {
    assert(start + data.length <= limit, 'sovrapposizione');
    assert(image.subarray(start, start + data.length).every(b => b === 0xff), 'area non vuota');
    data.copy(image, start);
  }
  Buffer.from([0x02, DISPATCH >> 8, DISPATCH & 255, 0, 0]).copy(image, DISPATCH_HOOK);
  Buffer.from([0x02, ISR >> 8, ISR & 255]).copy(image, VECTOR_HOOK);
  return { image, size: parts.reduce((n, p) => n + p[1].length, 0) };
}

module.exports = { TITLE, SIGNALS, COUNT, patchedImage };

'use strict';
// RC36: modello in memoria. A sessione diagnostica aperta (bit 4A) il decoder di wake non viene eseguito,
// così la linea di wake può restare unita alla linea K. Nessuna immagine EPROM viene esportata.
const assert = require('node:assert/strict');

const HOOK = 0x80a0; // LJMP 1CC9 originale, nello spazio EPROM
const STUB = 0x41c0; // al centro del tratto FF 415A-423F, lontano dalla tabella che termina a 4159
const STUB_BYTES = [
  0x30, 0x4a, 0x03, // JNB 4A, decoder
  0x02, 0x1d, 0x6e, // LJMP 1D6E: stesso percorso del wake disabilitato da calibrazione
  0x02, 0x1c, 0xc9 //  decoder: LJMP 1CC9
];

function patch(stock) {
  assert.equal(stock.subarray(HOOK, HOOK + 3).toString('hex'), '021cc9');
  assert(stock.subarray(STUB, STUB + STUB_BYTES.length).every(b => b === 0xff), 'area dello stub non libera');
  const code = Buffer.from(stock);
  Buffer.from([0x02, STUB >> 8, STUB & 0xff]).copy(code, HOOK);
  Buffer.from(STUB_BYTES).copy(code, STUB);
  return code;
}

module.exports = { patch, HOOK, STUB, STUB_BYTES };

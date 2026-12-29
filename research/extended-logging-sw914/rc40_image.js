// RC40: RC39 con il limite di giri sul risveglio a 5 baud disattivato (un solo byte di calibrazione).
'use strict';
const assert = require('node:assert/strict');
const R = require('./rc39_image');

const LIMIT_ADDRESS = 0x4457; // tabella 4431, indice 26
const STOCK_LIMIT = 0x32; // 50 x 40 = 2000 giri
const NO_LIMIT = 0xff; // il byte giri non può superarlo: il decoder lavora sempre

// Copia in memoria dell'immagine di analisi; l'originale non viene toccato.
function patch(stock) {
  const image = R.patch(stock);
  assert.equal(image[LIMIT_ADDRESS], STOCK_LIMIT);
  image[LIMIT_ADDRESS] = NO_LIMIT;
  return image;
}

module.exports = { patch, LIMIT_ADDRESS, STOCK_LIMIT, NO_LIMIT };

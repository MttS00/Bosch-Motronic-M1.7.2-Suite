// RC40 in emulazione: risveglio a ogni valore dei giri. Con un secondo argomento prova l'immagine EPROM indicata.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./audit_serial');
const M = require('./stock_line_model');
const R = require('./rc40_image');

const stock = load(process.argv[2] || path.join(__dirname, '../../firmware/sw914'));
const candidate = process.argv[3] && fs.readFileSync(process.argv[3]);
const image = candidate
  ? Buffer.concat([stock.subarray(0, 0x2000), candidate.subarray(0x2000), candidate.subarray(0, 0x2000)])
  : R.patch(stock);
assert.equal(image[R.LIMIT_ADDRESS], R.NO_LIMIT);

const accepted = (speed, address) => M.sendSlowWake(new M.WakeBench(image), address, speed);
for (let speed = 0; speed <= 255; speed++) assert.equal(accepted(speed, 0x10), 1, 'risveglio ai giri grezzi ' + speed);
for (let address = 0; address <= 255; address++)
  if (address !== 0x10) assert.equal(accepted(110, address), 0, 'indirizzo errato accettato ' + address);
console.log('OK: risveglio accettato per tutti i 256 valori dei giri, un solo indirizzo valido');

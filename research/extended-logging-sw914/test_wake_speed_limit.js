// Studio del limite di giri sul risveglio a 5 baud. Modifica solo l'immagine in memoria: non crea BIN.
'use strict';
const assert = require('node:assert/strict');
const { load } = require('./audit_serial');
const M = require('./stock_line_model');

const LIMIT_ADDRESS = 0x4457; // tabella 4431, indice 26: giri grezzi (x40) oltre i quali il decoder esce
const stock = require('./rc39_image').patch(load('../../firmware/sw914'));
assert.equal(stock[LIMIT_ADDRESS], 0x32);
const raised = Buffer.from(stock);
raised[LIMIT_ADDRESS] = 0xff;

function wake(code, rawSpeed, samplesPerBit = 20, address = M.DIAGNOSTIC_ADDRESS) {
  const bench = new M.WakeBench(code), cpu = bench.cpu;
  cpu.iram[0x3b] = rawSpeed;
  cpu.invoke(0x1d8e);
  let accepted = false;
  cpu.onInstruction = (_, pc) => { if (pc === 0x1d39) accepted = true; };
  const bits = [0, ...Array.from({ length: 8 }, (_, i) => (address >> i) & 1), 1];
  M.sampleWakeInput(bench, 1);
  M.sampleWakeInput(bench, 0);
  for (let k = 1; k < Math.ceil(10 * samplesPerBit) + 25; k++) {
    const bit = Math.floor(k / samplesPerBit);
    M.sampleWakeInput(bench, bit < 10 ? bits[bit] : 1);
  }
  cpu.onInstruction = null;
  return { accepted, bench };
}

async function main() {
  for (const speed of [0, 21, 40, 50]) assert.ok(wake(stock, speed).accepted, 'RC39 a ' + speed);
  for (const speed of [51, 75, 110, 160]) {
    assert.ok(!wake(stock, speed).accepted, 'RC39 non deve accettare a ' + speed);
    assert.ok(wake(raised, speed).accepted, 'limite alzato a ' + speed);
  }
  for (const address of [0x00, 0x11, 0x12, 0x33, 0xff])
    assert.ok(!wake(raised, 110, 20, address).accepted, 'indirizzo errato ' + address);
  const tolerance = [];
  for (let n = 170; n <= 230; n++) if (wake(raised, 110, n / 10).accepted) tolerance.push(n / 10);
  console.log('campioni per bit accettati:', tolerance[0], '-', tolerance.at(-1));

  // Dopo il risveglio a giri alti la centralina deve presentarsi come a motore fermo.
  const { bench } = wake(raised, 110);
  const line = M.createBackend(bench);
  const sync = [await line.readByte(), await line.readByte(), await line.readByte()];
  assert.deepEqual(sync, [0x55, 0x00, 0x81]);
  await line.writeByte(0x7e);
  await line.readByte();
  const length = await line.readByte();
  assert.ok(length > 2, 'blocco di identificazione assente');
  console.log('OK: sincronizzazione 55 00 81 e primo blocco a 4400 giri simulati');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });

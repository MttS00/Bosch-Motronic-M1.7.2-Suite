'use strict';
// Verifica in emulazione del prototipo di risposta continua. Nessun tempo di ciclo, nessuna forma d'onda.
const assert = require('node:assert/strict');
const path = require('node:path');
const { load } = require('./audit_serial');
const { BenchModel } = require('./serial_session_v03');
const { TITLE, SIGNALS, COUNT, patchedImage } = require('./stream_prototype');

const stock = load(process.argv[2] || path.join(__dirname, '../../firmware/sw914'));
const { image, size } = patchedImage(stock);

function open(code) { const bench = new BenchModel(code); bench.identify(); return { bench, counter: bench.cpu.iram[0x2e] }; }

// Lettura originale (titolo 01) seguita da conferma; restituisce il blocco di risposta.
function stockRead(s, address, count) {
  s.bench.sendBlock(Buffer.from([6, ++s.counter, 1, count, address >> 8, address & 255, 3]));
  const reply = s.bench.receiveBlock(); s.counter++;
  s.bench.sendBlock(Buffer.from([3, ++s.counter, 9, 3]));
  s.bench.receiveBlock(); s.counter++;
  return reply;
}

function fill(cpu, seed) {
  SIGNALS.forEach((address, i) => {
    const value = (seed + i * 11) & 255;
    if (address < 0x100) { if (address !== 0x3b) cpu.iram[address] = value; }
    else cpu.xdata[((address >> 8) - 2) * 256 + (address & 255)] = value;
  });
}
const expected = cpu => SIGNALS.map(a => a < 0x100 ? cpu.iram[a] : cpu.xdata[((a >> 8) - 2) * 256 + (a & 255)]);

// Richiesta del flusso: i primi tre byte come sempre, sull'ultimo la centralina inizia a spedire.
function stream(s, ticksBetweenBytes) {
  const { bench } = s, cpu = bench.cpu;
  const request = [3, ++s.counter, TITLE, 3];
  for (const b of request.slice(0, 3)) assert.equal(bench.sendHostByte(b), b ^ 255);
  cpu.put(0x99, 3); cpu.tx.length = 0; cpu.putBit(0x98, 1);
  const bytes = [];
  for (let i = 0; i < 20 && !bytes.length; i++) { cpu.invoke(0x8105); bytes.push(...cpu.tx.splice(0)); }
  const values = expected(cpu);
  let interrupts = 0, deepest = cpu.sp;
  while (cpu.bit(0xac)) {
    assert(++interrupts <= COUNT + 2, 'interrupt senza fine');
    const saved = { a: cpu.get(0xe0), psw: cpu.get(0xd0), dpl: cpu.get(0x82), dph: cpu.get(0x83), r0: cpu.iram[cpu.get(0xd0) & 0x18], sp: cpu.sp };
    cpu.invoke(0x0023);
    bytes.push(...cpu.tx.splice(0));
    assert.deepEqual({ a: cpu.get(0xe0), psw: cpu.get(0xd0), dpl: cpu.get(0x82), dph: cpu.get(0x83), r0: cpu.iram[cpu.get(0xd0) & 0x18], sp: cpu.sp }, saved, 'registri alterati');
    // Il programma principale continua a girare mentre i byte escono.
    for (let t = 0; t < ticksBetweenBytes; t++) { cpu.invoke(0x8105); assert.equal(cpu.tx.length, 0, 'il programma principale ha trasmesso'); }
  }
  assert.equal(bytes.length, COUNT + 2);
  assert.equal(bytes[0], COUNT);
  assert.deepEqual(bytes.slice(1, -1), values);
  assert.equal(bytes.at(-1), ~values.reduce((a, b) => a + b, 0) & 255);
  assert.notEqual(cpu.xdata[0xb1], 0xa5);
  return { interrupts, deepest };
}

// 1. Le richieste originali danno gli stessi byte con e senza modifica.
const a = open(stock), b = open(image);
for (const [address, count] of [[0x36, 14], [0x50, 1], [0x0200, 16], [0x3b, 2]]) assert.deepEqual(stockRead(b, address, count), stockRead(a, address, count));

// 2. Flusso ripetuto, con il programma principale fermo o attivo tra un byte e l'altro.
let streams = 0;
// Oltre circa 200 giri scade l'attesa originale del blocco successivo: qui si resta al di sotto.
for (const ticks of [0, 1, 3, 8]) for (let i = 0; i < 25; i++) { fill(b.bench.cpu, streams * 7 + 3); stream(b, ticks); streams++; }

// 3. Dopo il flusso le richieste originali funzionano ancora.
const after = stockRead(b, 0x36, 4);
assert.equal(after[2], 0xfe);
assert.deepEqual([...after.subarray(3, -1)], [...b.bench.cpu.iram.subarray(0x36, 0x3a)]);

// 4. La centralina originale risponde a questo titolo con il blocco di rifiuto 0A: il logger può riconoscerla.
const c = open(stock);
c.bench.sendBlock(Buffer.from([3, ++c.counter, TITLE, 3]));
const stockReply = c.bench.receiveBlock();
assert.equal(stockReply[2], 0x0a);

console.log(JSON.stringify({ addedBytes: size, hookBytes: 8, signals: COUNT, streams, frameBytes: COUNT + 2,
  isrStackBytes: 8, stockRequestsUnchanged: true, stockAnswerToNewTitle: '0x0A', physicalTestPerformed: false }, null, 2));

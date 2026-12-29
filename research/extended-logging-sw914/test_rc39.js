'use strict';
// RC39 in emulazione: letture originali invariate, lettura veloce, stack, linea unita e sessione abbandonata.
// Con un secondo argomento prova l'immagine EPROM indicata al posto del modello in memoria.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./audit_serial');
const M = require('./stock_line_model');
const R = require('./rc39_image');

const stock = load(process.argv[2] || path.join(__dirname, '../../firmware/sw914'));
const candidate = process.argv[3] && fs.readFileSync(process.argv[3]);
const patched = candidate
  ? Buffer.concat([stock.subarray(0, 0x2000), candidate.subarray(0x2000), candidate.subarray(0, 0x2000)])
  : R.patch(stock);

// Risveglio e identificazione, con lo SP massimo raggiunto a ogni passata seriale.
function open(code, speed = 0) {
  const bench = new M.WakeBench(code);
  assert.equal(M.sendSlowWake(bench), 1);
  const s = { bench, deepest: 0, random: M.createRandom(), joined: false, last: 0xff };
  const cpu = bench.cpu, push = cpu.push.bind(cpu);
  cpu.push = value => { push(value); s.deepest = Math.max(s.deepest, cpu.sp); };
  const tick = bench.tick.bind(bench);
  bench.tick = input => {
    // Linea unita: l'ingresso di risveglio vede i bit dei byte che transitano.
    if (s.joined) M.sampleWakeInput(bench, [0, ...Array.from({ length: 8 }, (_, i) => (s.last >> i) & 1), 1][Math.floor(s.random() * 10)]);
    if (input !== undefined) s.last = input;
    const out = tick(input);
    if (out !== undefined) s.last = out;
    return out;
  };
  bench.identify();
  cpu.iram[0x3b] = speed;
  s.counter = cpu.iram[0x2e];
  return s;
}

function stockRead(s, address, count) {
  s.bench.sendBlock(Buffer.from([6, ++s.counter, 1, count, address >> 8, address & 255, 3]));
  const reply = s.bench.receiveBlock(); s.counter++;
  s.bench.sendBlock(Buffer.from([3, ++s.counter, 9, 3]));
  s.bench.receiveBlock(); s.counter++;
  return reply;
}

function fill(cpu, seed) {
  R.SIGNALS.forEach((address, i) => {
    const value = (seed + i * 11) & 255;
    if (address < 0x100) { if (address !== 0x3b) cpu.iram[address] = value; }
    else cpu.xdata[((address >> 8) - 2) * 256 + (address & 255)] = value;
  });
}
const expected = cpu => R.SIGNALS.map(a => a < 0x100 ? cpu.iram[a] : cpu.xdata[((a >> 8) - 2) * 256 + (a & 255)]);

// Richiesta: tre byte confermati come sempre, sul quarto (03) parte la risposta. Restituisce le passate usate.
function stream(s, lateInterrupt = false) {
  const { bench } = s, cpu = bench.cpu;
  const before = bench.ticks;
  for (const b of [3, ++s.counter, R.TITLE]) assert.equal(bench.sendHostByte(b), b ^ 255);
  const values = expected(cpu), bytes = [];
  const first = bench.tick(3);
  if (first !== undefined) bytes.push(first);
  for (let i = 0; i < 60 && bytes.length < R.COUNT + 2; i++) {
    if (lateInterrupt && bytes.length && i % 2 === 0) {
      // Interrupt di fine trasmissione non ancora servito: la passata non deve spedire nulla.
      cpu.putBit(0xac, 1);
      assert.equal(bench.tick(), undefined);
      cpu.putBit(0xac, 0);
    }
    const out = bench.tick();
    if (out !== undefined) bytes.push(out);
  }
  assert.equal(bytes.length, R.COUNT + 2, 'risposta incompleta');
  assert.equal(bytes[0], R.COUNT);
  assert.deepEqual(bytes.slice(1, -1), values);
  assert.equal(bytes.at(-1), ~values.reduce((a, b) => a + b, 0) & 255);
  return bench.ticks - before;
}

// 1. Stesse risposte con e senza modifica.
const a = open(stock), b = open(patched);
for (const [address, count] of [[0x36, 12], [0x50, 1], [0x0200, 12], [0x3b, 2]])
  assert.deepEqual(stockRead(b, address, count), stockRead(a, address, count));
const stockDepth = a.deepest;

// 2. Lettura veloce ripetuta, anche con la linea unita e con l'interrupt in ritardo.
let streams = 0, passes = 0;
for (const [speed, joined, late] of [[0, false, false], [0, true, false], [25, true, false], [60, true, false], [25, true, true]]) {
  const s = open(patched, speed);
  s.joined = joined;
  for (let i = 0; i < 40; i++) {
    fill(s.bench.cpu, streams * 7 + 3);
    s.bench.cpu.iram[0x3b] = speed;
    const used = stream(s, late);
    if (!late) passes = Math.max(passes, used);
    streams++;
  }
  const reply = stockRead(s, 0x36, 4);
  assert.deepEqual([...reply.subarray(3, -1)], [...s.bench.cpu.iram.subarray(0x36, 0x3a)]);
  assert(s.bench.cpu.bit(0x4a), 'sessione chiusa');
  assert(s.deepest <= stockDepth, 'stack più profondo dello stock');
}

// 3. Richiesta veloce abbandonata: la risposta finisce e la sessione si chiude come nello stock.
function abandon(code, speed) {
  const s = open(code, speed);
  for (const x of [3, ++s.counter, R.TITLE]) s.bench.sendHostByte(x);
  s.bench.tick(3);
  let restart = false, ticks = 0, sent = 0;
  s.bench.cpu.onInstruction = (_, pc) => {
    if (pc === 0x6000) restart = true;
    if (restart && !s.bench.cpu.bit(0x4a)) throw Error('riavvio');
  };
  try {
    while (s.bench.cpu.bit(0x4a) && ticks < 200000) { if (s.bench.tick() !== undefined) sent++; ticks++; }
  } catch (error) { if (!restart) throw error; }
  return { closedOrRestarted: restart || !s.bench.cpu.bit(0x4a), restart, sent };
}
const abandoned = [0, 25].map(speed => ({ speed, ...abandon(patched, speed) }));
for (const result of abandoned) assert(result.closedOrRestarted, JSON.stringify(result));

// 3b. Interrupt di fine trasmissione perso a metà risposta: la sessione deve chiudersi e riaccettare il risveglio.
function lostInterrupt(code, after) {
  const s = open(code, 37);
  for (const x of [3, ++s.counter, R.TITLE]) s.bench.sendHostByte(x);
  s.bench.tick(3);
  for (let i = 0; i < after; i++) s.bench.tick();
  s.bench.cpu.putBit(0xac, 1);
  let ticks = 0;
  while (s.bench.cpu.bit(0x4a) && ticks < 200000) { s.bench.tick(); ticks++; }
  s.bench.cpu.onInstruction = null;
  const closed = !s.bench.cpu.bit(0x4a);
  return { after, closed, ticks: closed ? ticks : null, newWake: M.sendSlowWake(s.bench, 0x10, 37) };
}
const lost = [0, 1, 7, 13, 18].map(after => lostInterrupt(patched, after));
for (const result of lost) { assert(result.closed, JSON.stringify(result)); assert.equal(result.newWake, 1, JSON.stringify(result)); }

// 4. La centralina originale rifiuta il titolo con il blocco 0A: il logger la riconosce.
const c = open(stock);
c.bench.sendBlock(Buffer.from([3, ++c.counter, R.TITLE, 3]));
assert.equal(c.bench.receiveBlock()[2], 0x0a);

// 5. Fuori dagli agganci e dall'area nuova l'immagine è identica.
const allowed = new Set();
for (const [at, length] of [[R.WAKE_HOOK, 3], [R.DISPATCH_HOOK, 5], [R.STATE_HOOK, 5]])
  for (let p = at; p < at + length; p++) allowed.add(p);
for (let p = 0; p < stock.length; p++) {
  const eprom = p >= 0x2000 ? p % 0x8000 : -1;
  const checksumByte = candidate && (eprom === 0x1f00 || eprom === 0x1f01);
  const calibration = candidate && p >= 0x4316 && p < 0x431e; // iniettori 1.8is
  if (stock[p] !== patched[p]) assert(allowed.has(p) || (p >= R.REGION_START && p < R.REGION_END) || checksumByte || calibration || (candidate && p === 0x9f00) || (candidate && p === 0x9f01), 'byte inatteso ' + p.toString(16));
}

console.log(JSON.stringify({ image: candidate ? 'file' : 'modello', addedBytes: R.assemble().code.length, signals: R.COUNT,
  streams, passesPerRecord: passes, maximumStackPointer: { stockReads: stockDepth }, abandoned, lostInterrupt: lost,
  stockAnswerToNewTitle: '0x0A', physicalTestPerformed: false }, null, 2));

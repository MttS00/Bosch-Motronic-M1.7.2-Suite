'use strict';
// Sessione abbandonata dopo N byte, motore acceso, poi nuovi risvegli: il firmware originale risponde?
// Il decoder di risveglio NON viene azzerato a mano tra un tentativo e l'altro. Solo emulazione:
// un campione e un giro dello schedulatore seriale per iterazione, senza tempi di ciclo reali.
const assert = require('node:assert/strict');
const path = require('node:path');
const { load } = require('./audit_serial');
const { KLineSession, block } = require('./kline_session_v03');
const M = require('./stock_line_model');

const stock = load(process.argv[2] || path.join(__dirname, '../../firmware/sw914'));
const SPEED = 21; // circa 840 giri

// Un'iterazione: campione dell'ingresso di risveglio e giro seriale; restituisce il byte trasmesso.
function iterate(bench, level) {
  M.sampleWakeInput(bench, level);
  return bench.tick();
}

// Indirizzo a 5 baud (20 campioni per bit), poi attesa del 55: come un tentativo del logger.
function attempt(bench) {
  const bits = [0, ...Array.from({ length: 8 }, (_, i) => (M.DIAGNOSTIC_ADDRESS >> i) & 1), 1];
  const sent = [];
  for (const bit of bits) for (let i = 0; i < 20; i++) { const b = iterate(bench, bit); if (b !== undefined) sent.push(b); }
  for (let i = 0; i < 300 && !sent.includes(0x55); i++) { const b = iterate(bench, 1); if (b !== undefined) sent.push(b); }
  return sent.includes(0x55);
}

async function run(dropAfter, pause) {
  const bench = new M.WakeBench(stock);
  bench.cpu.iram[0x3b] = SPEED;
  bench.cpu.invoke(0x1d8e);
  for (let i = 0; i < 30; i++) iterate(bench, 1);
  if (!attempt(bench)) return { first: false };
  let written = 0, restarted = false;
  bench.cpu.onInstruction = (_, pc) => { if (pc === 0x6000) restarted = true; };
  const backend = M.createBackend(bench);
  const write = backend.writeByte;
  backend.writeByte = async value => { if (written === dropAfter) throw new Error('abbandono'); written++; return write(value); };
  // La sincronizzazione 55 è già stata consumata da attempt(): si reinserisce per la sessione.
  const read = backend.readByte;
  let sync = true;
  backend.readByte = async () => { if (sync) { sync = false; return 0x55; } return read(); };
  const session = new KLineSession(backend, { echo: true, timeoutMs: 5000 });
  try {
    await session.initializeAfterWake();
    for (;;) {
      await session.sendBlock(block(session.next(), 1, Buffer.from([12, 0, 0x36])));
      await session.receiveBlock();
      await session.acknowledge();
      await session.expectReady();
    }
  } catch (error) {
    if (error.message !== 'abbandono') throw error;
  }
  for (let i = 0; i < pause; i++) iterate(bench, 1);
  for (let n = 1; n <= 20; n++) {
    if (attempt(bench)) return { first: true, answeredAt: n, restarted };
    for (let i = 0; i < 260; i++) iterate(bench, 1); // pausa del logger tra i tentativi
  }
  return { first: true, answeredAt: null, restarted };
}

// Tolleranza sui tempi: quanti campioni per bit accetta il decoder (20 = nominale), con 10 fasi ciascuno.
function accepted(samplesPerBit, phase) {
  const bench = new M.WakeBench(stock);
  const cpu = bench.cpu;
  cpu.iram[0x3b] = SPEED;
  cpu.invoke(0x1d8e);
  let activations = 0;
  cpu.onInstruction = (_, pc) => { if (pc === 0x1d39) activations++; };
  for (let i = 0; i < 30; i++) M.sampleWakeInput(bench, 1);
  const bits = [0, ...Array.from({ length: 8 }, (_, i) => (M.DIAGNOSTIC_ADDRESS >> i) & 1), 1];
  for (let k = 0; ; k++) {
    const index = Math.floor((k + phase) / samplesPerBit);
    if (index >= bits.length) break;
    M.sampleWakeInput(bench, bits[index]);
  }
  for (let i = 0; i < 60; i++) M.sampleWakeInput(bench, 1);
  return activations > 0;
}

(async () => {
  const window = [];
  for (let n = 14; n <= 28; n += 0.25) {
    let passed = 0;
    for (let phase = 0; phase < 10; phase++) if (accepted(n, phase / 10)) passed++;
    assert(passed === 0 || passed === 10, 'risultato dipendente dalla fase a ' + n);
    if (passed) window.push(n);
  }
  assert.deepEqual([window[0], window.at(-1)], [19, 21]);
  const summary = {};
  let cases = 0;
  for (const pause of [0, 100, 300, 1000]) {
    for (let drop = 1; drop <= 140; drop++) {
      const result = await run(drop, pause);
      assert.equal(result.first, true, 'il primo risveglio deve riuscire');
      const key = result.answeredAt === null ? 'mai' : 'tentativo ' + result.answeredAt;
      summary[key] = summary[key] || { cases: 0, examples: [] };
      summary[key].cases++;
      if (summary[key].examples.length < 4) summary[key].examples.push({ drop, pause, restarted: result.restarted });
      cases++;
    }
  }
  console.log(JSON.stringify({ rawSpeed: SPEED, cases, summary, samplesPerBitAccepted: { minimum: window[0], maximum: window.at(-1) }, physicalTestPerformed: false }, null, 2));
})().catch(error => { console.error(error); process.exit(1); });

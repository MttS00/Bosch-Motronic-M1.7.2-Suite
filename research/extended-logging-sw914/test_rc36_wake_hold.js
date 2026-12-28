'use strict';
// RC36: confronto tra firmware stock e modello con il wake ignorato a sessione aperta. Solo emulazione.
const assert = require('node:assert/strict');
const path = require('node:path');
const { load } = require('./audit_serial');
const { KLineSession, block } = require('./kline_session_v03');
const M = require('./stock_line_model');
const { patch } = require('./wake_rc36');

const stock = load(process.argv[2] || path.join(__dirname, '../../firmware/sw914'));
// Con un secondo argomento si prova l'immagine EPROM indicata al posto del modello in memoria.
const candidate = process.argv[3] && require('node:fs').readFileSync(process.argv[3]);
const patched = candidate
  ? Buffer.concat([stock.subarray(0, 0x2000), candidate.subarray(0x2000), candidate.subarray(0, 0x2000)])
  : patch(stock);

async function readRam(session, count, address) {
  await session.sendBlock(block(session.next(), 1, Buffer.from([count, 0, address])));
  const reply = await session.receiveBlock();
  assert.equal(reply[2], 0xfe);
  await session.acknowledge();
  await session.expectReady();
  return Buffer.from(reply.subarray(3, -1));
}

const createInputs = random => ({
  idle: () => 1,
  sparse: () => +(random() >= 0.1),
  noise: () => +(random() >= 0.5),
  // Linea unita: l'ingresso di wake vede i bit del byte che transita.
  joined: byte => [0, ...Array.from({ length: 8 }, (_, i) => (byte >> i) & 1), 1][Math.floor(random() * 10)]
});

function openBench(code, level) {
  const bench = new M.WakeBench(code);
  assert.equal(M.sendSlowWake(bench), 1);
  const state = { level };
  const backend = M.createBackend(bench, lastByte => { if (state.level) M.sampleWakeInput(bench, state.level(lastByte)); });
  return { bench, state, session: new KLineSession(backend, { echo: true, timeoutMs: 5000 }) };
}

// L'ingresso è collegato fin dal primo byte, identificazione compresa (selettore mai spostato).
async function runSession(code, kind, speed, reads) {
  const { bench, session } = openBench(code, createInputs(M.createRandom())[kind]);
  let completed = 0;
  try {
    bench.cpu.iram[0x3b] = speed;
    await session.initializeAfterWake();
    for (; completed < reads; completed++) {
      for (let i = 0; i < 14; i++) bench.cpu.iram[0x36 + i] = (completed * 7 + i) & 255;
      bench.cpu.iram[0x3b] = speed;
      const expected = Buffer.from(bench.cpu.iram.subarray(0x36, 0x44));
      assert.deepEqual(await readRam(session, 14, 0x36), expected);
    }
  } catch (error) {
    if (error.code === 'ERR_ASSERTION') throw error;
  }
  return completed;
}

// L'host smette di parlare: la sessione deve chiudersi da sola e accettare un nuovo wake.
async function abandon(code, speed, reads) {
  const { bench, session, state } = openBench(code, () => 1);
  bench.cpu.iram[0x3b] = speed;
  if (reads >= 0) {
    await session.initializeAfterWake();
    for (let i = 0; i < reads; i++) await readRam(session, 14, 0x36);
  }
  bench.cpu.iram[0x3b] = speed;
  state.level = null;
  let ticks = 0;
  // A motore fermo lo stock chiude una sessione abbandonata riavviando il firmware (salto a 6000).
  let restart = false;
  bench.cpu.onInstruction = (_, pc) => {
    if (pc === 0x6000) restart = true;
    if (restart && !bench.cpu.bit(0x4a)) throw Error('sessione azzerata dal riavvio');
  };
  try {
    while (bench.cpu.bit(0x4a) && ticks < 200000) {
      bench.tick();
      M.sampleWakeInput(bench, 1);
      ticks++;
    }
  } catch (error) {
    if (!restart) throw error;
  }
  bench.cpu.onInstruction = null;
  const closed = !bench.cpu.bit(0x4a);
  if (restart) return { closed, ticks, restart };
  return { closed, ticks, restart, newWake: closed ? M.sendSlowWake(bench, 0x10, speed) : 0 };
}

// Senza sessione aperta il comportamento deve coincidere con lo stock campione per campione.
function idleDifferential(samples) {
  const random = M.createRandom(0x7654321);
  const benches = [stock, patched].map(code => new M.WakeBench(code));
  benches.forEach(b => b.cpu.invoke(0x1d8e));
  const snapshot = b => [b.cpu.bit(0x4a), ...b.cpu.iram.subarray(0x2e, 0x34), ...b.cpu.xdata.subarray(0x80, 0x86)].join(',');
  let level = 1;
  let openings = 0;
  for (let i = 0; i < samples; i++) {
    if (random() < 0.05) level ^= 1;
    const speed = random() < 0.2 ? 0 : 25;
    for (const bench of benches) {
      bench.cpu.iram[0x3b] = speed;
      M.sampleWakeInput(bench, level);
    }
    assert.equal(snapshot(benches[1]), snapshot(benches[0]), `divergenza al campione ${i}`);
    // Un ingresso casuale può aprire la sessione: la si richiude, perché da lì in poi il modello differisce per scelta.
    if (benches[0].cpu.bit(0x4a)) {
      openings++;
      benches.forEach(b => { b.cpu.invoke(0x0b5b); b.cpu.invoke(0x1d8e); });
    }
  }
  return { samples, openings, divergences: 0 };
}

(async () => {
  const gate = [];
  for (let speed = 0; speed < 256; speed++) if (M.sendSlowWake(new M.WakeBench(patched), 0x10, speed)) gate.push(speed);
  assert.deepEqual(gate, Array.from({ length: 51 }, (_, i) => i));

  const sessions = [];
  for (const speed of [0, 25, 60]) {
    for (const kind of ['idle', 'sparse', 'noise', 'joined']) {
      // Sopra la soglia il wake viene inviato a motore lento e la velocità sale subito dopo.
      const result = { speed, input: kind, stock: await runSession(stock, kind, speed, 200), patched: await runSession(patched, kind, speed, 200) };
      assert.equal(result.patched, 200, JSON.stringify(result));
      sessions.push(result);
    }
  }

  const abandoned = [];
  for (const speed of [0, 25]) {
    for (const reads of [-1, 0, 3]) {
      const result = { speed, reads, stock: await abandon(stock, speed, reads), patched: await abandon(patched, speed, reads) };
      assert(result.patched.closed || result.patched.restart, JSON.stringify(result));
      assert.deepEqual(result.patched, result.stock);
      abandoned.push(result);
    }
  }

  console.log(JSON.stringify({ gate: [0, 50], sessions, abandoned, idle: idleDifferential(200000), physicalTestPerformed: false }, null, 2));
})().catch(error => {
  console.error(error);
  process.exit(1);
});

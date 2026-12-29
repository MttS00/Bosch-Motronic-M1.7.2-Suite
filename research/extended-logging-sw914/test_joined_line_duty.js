'use strict';
// Selettore lasciato su 7+8 uniti: il traffico dati arriva anche all'ingresso di risveglio.
// Ogni campione (uno per giro) trova la linea bassa con probabilità p. Solo emulazione, senza forme d'onda.
const assert = require('node:assert/strict');
const path = require('node:path');
const { load } = require('./audit_serial');
const { KLineSession, block } = require('./kline_session_v03');
const M = require('./stock_line_model');

const stock = load(process.argv[2] || path.join(__dirname, '../../firmware/sw914'));
const LIMIT = 200; // letture richieste per prova

async function readsBeforeDrop(probability, seed, speed) {
  const bench = new M.WakeBench(stock);
  assert.equal(M.sendSlowWake(bench), 1);
  bench.cpu.iram[0x3b] = speed;
  const random = M.createRandom(seed);
  const backend = M.createBackend(bench, () => M.sampleWakeInput(bench, random() < probability ? 0 : 1));
  const session = new KLineSession(backend, { echo: true, timeoutMs: 5000 });
  let reads = 0;
  try {
    await session.initializeAfterWake();
    while (reads < LIMIT) {
      await session.sendBlock(block(session.next(), 1, Buffer.from([12, 0, 0x36])));
      await session.receiveBlock();
      await session.acknowledge();
      await session.expectReady();
      reads++;
    }
  } catch (error) {
    assert(!(error instanceof assert.AssertionError) || probability > 0, error.message);
  }
  return reads;
}

(async () => {
  const results = [];
  for (const speed of [21, 60]) {
    for (const probability of [0, 0.02, 0.05, 0.1, 0.2]) {
      const counts = [];
      for (let seed = 1; seed <= 20; seed++) counts.push(await readsBeforeDrop(probability, seed * 7919, speed));
      counts.sort((a, b) => a - b);
      results.push({ rawSpeed: speed, lowProbability: probability, medianReads: counts[10], completed: counts.filter(c => c === LIMIT).length, runs: counts.length });
    }
  }
  console.log(JSON.stringify({ limit: LIMIT, results, physicalTestPerformed: false }, null, 2));
})().catch(error => { console.error(error); process.exit(1); });

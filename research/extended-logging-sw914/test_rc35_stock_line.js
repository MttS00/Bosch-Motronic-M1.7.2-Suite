'use strict';
// RC35: comportamento del firmware stock con la linea di wake unita alla linea dati, e contesti di copia.
const assert = require('node:assert/strict');
const path = require('node:path');
const { load } = require('./audit_serial');
const { SerialCPU } = require('./serial_session_v03');
const { KLineSession, block } = require('./kline_session_v03');
const M = require('./stock_line_model');

const stock = load(process.argv[2] || path.join(__dirname, '../../firmware/sw914'));

async function readRam(session, count, address) {
  await session.sendBlock(block(session.next(), 1, Buffer.from([count, 0, address])));
  const reply = await session.receiveBlock();
  assert.equal(reply[2], 0xfe);
  await session.acknowledge();
  await session.expectReady();
  return Buffer.from(reply.subarray(3, -1));
}

function wakeGate() {
  const acceptedSpeeds = [];
  for (let speed = 0; speed < 256; speed++) if (M.sendSlowWake(new M.WakeBench(stock), 0x10, speed)) acceptedSpeeds.push(speed);
  assert.deepEqual(acceptedSpeeds, Array.from({ length: 51 }, (_, i) => i));
  let otherAddresses = 0;
  for (let a = 0; a < 256; a++) if (a !== 0x10) otherAddresses += M.sendSlowWake(new M.WakeBench(stock), a);
  assert.equal(otherAddresses, 0);
  return { acceptedRawSpeed: [0, 50], acceptedOtherAddresses: otherAddresses };
}

// Sessione completa; level(lastByte) è il livello visto dall'ingresso di wake, oppure null per non campionare.
async function runSession({ reads, level, rawSpeed = 0, levelAfterInit = level, count = 14 }) {
  const bench = new M.WakeBench(stock);
  assert.equal(M.sendSlowWake(bench), 1);
  let current = level;
  let samples = 0;
  const backend = M.createBackend(bench, lastByte => {
    if (!current) return;
    M.sampleWakeInput(bench, current(lastByte));
    samples++;
  });
  const session = new KLineSession(backend, { echo: true, timeoutMs: 5000 });
  let completed = 0;
  let initialized = false;
  try {
    await session.initializeAfterWake();
    initialized = true;
    current = levelAfterInit;
    bench.cpu.iram[0x3b] = rawSpeed;
    for (; completed < reads; completed++) {
      for (let i = 0; i < count; i++) bench.cpu.iram[0x36 + i] = (completed * 7 + i) & 255;
      // Il byte 3B rientra nell'area letta e decide se il decoder di wake è attivo: va fissato dopo il riempimento.
      bench.cpu.iram[0x3b] = rawSpeed;
      const expected = Buffer.from(bench.cpu.iram.subarray(0x36, 0x36 + count));
      assert.deepEqual(await readRam(session, count, 0x36), expected);
    }
  } catch (error) {
    if (!/non risponde/.test(error.message)) throw error;
  }
  return { initialized, completed, samples, active: bench.cpu.bit(0x4a) };
}

async function sharedLine() {
  const random = M.createRandom();
  const idle = () => 1;
  const sparse = () => +(random() >= 0.1);
  const frameBits = byte => {
    const frame = [0, ...Array.from({ length: 8 }, (_, i) => (byte >> i) & 1), 1];
    return frame[Math.floor(random() * 10)];
  };
  const sizes = [];
  for (let count = 1; count <= 16; count++) sizes.push((await runSession({ reads: 1, level: null, count })).completed);
  assert.deepEqual(sizes, Array(16).fill(1));

  const idleControl = await runSession({ reads: 400, level: idle });
  assert.equal(idleControl.completed, 400);
  const bridgedSparse = await runSession({ reads: 400, level: sparse });
  assert(bridgedSparse.completed < 400 && !bridgedSparse.active);
  const bridgedFrames = await runSession({ reads: 400, level: frameBits });
  assert(bridgedFrames.completed < 400 && !bridgedFrames.active);
  const openedAfterInit = await runSession({ reads: 600, level: null, levelAfterInit: idle });
  assert.equal(openedAfterInit.completed, 600);
  const busyAboveGate = await runSession({ reads: 600, level: null, levelAfterInit: () => +(random() < 0.5), rawSpeed: 51 });
  assert.equal(busyAboveGate.completed, 600);
  return { maximumReadCount: 16, idleControl, bridgedSparse, bridgedFrames, openedAfterInit, busyAboveGate };
}

// Esegue il vero setup dei registri e la vera copia stock per i quattro contesti, su ciascun banco.
function copyContexts() {
  const contexts = [
    { site: '14fc', from: 0x14dd, to: 0x14ff, flagF0: 0, expected: [8, 9, 10] },
    { site: '14e6', from: 0x14dd, to: 0x14e9, flagF0: 1, expected: [8, 9, 10, 11, 12] },
    { site: '12fa', from: 0x12f4, to: 0x12fd, flagF0: 0, expected: [11, 12, 13] },
    { site: '6a86', from: 0x6a82, to: 0x6a89, flagF0: 0, expected: [10, 11, 12, 13, 14, 15] }
  ];
  return contexts.map(context => {
    const banks = [0, 1, 2, 3].map(bank => {
      const cpu = new SerialCPU(stock);
      cpu.put(0x81, 0xd5);
      cpu.put(0xd0, bank * 8 + context.flagF0 * 0x20);
      for (let i = 0; i < 256; i++) cpu.xdata[i] = i ^ 0x5a;
      const writes = [];
      cpu.onInstruction = (u, pc) => { if (pc === 0x068a) writes.push(u.reg(1)); };
      cpu.run(context.from, [context.to], 2000);
      const intended = JSON.stringify(writes) === JSON.stringify(context.expected);
      if (bank !== 1) assert(intended, `copia inattesa in ${context.site}, banco ${bank}`);
      else assert(!intended, `il banco 1 doveva alterare la copia in ${context.site}`);
      return { bank, writes: writes.length, asIntended: intended, writes29: writes.includes(0x29) };
    });
    return { site: context.site, banks };
  });
}

// L'ISR 005B deve restituire R1 invariato al codice interrotto.
function interruptPreservesPointer() {
  const random = M.createRandom(0x914276);
  const byte = () => Math.floor(random() * 256);
  let trials = 0;
  for (let i = 0; i < 2000; i++) {
    const cpu = new SerialCPU(stock);
    for (let a = 0; a < 128; a++) cpu.iram[a] = byte();
    cpu.put(0x81, 0xd5);
    cpu.put(0xd0, 0);
    cpu.a = byte();
    // Si evita il ramo 9B8A, che prosegue fuori dalla parte dell'ISR che tocca R1.
    if (cpu.iram[0x11] === 1) cpu.iram[0x11] = 2;
    const pointer = cpu.reg(1);
    cpu.push(0x00);
    cpu.push(0xa0);
    assert.equal(cpu.run(0x9b6b, [0xa000]), 0xa000);
    assert.equal(cpu.reg(1), pointer);
    trials++;
  }
  return { trials };
}

(async () => {
  console.log(JSON.stringify({
    wakeGate: wakeGate(),
    sharedLine: await sharedLine(),
    copyContexts: copyContexts(),
    interruptPreservesPointer: interruptPreservesPointer(),
    scope: 'Instruction-level model. The wake line activity is synthetic; no probability or timing claim.',
    physicalTestPerformed: false,
    programmingImageGenerated: false
  }, null, 2));
})();

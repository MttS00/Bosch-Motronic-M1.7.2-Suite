'use strict';
// Modello offline del firmware stock con ingresso di wake e linea dati. Nessuna porta seriale reale.
const assert = require('node:assert/strict');
const { WakeBench } = require('./wake_model_v04');

const DIAGNOSTIC_ADDRESS = 0x10;

// Un campione: latch reale dell'ingresso (0085-008E) seguito dal decoder di wake stock (1C9E).
function sampleWakeInput(bench, level) {
  const cpu = bench.cpu;
  cpu.xdata[0xa040] = 0x9e ^ (level ? 0 : 8);
  assert.equal(cpu.run(0x0085, [0x008f]), 0x008f);
  cpu.invoke(0x1c9e);
}

// Parola a 5 baud (20 campioni per bit). Restituisce quante volte il firmware ha attivato la sessione.
function sendSlowWake(bench, address = DIAGNOSTIC_ADDRESS, rawSpeed = 0) {
  const cpu = bench.cpu;
  cpu.iram[0x3b] = rawSpeed;
  cpu.invoke(0x1d8e);
  let activations = 0;
  cpu.onInstruction = (_, pc) => { if (pc === 0x1d39) activations++; };
  sampleWakeInput(bench, 1);
  sampleWakeInput(bench, 0);
  const bits = [0, ...Array.from({ length: 8 }, (_, i) => (address >> i) & 1), 1];
  for (const bit of bits) for (let i = 0; i < 20; i++) sampleWakeInput(bench, bit);
  cpu.onInstruction = null;
  return activations;
}

// Backend byte per KLineSession. beforeTick permette di muovere l'ingresso di wake durante la sessione.
function createBackend(bench, beforeTick = () => {}) {
  const echo = [];
  let pending;
  let lastByte = 0xff;
  function tick(value) {
    beforeTick(lastByte);
    if (value !== undefined) lastByte = value;
    const out = bench.tick(value);
    if (out !== undefined) lastByte = out;
    return out;
  }
  return {
    async writeByte(value) {
      assert.equal(pending, undefined, 'byte precedente non ancora consegnato');
      echo.push(value);
      pending = value;
    },
    async readByte() {
      if (echo.length) return echo.shift();
      if (pending !== undefined) {
        const out = tick(pending);
        pending = undefined;
        if (out !== undefined) return out;
      }
      for (let i = 0; i < 1000; i++) {
        const out = tick();
        if (out !== undefined) return out;
      }
      throw Error('la centralina modellata non risponde');
    },
    async abort() {}
  };
}

function createRandom(seed = 0x1234567) {
  let state = seed;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2 ** 32;
  };
}

module.exports = { DIAGNOSTIC_ADDRESS, WakeBench, sampleWakeInput, sendSlowWake, createBackend, createRandom };

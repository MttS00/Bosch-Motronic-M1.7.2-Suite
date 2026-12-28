'use strict';
// RC35: provenienza del banco registri (PSW.3/PSW.4) nei punti di chiamata della copia XDATA->IRAM.
// Analisi statica interprocedurale del firmware stock: non scrive immagini e non accede all'hardware.
const assert = require('node:assert/strict');
const path = require('node:path');
const { load, decode } = require('./audit_serial');
const { graph, mnemonic } = require('./diag_disasm');

const code = load(process.argv[2] || path.join(__dirname, '../../firmware/sw914'));
const { seen: instructions } = graph(code);
const hex = n => n.toString(16).padStart(4, '0');

// Salti calcolati: si assume che la destinazione sia una voce della tabella di SJMP contigua al JMP.
const computedJumps = [0x9032, 0x907a, 0x918a, 0x91cf];
const jumpTables = {};
for (const address of computedJumps) {
  const jump = instructions.get(address);
  const entries = [];
  for (let q = address + 1; code[q] === 0x80; q += 2) entries.push(q);
  jump.dest = entries;
  jumpTables[hex(address)] = entries.length;
  const pending = [...entries];
  while (pending.length) {
    const p = pending.pop();
    if (instructions.has(p)) continue;
    const d = decode(code, p);
    instructions.set(p, d);
    pending.push(...d.dest);
  }
}

// 260B disabilita gli interrupt, esegue tre RETI e salta a 6000: è un riavvio e non ritorna.
const RESTART_ENTRY = 0x260b;
assert.equal(code.subarray(RESTART_ENTRY, RESTART_ENTRY + 2).toString('hex'), 'c2af');
assert.equal(code.subarray(0x2621, 0x2624).toString('hex'), '026000');

const vectors = [3, 11, 19, 27, 35, 43, 51, 59, 67, 75, 83, 91, 99, 107].filter(p => code[p] === 2);
const activations = new Map();
const work = [];
const banksByAddress = new Map();
const anomalies = {};
const note = (kind, p) => (anomalies[kind] = anomalies[kind] || new Set()).add(hex(p));

function activate(entry, bank, isInterrupt) {
  const key = `${entry}:${bank}:${isInterrupt}`;
  let activation = activations.get(key);
  if (!activation) {
    activation = { key, entry, bank, isInterrupt, states: new Set(), visited: [], exits: new Set(), callers: new Map() };
    activations.set(key, activation);
    enqueue(activation, entry, bank, []);
  }
  return activation;
}

function enqueue(activation, pc, bank, stack) {
  assert(stack.length <= 24, `stack locale troppo profondo a ${hex(pc)}`);
  const key = `${pc}|${bank}|${stack.join()}`;
  if (activation.states.has(key)) return;
  activation.states.add(key);
  activation.visited.push([pc, bank]);
  work.push([activation, pc, bank, stack]);
}

// Indirizzo diretto scritto dall'istruzione, oppure null.
function directTarget(d) {
  const o = d.op;
  const a = code[d.p + 1];
  if (o === 0x85) return code[d.p + 2];
  const writers = [0x05, 0x15, 0x42, 0x43, 0x52, 0x53, 0x62, 0x63, 0x75, 0x86, 0x87, 0xc5, 0xd0, 0xd5, 0xf5];
  return writers.includes(o) || (o >= 0x88 && o <= 0x8f) ? a : null;
}

function bankAfter(d, bank) {
  const o = d.op;
  const a = code[d.p + 1];
  const b = code[d.p + 2];
  if (directTarget(d) === 0xd0) {
    if (o === 0x75) return (b >> 3) & 3;
    const mask = (b >> 3) & 3;
    if (o === 0x43) return bank | mask;
    if (o === 0x53) return bank & mask;
    if (o === 0x63) return bank ^ mask;
    note('unknownPswWrite', d.p);
  }
  if ((a === 0xd3 || a === 0xd4) && [0xc2, 0xd2, 0xb2, 0x92, 0x10].includes(o)) {
    const mask = 1 << (a - 0xd3);
    if (o === 0xd2) return bank | mask;
    if (o === 0xc2) return bank & ~mask;
    note('dynamicBankBit', d.p);
  }
  return bank;
}

let visits = 0;
function step(activation, pc, bank, stack) {
  const d = instructions.get(pc);
  if (!d) return note('undecoded', pc);
  if (!banksByAddress.has(pc)) banksByAddress.set(pc, new Set());
  banksByAddress.get(pc).add(bank);
  if (pc === RESTART_ENTRY) return activate(pc, bank, false);

  if (d.kind === 'return') {
    if (stack.length) note('returnWithLocalStack', pc);
    if (d.op === 0x32) {
      if (!activation.isInterrupt) note('retiOutsideInterrupt', pc);
      else if (bank !== activation.bank) note('retiBankNotRestored', pc);
    }
    if (!activation.exits.has(bank)) {
      activation.exits.add(bank);
      for (const r of activation.callers.values()) enqueue(r.activation, r.next, bank, r.stack);
    }
    return;
  }
  if (d.kind === 'call') {
    const next = pc + d.n;
    const target = d.dest.find(q => q !== next) ?? d.dest[0];
    const callee = activate(target, bank, activation.isInterrupt);
    const key = `${activation.key}|${next}|${stack.join()}`;
    if (!callee.callers.has(key)) {
      callee.callers.set(key, { activation, next, stack });
      for (const exit of callee.exits) enqueue(activation, next, exit, stack);
    }
    return;
  }

  let nextBank = bank;
  let nextStack = stack;
  const operand = code[pc + 1];
  if (d.op === 0xc0) {
    nextStack = [...stack, operand === 0xd0 ? `P${bank}` : `v${operand}`];
  } else if (d.op === 0xd0) {
    if (!stack.length) note('popUnderflow', pc);
    else {
      const top = stack[stack.length - 1];
      nextStack = stack.slice(0, -1);
      if (operand === 0xd0) {
        if (top[0] === 'P') nextBank = Number(top[1]);
        else note('pswPoppedFromOtherValue', pc);
      } else if (top[0] === 'P') note('pswPoppedElsewhere', pc);
    }
  } else {
    nextBank = bankAfter(d, bank);
  }
  // Ricarica di SP: il contesto precedente viene abbandonato e non ritorna al chiamante.
  if ((d.op === 0x75 || d.op === 0xf5) && operand === 0x81) {
    note('explicitStackPointerLoad', pc);
    for (const q of d.dest) activate(q, nextBank, false);
    return;
  }
  for (const q of d.dest) enqueue(activation, q, nextBank, nextStack);
}

function drain() {
  for (let i = 0; i < work.length; i++) {
    assert(++visits < 3e6, 'superato il limite di stati');
    step(...work[i]);
  }
  work.length = 0;
}

activate(0, 0, false);
drain();
// Un interrupt può arrivare in qualunque banco osservato: si itera fino al punto fisso.
const takenBanks = new Set();
const observedBanks = () => new Set([...banksByAddress.values()].flatMap(s => [...s]));
for (;;) {
  const fresh = [...observedBanks()].filter(b => !takenBanks.has(b));
  if (!fresh.length) break;
  for (const bank of fresh) {
    takenBanks.add(bank);
    for (const vector of vectors) activate(vector, bank, true);
  }
  drain();
}

const callSites = [0x14fc, 0x14e6, 0x12fa, 0x6a86];
const sites = {};
for (const address of [...callSites, 0x0686, 0x0689, 0x068a]) sites[hex(address)] = [...(banksByAddress.get(address) || [])].sort();
for (const address of [...callSites, 0x068a]) assert.deepEqual(sites[hex(address)], [0], `banco inatteso a ${hex(address)}`);

// Scritture su R1/R5 del banco 0 (puntatore e contatore della copia) raggiungibili da un interrupt.
const interruptWriters = {};
const all = [...activations.values()];
for (const vector of vectors) {
  const root = activations.get(`${vector}:0:true`);
  const tree = new Set([root]);
  for (const a of tree) for (const b of all) if ([...b.callers.values()].some(r => r.activation === a)) tree.add(b);
  const writers = new Set();
  for (const a of tree) {
    for (const [pc, bank] of a.visited) {
      const d = instructions.get(pc);
      if (!d) continue;
      const o = d.op;
      const usesRegister = (o >= 0x08 && o <= 0x0f) || (o >= 0x18 && o <= 0x1f) || (o >= 0x78 && o <= 0x7f) ||
        (o >= 0xa8 && o <= 0xaf) || (o >= 0xc8 && o <= 0xcf) || (o >= 0xd8 && o <= 0xdf) || (o >= 0xf8 && o <= 0xff);
      const target = usesRegister ? bank * 8 + (o & 7) : directTarget(d);
      if (target === 1 || target === 5) writers.add(`${hex(pc)} ${mnemonic(code, pc)}`);
    }
  }
  if (writers.size) interruptWriters[hex(vector)] = [...writers];
}
// L'unico caso ammesso è l'ISR 005B, che salva e ripristina R1 attraverso l'accumulatore.
assert.deepEqual(Object.keys(interruptWriters), ['005b']);
assert.equal(code.subarray(0x9b72, 0x9b75).toString('hex'), 'e9c0e0');
assert.equal(code.subarray(0x9bb5, 0x9bb8).toString('hex'), 'd0e0f9');

for (const kind of ['unknownPswWrite', 'dynamicBankBit', 'undecoded', 'returnWithLocalStack', 'retiBankNotRestored', 'pswPoppedFromOtherValue', 'pswPoppedElsewhere']) {
  assert(!anomalies[kind], `anomalia ${kind}`);
}

console.log(JSON.stringify({
  activations: activations.size,
  visitedStates: visits,
  observedBanks: [...observedBanks()].sort(),
  jumpTables,
  banksBySite: sites,
  interruptWritersOfBank0R1R5: interruptWriters,
  reviewedAnomalies: Object.fromEntries(Object.entries(anomalies).map(([k, v]) => [k, [...v]])),
  assumptions: [
    'the stack is not overwritten by indirect IRAM writes',
    'computed jumps stay inside the contiguous SJMP table that follows them',
    'no code is reached outside the decoded graph'
  ],
  physicalOwnershipVerified: false,
  programmingImageGenerated: false
}, null, 2));

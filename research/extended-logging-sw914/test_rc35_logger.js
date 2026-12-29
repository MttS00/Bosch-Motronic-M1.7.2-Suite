'use strict';
// RC35: il logger C# compilato dialoga con il firmware stock emulato tramite stdin/stdout.
// Uso: node test_rc35_logger.js <SW914-KLine-Logger.exe> [cartella-firmware]
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { load } = require('./audit_serial');
const M = require('./stock_line_model');

const executable = process.argv[2];
assert(executable, 'indicare il percorso del logger compilato');
const stock = load(process.argv[3] || path.join(__dirname, '../../firmware/sw914'));
const hexByte = n => n.toString(16).toUpperCase().padStart(2, '0');
const ramValue = address => (address * 3 + 7) & 255;

// dropAfterBytes simula una perdita di sessione: chiusura diagnostica stock (0B5B) durante la lettura.
// corruptEchoEvery altera l'eco riletto dal cavo, senza toccare il byte ricevuto dalla centralina.
const rc37 = require('./rc37_image').patch(stock);
const rc39 = require('./rc39_image').patch(stock);
const ADC_VALUE = 117;
const KNOCK = [0x10, 0x11, 0x77, 0x87, 0x88, 0x89, 0x8a];

async function scenario({ samples, dropAfterBytes = 0, corruptEchoEvery = 0, ranges = [], profile, missedWakes = 0, code = stock, unsupported = false, stopped = false }) {
  const output = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sw914-rc35-')), 'log.csv');
  const args = ['pipe', '--samples', String(samples), '--out', output, ...ranges.flatMap(r => ['--read', r]), ...(profile ? ['--profile', profile] : [])];
  // Un .jar è la versione Java del protocollo (app Android).
  const jar = executable.endsWith('.jar');
  const child = spawn(jar ? process.env.JAVA || 'java' : executable, jar ? ['-jar', executable, ...args] : args, { stdio: ['pipe', 'pipe', 'pipe'] });
  let diagnostics = '';
  child.stderr.on('data', d => { diagnostics += d; });
  const exit = new Promise(resolve => child.on('close', resolve));

  let bench;
  let backend;
  let wakes = 0;
  let written = 0;
  let corrupt = false;
  let corrupted = 0;
  let adcReads = 0;
  const bitTimes = [];
  for await (const line of readline.createInterface({ input: child.stdout })) {
    const [command, value, bitTime] = line.split(' ');
    if (command === 'S') {
      assert.equal(parseInt(value, 16), 0x10);
      bench = new M.WakeBench(code);
      bitTimes.push(Number(bitTime));
      // Risveglio perso: la linea resta muta e il logger deve riprovare con un'altra durata.
      if (bitTimes.length <= missedWakes) {
        backend = { writeByte: async () => {}, readByte: async () => { throw Error('la centralina non risponde'); } };
        child.stdin.write('OK\n');
        continue;
      }
      assert.equal(M.sendSlowWake(bench), 1);
      for (let a = 0x36; a <= 0x5f; a++) if (a !== 0x3b) bench.cpu.iram[a] = ramValue(a);
      for (const a of KNOCK) bench.cpu.iram[a] = ramValue(a);
      // Pagina 3 della RAM esterna: non usata dalla comunicazione, serve a verificare gli indirizzi 05xx.
      for (let a = 0; a < 0x100; a++) bench.cpu.xdata[0x300 + a] = (a * 5 + 1) & 255;
      for (const a of [0x01, 0x07, 0x11, 0x48, 0x62]) bench.cpu.xdata[a] = (a + 100) & 255;
      // Conversione ADC modellata per il canale della farfalla; a motore fermo giri e velocità sono zero.
      if (stopped) for (const a of [0x3b, 0x3c, 0xa4]) bench.cpu.iram[a] = 0;
      bench.cpu.onInstruction = (c, p) => {
        if (p === 0x9d06) { assert.equal(c.dptr, 0xbe04); c.put(0xd9, ADC_VALUE); c.putBit(0xdc, 0); adcReads++; }
        if (p === 0x9d0a) { c.a &= c.get(0xd8); c.pc += 2; }
      };
      backend = M.createBackend(bench);
      wakes++;
      child.stdin.write('OK\n');
    } else if (command === 'W') {
      if (++written === dropAfterBytes) bench.cpu.invoke(0x0b5b);
      await backend.writeByte(parseInt(value, 16));
      if (corruptEchoEvery && written % corruptEchoEvery === 0) corrupt = true;
    } else if (command === 'R') {
      let reply = 'T';
      try {
        let byte = await backend.readByte();
        // La prima lettura dopo una scrittura è l'eco locale.
        if (corrupt) { byte ^= 0x40; corrupt = false; corrupted++; }
        reply = `B ${hexByte(byte)}`;
      } catch (error) {
        if (!/non risponde/.test(error.message)) throw error;
      }
      child.stdin.write(`${reply}\n`);
    } else assert.fail(`riga inattesa: ${line}`);
  }
  const status = await exit;
  if (unsupported) {
    // Firmware originale: il logger lo dice e si ferma senza riprovare.
    assert.notEqual(status, 0);
    assert.match(diagnostics, /Unico richiede RC39/);
    assert.equal(wakes, 1);
    return { wakes, refused: true };
  }
  assert.equal(status, 0, diagnostics);
  const tracePath = output.replace(/\.csv$/, '.trace.txt');
  const trace = fs.existsSync(tracePath) ? fs.readFileSync(tracePath, 'utf8') : null;
  const rows = fs.readFileSync(output, 'utf8').trim().split(/\r?\n/).map(r => r.split(','));
  fs.rmSync(path.dirname(output), { recursive: true, force: true });
  const header = rows.shift();
  assert.equal(rows.length, samples);
  for (const row of rows) header.forEach((name, i) => {
    const external = /^ram_(02|05)([0-9A-F]{2})$/.exec(name);
    if (!external) return;
    const offset = parseInt(external[2], 16);
    if (external[1] === '05') assert.equal(Number(row[i]), (offset * 5 + 1) & 255, name);
    else if ([0x01, 0x07, 0x11, 0x48, 0x62].includes(offset)) assert.equal(Number(row[i]), offset + 100, name);
  });
  for (const row of rows) {
    header.forEach((name, i) => {
      const match = /^ram_([0-9A-F]{2})$/.exec(name);
      if (!match) return;
      const address = parseInt(match[1], 16);
      if (stopped && (address === 0x3c || address === 0xa4)) return assert.equal(Number(row[i]), 0, name);
      if ((address >= 0x36 && address <= 0x5f && address !== 0x3b) || KNOCK.includes(address)) assert.equal(Number(row[i]), ramValue(address), name);
    });
  }
  if (header.includes('adc04_raw') && profile === 'full') for (const row of rows)
    assert.equal(row[header.indexOf('adc04_raw')], stopped ? String(ADC_VALUE) : '');
  return { adcReads, wakes, samples: rows.length, bytesWritten: written, columns: header.length, trace, corrupted, diagnostics, bitTimes, sessions: [...new Set(rows.map(r => r[1]))] };
}

(async () => {
  const normal = await scenario({ samples: 100 });
  assert.equal(normal.wakes, 1);
  const widest = await scenario({ samples: 20, ranges: ['36:12', '50:12'] });
  assert.equal(widest.wakes, 1);
  const recovered = await scenario({ samples: 20, dropAfterBytes: 400 });
  assert.equal(recovered.wakes, 2);
  assert.deepEqual(recovered.sessions, ['1', '2']);
  const noisy = await scenario({ samples: 40, corruptEchoEvery: 37 });
  assert.equal(noisy.wakes, 1);
  assert(noisy.corrupted > 10);
  assert.match(noisy.diagnostics, new RegExp(`Echi disturbati tollerati: ${noisy.corrupted}\\.`));
  // La traccia dei byte nasce solo dopo un'interruzione.
  assert.equal(normal.trace, null);
  assert.match(recovered.trace, /Collegamento interrotto[\s\S]*TX [0-9A-F]{2}[\s\S]*RX /);
  const missed = await scenario({ samples: 10, missedWakes: 3 });
  assert.deepEqual(missed.bitTimes, [200, 210, 190, 200]);
  assert.deepEqual(recovered.bitTimes, [200, 200]);
  const complete = await scenario({ samples: 10, profile: 'complete' });
  const dump = await scenario({ samples: 2, profile: 'dump' });

  // Lettura veloce sul modello RC37, e rifiuto pulito sul firmware originale.
  const fast = await scenario({ samples: 50, profile: 'stream', code: rc37 });
  assert.equal(fast.wakes, 1);
  const fastOnStock = await scenario({ samples: 1, profile: 'stream', unsupported: true });
  const running = await scenario({ samples: 30, profile: 'full', code: rc39 });
  assert.equal(running.wakes, 1);
  assert.equal(running.adcReads, 0, 'nessuna lettura diretta a motore in moto');
  const still = await scenario({ samples: 30, profile: 'full', code: rc39, stopped: true });
  assert.equal(still.wakes, 1);
  assert.equal(still.adcReads, 30);
  // Il profilo Battito su un firmware con la tabella corta si ferma con il messaggio.
  await scenario({ samples: 1, profile: 'full', code: rc37, unsupported: true });
  for (const result of [normal, widest, recovered, noisy, missed, complete, dump, fast, running, still]) { delete result.trace; delete result.diagnostics; }
  console.log(JSON.stringify({ normal, widest, recovered, noisy, missed, complete, dump, fast, running, still, fastOnStock, physicalTestPerformed: false }, null, 2));
})();

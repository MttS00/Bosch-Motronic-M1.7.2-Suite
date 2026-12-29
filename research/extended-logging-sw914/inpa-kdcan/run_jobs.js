// EdiabasLib (Host.exe) contro la centralina emulata; il backend restituisce l'eco come il cavo K+DCAN.
const { spawn } = require('node:child_process');
const path = require('node:path'), readline = require('node:readline');
const R = process.env.REPO, { load } = require(path.join(R, 'audit_serial')), M = require(path.join(R, 'stock_line_model'));
const stock = load(path.join(R, '../../firmware/sw914'));
const code = process.argv[2] === 'stock' ? stock : require(path.join(R, 'rc39_image')).patch(stock);
const jobs = process.argv.slice(3);
(async () => {
  const c = spawn(process.env.HOST || './Host.exe', [process.env.ECU, 'DME13_4', ...jobs]);
  let err = ''; c.stderr.on('data', d => { err += d; process.stdout.write(d); });
  let bench, backend, tx = [], wakes = 0, sent = 0, got = 0, timeouts = 0;
  for await (const line of readline.createInterface({ input: c.stdout })) {
    const [k, a, b, w] = line.trim().split(' ');
    let reply = 'OK';
    if (k === 'PULSE') {
      if (Number(a) !== ((0x10 << 1) | 0x200) || b !== '10' || w !== '200') console.log('impulso inatteso', line);
      bench = new M.WakeBench(code); M.sendSlowWake(bench);
      bench.cpu.onInstruction = (c, p) => { if (p === 0x9d06) { c.put(0xd9, 117); c.putBit(0xdc, 0); } if (p === 0x9d0a) { c.a &= c.get(0xd8); c.pc += 2; } };
      backend = M.createBackend(bench); wakes++;
    } else if (k === 'TX') { for (const h of a.match(/../g)) { await backend.writeByte(parseInt(h, 16)); sent++; } }
    else if (k === 'RX') {
      reply = '';
      try { for (let i = 0; i < Number(a); i++) { reply += (await backend.readByte()).toString(16).padStart(2, '0'); got++; } }
      catch (e) { reply = 'NONE'; timeouts++; }
    }
    c.stdin.write(reply + '\n');
  }
  console.log(`risvegli=${wakes} inviati=${sent} ricevuti=${got} attese=${timeouts}`);
})();

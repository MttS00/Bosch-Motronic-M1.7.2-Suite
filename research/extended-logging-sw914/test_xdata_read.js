'use strict';
// Il servizio di lettura originale (titolo 01) legge anche la RAM esterna: indirizzo alto = pagina + 2. Solo emulazione.
const assert = require('node:assert/strict');
const path = require('node:path');
const { load } = require('./audit_serial');
const { KLineSession, block } = require('./kline_session_v03');
const M = require('./stock_line_model');

const stock = load(process.argv[2] || path.join(__dirname, '../../firmware/sw914'));

(async () => {
  const bench = new M.WakeBench(stock);
  assert.equal(M.sendSlowWake(bench), 1);
  const session = new KLineSession(M.createBackend(bench), { echo: true, timeoutMs: 5000 });
  await session.initializeAfterWake();
  const results = [];
  for (const page of [0x00, 0x03]) {
    for (let start = 0; start < 0x100; start += 16) {
      for (let i = 0; i < 16; i++) bench.cpu.xdata[(page << 8) | (start + i)] ||= (start + i + page * 7) & 255;
      await session.sendBlock(block(session.next(), 1, Buffer.from([16, page + 2, start])));
      const reply = await session.receiveBlock();
      assert.equal(reply[2], 0xfe);
      const expected = Buffer.from(bench.cpu.xdata.subarray((page << 8) | start, ((page << 8) | start) + 16));
      // La pagina 0 contiene anche lo stato della comunicazione, che cambia durante lo scambio.
      const differences = [...reply.subarray(3, -1)].filter((value, i) => value !== expected[i]).length;
      results.push({ page, start, differences });
      await session.acknowledge();
      await session.expectReady();
    }
  }
  const stable = results.filter(r => r.page === 0x03);
  assert(stable.every(r => r.differences === 0));
  console.log(JSON.stringify({ blocks: results.length, page3Exact: stable.length, page0Differences: results.filter(r => r.page === 0 && r.differences).map(r => ({ start: r.start, differences: r.differences })), physicalTestPerformed: false }));
})().catch(error => { console.error(error); process.exit(1); });

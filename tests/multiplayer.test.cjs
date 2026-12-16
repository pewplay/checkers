// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// checkers online relay, finto Firebase semantica RTDB vera, diretto off.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => {
    delete window.RTCPeerConnection;
    try { localStorage.setItem('checkers:muted', 'true'); } catch (e) {}
  });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logs.push(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logs.push(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');
  await sleep(3000);

  const info = async p => p.evaluate(() => ({
    hudTurn: document.getElementById('hud-turn').textContent,
    hudCount: document.getElementById('hud-count').textContent,
    hudNote: document.getElementById('hud-note').textContent,
    result: document.getElementById('result').textContent,
    hint: document.getElementById('hint').textContent,
    coral: document.querySelectorAll('#board .piece.coral').length,
    teal: document.querySelectorAll('#board .piece.teal').length,
    movable: document.querySelectorAll('#board .cell.movable').length,
    cells: document.querySelectorAll('#board .cell').length,
    panel: !document.getElementById('overlay').classList.contains('hidden'),
    ovName: document.getElementById('ov-name').textContent,
    ovText: document.getElementById('ov-text').textContent,
    primary: document.getElementById('ov-primary').textContent,
  }));
  const show = async label => console.log(label, 'HOST', JSON.stringify(await info(host)), 'GUEST', JSON.stringify(await info(guest)));
  await show('join');
  const j = await info(guest), jh = await info(host);
  const joinOk = j.cells === 64 && j.coral === 12 && j.teal === 12 && /Coral/.test(j.hudTurn)
    && /Waiting/.test(j.hint) && /Your move/.test(jh.hint) && jh.movable === 4;
  console.log('join ok', joinOk);

  async function waitFor(fn, label, timeout = 20000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if (await fn()) return true; await sleep(150); }
    console.log('TIMEOUT', label); await show(label);
    return false;
  }
  // one bot move on the page whose turn it is; prefer captures
  async function botMove(page) {
    return page.evaluate(() => {
      const movable = [...document.querySelectorAll('#board .cell.movable')];
      if (!movable.length) return false;
      let fallback = null;
      for (const cell of movable) {
        cell.click();
        const cap = document.querySelector('#board .dest-cap');
        if (cap) { cap.closest('.cell').click(); return true; }
        const dest = document.querySelector('#board .dest');
        if (dest && !fallback) fallback = { piece: cell, dest: dest.closest('.cell') };
      }
      if (fallback) { fallback.piece.click(); fallback.dest.click(); return true; }
      return false;
    });
  }
  async function fullMatch(label) {
    let moves = 0, captures = 0;
    while (moves < 400) {
      const h = await info(host), g = await info(guest);
      if (h.panel && g.panel) break;
      if (h.coral !== g.coral || h.teal !== g.teal || h.hudCount !== g.hudCount) {
        console.log(label, 'DESYNC', JSON.stringify(h), JSON.stringify(g)); return false;
      }
      const page = /Your move/.test(h.hint) ? host : /Your move/.test(g.hint) ? guest : null;
      if (!page) { await sleep(200); continue; }
      const beforeTurn = h.hudTurn, beforeTotal = h.coral + h.teal;
      if (!await botMove(page)) { await sleep(200); continue; }
      moves++;
      const advanced = await waitFor(async () => {
        const hh = await info(host), gg = await info(guest);
        return (hh.panel && gg.panel) || (hh.hudTurn !== beforeTurn && gg.hudTurn !== beforeTurn
          && hh.coral === gg.coral && hh.teal === gg.teal);
      }, label + ' move ' + moves, 15000);
      if (!advanced) return false;
      const after = await info(host);
      if (after.coral + after.teal < beforeTotal) captures++;
      if (moves % 20 === 0) console.log(label, 'moves', moves, 'count', after.hudCount);
    }
    const h = await info(host), g = await info(guest);
    const mirror = (h.ovName === 'You win!' && g.ovName === 'Rival wins')
      || (g.ovName === 'You win!' && h.ovName === 'Rival wins')
      || (h.ovName === 'Draw' && g.ovName === 'Draw');
    const ok = h.panel && g.panel && mirror && h.coral === g.coral && h.teal === g.teal
      && h.hudCount === g.hudCount && /Game over/.test(h.hudTurn) && /Game over/.test(g.hudTurn);
    console.log(label, 'over moves', moves, 'captures', captures, 'count', h.hudCount,
      'hostPanel', h.ovName, 'guestPanel', g.ovName, 'ok', ok);
    await show(label + ' over');
    return ok;
  }
  let ok1 = joinOk && await fullMatch('m1');
  console.log('match1 ok', ok1);

  let ok2 = false;
  if (ok1) {
    await guest.click('#ov-primary');
    await sleep(800);
    await host.click('#ov-primary');
    const started = await waitFor(async () => {
      const h = await info(host), g = await info(guest);
      return !h.panel && !g.panel && g.coral === 12 && g.teal === 12 && h.coral === 12 && h.teal === 12
        && /Your move/.test(g.hint) && /Coral/.test(g.hudTurn) && g.movable === 4
        && /Waiting/.test(h.hint) && g.result === '';
    }, 'rematch start guest coral');
    await show('rematch');
    console.log('rematch started guest coral first:', started);
    if (started) {
      ok2 = await fullMatch('m2');
      console.log('match2 ok', ok2);
    }
  }
  console.log('--- ERROR LOGS (' + logs.length + ') ---');
  logs.slice(0, 15).forEach(l => console.log(l));
  await browser.close(); server.close();
  process.exit(logs.length || !ok1 || !ok2 ? 2 : 0);
})().catch(e => { console.error('SCRIPT FAIL', e.message); logs.slice(0, 15).forEach(l => console.log(l)); process.exit(1); });

'use strict';
/* Checkers by PewPlay — original PewPlay game, revised shell.
   Kept from the original: 8x8 rules (mandatory captures, chained jumps,
   men capture forward only, kings step one square any direction, draw
   after 80 half-moves without a capture), the minimax computer
   (Easy/Medium/Hard = depth 1/4/7, Easy plays a random move 40% of the
   time) and the saved keys (checkers:mode/level/stats-N/muted).
   New: common pp-start/pp-panel shell, play as coral or teal, undo and
   hint buttons, resign and draw offers, Online in the common lobby.
   Turn-based: the host validates every move and broadcasts the state;
   no realtime netcode (no pewplay-net.js, no lag rule) because latency
   cannot change a checkers move. Rematch swaps colours, so the first
   move alternates.
   Shell: warm café-table look (cream, walnut, coral vs teal), zero bars:
   mode top-left, big piece-count scoreboard top-centre, red fullscreen
   + pause/sound top-right (also in the menu), mini ping bottom-left
   (online only, ping/pong probes older clients simply ignore).
   Pieces are tapped directly: no touch buttons. */
(function () {
  var GAME_ID = 'checkers';
  var LEVELS = ['Easy', 'Medium', 'Hard'];
  var DEPTH = [1, 4, 7];

  /*ENGINE-START*/
  // pieces: 1 = coral (starts at the bottom, moves first), 2 = teal; +2 = king
  function own(v, p) { return !!v && ((v - 1) % 2) + 1 === p; }
  function isKing(v) { return v > 2; }
  function newBoard() {
    var b = [];
    for (var r = 0; r < 8; r++) { b.push([]); for (var c = 0; c < 8; c++) b[r].push((r + c) % 2 === 1 ? (r < 3 ? 2 : r > 4 ? 1 : 0) : 0); }
    return b;
  }
  function dirsFor(v) {
    if (isKing(v)) return [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    return v === 1 ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]];
  }
  function jumpsFrom(b, r, c, v, path, captured, out) {
    var found = false;
    var dirs = dirsFor(v);
    for (var i = 0; i < dirs.length; i++) {
      var dr = dirs[i][0], dc = dirs[i][1];
      var mr = r + dr, mc = c + dc, tr = r + dr * 2, tc = c + dc * 2;
      if (tr < 0 || tr > 7 || tc < 0 || tc > 7) continue;
      var mid = b[mr][mc];
      if (!mid || own(mid, ((v - 1) % 2) + 1) || b[tr][tc]) continue;
      if (captured.some(function (a) { return a[0] === mr && a[1] === mc; })) continue;
      found = true;
      var promote = !isKing(v) && ((v === 1 && tr === 0) || (v === 2 && tr === 7));
      var saved = b[r][c]; b[r][c] = 0;
      var np = path.concat([[tr, tc]]), nc = captured.concat([[mr, mc]]);
      if (promote) out.push({ path: np, caps: nc });
      else {
        b[tr][tc] = v;
        if (!jumpsFrom(b, tr, tc, v, np, nc, out)) out.push({ path: np, caps: nc });
        b[tr][tc] = 0;
      }
      b[r][c] = saved;
    }
    return found;
  }
  function allMoves(b, p) {
    var jumps = [], steps = [];
    for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) {
      var v = b[r][c];
      if (!own(v, p)) continue;
      var js = [];
      jumpsFrom(b, r, c, v, [[r, c]], [], js);
      jumps = jumps.concat(js);
      if (!jumps.length) {
        var dirs = dirsFor(v);
        for (var i = 0; i < dirs.length; i++) {
          var tr = r + dirs[i][0], tc = c + dirs[i][1];
          if (tr >= 0 && tr < 8 && tc >= 0 && tc < 8 && !b[tr][tc]) steps.push({ path: [[r, c], [tr, tc]], caps: [] });
        }
      }
    }
    return jumps.length ? jumps : steps;
  }
  function applyTo(b, m) {
    var fr = m.path[0][0], fc = m.path[0][1];
    var tr = m.path[m.path.length - 1][0], tc = m.path[m.path.length - 1][1];
    var v = b[fr][fc];
    b[fr][fc] = 0;
    m.caps.forEach(function (a) { b[a[0]][a[1]] = 0; });
    if (v === 1 && tr === 0) v = 3;
    if (v === 2 && tr === 7) v = 4;
    b[tr][tc] = v;
    return b;
  }
  function cloneBoard(b) { return b.map(function (r) { return r.slice(); }); }
  // evaluation from teal's point of view, weights from the original game
  function evalBoard(b) {
    var s = 0;
    for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) {
      var v = b[r][c]; if (!v) continue;
      var val = isKing(v) ? 175 : 100;
      if (!isKing(v)) val += (v === 2 ? r : 7 - r) * 4;
      if (c >= 2 && c <= 5 && r >= 2 && r <= 5) val += 6;
      if (!isKing(v) && ((v === 2 && r === 0) || (v === 1 && r === 7))) val += 8;
      s += own(v, 2) ? val : -val;
    }
    return s;
  }
  function minimax(b, depth, alpha, beta, p) {
    var moves = allMoves(b, p);
    if (!moves.length) return p === 2 ? -10000 - depth : 10000 + depth;
    if (depth <= 0 && !moves[0].caps.length) return evalBoard(b);
    if (depth <= -4) return evalBoard(b);
    var best = p === 2 ? -Infinity : Infinity;
    for (var i = 0; i < moves.length; i++) {
      var v = minimax(applyTo(cloneBoard(b), moves[i]), depth - 1, alpha, beta, 3 - p);
      if (p === 2) { best = Math.max(best, v); alpha = Math.max(alpha, v); }
      else { best = Math.min(best, v); beta = Math.min(beta, v); }
      if (beta <= alpha) break;
    }
    return best;
  }
  function bestMoveFor(b, color, depth) {
    var moves = allMoves(b, color);
    if (!moves.length) return null;
    // shuffle a copy so equal moves vary, like the original
    moves = moves.slice();
    for (var i = moves.length - 1; i > 0; i--) { var j = (Math.random() * (i + 1)) | 0; var t = moves[i]; moves[i] = moves[j]; moves[j] = t; }
    var best = moves[0], bv = color === 2 ? -Infinity : Infinity;
    for (var k = 0; k < moves.length; k++) {
      var v = minimax(applyTo(cloneBoard(b), moves[k]), depth - 1, -Infinity, Infinity, 3 - color) + Math.random() * 3;
      if (color === 2 ? v > bv : v < bv) { bv = v; best = moves[k]; }
    }
    return best;
  }
  function aiMoveFor(b, color, lvl) {
    var moves = allMoves(b, color);
    if (!moves.length) return null;
    if (lvl === 0 && Math.random() < 0.4) return moves[(Math.random() * moves.length) | 0];
    return bestMoveFor(b, color, DEPTH[lvl]);
  }
  /*ENGINE-END*/

  /* ---------- DOM ---------- */
  var startEl = document.getElementById('start');
  var stageEl = document.getElementById('stage');
  var overlayEl = document.getElementById('overlay');
  var hudModeEl = document.getElementById('hud-mode');
  var hudModeName = document.getElementById('hud-mode-name');
  var hudModeSub = document.getElementById('hud-mode-sub');
  var scoreEl = document.getElementById('scoreboard');
  var pingEl = document.getElementById('ping');
  var pingMs = document.getElementById('ping-ms');
  var btnFs = document.getElementById('btn-fullscreen');
  var hudTurn = document.getElementById('hud-turn');
  var hudCount = document.getElementById('hud-count');
  var hudNote = document.getElementById('hud-note');
  var resultEl = document.getElementById('result');
  var hintEl = document.getElementById('hint');
  var boardEl = document.getElementById('board');
  var recordEl = document.getElementById('record');
  var undoBtn = document.getElementById('btn-undo');
  var hintBtn = document.getElementById('btn-hint');
  var drawBtn = document.getElementById('btn-draw');
  var resignBtn = document.getElementById('btn-resign');
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var cells = [];
  for (var r0 = 0; r0 < 8; r0++) for (var c0 = 0; c0 < 8; c0++) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cell' + ((r0 + c0) % 2 ? ' dark' : '');
    btn.dataset.r = String(r0); btn.dataset.c = String(c0);
    boardEl.appendChild(btn);
    cells.push(btn);
  }
  function cellAt(r, c) { return cells[r * 8 + c]; }

  /* ---------- storage (original keys and JSON formats) ---------- */
  function store(k, v) {
    try {
      if (v === undefined) { var s = localStorage.getItem(GAME_ID + ':' + k); return s === null ? null : JSON.parse(s); }
      localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v));
    } catch (e) { return null; }
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------- sound (generated, no files) ---------- */
  var audio = null, muted = store('muted') === true;
  function beep(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol || 0.1, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* no audio */ }
  }
  var sClick = function () { beep(520, 0.06, 'triangle', 0.06); };
  var sStep = function () { beep(520, 0.07, 'triangle', 0.1); };
  var sCap = function () { beep(330, 0.1, 'triangle', 0.13, 220); };
  var sKing = function () { [660, 880, 1320].forEach(function (f, i) { setTimeout(function () { beep(f, 0.18, 'triangle', 0.1); }, i * 70); }); };
  var sBad = function () { beep(180, 0.09, 'square', 0.05); };
  var sWin = function () { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { beep(f, 0.22, 'triangle', 0.09); }, i * 110); }); };
  var sLose = function () { beep(330, 0.32, 'triangle', 0.09, 196); };
  var sDraw = function () { beep(440, 0.16, 'sine', 0.08); };

  /* ---------- state ---------- */
  var mode = 'cpu';               // cpu | duo | online
  var level = clamp(store('level') || 0, 0, 2);
  if (store('level') === null) level = 1;
  var side = store('side') === 2 ? 2 : 1;   // colour the human plays vs computer
  var playing = false, paused = false, panelOpen = false, panelKind = '';
  var S = null;
  var selected = null, legal = [], history = [], animating = false, hintMove = null;
  var timers = [], counted = false;

  /* online */
  var room = null, mySlot = 0, stateSeq = 0, appliedSeq = 0;
  var againMe = false, againPeer = false;
  var lastPeerSeen = 0, lastPeerBeat = 0, beatTimer = 0, waitingShown = false, hiddenSince = 0;

  function after(sec, fn) { timers.push({ t: sec, fn: fn }); }
  function stats() { return store('stats-' + level) || { w: 0, l: 0 }; }
  // who is coral: slot 0 in duo/online (swaps on rematch), the human or CPU vs computer
  function coralIs() {
    if (mode === 'cpu') return side === 1 ? 'you' : 'cpu';
    return S.coralSlot; // 0 or 1
  }
  function myColor() {
    if (mode === 'cpu') return side;
    if (mode === 'online') return mySlot === S.coralSlot ? 1 : 2;
    return S.turn;
  }
  function nameOf(color) {
    if (mode === 'cpu') return color === side ? 'You' : 'Computer';
    if (mode === 'duo') return (color === 1) === (S.coralSlot === 0) ? 'Player 1' : 'Player 2';
    return color === myColor() ? 'You' : 'Rival';
  }
  function colorName(color) { return color === 1 ? 'Coral ●' : 'Teal ■'; }
  function flipped() {
    if (mode === 'cpu') return side === 2;
    if (mode === 'online') return myColor() === 2;
    return false;
  }
  function resetGame(coralSlot) {
    S = {
      board: newBoard(), turn: 1, coralSlot: coralSlot,
      lastMove: null, noCap: 0, moves: 0, over: false, winner: 0, endReason: ''
    };
    selected = null; hintMove = null; history = []; counted = false; timers = [];
    legal = allMoves(S.board, 1);
  }
  function myTurn() {
    if (!playing || !S || S.over || paused || panelOpen || animating) return false;
    if (mode === 'duo') return true;
    return S.turn === myColor();
  }

  /* ---------- rendering ---------- */
  function coordName(r, c) { return 'abcdefgh'[c] + (8 - r); }
  function updateUI() {
    if (!S) return;
    var flip = flipped();
    var cnt = function (p) { return S.board.flat().filter(function (v) { return own(v, p); }).length; };
    var kings = function (p) { return S.board.flat().filter(function (v) { return own(v, p) && isKing(v); }).length; };
    hudTurn.textContent = S.over ? 'Game over' :
      (mode === 'duo' ? nameOf(S.turn) + ' · ' : '') + colorName(S.turn) + ' to move';
    hudCount.textContent = '● ' + cnt(1) + (kings(1) ? ' (★' + kings(1) + ')' : '') +
      ' — ' + cnt(2) + (kings(2) ? ' (★' + kings(2) + ')' : '') + ' ■';
    var mustCap = !S.over && legal.length && legal[0].caps.length;
    hudNote.textContent = mustCap ? 'Capture!' : '';
    hudNote.classList.toggle('hidden', !mustCap);
    hudModeName.textContent = mode === 'cpu' ? 'vs Computer' : mode === 'duo' ? '2 players' : 'Online';
    hudModeSub.textContent = mode === 'cpu' ? LEVELS[level] + ' · you are ' + colorName(side)
      : mode === 'duo' ? 'Coral vs teal · one device'
      : 'You are ' + colorName(myColor()) + ' · captures mandatory';
    [1, 2].forEach(function (col) {
      var nm = col === 1 ? 'coral' : 'teal';
      document.getElementById('sb-name-' + nm).textContent = nameOf(col) + ' · ' + (col === 1 ? 'Coral ●' : 'Teal ■');
      document.getElementById('sb-count-' + nm).textContent = cnt(col);
      document.getElementById('sb-kings-' + nm).textContent = kings(col)
        ? '★ ' + kings(col) + (kings(col) === 1 ? ' king' : ' kings') : 'pieces left';
      document.getElementById('sb-side-' + nm).classList.toggle('turn', !S.over && S.turn === col);
      var took = 12 - cnt(3 - col), discs = '';
      for (var d = 0; d < took; d++) discs += '<span class="tdisc ' + (col === 1 ? 'teal' : 'coral') + '">' + (col === 1 ? '■' : '●') + '</span>';
      document.getElementById('tray-' + nm).innerHTML = discs;
    });
    updatePing();
    var can = myTurn();
    var movable = {};
    if (can) legal.forEach(function (m) { movable[m.path[0][0] + ',' + m.path[0][1]] = true; });
    var dests = {}, waypoints = {};
    if (selected) legal.forEach(function (m) {
      if (m.path[0][0] === selected[0] && m.path[0][1] === selected[1]) {
        var t = m.path[m.path.length - 1];
        dests[t[0] + ',' + t[1]] = m.caps.length > 0;
        for (var i = 1; i < m.path.length - 1; i++) waypoints[m.path[i][0] + ',' + m.path[i][1]] = true;
      }
    });
    cells.forEach(function (cell) {
      var r = +cell.dataset.r, c = +cell.dataset.c;
      var dr = flip ? 7 - r : r, dc = flip ? 7 - c : c;
      cell.style.order = String(dr * 8 + dc);
      var v = S.board[r][c];
      var key = r + ',' + c;
      cell.classList.toggle('movable', !!movable[key]);
      cell.classList.toggle('selected', !!selected && selected[0] === r && selected[1] === c);
      cell.classList.toggle('last', !!S.lastMove && S.lastMove.path.some(function (a) { return a[0] === r && a[1] === c; }));
      cell.classList.toggle('hint-from', !!hintMove && hintMove.path[0][0] === r && hintMove.path[0][1] === c);
      cell.classList.toggle('hint-to', !!hintMove && hintMove.path[hintMove.path.length - 1][0] === r && hintMove.path[hintMove.path.length - 1][1] === c);
      var html = '';
      if (dc === 0) html += '<span class="coord">' + (8 - r) + '</span>';
      if (v) {
        var col = own(v, 1) ? 'coral' : 'teal';
        html += '<span class="piece ' + col + (isKing(v) ? ' king' : '') + '">' +
          '<span class="badge">' + (col === 'coral' ? '●' : '■') + '</span>' +
          (isKing(v) ? '<span class="crown">★</span>' : '') + '</span>';
      } else if (key in dests) {
        html += dests[key] ? '<span class="dest-cap">✕</span>' : '<span class="dest"></span>';
      } else if (waypoints[key]) {
        html += '<span class="waypoint"></span>';
      }
      cell.innerHTML = html;
      var label = coordName(r, c) + (v ? ', ' + (own(v, 1) ? 'coral' : 'teal') + (isKing(v) ? ' king' : ' piece') : ', empty');
      if (movable[key]) label += ', can move';
      if (key in dests) label += dests[key] ? ', capture here' : ', move here';
      cell.setAttribute('aria-label', label);
    });
    undoBtn.disabled = mode === 'online' || S.over || !history.length || animating;
    hintBtn.disabled = mode === 'online' || !can;
    drawBtn.classList.toggle('hidden', mode === 'cpu');
    drawBtn.disabled = S.over || animating || panelOpen;
    resignBtn.disabled = S.over || animating;
    hintEl.textContent = hintText();
    stageEl.setAttribute('aria-label', 'Checkers board. ' + hudTurn.textContent + '. ' + resultEl.textContent);
  }
  function hintText() {
    if (!S || S.over) return '';
    if (mode === 'cpu') return S.turn === side
      ? 'Tap a piece, then a highlighted square · Z undo'
      : 'Computer is thinking…';
    if (mode === 'duo') return nameOf(S.turn) + ' (' + colorName(S.turn) + '), tap a piece';
    return S.turn === myColor() ? 'Your move — tap a piece' : 'Waiting for your rival…';
  }

  /* ---------- moves ---------- */
  function samePath(a, b) {
    return a.length === b.length && a.every(function (p, i) { return p[0] === b[i][0] && p[1] === b[i][1]; });
  }
  function animateMove(m, done) {
    if (reduced || !m || m.path.length < 2) { done(); return; }
    var t = m.path[m.path.length - 1];
    var cell = cellAt(t[0], t[1]);
    var piece = cell.querySelector('.piece');
    if (!piece) { done(); return; }
    var size = cell.getBoundingClientRect().width;
    var flip = flipped() ? -1 : 1;
    var frames = m.path.map(function (p) {
      return { transform: 'translate(' + (p[1] - t[1]) * size * flip + 'px,' + (p[0] - t[0]) * size * flip + 'px)' };
    });
    frames.push({ transform: 'translate(0,0)' });
    animating = true;
    var anim = piece.animate(frames, { duration: 240 * (m.path.length - 1), easing: 'ease-in-out' });
    var finished = false;
    var finish = function () { if (!finished) { finished = true; animating = false; done(); } };
    anim.onfinish = finish;
    setTimeout(finish, 240 * (m.path.length - 1) + 120);
  }
  // applies a legal move for the side to move; returns false if illegal
  function applyMove(m) {
    if (!S || S.over) return false;
    var legalMove = legal.filter(function (x) { return samePath(x.path, m.path); })[0];
    if (!legalMove) return false;
    m = legalMove;
    history.push({ board: cloneBoard(S.board), turn: S.turn, noCap: S.noCap, lastMove: S.lastMove, moves: S.moves });
    var before = S.board[m.path[0][0]][m.path[0][1]];
    applyTo(S.board, m);
    var t = m.path[m.path.length - 1];
    var crowned = !isKing(before) && isKing(S.board[t[0]][t[1]]);
    S.noCap = m.caps.length ? 0 : S.noCap + 1;
    S.lastMove = m;
    S.moves++;
    selected = null; hintMove = null;
    var mover = S.turn;
    S.turn = 3 - S.turn;
    legal = allMoves(S.board, S.turn);
    if (m.caps.length) sCap(); else sStep();
    if (crowned) sKing();
    var note = nameOf(mover) + ' ' + coordName(m.path[0][0], m.path[0][1]) + (m.caps.length ? ' × ' : ' – ') + coordName(t[0], t[1]) +
      (m.caps.length > 1 ? ' (' + m.caps.length + ' captures)' : '') + (crowned ? ' · king ★' : '');
    resultEl.textContent = note;
    updateUI();
    animateMove(m, function () {
      updateUI();
      if (!legal.length) return endGame(mover, nameOf(S.turn) + ' has no moves left.');
      if (S.noCap >= 80) return endGame(3, '80 half-moves without a capture.');
      maybeCpu();
    });
    return true;
  }
  function maybeCpu() {
    if (mode !== 'cpu' || !playing || S.over || S.turn === side) return;
    after(reduced ? 0.15 : 0.45, function () {
      if (mode !== 'cpu' || !playing || S.over || paused || S.turn === side) return;
      var m = aiMoveFor(S.board, S.turn, level);
      if (m) applyMove(m);
    });
  }
  function endGame(winner, reason) {
    if (S.over) return;
    S.over = true; S.winner = winner; S.endReason = reason || '';
    selected = null;
    if (mode === 'cpu' && !counted) {
      counted = true;
      var st = stats();
      if (winner === side) st.w++; else if (winner !== 3) st.l++; else st.d = (st.d || 0) + 1;
      store('stats-' + level, st);
      updateRecord();
    }
    var youWon = mode === 'duo' ? null : winner === myColor();
    if (winner === 3) sDraw(); else if (youWon || mode === 'duo') sWin(); else sLose();
    updateUI();
    if (mode === 'online' && room && room.isHost) broadcast();
    after(0.9, gameOverPanel);
  }
  function gameOverPanel() {
    if (!S || !S.over) return;
    var title, text;
    if (S.winner === 3) { title = 'Draw'; text = S.endReason || 'Honours even.'; }
    else if (mode === 'duo') { title = nameOf(S.winner) + ' wins!'; text = colorName(S.winner) + ' takes the game. ' + S.endReason; }
    else if (S.winner === myColor()) { title = 'You win!'; text = (mode === 'cpu' ? LEVELS[level] + ' · ' : '') + S.endReason; }
    else { title = mode === 'cpu' ? 'Computer wins' : 'Rival wins'; text = S.endReason; }
    if (mode === 'cpu') { var st = stats(); text += '\n' + LEVELS[level] + ': ' + st.w + ' wins · ' + st.l + ' losses' + (st.d ? ' · ' + st.d + ' draws' : ''); }
    if (mode === 'online') text += '\nPlay again if your rival agrees too — colours swap.';
    showPanel('Game over', title, text, 'Play again', function () {
      hidePanel();
      if (mode === 'online') requestRematch();
      else startLocal(mode, true);
    }, 'Main menu', openMenu, 'over');
  }
  function humanMove(m) {
    if (!myTurn()) return;
    if (mode === 'online') {
      if (room.isHost) { if (applyMove(m)) broadcast(); }
      else sendToHost({ k: 'move', path: m.path, moves: S.moves });
      return;
    }
    applyMove(m);
  }
  function cellClick(r, c) {
    if (!myTurn()) return;
    if (selected) {
      var m = legal.filter(function (x) {
        var t = x.path[x.path.length - 1];
        return x.path[0][0] === selected[0] && x.path[0][1] === selected[1] && t[0] === r && t[1] === c;
      })[0];
      if (m) { humanMove(m); return; }
    }
    if (legal.some(function (x) { return x.path[0][0] === r && x.path[0][1] === c; })) {
      selected = [r, c]; hintMove = null; sClick(); updateUI();
    } else if (own(S.board[r][c], S.turn)) {
      selected = null; sBad();
      resultEl.textContent = legal.length && legal[0].caps.length ? 'You must capture!' : 'That piece cannot move.';
      updateUI();
    } else if (selected) { selected = null; updateUI(); }
  }
  function undo() {
    if (mode === 'online' || !history.length || animating || S.over) return;
    var snap = null;
    do { snap = history.pop(); } while (snap && mode === 'cpu' && snap.turn !== side && history.length);
    if (!snap) return;
    S.board = snap.board; S.turn = snap.turn; S.noCap = snap.noCap;
    S.lastMove = snap.lastMove; S.moves = snap.moves;
    selected = null; hintMove = null; timers = [];
    legal = allMoves(S.board, S.turn);
    resultEl.textContent = 'Move taken back.';
    sClick(); updateUI(); maybeCpu();
  }
  function showHint() {
    if (!myTurn()) return;
    hintMove = bestMoveFor(S.board, S.turn, 4);
    if (hintMove) {
      selected = hintMove.path[0].slice();
      var t = hintMove.path[hintMove.path.length - 1];
      resultEl.textContent = 'Hint: ' + coordName(hintMove.path[0][0], hintMove.path[0][1]) +
        (hintMove.caps.length ? ' × ' : ' – ') + coordName(t[0], t[1]);
      sClick();
    }
    updateUI();
  }
  function resign() {
    if (!playing || S.over || animating) return;
    var loser = mode === 'duo' ? S.turn : myColor();
    if (mode === 'online') {
      if (room.isHost) { endGame(3 - loser, 'You resigned.'); broadcast(); }
      else sendToHost({ k: 'resign' });
      return;
    }
    endGame(3 - loser, nameOf(loser) + ' resigned.');
  }
  function offerDraw() {
    if (!playing || S.over || animating || panelOpen) return;
    if (mode === 'duo') {
      showPanel('Draw offer', nameOf(S.turn) + ' offers a draw', 'End the game as a draw?', 'Accept draw', function () {
        hidePanel(); endGame(3, 'Draw agreed.');
      }, 'Keep playing', hidePanel, 'draw');
      return;
    }
    if (mode !== 'online') return;
    sendToHost({ k: 'draw' });
    if (room.isHost) { /* host waits for the guest answer event */ }
    showPanel('Draw offer', 'Draw offered', 'Waiting for your rival to answer…', 'Waiting…', function () {}, 'Leave match', openMenu, 'draw-wait');
  }

  /* ---------- mini ping (online only) ---------- */
  var pingRtt = null, pingTimer = null;
  function updatePing() {
    var show = playing && mode === 'online' && pingRtt != null;
    pingEl.classList.toggle('hidden', !show);
    if (show) {
      var ms = Math.round(pingRtt);
      pingMs.textContent = ms + ' ms';
      pingEl.className = ms <= 150 ? '' : ms <= 400 ? 'warn' : 'bad';
    }
  }
  function pingProbe() { if (room) sendToHost({ k: 'ping', t: performance.now() }); }
  function pingReceive(msg) {
    if (msg.k === 'ping') { sendToHost({ k: 'pong', t: msg.t }); return true; }
    if (msg.k === 'pong') {
      if (msg.t) { var r = performance.now() - msg.t; pingRtt = pingRtt == null ? r : pingRtt + (r - pingRtt) * 0.4; updatePing(); }
      return true;
    }
    return false;
  }

  /* ---------- online: host arbitrates ---------- */
  function sendToHost(msg) {
    if (!room.sendDirect(msg, { reliable: true })) room.send(msg.k, msg);
  }
  function snapshot() {
    return {
      seq: ++stateSeq, board: S.board, turn: S.turn, coralSlot: S.coralSlot,
      lastMove: S.lastMove, noCap: S.noCap, moves: S.moves,
      over: S.over, winner: S.winner, endReason: S.endReason
    };
  }
  function broadcast() { if (room) room.replaceState(snapshot()); }
  // Firebase RTDB deletes null and empty arrays/objects and stores arrays
  // as numeric-keyed objects: normalize everything received in relay
  // (e.g. lastMove.caps is [] on a quiet move and vanishes in transit).
  function asArray(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') {
      var out = [];
      Object.keys(v).forEach(function (k) { if (/^\d+$/.test(k)) out[+k] = v[k]; });
      return out;
    }
    return [];
  }
  function asPairs(v) {
    return asArray(v).map(function (p) {
      var a = asArray(p);
      return [a[0] | 0, a[1] | 0];
    }).filter(function (p) { return p[0] >= 0 && p[0] < 8 && p[1] >= 0 && p[1] < 8; });
  }
  function normalizeSnapshot(snap) {
    var rows = asArray(snap.board), board = [];
    for (var r = 0; r < 8; r++) {
      var row = asArray(rows[r]), out = [];
      for (var c = 0; c < 8; c++) { var v = row[c] | 0; out.push(v >= 0 && v <= 4 ? v : 0); }
      board.push(out);
    }
    var lm = null;
    if (snap.lastMove && typeof snap.lastMove === 'object') {
      var path = asPairs(snap.lastMove.path);
      if (path.length >= 2) lm = { path: path, caps: asPairs(snap.lastMove.caps) };
    }
    return {
      seq: snap.seq, board: board,
      turn: snap.turn === 2 ? 2 : 1,
      coralSlot: snap.coralSlot === 1 ? 1 : 0,
      lastMove: lm,
      noCap: Math.max(0, snap.noCap | 0),
      moves: Math.max(0, snap.moves | 0),
      over: !!snap.over,
      winner: snap.winner >= 0 && snap.winner <= 3 ? snap.winner | 0 : 0,
      endReason: typeof snap.endReason === 'string' ? snap.endReason : ''
    };
  }
  function hostReceive(msg) {
    if (!room || !room.isHost || !S) return;
    if (pingReceive(msg)) return;
    if (msg.k === 'move') {
      if (S.turn === myColor() || msg.moves !== S.moves) return; // out of turn / stale
      var path = asPairs(msg.path);
      if (path.length >= 2 && applyMove({ path: path })) broadcast();
    } else if (msg.k === 'resign') {
      if (!S.over) { endGame(myColor(), 'Your rival resigned.'); broadcast(); }
    } else if (msg.k === 'draw') {
      if (!S.over) showPanel('Draw offer', 'Your rival offers a draw', 'End the game as a draw?', 'Accept draw', function () {
        hidePanel(); endGame(3, 'Draw agreed.'); broadcast();
      }, 'Keep playing', function () { hidePanel(); sendToHost({ k: 'draw-no' }); }, 'draw');
    } else if (msg.k === 'draw-ok') {
      if (!S.over) { endGame(3, 'Draw agreed.'); broadcast(); }
    } else if (msg.k === 'draw-no') {
      if (panelKind === 'draw-wait') hidePanel();
      resultEl.textContent = 'Draw declined.';
    } else if (msg.k === 'again') { againPeer = true; checkRematch(); }
  }
  function guestReceive(msg) {
    if (!room || room.isHost || !S) return;
    if (pingReceive(msg)) return;
    if (msg.k === 'draw') {
      if (!S.over) showPanel('Draw offer', 'Your rival offers a draw', 'End the game as a draw?', 'Accept draw', function () {
        hidePanel(); sendToHost({ k: 'draw-ok' });
      }, 'Keep playing', function () { hidePanel(); sendToHost({ k: 'draw-no' }); }, 'draw');
    } else if (msg.k === 'draw-no') {
      if (panelKind === 'draw-wait') hidePanel();
      resultEl.textContent = 'Draw declined.';
    } else if (msg.k === 'again') { againPeer = true; checkRematch(); }
  }
  function applySnapshot(snap) {
    if (!snap || snap.seq <= appliedSeq) return;
    if (room && room.isHost) { appliedSeq = snap.seq; return; }
    appliedSeq = snap.seq;
    snap = normalizeSnapshot(snap);
    var wasOver = S.over, prevMoves = S.moves;
    S.board = snap.board; S.turn = snap.turn; S.coralSlot = snap.coralSlot;
    S.lastMove = snap.lastMove; S.noCap = snap.noCap; S.moves = snap.moves;
    S.over = snap.over; S.winner = snap.winner; S.endReason = snap.endReason || '';
    selected = null; hintMove = null;
    legal = S.over ? [] : allMoves(S.board, S.turn);
    if (S.moves > prevMoves && S.lastMove) {
      if (S.lastMove.caps.length) sCap(); else sStep();
      var t = S.lastMove.path[S.lastMove.path.length - 1];
      resultEl.textContent = nameOf(3 - S.turn) + ' ' + coordName(S.lastMove.path[0][0], S.lastMove.path[0][1]) +
        (S.lastMove.caps.length ? ' × ' : ' – ') + coordName(t[0], t[1]);
    }
    if (S.moves === 0) resultEl.textContent = '';
    updateUI();
    if (S.moves > prevMoves && S.lastMove) animateMove(S.lastMove, updateUI);
    if (snap.over && !wasOver) {
      if (panelKind === 'draw-wait') hidePanel();
      var youWon = snap.winner === myColor();
      if (snap.winner === 3) sDraw(); else if (youWon) sWin(); else sLose();
      after(0.9, gameOverPanel);
    }
    if (!snap.over && panelOpen && againMe) { hidePanel(); updateUI(); }
    if (!snap.over) { againMe = false; againPeer = false; }
  }
  function requestRematch() {
    againMe = true;
    if (room) { if (!room.sendDirect({ k: 'again' }, { reliable: true })) room.send('again', { k: 'again' }); }
    showPanel('Game over', 'Waiting for your rival', 'Waiting for your rival to accept the rematch…', 'Waiting…', function () {}, 'Leave match', openMenu, 'again-wait');
    checkRematch();
  }
  function checkRematch() {
    if (!room || !room.isHost || !againMe || !againPeer) return;
    againMe = false; againPeer = false;
    hidePanel();
    resetGame(1 - S.coralSlot);       // colours (and first move) swap
    resultEl.textContent = '';
    broadcast();
    updateUI();
  }
  function startOnline(r) {
    room = r; mode = 'online'; mySlot = r.isHost ? 0 : 1;
    playing = true; paused = false; againMe = false; againPeer = false;
    stateSeq = 0; appliedSeq = 0; waitingShown = false;
    lastPeerSeen = performance.now(); lastPeerBeat = 0; beatTimer = 0;
    store('mode', 2);
    pingRtt = null; updatePing();
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden'); hudModeEl.classList.remove('hidden'); scoreEl.classList.remove('hidden');
    hidePanel();
    resetGame(0);                     // host is coral in the first game
    resultEl.textContent = '';
    updateUI();
    if (r.isHost) broadcast();
    r.on('state', function (s) { lastPeerSeen = performance.now(); if (s) applySnapshot(s); });
    r.on('event', function (e) {
      if (e.mine) return;
      lastPeerSeen = performance.now();
      var msg = e.d || {}; msg.k = msg.k || e.type;
      if (r.isHost) hostReceive(msg); else guestReceive(msg);
    });
    r.on('direct-message', function (msg) {
      lastPeerSeen = performance.now();
      if (r.isHost) hostReceive(msg); else guestReceive(msg);
    });
    r.on('players-data', function (all) {
      Object.keys(all || {}).forEach(function (uid) {
        if (uid !== r.uid && all[uid] && all[uid].t && all[uid].t !== lastPeerBeat) {
          lastPeerBeat = all[uid].t; lastPeerSeen = performance.now();
        }
      });
    });
    r.on('player-left', function () { leftAlone('Your rival left the game.'); });
    r.on('closed', function (ev) { if (ev && ev.reason !== 'left') leftAlone('The game was closed.'); });
    pingProbe();
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(pingProbe, 2000);
  }
  function leftAlone(text) {
    if (!playing || mode !== 'online') return;
    showPanel('Online', 'Match ended', text, 'Main menu', openMenu, 'Main menu', openMenu, 'left');
  }
  function leaveOnline() {
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    pingRtt = null; updatePing();
    if (room) { var r = room; room = null; try { r.leave(); } catch (e) {} }
  }

  /* ---------- screens ---------- */
  var primaryFn = null, secondaryFn = null;
  function showPanel(eyebrow, title, text, primary, pf, secondary, sf, kind) {
    document.getElementById('ov-title').textContent = eyebrow;
    document.getElementById('ov-name').textContent = title;
    document.getElementById('ov-text').textContent = text;
    var p = document.getElementById('ov-primary'), s = document.getElementById('ov-secondary');
    p.textContent = primary; s.textContent = secondary;
    primaryFn = pf; secondaryFn = sf; panelKind = kind || '';
    /* pp-sec-dup: niente secondo pulsante uguale al primo */
    document.getElementById('ov-secondary').style.display = (!secondary || secondary === primary) ? 'none' : '';
    overlayEl.classList.remove('hidden'); panelOpen = true;
    p.focus();
  }
  function hidePanel() { overlayEl.classList.add('hidden'); panelOpen = false; panelKind = ''; paused = false; }
  document.getElementById('ov-primary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (primaryFn) primaryFn(); });
  document.getElementById('ov-secondary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (secondaryFn) secondaryFn(); });

  function startLocal(m, rematch) {
    leaveOnline();
    var coralSlot = rematch && S ? 1 - S.coralSlot : 0;
    mode = m; playing = true; paused = false;
    store('mode', m === 'cpu' ? 0 : 1);
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden'); hudModeEl.classList.remove('hidden'); scoreEl.classList.remove('hidden');
    hidePanel();
    resetGame(coralSlot);
    resultEl.textContent = '';
    updateUI();
    maybeCpu();
  }
  function openMenu() {
    leaveOnline();
    playing = false; paused = false; timers = [];
    hidePanel();
    stageEl.classList.add('hidden'); hudModeEl.classList.add('hidden'); scoreEl.classList.add('hidden'); updatePing();
    startEl.classList.remove('hidden');
    updateRecord();
  }
  function updateRecord() {
    var st = stats();
    recordEl.textContent = (st.w + st.l + (st.d || 0))
      ? 'Against the computer (' + LEVELS[level] + '): ' + st.w + ' wins · ' + st.l + ' losses' + (st.d ? ' · ' + st.d + ' draws' : '')
      : '';
  }
  function pauseGame() {
    if (!playing || panelOpen || (S && S.over)) return;
    if (mode === 'online') {
      showPanel('Paused', 'Checkers', 'Online games keep going — your rival can still move.', 'Resume', hidePanel, 'Leave game', openMenu, 'pause');
    } else {
      paused = true;
      showPanel('Paused', 'Checkers', hudTurn.textContent + ' · ' + hudCount.textContent,
        'Resume', hidePanel, 'Main menu', openMenu, 'pause');
    }
  }

  /* ---------- input ---------- */
  cells.forEach(function (cell) {
    cell.addEventListener('click', function () { cellClick(+cell.dataset.r, +cell.dataset.c); });
  });
  undoBtn.addEventListener('click', function (e) { e.currentTarget.blur(); undo(); });
  hintBtn.addEventListener('click', function (e) { e.currentTarget.blur(); showHint(); });
  drawBtn.addEventListener('click', function (e) { e.currentTarget.blur(); offerDraw(); });
  resignBtn.addEventListener('click', function (e) { e.currentTarget.blur(); resign(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
      if (e.key === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no pause
      if (panelOpen && panelKind === 'pause') { hidePanel(); e.preventDefault(); return; }
      if (playing && !panelOpen) { pauseGame(); e.preventDefault(); }
      return;
    }
    if ((e.key.toLowerCase() === 'z' || e.key === 'Backspace') && playing && !panelOpen) {
      e.preventDefault(); undo(); return;
    }
    if (e.key.toLowerCase() === 'h' && playing && !panelOpen) { showHint(); return; }
    var arrows = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    if (e.key in arrows && playing && !panelOpen) {
      var cur = cells.indexOf(document.activeElement);
      if (cur >= 0) {
        var r = +cells[cur].dataset.r, c = +cells[cur].dataset.c;
        var flip = flipped() ? -1 : 1;
        var nr = clamp(r + arrows[e.key][0] * flip, 0, 7);
        var nc = clamp(c + arrows[e.key][1] * flip, 0, 7);
        cellAt(nr, nc).focus();
        e.preventDefault();
      }
    }
  });

  function segGroup(selector, attr, current, apply) {
    document.querySelectorAll(selector).forEach(function (b) {
      var val = +b.dataset[attr];
      b.setAttribute('aria-pressed', String(val === current));
      b.classList.toggle('on', val === current);
      b.addEventListener('click', function () {
        apply(val); sClick();
        document.querySelectorAll(selector).forEach(function (x) {
          var xv = +x.dataset[attr];
          x.classList.toggle('on', xv === val);
          x.setAttribute('aria-pressed', String(xv === val));
        });
        b.blur();
      });
    });
  }
  segGroup('.seg-btn.lvl', 'level', level, function (v) { level = v; store('level', v); updateRecord(); });
  segGroup('.seg-btn.side', 'side', side, function (v) { side = v; store('side', v); });
  document.getElementById('btn-cpu').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('cpu'); });
  document.getElementById('btn-duo').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('duo'); });
  document.getElementById('btn-online').addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick();
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Checkers', onReady: startOnline, onCancel: openMenu });
  });
  document.getElementById('btn-pause').addEventListener('click', function (e) { e.currentTarget.blur(); pauseGame(); });
  // fullscreen: red button inside the game, menu included.
  // iPhone Safari has no element fullscreen: the button stays hidden.
  // If the request is refused (iframe without allowfullscreen) it hides.
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  var soundBtn = document.getElementById('btn-sound');
  function syncSound() { soundBtn.setAttribute('aria-pressed', String(!muted)); soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on'); }
  soundBtn.addEventListener('click', function (e) { e.currentTarget.blur(); muted = !muted; store('muted', muted); syncSound(); if (!muted) sClick(); });
  syncSound(); updateRecord();

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      hiddenSince = performance.now();
      if (playing && mode !== 'online' && !panelOpen && !(S && S.over)) pauseGame();
    } else hiddenSince = 0;
  });
  window.addEventListener('pagehide', leaveOnline);

  /* ---------- main loop (timers + online heartbeat) ---------- */
  var last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (playing && (!paused || mode === 'online')) {
      for (var i = timers.length - 1; i >= 0; i--) {
        timers[i].t -= dt;
        if (timers[i].t <= 0) { var fn = timers[i].fn; timers.splice(i, 1); fn(); }
      }
    }
    if (mode === 'online' && room && playing) {
      beatTimer -= dt;
      if (beatTimer <= 0) { beatTimer = 2; try { room.setMine({ t: Date.now() }); } catch (e) {} }
      var silent = (now - lastPeerSeen) / 1000;
      if (silent > 30 && S && !S.over) { leftAlone('Your rival lost the connection or closed the game.'); lastPeerSeen = now; }
      else if (silent > 9 && !panelOpen && S && !S.over && !waitingShown) {
        waitingShown = true;
        showPanel('Online', 'Waiting…', 'Waiting for your rival…', 'Keep waiting', hidePanel, 'Leave game', openMenu, 'waiting');
      }
      if (silent <= 9) waitingShown = false;
      if (hiddenSince && now - hiddenSince > 15000) openMenu();
    }
  }
  resetGame(0);
  playing = false;
  requestAnimationFrame(frame);
})();

{
const $ = id => document.getElementById(id);
const pg = n => String(n).padStart(2, '0');
const V = '?v=2';                                    // raise after replacing pictures
const page = c => PAIRS[c >> 1].pages[c & 1];
const pic = (size, c) => `img/${size}/${pg(page(c))}.jpg${V}`;   // m = side by side, l = zoom
// Board cards: one ready-made file per size, so the browser never shrinks a big picture into a jagged one
const WIDTHS = [110, 140, 180, 230, 300, 390, 500, 650, 850];
const cardImg = n => `<img src="img/c/230/${pg(n)}.jpg?v=3" srcset="${WIDTHS.map(w => `img/c/${w}/${pg(n)}.jpg?v=3 ${w}w`).join(', ')}" sizes="100px" alt="">`;
const pairOf = c => c >> 1;
// A picture that failed to load (weak reception, old page) is asked for again, then in another size
addEventListener('error', e => {
  const i = e.target;
  if (!(i instanceof HTMLImageElement) || !i.isConnected) return;
  const n = i.tries = (i.tries || 0) + 1, m = /img\/(?:c\/\d+|s|m|l)\/(\d\d)\.jpg/.exec(i.currentSrc || i.src);
  if (!m || n > 8) return;
  setTimeout(() => {
    const wide = WIDE_PAGES.includes(+m[1]) && i.closest('.card');   // on the board these lie on their side
    i.removeAttribute('srcset');
    i.src = `img/${i.closest('.card') || !i.closest('dialog,#mjp') ? (wide || n % 2 ? 'c/300' : 'c/390') : 'm'}/${m[1]}.jpg?r=${n}`;
  }, Math.min(6000, 400 * n * n));
}, true);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('b70.' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('b70.' + k, JSON.stringify(v)); } catch {} },
};
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const ink = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return r * .3 + g * .59 + b * .11 > 150 ? '#1c0a10' : '#fff'; };
const vars = p => `--c:${PAIRS[p].color};--i:${ink(PAIRS[p].color)}`;
const badge = p => `<span class="bd"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[PAIRS[p].icon]}</svg></span>`;

/* ---------- state ----------
 deck: card numbers 0-37 (pair * 2 + side); up: open board positions; found: [{p: pair, by: player id}] */
let G = null, mode = 'local', net = null, code = '', isHost = false, online = false;
let hideTimer = 0, seenFound = 0, shownEnd = false, lastMove = Date.now();
const me = { id: store.get('id') || Math.random().toString(36).slice(2, 10), name: store.get('name') || '', at: Date.now() };
store.set('id', me.id);
const people = [new Map(), new Map()];
const present = () => { const m = new Map([...people[1], ...people[0]]); if (net) m.set(me.id, me); return [...m].sort((a, b) => a[1].at - b[1].at); };

const show = id => ['home', 'lobby', 'game', 'mj'].forEach(s => $(s).hidden = s !== id);
const current = () => G && G.players[G.turn];
const myTurn = () => G && G.phase === 'play' && (mode !== 'online' || current().id === me.id);

function newGame(players, n, prev) {
  const pick = shuffle([...PAIRS.keys()]).slice(0, n);
  return {
    rev: Math.max(Date.now(), prev ? prev.rev + 1 : 0), by: me.id, game: (prev ? prev.game : 0) + 1, phase: 'play', n,
    deck: shuffle(pick.flatMap(p => [p * 2, p * 2 + 1])),
    players: players.map(p => ({ id: p.id, name: p.name, score: 0 })),
    turn: prev ? prev.game % players.length : 0, up: [], found: [], moves: 0,
  };
}

function valid(s) {
  const int = (x, m) => Number.isInteger(x) && x >= 0 && x < m;
  return s && Number.isFinite(s.rev) && ['lobby', 'play', 'end'].includes(s.phase) && int(s.n, 20) &&
    (s.phase === 'lobby' || (Array.isArray(s.deck) && s.deck.length === s.n * 2 && new Set(s.deck).size === s.deck.length && s.deck.every(c => int(c, 38)) &&
    Array.isArray(s.players) && s.players.length > 0 && s.players.length < 60 && int(s.turn, s.players.length) &&
    Array.isArray(s.up) && s.up.length < 3 && s.up.every(i => int(i, s.deck.length)) &&
    Array.isArray(s.found) && s.found.every(f => f && int(f.p, 19))));
}

function commit(patch) {
  const s = { ...G, ...patch, rev: G.rev + 1, by: me.id };
  if (mode === 'online' && s.players) {           // latecomers join at the end of the line
    const have = new Set(s.players.map(p => p.id));
    s.players = [...s.players, ...present().filter(([id]) => !have.has(id)).map(([id, p]) => ({ id, name: p.name, score: 0 }))];
  }
  if (net) net.send(s);
  apply(s);
}

function apply(s) {
  const fresh = !G || G.game !== s.game;
  G = s; lastMove = Date.now();
  if (s.phase === 'lobby') return drawLobby();
  if (fresh) {
    seenFound = s.found.length; shownEnd = false;
    for (const d of ['match', 'zoom', 'end']) if ($(d).open) $(d).close();
    show('game'); buildBoard();
  }
  draw();
  clearTimeout(hideTimer);
  if (s.up.length === 2 && myTurn()) hideTimer = setTimeout(closeUp, 2600);
  if (s.found.length > seenFound) {
    seenFound = s.found.length;
    const f = s.found[s.found.length - 1], g = s.game;
    setTimeout(() => { if (G && G.game === g) openMatch(f.p, f.by); }, 1000);
  } else if (s.phase === 'end') finish();
}

function nextTurn() {
  const here = new Set(present().map(([id]) => id)), n = G.players.length;
  for (let k = 1; k <= n; k++) { const t = (G.turn + k) % n; if (mode !== 'online' || here.has(G.players[t].id)) return t; }
  return (G.turn + 1) % n;
}
function closeUp() { clearTimeout(hideTimer); if (G && G.phase === 'play' && G.up.length === 2) commit({ up: [], turn: nextTurn() }); }

let openedAt = 0;
function tap(i) {
  if (!G) return;
  const p = pairOf(G.deck[i]), f = G.found.find(f => f.p === p);
  if (f) return openMatch(p, f.by);
  if (!myTurn()) return;
  if (G.up.length === 2) { if (Date.now() - openedAt > 900) closeUp(); return; }
  if (G.up.includes(i)) return;
  new Image().src = pic('m', G.deck[i]);
  const up = [...G.up, i];
  if (up.length < 2) return commit({ up });
  openedAt = Date.now();
  const moves = G.moves + 1;
  if (pairOf(G.deck[up[0]]) !== p) return commit({ up, moves });
  const found = [...G.found, { p, by: current().id }];
  commit({
    up: [], moves, found, phase: found.length === G.n ? 'end' : 'play',
    players: G.players.map((x, k) => k === G.turn ? { ...x, score: x.score + 1 } : x),
  });
}

/* ---------- board ---------- */
let cols = 4, cardW = 80, bigW = 120;
function layout() {
  if (!G || !G.deck || $('game').hidden) return;
  const b = $('board'), W = b.clientWidth - 10, H = b.clientHeight - 10, n = G.deck.length, g = W < 500 ? 7 : 12;
  let best = 0;
  for (let c = 3; c <= Math.min(n, 13); c++) {
    const r = Math.ceil(n / c), w = Math.min((W - g * (c - 1)) / c, (H - g * (r - 1)) / r / 1.592, 190);
    if (w > best) { best = w; cols = c; }
  }
  if (best < 46) { cols = Math.max(3, Math.floor((W + g) / (60 + g))); best = (W - g * (cols - 1)) / cols; b.style.alignContent = 'start'; }
  else b.style.alignContent = 'center';
  cardW = Math.floor(best);
  b.style.setProperty('--g', g + 'px'); b.style.setProperty('--w', cardW + 'px');
  b.style.gridTemplateColumns = `repeat(${cols},${cardW}px)`;
  bigW = Math.round(Math.min(Math.max(cardW * 1.25, 150), cardW * 2.3, W * .46));
  b.querySelectorAll('.bk img').forEach(e => e.sizes = cardW + 'px');
  b.querySelectorAll('.fc img').forEach((e, i) => e.sizes = Math.round((G.found.some(f => f.p === pairOf(G.deck[i])) ? cardW : bigW) * .88) + 'px');
  place();
}
// Open cards really grow (no CSS scaling, which blurs) and never cover each other
function place() {
  const E = [...$('board').children], h = w => w * 1.592;
  if (!E.length) return;
  const x0 = Math.min(...E.map(e => e.offsetLeft)), y0 = E[0].offsetTop;
  const x1 = Math.max(...E.map(e => e.offsetLeft)) + cardW, y1 = E[E.length - 1].offsetTop + h(cardW);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const R = G.up.map(i => ({ i, x: clamp(E[i].offsetLeft + (cardW - bigW) / 2, x0, x1 - bigW), y: clamp(E[i].offsetTop + (h(cardW) - h(bigW)) / 2, y0, Math.max(y0, y1 - h(bigW))) }));
  if (R.length === 2 && Math.abs(R[0].x - R[1].x) < bigW + 6 && Math.abs(R[0].y - R[1].y) < h(bigW) + 6) {
    const [l, r] = E[R[0].i].offsetLeft <= E[R[1].i].offsetLeft ? R : [R[1], R[0]];
    l.x = clamp((l.x + r.x) / 2 - bigW / 2 - 4, x0, x1 - 2 * bigW - 8); r.x = l.x + bigW + 8;
  }
  E.forEach((e, i) => {
    const r = R.find(r => r.i === i), s = e.firstElementChild.style;
    s.left = r ? r.x - e.offsetLeft + 'px' : '0'; s.top = r ? r.y - e.offsetTop + 'px' : '0';
    s.width = r ? bigW + 'px' : '100%'; s.height = r ? h(bigW) + 'px' : '100%';
  });
}
const calm = matchMedia('(prefers-reduced-motion:reduce)');
function buildBoard() {
  $('board').innerHTML = G.deck.map((c, i) => `<button class="card" id="c${i}" style="${vars(pairOf(c))}"><span class="in"><span class="bk">${cardImg(39)}</span><span class="fc fr">${cardImg(page(c))}${badge(pairOf(c))}</span></span></button>`).join('');
  [...$('board').children].forEach((e, i) => e.onclick = () => tap(i));
  layout();
}
function draw() {
  const foundSet = new Set(G.found.map(f => f.p));
  place();
  G.deck.forEach((c, i) => {
    const e = $('c' + i), done = foundSet.has(pairOf(c)), up = done || G.up.includes(i);
    if (up !== e.classList.contains('up') && !calm.matches) e.firstElementChild.animate({ transform: ['scaleX(1)', 'scaleX(0)', 'scaleX(1)'] }, 300);
    e.classList.toggle('up', up); e.classList.toggle('done', done);
    if (done) e.querySelector('.fc img').sizes = Math.round(cardW * .88) + 'px';
    e.setAttribute('aria-label', up ? `קלף ${i + 1}, תמונה ${page(c)}` : `קלף ${i + 1}, סגור`);
  });
  const here = new Set(present().map(([id]) => id));
  $('scores').replaceChildren(...G.players.map((p, k) => {
    const e = document.createElement('div'), t = document.createElement('span'), s = document.createElement('b');
    e.className = 'pl' + (G.phase === 'play' && k === G.turn ? ' on' : '') + (mode === 'online' && !here.has(p.id) ? ' off' : '');
    t.textContent = mode === 'solo' ? 'ניסיונות' : p.name; s.textContent = mode === 'solo' ? G.moves : p.score;
    e.append(t, s); return e;
  }));
  const on = $('scores').querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const T = $('turn'), inGame = mode !== 'online' || G.players.some(p => p.id === me.id);
  T.className = mode === 'online' && myTurn() ? 'mine' : '';
  T.textContent = mode === 'online' && !online ? 'מתחברים מחדש…'
    : mode === 'solo' ? (G.up.length === 2 ? 'לא הפעם' : `נמצאו ${G.found.length} מתוך ${G.n} זוגות`)
    : !inGame ? 'נכנסת באמצע, מיד מצטרפים'
    : G.up.length === 2 ? 'לא הפעם, התור עובר'
    : mode === 'online' && myTurn() ? 'התור שלך' : `התור של ${current().name}`;
  drawSkip();
}
function drawSkip() {
  const away = G && !present().some(([id]) => id === current()?.id), idle = Date.now() - lastMove;
  $('skip').hidden = !(mode === 'online' && G && G.phase === 'play' && online && !myTurn() && (away ? idle > 8000 : idle > 45000));
}
setInterval(() => { if (G && G.phase === 'play' && !$('game').hidden) { drawSkip(); } }, 2000);
$('skip').onclick = () => { if (G && G.phase === 'play') commit({ up: [], turn: nextTurn() }); };
new ResizeObserver(() => layout()).observe($('board'));

/* ---------- a found pair, side by side ---------- */
let shown = 0, albumMode = false, zoomed = 0;
function openMatch(p, by, album) {
  shown = p; albumMode = !!album;
  const who = G && G.players.find(x => x.id === by);
  $('mwho').textContent = album ? `זוג ${G.found.findIndex(f => f.p === p) + 1} מתוך ${G.found.length}` : mode === 'solo' || !who ? 'מצאת זוג!' : mode === 'online' && by === me.id ? 'מצאת זוג!' : `זוג של ${who.name}`;
  const two = [p * 2, p * 2 + 1], wide = two.map(c => WIDE_PAGES.includes(page(c)));
  $('mpics').className = wide.some(Boolean) ? 'mix' : '';
  $('mpics').innerHTML = two.map((c, k) => `<button class="fr ${wide[k] ? 'wd' : ''}" style="${vars(p)}" data-c="${c}" aria-label="הגדלת תמונה ${k + 1}"><img src="${pic('m', c)}" alt="תמונה ${k + 1} בזוג" ${wide[k] ? 'width="1760" height="1100"' : 'width="1100" height="1760"'}>${badge(p)}</button>`).join('');
  $('mpics').querySelectorAll('button').forEach(b => b.onclick = () => openZoom(+b.dataset.c));
  $('mprev').hidden = $('mnext').hidden = !album;
  $('mclose').textContent = album ? 'סיום' : 'ממשיכים';
  if (!$('match').open) $('match').showModal();
  $('match').scrollTop = 0;
}
const step = d => { const L = G.found, k = L.findIndex(f => f.p === shown), f = L[(k + d + L.length) % L.length]; openMatch(f.p, f.by, true); };
$('mprev').onclick = () => step(-1); $('mnext').onclick = () => step(1);
const afterMatch = () => { if (G && G.phase === 'end' && !$('end').open) finish(albumMode); };
$('mclose').onclick = () => { $('match').close(); afterMatch(); };
$('match').onclose = afterMatch;                  // Esc or the phone's back gesture
function openZoom(c, single) { zoomed = c; $('zflip').hidden = !!single; const i = $('zimg'); i.className = ''; i.src = pic('m', c); const big = new Image(); big.onload = () => { if (zoomed === c) i.src = big.src; }; big.src = pic('l', c); i.alt = 'תמונה מוגדלת'; if (!$('zoom').open) $('zoom').showModal(); }
$('zflip').onclick = () => openZoom(zoomed ^ 1);
$('zclose').onclick = () => $('zoom').close();
$('zimg').onclick = e => e.target.classList.toggle('x');

/* ---------- end ---------- */
function finish(again) {
  if ((shownEnd && !again) || $('match').open) return;
  shownEnd = true;
  const rank = [...G.players].sort((a, b) => b.score - a.score), top = rank.filter(p => p.score === rank[0].score);
  let best = '';
  if (mode === 'solo') {
    const k = 'best' + G.n, old = store.get(k);
    if (!old || G.moves < old) store.set(k, G.moves);
    best = old && old <= G.moves ? `השיא שלך: ${old}` : 'שיא חדש!';
  }
  $('ewho').textContent = mode === 'solo' ? `סיימת ב־${G.moves} ניסיונות` : top.length > 1 ? 'תיקו מלכותי!' : `הכתר עובר אל ${top[0].name}!`;
  $('etable').replaceChildren(...(mode === 'solo' ? [[best, '']] : rank.map(p => [p.name, p.score === 1 ? 'זוג אחד' : `${p.score} זוגות`])).map(r => {
    const li = document.createElement('li'); r.forEach(t => { const s = document.createElement('span'); s.textContent = t; li.append(s); }); return li;
  }));
  if (!$('end').open) $('end').showModal();
}
$('album').onclick = () => { $('end').close(); openMatch(G.found[0].p, G.found[0].by, true); };
$('again').onclick = () => {
  if (G.phase !== 'end') return;
  const pl = mode === 'online' ? present().map(([id, p]) => ({ id, name: p.name })) : G.players;
  const s = newGame(pl, G.n, G); if (net) net.send(s); apply(s);
};
$('end').oncancel = e => e.preventDefault();

/* ---------- online room ---------- */
// Invitations always point to the public page, also when the game runs from this computer
const link = () => 'https://nitzanbs-cmd.github.io/betty70/#' + code;
function enterRoom(c, host) {
  code = c; isHost = host; mode = 'online'; G = null; online = false; people.forEach(m => m.clear());
  me.at = Date.now(); history.replaceState(null, '', '#' + c);
  store.set('room', { code: c, host, t: Date.now() });
  const n = +document.querySelector('[name=size]:checked').value;
  net = openRoom(c, me, {
    status(ok) { online = ok; if (G && G.phase !== 'lobby') draw(); else drawLobby(); },
    person(b, id, p) { p ? people[b].set(id, p) : people[b].delete(id); refresh(); },
    dropped(b) { people[b].clear(); refresh(); },
    state(s) {
      if (!valid(s) || (G && (s.rev < G.rev || (s.rev === G.rev && s.by <= G.by)))) return;
      net.keep(s); apply(s);
    },
  });
  const refresh = () => { if (G && G.phase !== 'lobby') draw(); else drawLobby(); };
  if (host) { const s = { rev: Date.now(), by: me.id, game: 0, phase: 'lobby', n, host: me.id }; net.send(s); G = s; }
  const q = qrcode(0, 'M'); q.addData(link()); q.make();
  $('qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  $('roomcode').textContent = c;
  $('wa').href = 'https://wa.me/?text=' + encodeURIComponent(`בואו לשחק איתי במשחק הזיכרון של בטי בת 70! ${link()}`);
  show('lobby'); drawLobby();
}
function drawLobby() {
  if ($('lobby').hidden) return;
  const l = present();
  $('who').replaceChildren(...l.map(([id, p]) => { const li = document.createElement('li'); li.textContent = p.name + (id === me.id ? ' (אני)' : ''); return li; }));
  const hostHere = G && l.some(([id]) => id === G.host), can = isHost || (G && !hostHere);
  $('start').hidden = !can; $('start').disabled = !online || !G || l.length < 2;
  $('lobbymsg').textContent = !online ? 'מתחברים…' : !G ? 'מחפשים את החדר. אם זה נמשך, כדאי לבדוק את הקוד.' : can ? (l.length < 2 ? 'אפשר להתחיל כשמצטרף עוד מישהו.' : '') : 'מי שפתח את החדר מתחיל את המשחק.';
}
$('start').onclick = () => { const s = newGame(present().map(([id, p]) => ({ id, name: p.name })), G.n, G); net.send(s); apply(s); };
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(link()); $('copy').textContent = 'הועתק'; } catch { $('copy').textContent = link(); }
  setTimeout(() => $('copy').textContent = 'העתקת הקישור', 2500);
};
document.querySelectorAll('[data-exit]').forEach(b => b.onclick = () => {
  if (net) net.close();
  net = null; G = null; clearTimeout(hideTimer); store.set('room', null);
  for (const d of ['match', 'zoom', 'end', 'mjend']) if ($(d).open) $(d).close();
  history.replaceState(null, '', location.pathname); show('home'); setMode();
});

/* ---------- home ---------- */
let names = store.get('names') || ['', ''];
function drawNames() {
  $('names').innerHTML = '<label>מי משחק?</label>' + names.map((_, i) => `<div class="nm"><input id="n${i}" maxlength="16" placeholder="שחקן ${i + 1}" aria-label="שם שחקן ${i + 1}"><button type="button" ${names.length < 3 ? 'hidden' : ''} aria-label="הסרת שחקן ${i + 1}">×</button></div>`).join('') + (names.length < 8 ? '<button type="button" class="plain" id="addp">עוד שחקן</button>' : '');
  $('names').querySelectorAll('.nm').forEach((r, i) => {
    r.children[0].value = names[i]; r.children[0].oninput = e => names[i] = e.target.value;
    r.children[1].onclick = () => { names.splice(i, 1); drawNames(); };
  });
  if ($('addp')) $('addp').onclick = () => { names.push(''); drawNames(); $('n' + (names.length - 1)).focus(); };
}
const isMj = () => $('g-mj').checked;
function setMode() {
  const invited = /^#\d{4}$/.test(location.hash), mj = isMj();
  if (mj && $('m-online').checked) $('m-local').checked = true;      // mahjong is played on one screen
  mode = document.querySelector('[name=mode]:checked').value;
  $('l-online').hidden = mj; $('mjopts').hidden = !mj; $('games').hidden = invited;
  $('soloinfo').textContent = mj ? 'כמה שיותר מהר' : 'כמה שפחות ניסיונות';
  $('names').hidden = mode !== 'local'; $('myname').hidden = $('joinform').hidden = mode !== 'online';
  $('go').textContent = mode === 'online' ? 'פתיחת חדר חדש' : 'מתחילים';
  $('go').hidden = mode === 'online' && invited; $('sizes').hidden = mj || $('go').hidden;
  if (invited) $('code').value = location.hash.slice(1);
  $('homemsg').textContent = '';
}
document.querySelectorAll('[name=mode],[name=game]').forEach(r => r.onchange = setMode);
const needName = () => {
  me.name = $('me').value.trim();
  if (!me.name) { $('homemsg').textContent = 'צריך לכתוב שם כדי שהחברים יזהו אותך.'; $('me').focus(); return true; }
  store.set('name', me.name);
};
$('go').onclick = () => {
  if (mode === 'online') { if (!needName()) enterRoom(String(1000 + Math.floor(Math.random() * 9000)), true); return; }
  const n = +document.querySelector('[name=size]:checked').value;
  if (mode === 'local') store.set('names', names);
  if (isMj()) return B70.mahjong(mode === 'solo' ? ['אני'] : names.map((x, i) => x.trim() || `שחקן ${i + 1}`), +document.querySelector('[name=pile]:checked').value, $('easy').checked);
  G = null;
  apply(newGame(mode === 'solo' ? [{ id: 'me', name: 'אני' }] : names.map((x, i) => ({ id: 'p' + i, name: x.trim() || `שחקן ${i + 1}` })), n));
};
$('joinform').onsubmit = e => {
  e.preventDefault();
  const c = $('code').value.trim();
  if (!/^\d{4}$/.test(c)) { $('homemsg').textContent = 'הקוד הוא 4 ספרות.'; return; }
  if (!needName()) enterRoom(c, false);
};
$('me').value = me.name; drawNames();
window.B70 = { $, pairOf, page, shuffle, store, vars, badge, cardImg, pic, show, openMatch, openZoom };   // shared with mahjong.js
if (/^#\d{4}$/.test(location.hash)) {
  $('g-mem').checked = true; $('m-online').checked = true; setMode();
  const r = store.get('room');                      // a refresh returns straight to the game
  if (r && r.code === location.hash.slice(1) && Date.now() - r.t < 6 * 3600e3 && me.name) enterRoomAgain(r);
} else setMode();
function enterRoomAgain(r) { enterRoom(r.code, false); isHost = r.host; store.set('room', r); }
addEventListener('hashchange', () => { if (!net && /^#\d{4}$/.test(location.hash)) { $('g-mem').checked = true; $('m-online').checked = true; setMode(); } });
}
